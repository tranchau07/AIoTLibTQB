'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Button,
  ButtonLink,
  CollapsibleSection,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  GradeBadge,
  Input,
  PageHeader,
  Select,
  SeverityBadge,
  Skeleton,
  StatusIndicator,
  SummaryStrip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
} from '@/components/ui/primitives';
import { getGradeStyle } from '@/config/thresholds';
import { resolveAlertValueFormat } from '@/features/alerts/components/AlertBadges';
import { useAlertsQuery } from '@/features/alerts/queries';
import { useAuthStore } from '@/features/auth/store';
import { useRoomDetailQuery } from '@/features/rooms/queries';
import { MinMaxAvgChart } from '@/features/telemetry/components/MinMaxAvgChart';
import {
  useRoomBucketsQuery,
  useRoomLatestTelemetryQuery,
} from '@/features/telemetry/queries';
import { useI18n } from '@/i18n';
import {
  formatDateTime,
  formatRelativeTime,
  isTelemetryStale,
} from '@/lib/format/datetime';
import {
  formatMetrics,
  formatNumber,
  formatThresholdComparison,
  recommendIntervalForRange,
  validateBucketRange,
} from '@/lib/format/metrics';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import {
  useRoomTelemetryStream,
  useStompConnectionState,
} from '@/lib/realtime/use-room-stream';
import type { AlertResponse, BucketInterval } from '@/types/api';

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getSafeIso(localStr: string): string | null {
  if (!localStr) return null;
  const parsed = new Date(localStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function resolveAlertValueCell(
  alert: AlertResponse,
  locale: 'vi' | 'en',
  disconnectedLabel: string
): string {
  const fmt = resolveAlertValueFormat(alert);
  if (fmt.isOffline) {
    return disconnectedLabel;
  }
  return formatThresholdComparison(
    alert.currentValue,
    alert.threshold,
    fmt.decimals,
    fmt.unit,
    locale
  );
}

export default function RoomDetailPage() {
  const params = useParams<{ id: string }>();
  const roomId = typeof params?.id === 'string' ? params.id : '';
  const { t, locale } = useI18n();
  const capabilities = useAuthStore((s) => s.capabilities);

  const canViewRoom =
    capabilities.canViewRoomDetail ||
    capabilities.canViewDashboard ||
    capabilities.canViewFloorplan ||
    capabilities.isAdmin;

  const stompConnected = useStompConnectionState();
  useRoomTelemetryStream(canViewRoom && roomId ? roomId : undefined);

  const roomQuery = useRoomDetailQuery(canViewRoom && roomId ? roomId : undefined);
  const latestQuery = useRoomLatestTelemetryQuery(
    canViewRoom && roomId ? roomId : undefined,
    stompConnected
  );
  const alertsQuery = useAlertsQuery(
    {
      roomId: roomId || undefined,
      page: 0,
      size: 10,
      sortBy: 'startedAt',
      direction: 'DESC',
    },
    Boolean(roomId) && capabilities.canViewAlerts,
    stompConnected ? false : 15000
  );

  const [nowMs, setNowMs] = useState<number>(0);
  const [startInput, setStartInput] = useState<string>('');
  const [endInput, setEndInput] = useState<string>('');
  const [debouncedRange, setDebouncedRange] = useState<{
    start: string;
    end: string;
  }>({ start: '', end: '' });
  const [interval, setInterval] = useState<BucketInterval>('15m');

  useEffect(() => {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
    const startStr = toLocalDateTimeInputValue(start);
    const endStr = toLocalDateTimeInputValue(end);
    setEndInput(endStr);
    setStartInput(startStr);
    setDebouncedRange({ start: startStr, end: endStr });
    setNowMs(Date.now());

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedRange({ start: startInput, end: endInput });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [startInput, endInput]);

  const applyQuickRange = (hours: number) => {
    const end = new Date();
    const start = new Date(end.getTime() - hours * 60 * 60 * 1000);
    const startStr = toLocalDateTimeInputValue(start);
    const endStr = toLocalDateTimeInputValue(end);
    setEndInput(endStr);
    setStartInput(startStr);
    setDebouncedRange({ start: startStr, end: endStr });
    setInterval(recommendIntervalForRange(start, end));
  };

  const startIso = getSafeIso(debouncedRange.start) ?? '';
  const endIso = getSafeIso(debouncedRange.end) ?? '';
  const rangeCheck = useMemo(() => {
    if (!startIso || !endIso) {
      return { valid: false, errorCode: undefined, bucketCount: 0 };
    }
    return validateBucketRange(startIso, endIso, interval);
  }, [startIso, endIso, interval]);

  const bucketsQuery = useRoomBucketsQuery({
    roomId: canViewRoom && startIso && endIso ? roomId || undefined : undefined,
    interval,
    start: startIso,
    end: endIso,
  });

  const room = roomQuery.data;
  const latest = latestQuery.data;
  const comfort = latest?.comfortScore;
  const acoustics = latest?.acoustics;
  const air = latest?.airQuality;
  const env = latest?.environment;

  const parsedRoom = useMemo(
    () =>
      room
        ? parseRoomDisplay(room)
        : { shortName: '—', fullName: '—', code: '—', areaM2: null },
    [room]
  );

  const isStale = useMemo(() => {
    if (!latest) return false;
    if (latest.stale === true) return true;
    if (!latest.timestamp || nowMs === 0) return false;
    return isTelemetryStale(latest.timestamp, nowMs, latest.isSynthetic);
  }, [latest, nowMs]);

  const gradeStyle = getGradeStyle(comfort?.grade, comfort?.overall);
  const overallScore =
    typeof comfort?.overall === 'number' && Number.isFinite(comfort.overall)
      ? Math.max(0, Math.min(100, comfort.overall))
      : null;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    overallScore !== null
      ? circumference * (1 - overallScore / 100)
      : circumference;

  const subScores = [
    {
      key: 'thermal',
      label: t.roomDetail.subscores.thermal,
      value: comfort?.thermalScore ?? null,
    },
    {
      key: 'noise',
      label: t.roomDetail.subscores.noise,
      value: comfort?.acousticScore ?? null,
    },
    {
      key: 'air',
      label: t.roomDetail.subscores.air,
      value: comfort?.airScore ?? null,
    },
    {
      key: 'lighting',
      label: t.roomDetail.subscores.lighting,
      value: comfort?.lightScore ?? null,
    },
  ];

  const summaryItems = [
    {
      key: 'comfort',
      label: t.roomDetail.summaryComfort,
      value: formatMetrics.comfortScore(comfort?.overall, locale),
      extra: <GradeBadge grade={comfort?.grade} score={comfort?.overall} />,
    },
    {
      key: 'noise',
      label: t.roomDetail.summaryNoise,
      value: formatNumber(acoustics?.noiseAvg, 1, undefined, locale),
      unit: 'dBA',
    },
    {
      key: 'temp',
      label: t.roomDetail.summaryTemp,
      value: formatNumber(env?.temperature, 1, undefined, locale),
      unit: '°C',
    },
    {
      key: 'humidity',
      label: t.roomDetail.summaryHumidity,
      value: formatNumber(env?.humidity, 0, undefined, locale),
      unit: '%RH',
    },
    {
      key: 'pm25',
      label: t.roomDetail.summaryPm25,
      value: formatNumber(air?.pm2_5, 1, undefined, locale),
      unit: 'µg/m³',
    },
  ];

  const subtitleNode = room ? (
    <div className="flex flex-wrap items-center gap-3 text-caption text-ink-muted">
      <span>{t.roomDetail.floorLabel(room.floor)}</span>
      {parsedRoom.code && <span className="font-mono">{parsedRoom.code}</span>}
      {parsedRoom.areaM2 !== null && (
        <span className="tabular-nums">
          {formatMetrics.area(parsedRoom.areaM2, locale)}
        </span>
      )}
      {typeof room.capacity === 'number' &&
        Number.isFinite(room.capacity) &&
        room.capacity > 0 && (
        <span className="tabular-nums">
          {room.capacity} {t.common.seatsUnit}
        </span>
      )}
      <StatusIndicator
        tone={stompConnected ? 'ok' : 'empty'}
        label={stompConnected ? t.common.realtime : t.common.pollingFallback}
        className="text-caption text-ink-muted"
      />
      {isStale && (
        <span className="rounded-badge bg-status-warn-bg px-1.5 py-0.5 text-caption font-medium text-status-warn">
          {t.roomDetail.staleTag}
        </span>
      )}
      {latest?.isSynthetic && (
        <span className="rounded-badge bg-status-empty-bg px-1.5 py-0.5 text-caption font-medium text-ink-muted">
          {t.roomDetail.simulatedTag}
        </span>
      )}
    </div>
  ) : null;

  if (!canViewRoom) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.roomDetail.backDashboard}
          breadcrumb={[
            { label: t.roomDetail.backDashboard, href: '/dashboard' },
          ]}
        />
        <ForbiddenState />
      </div>
    );
  }

  if (roomQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.roomDetail.backDashboard}
          breadcrumb={[
            { label: t.roomDetail.backDashboard, href: '/dashboard' },
          ]}
        />
        <ErrorBanner
          message={t.roomDetail.loadError}
          onRetry={() => void roomQuery.refetch()}
        />
      </div>
    );
  }

  const roomAlerts = alertsQuery.data?.content ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={roomQuery.isLoading ? '...' : parsedRoom.shortName}
        subtitle={subtitleNode}
        breadcrumb={[
          { label: t.roomDetail.backDashboard, href: '/dashboard' },
          { label: parsedRoom.code || parsedRoom.shortName },
        ]}
        actions={
          <ButtonLink
            href={`/floorplan?roomId=${encodeURIComponent(roomId)}${
              typeof room?.floor === 'number' ? `&floor=${room.floor}` : ''
            }`}
            variant="secondary"
            size="md"
          >
            {t.roomDetail.viewFloorplan}
          </ButtonLink>
        }
      />

      {latestQuery.isError && (
        <ErrorBanner
          message={t.telemetryExplorer.loadError}
          onRetry={() => void latestQuery.refetch()}
        />
      )}

      {latestQuery.isLoading ? (
        <Skeleton className="h-24 w-full rounded-surface" />
      ) : (
        <SummaryStrip items={summaryItems} ariaLabel={parsedRoom.shortName} />
      )}

      {!latestQuery.isLoading && !latestQuery.isError && !latest && (
        <EmptyState title={t.roomDetail.waitingSensor} />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">

        <section className="rounded-surface border border-border-base bg-surface p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-section font-semibold text-ink">
              {t.roomDetail.comfortGaugeTitle}
            </h2>
            {typeof room?.targetComfortScore === 'number' &&
              Number.isFinite(room.targetComfortScore) && (
              <span className="text-caption text-ink-muted tabular-nums">
                {t.roomDetail.targetScore(room.targetComfortScore)}
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-col items-center">
            <div className="relative h-36 w-36">
              <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke="#E3E7EA"
                  strokeWidth={10}
                />
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke={gradeStyle.hex}
                  strokeWidth={10}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-kpi font-semibold text-ink tabular-nums">
                  {formatMetrics.comfortScore(comfort?.overall, locale)}
                </span>
                <span className="text-caption text-ink-muted">/ 100</span>
              </div>
            </div>
            <div className="mt-2">
              <GradeBadge grade={comfort?.grade} score={comfort?.overall} />
            </div>
            {latest?.timestamp && (
              <p className="mt-2 text-caption text-ink-muted tabular-nums">
                {formatDateTime(latest.timestamp, locale)}
              </p>
            )}
          </div>

          <div className="mt-5 border-t border-border-base pt-4">
            <h3 className="mb-3 text-caption font-medium text-ink-muted">
              {t.roomDetail.subscoresTitle}
            </h3>
            <div className="space-y-3">
              {subScores.map((item) => {
                const subStyle = getGradeStyle(undefined, item.value);
                const widthPct =
                  typeof item.value === 'number' && Number.isFinite(item.value)
                    ? Math.max(0, Math.min(100, item.value))
                    : 0;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-caption">
                      <span className="text-ink-muted">{item.label}</span>
                      <span className="font-medium text-ink tabular-nums">
                        {formatNumber(item.value, 0, undefined, locale)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-base">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: subStyle.hex,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="rounded-surface border border-border-base bg-surface p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-section font-semibold text-ink">
              {t.roomDetail.chartTitle}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyQuickRange(6)}
              >
                {t.telemetryExplorer.quickRanges.h6}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyQuickRange(24)}
              >
                {t.telemetryExplorer.quickRanges.h24}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyQuickRange(24 * 7)}
              >
                {t.telemetryExplorer.quickRanges.d7}
              </Button>
            </div>
          </div>

          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              type="datetime-local"
              aria-label={t.telemetry.startTime}
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
            />
            <Input
              type="datetime-local"
              aria-label={t.telemetry.endTime}
              value={endInput}
              onChange={(e) => setEndInput(e.target.value)}
            />
            <Select
              aria-label={t.chart.intervalPrefix}
              value={interval}
              onChange={(e) => setInterval(e.target.value as BucketInterval)}
            >
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="1d">1d</option>
            </Select>
          </div>

          {!rangeCheck.valid && rangeCheck.errorCode ? (
            <div className="space-y-2">
              <ErrorBanner message={t.errors[rangeCheck.errorCode]} />
              {rangeCheck.errorCode === 7002 && (
                <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
                  <span>{t.roomDetail.switchIntervalHint}</span>
                  {interval !== '1h' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setInterval('1h')}
                    >
                      1h
                    </Button>
                  )}
                  {interval !== '1d' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setInterval('1d')}
                    >
                      1d
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : bucketsQuery.isLoading ? (
            <Skeleton className="h-[260px] w-full rounded-control" />
          ) : bucketsQuery.isError ? (
            <ErrorBanner
              message={t.telemetryExplorer.loadError}
              onRetry={() => void bucketsQuery.refetch()}
            />
          ) : (
            <MinMaxAvgChart
              dataPoints={bucketsQuery.data?.dataPoints ?? []}
              interval={interval}
            />
          )}
        </section>
      </div>

      <CollapsibleSection title={t.roomDetail.secondarySection} defaultOpen={false}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
            <p className="text-caption text-ink-muted">{t.roomDetail.luxLabel}</p>
            <p className="mt-1 text-body font-semibold text-ink tabular-nums">
              {formatMetrics.lux(env?.lux, locale)}
            </p>
          </div>
          <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
            <p className="text-caption text-ink-muted">{t.roomDetail.co2Label}</p>
            <p className="mt-1 text-body font-semibold text-ink tabular-nums">
              {formatMetrics.co2(env?.co2, locale)}
            </p>
          </div>
          <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
            <p className="text-caption text-ink-muted">{t.roomDetail.pm1Label}</p>
            <p className="mt-1 text-body font-semibold text-ink tabular-nums">
              {formatMetrics.pm(air?.pm1_0, locale)}
            </p>
          </div>
          <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
            <p className="text-caption text-ink-muted">{t.roomDetail.pm10Label}</p>
            <p className="mt-1 text-body font-semibold text-ink tabular-nums">
              {formatMetrics.pm(air?.pm10, locale)}
            </p>
          </div>
          <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
            <p className="text-caption text-ink-muted">{t.roomDetail.areaLabel}</p>
            <p className="mt-1 text-body font-semibold text-ink tabular-nums">
              {formatMetrics.area(parsedRoom.areaM2, locale)}
            </p>
          </div>
          <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
            <p className="text-caption text-ink-muted">
              {t.roomDetail.capacityLabel}
            </p>
            <p className="mt-1 text-body font-semibold text-ink tabular-nums">
              {typeof room?.capacity === 'number' &&
              Number.isFinite(room.capacity)
                ? `${room.capacity} ${t.common.seatsUnit}`
                : '--'}
            </p>
          </div>
        </div>
      </CollapsibleSection>

      {capabilities.canViewAlerts && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-section font-semibold text-ink">
              {t.roomDetail.alertsSectionTitle}
            </h2>
            <ButtonLink
              href={`/alerts?roomId=${encodeURIComponent(roomId)}`}
              variant="text"
              size="sm"
            >
              {t.roomDetail.viewAllAlerts}
            </ButtonLink>
          </div>

          {alertsQuery.isLoading ? (
            <Skeleton className="h-32 w-full rounded-surface" />
          ) : alertsQuery.isError ? (
            <ErrorBanner
              message={t.errors[9999]}
              onRetry={() => void alertsQuery.refetch()}
            />
          ) : roomAlerts.length === 0 ? (
            <EmptyState title={t.roomDetail.emptyAlerts} />
          ) : (
            <TableSurface>
              <TableScroll>
                <Table>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>{t.alerts.columns.severity}</TableHeaderCell>
                      <TableHeaderCell>{t.alerts.columns.incident}</TableHeaderCell>
                      <TableHeaderCell align="right">
                        {t.alerts.columns.valueThreshold}
                      </TableHeaderCell>
                      <TableHeaderCell>{t.alerts.columns.time}</TableHeaderCell>
                      <TableHeaderCell>{t.alerts.columns.status}</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <TableBody>
                    {roomAlerts.map((alert) => {
                      const statusTone =
                        alert.status === 'RESOLVED'
                          ? 'ok'
                          : alert.status === 'ACKNOWLEDGED'
                            ? 'warn'
                            : 'danger';
                      return (
                        <TableRow key={alert.id}>
                          <TableCell>
                            <SeverityBadge severity={alert.severity} />
                          </TableCell>
                          <TableCell className="text-ink">
                            {t.alerts.types[alert.type] ?? alert.type}
                          </TableCell>
                          <TableCell align="right" className="tabular-nums text-ink">
                            {resolveAlertValueCell(
                              alert,
                              locale,
                              t.alerts.disconnectedValue
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-ink-muted tabular-nums">
                            {nowMs > 0
                              ? formatRelativeTime(alert.startedAt, nowMs, locale)
                              : formatDateTime(alert.startedAt, locale)}
                          </TableCell>
                          <TableCell>
                            <StatusIndicator
                              tone={statusTone}
                              label={
                                t.alerts.statuses[alert.status] ?? alert.status
                              }
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableScroll>
            </TableSurface>
          )}
        </section>
      )}
    </div>
  );
}
