import {
  classifyManagerRoomStatus,
  isAlertOpen,
  isAlertOverdue,
  TIMING_CONFIG,
} from '@/config/floorplan-hmi.config';
import type { HeatmapLayerMetric } from '@/config/thresholds';
import { getActiveLocale, getFloorplanMessages, type Locale } from '@/i18n';
import { ALERT_SEVERITY_LABEL_VI, summarizeAlertForManagerVi } from '@/lib/floorplan/alertWorkflow';
import {
  METRIC_LAYER_META,
  WEATHER_PALETTES,
} from '@/lib/floorplan/weatherPalette';
import type {
  AlertResponse,
  RoomResponse,
  TelemetryResponse,
} from '@/types/api';

export interface FloorplanExportReportParams {
  readonly floor: number;
  readonly layer: HeatmapLayerMetric;
  readonly locale?: Locale;
  readonly staticCanvas?: HTMLCanvasElement | null;
  readonly dynamicCanvas?: HTMLCanvasElement | null;
  readonly rooms: readonly RoomResponse[];
  readonly roomTelemetryMap: Record<string, TelemetryResponse | null | undefined>;
  readonly openAlerts: readonly AlertResponse[];
  readonly exportedAt?: Date | string;
  readonly exportedBy?: string;
  readonly timeModeLabel?: string;
  readonly createCanvas?: (width: number, height: number) => HTMLCanvasElement;
  readonly triggerDownload?: (dataUrl: string, filename: string) => void;
  readonly openPrintWindow?: (html: string) => boolean;
}

export interface PngReportResult {
  readonly filename: string;
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly timestampStr: string;
}

export interface PdfReportResult {
  readonly filename: string;
  readonly html: string;
  readonly title: string;
  readonly timestampStr: string;
  readonly printed: boolean;
}

function formatReportTimestamp(exportedAt: Date | string | undefined, locale: Locale): {
  dateObj: Date;
  timestampStr: string;
  dateStamp: string;
} {
  const dateObj =
    exportedAt instanceof Date
      ? exportedAt
      : exportedAt
        ? new Date(exportedAt)
        : new Date();
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const timestampStr = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(safeDate);
  const y = safeDate.getFullYear();
  const m = String(safeDate.getMonth() + 1).padStart(2, '0');
  const d = String(safeDate.getDate()).padStart(2, '0');
  return { dateObj: safeDate, timestampStr, dateStamp: `${y}${m}${d}` };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function summarizeRoomHealthCounts(
  rooms: readonly RoomResponse[],
  roomTelemetryMap: Record<string, TelemetryResponse | null | undefined>,
  openAlerts: readonly AlertResponse[]
) {
  const counts = { GOOD: 0, ATTENTION: 0, POOR: 0, NO_DATA: 0 };
  const alertsByRoom = new Map<string, AlertResponse[]>();
  for (const a of openAlerts) {
    if (!a.roomId) continue;
    const arr = alertsByRoom.get(a.roomId) ?? [];
    arr.push(a);
    alertsByRoom.set(a.roomId, arr);
  }
  for (const room of rooms) {
    const status = classifyManagerRoomStatus(
      roomTelemetryMap[room.id],
      alertsByRoom.get(room.id) ?? []
    );
    counts[status] += 1;
  }
  return counts;
}

function buildCompositeMapSnapshotDataUrl(
  staticCanvas?: HTMLCanvasElement | null,
  dynamicCanvas?: HTMLCanvasElement | null,
  createCanvas?: (w: number, h: number) => HTMLCanvasElement
): string | null {
  try {
    const base = staticCanvas ?? dynamicCanvas;
    if (!base || base.width <= 0 || base.height <= 0) return null;
    const canvas = createCanvas
      ? createCanvas(base.width, base.height)
      : document.createElement('canvas');
    canvas.width = base.width;
    canvas.height = base.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (staticCanvas && staticCanvas.width > 0 && staticCanvas.height > 0) {
      ctx.drawImage(staticCanvas, 0, 0, canvas.width, canvas.height);
    }
    if (dynamicCanvas && dynamicCanvas.width > 0 && dynamicCanvas.height > 0) {
      ctx.drawImage(dynamicCanvas, 0, 0, canvas.width, canvas.height);
    }
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function exportFloorplanReportPng(
  params: FloorplanExportReportParams
): PngReportResult {
  const locale = params.locale ?? getActiveLocale();
  const fp = getFloorplanMessages(locale);
  const width = 1920;
  const height = 1080;
  const { timestampStr, dateStamp } = formatReportTimestamp(params.exportedAt, locale);
  const filename = `${locale === 'en' ? 'aiot-tqb-floor' : 'aiot-tqb-tang'}-${params.floor}-${dateStamp}.png`;
  const title = `${fp.report.pngTitlePrefix} — ${fp.floorOption(params.floor).toUpperCase()}`;
  const meta = METRIC_LAYER_META[params.layer];
  const metricLabel = fp.metricShortLabels[params.layer] ?? meta.label;
  const metricUnit = fp.metricUnits[params.layer] ?? meta.unitLabel;
  const stops = WEATHER_PALETTES[params.layer] ?? WEATHER_PALETTES.comfortScore;
  const activeAlerts = params.openAlerts.filter(isAlertOpen);
  const nowMs = Date.now();
  const overdueCount = activeAlerts.filter((a) =>
    isAlertOverdue(a, nowMs, TIMING_CONFIG.overdueAlertMs)
  ).length;
  const roomCounts = summarizeRoomHealthCounts(
    params.rooms,
    params.roomTelemetryMap,
    activeAlerts
  );
  const roomById = new Map(params.rooms.map((r) => [r.id, r]));

  const canvas = params.createCanvas
    ? params.createCanvas(width, height)
    : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (ctx) {

    ctx.fillStyle = '#F7F8F9';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, 92);
    ctx.strokeStyle = '#C9D0D6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 92);
    ctx.lineTo(width, 92);
    ctx.stroke();

    ctx.fillStyle = '#1F2933';
    ctx.font = '600 24px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(title, 28, 18);

    const subText = `${fp.report.metricCol}: ${metricLabel} (${metricUnit}) · ${fp.report.modeCol}: ${
      params.timeModeLabel ?? fp.timeAnalysis.modes.live
    } · ${fp.report.timestampCol}: ${timestampStr} · ${fp.report.exporterCol}: ${params.exportedBy ?? fp.report.defaultExporter}`;
    ctx.fillStyle = '#5B6770';
    ctx.font = '500 14px Inter, system-ui, sans-serif';
    ctx.fillText(subText, 28, 56);

    const mapBoxX = 28;
    const mapBoxY = 112;
    const mapBoxMaxW = 1340;
    const mapBoxMaxH = 820;
    const targetAspect = 57.2 / 76.0;
    let drawW = mapBoxMaxW;
    let drawH = Math.round(drawW * targetAspect);
    if (drawH > mapBoxMaxH) {
      drawH = mapBoxMaxH;
      drawW = Math.round(drawH / targetAspect);
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(mapBoxX, mapBoxY, drawW, drawH);
    ctx.strokeStyle = '#E3E7EA';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(mapBoxX, mapBoxY, drawW, drawH);

    if (
      params.staticCanvas &&
      params.staticCanvas.width > 0 &&
      params.staticCanvas.height > 0
    ) {
      ctx.drawImage(params.staticCanvas, mapBoxX, mapBoxY, drawW, drawH);
    }
    if (
      params.dynamicCanvas &&
      params.dynamicCanvas.width > 0 &&
      params.dynamicCanvas.height > 0
    ) {
      ctx.drawImage(params.dynamicCanvas, mapBoxX, mapBoxY, drawW, drawH);
    }

    const sideX = mapBoxX + drawW + 24;
    const sideW = width - sideX - 28;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(sideX, mapBoxY, sideW, drawH);
    ctx.strokeStyle = '#E3E7EA';
    ctx.strokeRect(sideX, mapBoxY, sideW, drawH);

    ctx.fillStyle = '#1F2933';
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    ctx.fillText(fp.report.summaryHeading, sideX + 20, mapBoxY + 20);

    ctx.font = '600 15px Inter, system-ui, sans-serif';
    ctx.fillStyle = activeAlerts.length > 0 ? '#B53D3D' : '#2F6F4E';
    ctx.fillText(
      fp.report.openAlertsLine(activeAlerts.length, overdueCount),
      sideX + 20,
      mapBoxY + 54
    );

    ctx.fillStyle = '#5B6770';
    ctx.font = '500 14px Inter, system-ui, sans-serif';
    ctx.fillText(
      fp.report.floorHealthSummary(
        roomCounts.GOOD,
        roomCounts.ATTENTION,
        roomCounts.POOR
      ),
      sideX + 20,
      mapBoxY + 82
    );

    let alertY = mapBoxY + 124;
    if (activeAlerts.length === 0) {
      ctx.fillStyle = '#5B6770';
      ctx.fillText(fp.report.openAlertsEmpty, sideX + 20, alertY);
    } else {
      for (const alert of activeAlerts.slice(0, 8)) {
        const room = alert.roomId ? roomById.get(alert.roomId) : undefined;
        const summary = summarizeAlertForManagerVi(alert, room);
        const sevLabel =
          fp.summary.severityLabels[alert.severity ?? 'MEDIUM'] ??
          ALERT_SEVERITY_LABEL_VI[alert.severity ?? 'MEDIUM'];
        ctx.fillStyle = '#F7F8F9';
        ctx.fillRect(sideX + 18, alertY, sideW - 36, 74);
        ctx.strokeStyle = '#E3E7EA';
        ctx.strokeRect(sideX + 18, alertY, sideW - 36, 74);

        ctx.fillStyle =
          alert.severity === 'CRITICAL' || alert.severity === 'HIGH'
            ? '#B53D3D'
            : '#A66E1B';
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.fillText(
          `[${sevLabel}] ${room?.code ?? alert.roomId ?? '—'}${
            alert.assignedTo ? ` · ${alert.assignedTo}` : ''
          }`,
          sideX + 28,
          alertY + 12
        );

        ctx.fillStyle = '#1F2933';
        ctx.font = '400 13px Inter, system-ui, sans-serif';
        ctx.fillText(summary.headlineVi.slice(0, 68), sideX + 28, alertY + 36);
        alertY += 84;
      }
    }

    const legY = mapBoxY + drawH + 22;
    const legH = height - legY - 22;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(28, legY, width - 56, legH);
    ctx.strokeStyle = '#E3E7EA';
    ctx.strokeRect(28, legY, width - 56, legH);

    ctx.fillStyle = '#1F2933';
    ctx.font = '600 14px Inter, system-ui, sans-serif';
    ctx.fillText(
      `${fp.legend.titlePrefix}: ${metricLabel} (${metricUnit})  |  ● ${fp.metricNormalRanges[params.layer]}  ·  ▲ ${fp.metricAttentionRanges[params.layer]}  ·  ◆ ${fp.metricCriticalRanges[params.layer]}`,
      48,
      legY + 16
    );

    const barX = 48;
    const barY = legY + 46;
    const barW = width - 96;
    const barH = 18;
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      stops.forEach((s, idx) => {
        grad.addColorStop(
          stops.length > 1 ? idx / (stops.length - 1) : 0,
          `rgb(${s.r}, ${s.g}, ${s.b})`
        );
      });
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = '#2F5D7C';
    }
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = '#E3E7EA';
    ctx.strokeRect(barX, barY, barW, barH);

    ctx.fillStyle = '#5B6770';
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    const stopStep = stops.length > 1 ? barW / (stops.length - 1) : barW;
    stops.forEach((s, idx) => {
      if (s.label) {
        ctx.fillText(s.label, barX + idx * stopStep * 0.88, legY + 72);
      }
    });
  }

  const dataUrl = canvas.toDataURL('image/png');
  if (params.triggerDownload) {
    params.triggerDownload(dataUrl, filename);
  } else if (typeof document !== 'undefined') {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return {
    filename,
    dataUrl,
    width,
    height,
    title,
    timestampStr,
  };
}

export function exportFloorplanReportPdf(
  params: FloorplanExportReportParams
): PdfReportResult {
  const locale = params.locale ?? getActiveLocale();
  const fp = getFloorplanMessages(locale);
  const { timestampStr, dateStamp } = formatReportTimestamp(params.exportedAt, locale);
  const filename = `${locale === 'en' ? 'aiot-tqb-report-floor' : 'aiot-tqb-bao-cao-tang'}-${params.floor}-${dateStamp}.pdf`;
  const title = `${fp.report.pdfTitlePrefix} — ${fp.floorOption(params.floor).toUpperCase()}`;
  const meta = METRIC_LAYER_META[params.layer];
  const metricLabel = fp.metricShortLabels[params.layer] ?? meta.label;
  const metricUnit = fp.metricUnits[params.layer] ?? meta.unitLabel;
  const stops = WEATHER_PALETTES[params.layer] ?? WEATHER_PALETTES.comfortScore;
  const activeAlerts = params.openAlerts.filter(isAlertOpen);
  const nowMs = Date.now();
  const roomCounts = summarizeRoomHealthCounts(
    params.rooms,
    params.roomTelemetryMap,
    activeAlerts
  );
  const roomById = new Map(params.rooms.map((r) => [r.id, r]));

  const snapshotUrl = buildCompositeMapSnapshotDataUrl(
    params.staticCanvas,
    params.dynamicCanvas,
    params.createCanvas
  );

  const gradientCss = `linear-gradient(to right, ${stops
    .map(
      (s, idx) =>
        `rgb(${s.r}, ${s.g}, ${s.b}) ${Math.round(
          (idx / Math.max(1, stops.length - 1)) * 100
        )}%`
    )
    .join(', ')})`;

  const alertsRows =
    activeAlerts.length === 0
      ? `<tr><td colspan="5">${escapeHtml(fp.report.openAlertsEmpty)}</td></tr>`
      : activeAlerts
          .map((alert) => {
            const room = alert.roomId ? roomById.get(alert.roomId) : undefined;
            const summary = summarizeAlertForManagerVi(alert, room);
            const sevLabel =
              fp.summary.severityLabels[alert.severity ?? 'MEDIUM'] ??
              ALERT_SEVERITY_LABEL_VI[alert.severity ?? 'MEDIUM'];
            const wf = alert.workflowStatus ?? alert.status;
            const overdue = isAlertOverdue(alert, nowMs, TIMING_CONFIG.overdueAlertMs)
              ? ` (${fp.summary.overdue})`
              : '';
            return `<tr>
              <td>${escapeHtml(room ? `${room.code} — ${room.name}` : alert.roomId ?? '—')}</td>
              <td>${escapeHtml(sevLabel)}${escapeHtml(overdue)}</td>
              <td>${escapeHtml(wf)}</td>
              <td>${escapeHtml(summary.headlineVi)}</td>
              <td>${escapeHtml(alert.assignedTo ?? fp.report.unassigned)}</td>
            </tr>`;
          })
          .join('\n');

  const html = `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Inter, system-ui, sans-serif; color: #1F2933; margin: 0; font-size: 12px; background: #FFFFFF; }
    .header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #2F5D7C; padding-bottom: 8px; margin-bottom: 10px; }
    .header h1 { margin: 0; font-size: 16px; font-weight: 600; }
    .meta { color: #5B6770; font-size: 12px; }
    .grid { display: grid; grid-template-columns: 1.45fr 1fr; gap: 14px; align-items: start; }
    .map-frame { border: 1px solid #E3E7EA; border-radius: 6px; padding: 6px; background: #FFFFFF; }
    .map-frame img { width: 100%; height: auto; display: block; border-radius: 4px; }
    .legend { margin-top: 8px; border: 1px solid #E3E7EA; border-radius: 6px; padding: 8px; background: #F7F8F9; }
    .legend-bar { height: 10px; border-radius: 4px; background: ${gradientCss}; margin: 4px 0; border: 1px solid #E3E7EA; }
    .stops { display: flex; justify-content: space-between; font-size: 12px; color: #5B6770; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #E3E7EA; padding: 6px 8px; text-align: left; font-size: 12px; vertical-align: top; }
    th { background: #F7F8F9; font-weight: 600; color: #5B6770; }
    .kpis { display: flex; gap: 10px; margin-bottom: 8px; }
    .kpi { border: 1px solid #E3E7EA; border-radius: 6px; padding: 6px 10px; background: #F7F8F9; font-weight: 600; }
  </style>
</head>
<body>
  <header class="header">
    <div>
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">${escapeHtml(fp.report.metricCol)}: ${escapeHtml(metricLabel)} (${escapeHtml(metricUnit)}) · ${escapeHtml(fp.report.modeCol)}: ${escapeHtml(
        params.timeModeLabel ?? fp.timeAnalysis.modes.live
      )}</div>
    </div>
    <div class="meta">${escapeHtml(fp.report.timestampCol)}: ${escapeHtml(timestampStr)} · ${escapeHtml(fp.report.exporterCol)}: ${escapeHtml(
      params.exportedBy ?? fp.report.defaultExporter
    )}</div>
  </header>
  <div class="kpis">
    <div class="kpi">${escapeHtml(fp.summary.openAlerts)}: ${activeAlerts.length}</div>
    <div class="kpi">${escapeHtml(fp.summary.good)} (●): ${roomCounts.GOOD}</div>
    <div class="kpi">${escapeHtml(fp.summary.attention)} (▲): ${roomCounts.ATTENTION}</div>
    <div class="kpi">${escapeHtml(fp.summary.poor)} (◆): ${roomCounts.POOR}</div>
  </div>
  <div class="grid">
    <div>
      <div class="map-frame">
        ${
          snapshotUrl
            ? `<img src="${snapshotUrl}" alt="${escapeHtml(fp.floorOption(params.floor))}" />`
            : `<div style="color:#5B6770;padding:24px;text-align:center;">${escapeHtml(fp.floorOption(params.floor))} — ${escapeHtml(metricLabel)}</div>`
        }
      </div>
      <div class="legend">
        <div><strong>${escapeHtml(fp.legend.scaleLabel)}: ${escapeHtml(metricLabel)} (${escapeHtml(metricUnit)})</strong> — ● ${escapeHtml(fp.metricNormalRanges[params.layer])} | ▲ ${escapeHtml(fp.metricAttentionRanges[params.layer])} | ◆ ${escapeHtml(fp.metricCriticalRanges[params.layer])}</div>
        <div class="legend-bar"></div>
        <div class="stops">${stops
          .filter((s) => Boolean(s.label))
          .map((s) => `<span>${escapeHtml(s.label ?? String(s.val))}</span>`)
          .join('')}</div>
      </div>
    </div>
    <div>
      <h2 style="margin:0 0 6px;font-size:14px;font-weight:600;">${escapeHtml(fp.report.summaryHeading)}</h2>
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(fp.report.roomCol)}</th>
            <th>${escapeHtml(fp.report.severityCol)}</th>
            <th>${escapeHtml(fp.report.statusCol)}</th>
            <th>${escapeHtml(fp.report.incidentCol)}</th>
            <th>${escapeHtml(fp.report.assigneeCol)}</th>
          </tr>
        </thead>
        <tbody>
          ${alertsRows}
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;

  let printed = false;
  if (params.openPrintWindow) {
    printed = params.openPrintWindow(html);
  } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
    const win = window.open('', '_blank', 'width=1280,height=840');
    if (win && win.document) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus?.();
      win.print?.();
      printed = true;
    }
  }

  return {
    filename,
    html,
    title,
    timestampStr,
    printed,
  };
}
