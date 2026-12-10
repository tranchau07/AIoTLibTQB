import {
  evaluateMetricStatus,
  resolveRoomThresholds,
  type HeatmapLayerMetric,
} from '@/config/thresholds';
import type { Point2D, RoomThresholdConfig, RoomType } from '@/types/api';
import { type IdwSamplePoint } from './idw';
import {
  computePolygonSignedArea,
  isPointInPolygon,
} from './polygon';

export interface ColorStop {
  val: number;
  r: number;
  g: number;
  b: number;
  a: number;
  label?: string;
}

export const WEATHER_PALETTES: Record<HeatmapLayerMetric, ColorStop[]> = {
  temperature: [
    { val: 18.5, r: 237, g: 243, b: 247, a: 0.74, label: '18.5°C' },
    { val: 21.5, r: 206, g: 222, b: 234, a: 0.78, label: '21.5°C' },
    { val: 24.5, r: 174, g: 201, b: 222, a: 0.82, label: '24.5°C' },
    { val: 28.0, r: 143, g: 180, b: 209, a: 0.85, label: '28.0°C' },
    { val: 32.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ 32°C' },
  ],
  noiseAvg: [
    { val: 35.0, r: 237, g: 243, b: 247, a: 0.74, label: '35 dBA' },
    { val: 45.0, r: 206, g: 222, b: 234, a: 0.78, label: '45 dBA' },
    { val: 55.0, r: 174, g: 201, b: 222, a: 0.82, label: '55 dBA' },
    { val: 65.0, r: 143, g: 180, b: 209, a: 0.85, label: '65 dBA' },
    { val: 75.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ 75 dBA' },
  ],
  pm2_5: [
    { val: 8.0, r: 237, g: 243, b: 247, a: 0.74, label: '8 µg/m³' },
    { val: 15.0, r: 206, g: 222, b: 234, a: 0.78, label: '15' },
    { val: 25.0, r: 174, g: 201, b: 222, a: 0.82, label: '25' },
    { val: 40.0, r: 143, g: 180, b: 209, a: 0.85, label: '40' },
    { val: 55.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ 55 µg/m³' },
  ],
  comfortScore: [
    { val: 0.0, r: 233, g: 163, b: 155, a: 0.60, label: '< 60đ' },
    { val: 59.9, r: 233, g: 163, b: 155, a: 0.60, label: '' },
    { val: 60.0, r: 242, g: 213, b: 138, a: 0.60, label: '60–74đ' },
    { val: 74.9, r: 242, g: 213, b: 138, a: 0.60, label: '' },
    { val: 75.0, r: 168, g: 213, b: 186, a: 0.60, label: '≥ 75đ' },
    { val: 100.0, r: 168, g: 213, b: 186, a: 0.60, label: '100' },
  ],
  humidity: [
    { val: 35.0, r: 237, g: 243, b: 247, a: 0.74, label: '35%' },
    { val: 45.0, r: 206, g: 222, b: 234, a: 0.78, label: '45%' },
    { val: 60.0, r: 174, g: 201, b: 222, a: 0.82, label: '60%' },
    { val: 68.0, r: 143, g: 180, b: 209, a: 0.85, label: '68%' },
    { val: 75.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ 75%' },
  ],
  lux: [
    { val: 120.0, r: 237, g: 243, b: 247, a: 0.74, label: '120 lx' },
    { val: 240.0, r: 206, g: 222, b: 234, a: 0.78, label: '240 lx' },
    { val: 400.0, r: 174, g: 201, b: 222, a: 0.82, label: '400 lx' },
    { val: 600.0, r: 143, g: 180, b: 209, a: 0.85, label: '600 lx' },
    { val: 850.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ 850 lx' },
  ],
  co2: [
    { val: 400.0, r: 237, g: 243, b: 247, a: 0.74, label: '400 ppm' },
    { val: 600.0, r: 206, g: 222, b: 234, a: 0.78, label: '600' },
    { val: 800.0, r: 174, g: 201, b: 222, a: 0.82, label: '800' },
    { val: 1000.0, r: 143, g: 180, b: 209, a: 0.85, label: '1000' },
    { val: 1200.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ 1200 ppm' },
  ],
  wifiRssi: [
    { val: -85.0, r: 237, g: 243, b: 247, a: 0.74, label: '-85 dBm' },
    { val: -75.0, r: 206, g: 222, b: 234, a: 0.78, label: '-75' },
    { val: -67.0, r: 174, g: 201, b: 222, a: 0.82, label: '-67' },
    { val: -58.0, r: 143, g: 180, b: 209, a: 0.85, label: '-58' },
    { val: -45.0, r: 111, g: 159, b: 196, a: 0.88, label: '≥ -45 dBm' },
  ],
};

export type MetricStatusLevel = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'NO_DATA';
export type MetricStatusGeometricSymbol = '●' | '▲' | '◆' | '○';

export interface MetricStatusEvaluation {
  readonly level: MetricStatusLevel;
  readonly symbol: MetricStatusGeometricSymbol;
  readonly labelVi: string;
  readonly isExceedingThreshold: boolean;
  readonly thresholdSummaryVi: string;
}

export interface MetricLayerDisplayMeta {
  readonly key: HeatmapLayerMetric;
  readonly label: string;
  readonly shortLabel: string;
  readonly unitLabel: string;
  readonly normalRangeVi: string;
  readonly attentionThresholdVi: string;
  readonly criticalThresholdVi: string;
  readonly storageNoteVi?: string;
  readonly storageNoteEn?: string;
}

export const METRIC_LAYER_META: Record<HeatmapLayerMetric, MetricLayerDisplayMeta> = {
  comfortScore: {
    key: 'comfortScore',
    label: 'Điểm tiện nghi (LCS)',
    shortLabel: 'Tiện nghi (LCS)',
    unitLabel: '0–100',
    normalRangeVi: '≥ 75đ (Tốt)',
    attentionThresholdVi: '60–74đ (Lưu ý)',
    criticalThresholdVi: '< 60đ (Cảnh báo)',
  },
  noiseAvg: {
    key: 'noiseAvg',
    label: 'Độ ồn TB (LAeq)',
    shortLabel: 'Độ ồn',
    unitLabel: 'dBA',
    normalRangeVi: '< 50 dBA',
    attentionThresholdVi: '50–64 dBA',
    criticalThresholdVi: '≥ 65 dBA',
  },
  temperature: {
    key: 'temperature',
    label: 'Nhiệt độ phòng',
    shortLabel: 'Nhiệt độ',
    unitLabel: '°C',
    normalRangeVi: '18.0–25.9°C',
    attentionThresholdVi: '26.0–31.9°C / < 18°C',
    criticalThresholdVi: '≥ 32.0°C / < 17°C',
  },
  humidity: {
    key: 'humidity',
    label: 'Độ ẩm không khí',
    shortLabel: 'Độ ẩm',
    unitLabel: '%RH',
    normalRangeVi: '35–65%RH',
    attentionThresholdVi: '65–70%RH (Kho sách ≥ 57.5%RH)',
    criticalThresholdVi: '> 70%RH (Kho sách > 60%RH)',
    storageNoteVi: 'Kho sách áp dụng ngưỡng bảo quản nghiêm ngặt ≤ 60%RH',
    storageNoteEn: 'Book storage enforces strict preservation limit ≤ 60%RH',
  },
  lux: {
    key: 'lux',
    label: 'Độ rọi sáng',
    shortLabel: 'Ánh sáng',
    unitLabel: 'lx',
    normalRangeVi: '220–650 lx',
    attentionThresholdVi: '120–219 hoặc > 650 lx',
    criticalThresholdVi: '< 120 hoặc ≥ 850 lx',
  },
  co2: {
    key: 'co2',
    label: 'Nồng độ CO2',
    shortLabel: 'CO2',
    unitLabel: 'ppm',
    normalRangeVi: '< 800 ppm',
    attentionThresholdVi: '800–1199 ppm',
    criticalThresholdVi: '≥ 1200 ppm',
  },
  pm2_5: {
    key: 'pm2_5',
    label: 'Bụi mịn PM2.5',
    shortLabel: 'PM2.5',
    unitLabel: 'µg/m³',
    normalRangeVi: '< 25 µg/m³',
    attentionThresholdVi: '25–49 µg/m³',
    criticalThresholdVi: '≥ 50 µg/m³',
  },
  wifiRssi: {
    key: 'wifiRssi',
    label: 'Sóng Wi-Fi (RSSI)',
    shortLabel: 'Wi-Fi RSSI',
    unitLabel: 'dBm',
    normalRangeVi: '≥ -67 dBm',
    attentionThresholdVi: '-68 đến -75 dBm',
    criticalThresholdVi: '< -75 dBm',
  },
};

export function getMetricStatusSymbol(
  layer: HeatmapLayerMetric,
  value: number | null | undefined,
  roomType: RoomType = 'STUDY_ROOM',
  roomThresholds?: RoomThresholdConfig | null
): MetricStatusEvaluation {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return {
      level: 'NO_DATA',
      symbol: '○',
      labelVi: 'Chưa có dữ liệu',
      isExceedingThreshold: false,
      thresholdSummaryVi: METRIC_LAYER_META[layer].normalRangeVi,
    };
  }

  const th = resolveRoomThresholds(roomType, roomThresholds);
  const level = evaluateMetricStatus(layer, value, roomType, roomThresholds);
  if (level === 'NO_DATA') {
    return {
      level: 'NO_DATA',
      symbol: '○',
      labelVi: 'Chưa có dữ liệu',
      isExceedingThreshold: false,
      thresholdSummaryVi: METRIC_LAYER_META[layer].normalRangeVi,
    };
  }

  let labelVi = 'Đạt chuẩn';
  let thresholdSummaryVi = METRIC_LAYER_META[layer].normalRangeVi;

  switch (layer) {
    case 'comfortScore': {
      thresholdSummaryVi = 'Mục tiêu: ≥ 75đ';
      if (level === 'CRITICAL') {
        labelVi = 'Vượt ngưỡng tiện nghi (< 60đ)';
      } else if (level === 'WARNING') {
        labelVi = 'Cần lưu ý (60–74đ)';
      } else {
        labelVi = 'Tiện nghi tốt (≥ 75đ)';
      }
      break;
    }
    case 'noiseAvg': {
      const warnMax =
        roomType === 'CIRCULATION_HALL' || roomType === 'BOOK_STORAGE'
          ? Math.min(60, th.noiseAvgMax)
          : Math.min(50, th.noiseAvgMax);
      thresholdSummaryVi = `Chuẩn ${roomType === 'CIRCULATION_HALL' ? 'Sảnh' : roomType === 'BOOK_STORAGE' ? 'Kho sách' : 'Phòng đọc'}: < ${warnMax} dBA`;
      if (level === 'CRITICAL') {
        labelVi = `Quá ồn (≥ ${th.noiseAvgMax} dBA)`;
      } else if (level === 'WARNING') {
        labelVi = `Ồn nhẹ (≥ ${warnMax} dBA)`;
      } else {
        labelVi = 'Yên tĩnh đạt chuẩn';
      }
      break;
    }
    case 'temperature': {
      const tMaxWarn =
        roomType === 'BOOK_STORAGE'
          ? Math.min(22.0, th.tempMax)
          : Math.min(26.0, th.tempMax);
      thresholdSummaryVi = `Chuẩn: ${th.tempMin}–${tMaxWarn}°C`;
      if (level === 'CRITICAL') {
        labelVi =
          value >= th.tempMax
            ? `Quá nóng (≥ ${th.tempMax}°C)`
            : `Quá lạnh (< ${Math.min(17.0, th.tempMin)}°C)`;
      } else if (level === 'WARNING') {
        labelVi =
          value >= tMaxWarn
            ? `Hơi ấm (≥ ${tMaxWarn}°C)`
            : `Hơi lạnh (< ${th.tempMin}°C)`;
      } else {
        labelVi = 'Nhiệt độ lý tưởng';
      }
      break;
    }
    case 'humidity': {
      if (roomType === 'BOOK_STORAGE') {
        thresholdSummaryVi = `Kho sách: ${th.humidityMin}–${th.humidityMax}%RH`;
        if (level === 'CRITICAL') {
          labelVi =
            value > th.humidityMax
              ? `Vượt ngưỡng bảo quản (> ${th.humidityMax}%RH)`
              : `Quá khô cho bảo quản sách (< ${Math.min(32.0, th.humidityMin)}%RH)`;
        } else if (level === 'WARNING') {
          labelVi = `Sát ngưỡng bảo quản (${value.toFixed(1)}%RH)`;
        } else {
          labelVi = 'Đạt chuẩn bảo quản sách';
        }
      } else {
        thresholdSummaryVi = `Phòng đọc: ${th.humidityMin}–${Math.min(65.0, th.humidityMax)}%RH`;
        if (level === 'CRITICAL') {
          labelVi =
            value > th.humidityMax
              ? `Ẩm quá cao (> ${th.humidityMax}%RH)`
              : `Quá khô (< ${Math.min(30.0, th.humidityMin)}%RH)`;
        } else if (level === 'WARNING') {
          labelVi =
            value > Math.min(65.0, th.humidityMax)
              ? `Hơi ẩm (> ${Math.min(65.0, th.humidityMax)}%RH)`
              : `Hơi khô (< ${th.humidityMin}%RH)`;
        } else {
          labelVi = 'Độ ẩm dễ chịu';
        }
      }
      break;
    }
    case 'lux': {
      thresholdSummaryVi = 'Chuẩn đọc sách: 240–650 lx';
      if (level === 'CRITICAL') {
        labelVi =
          value < 120
            ? 'Thiếu sáng nghiêm trọng'
            : 'Chói nắng gắt (≥ 850 lx)';
      } else if (level === 'WARNING') {
        labelVi =
          value < 220 ? 'Hơi tối (< 220 lx)' : 'Ánh sáng hơi gắt (> 650 lx)';
      } else {
        labelVi = 'Ánh sáng đạt chuẩn';
      }
      break;
    }
    case 'co2': {
      thresholdSummaryVi = 'Chuẩn thông thoáng: < 800 ppm';
      if (level === 'CRITICAL') {
        labelVi = 'CO2 cao (≥ 1200 ppm)';
      } else if (level === 'WARNING') {
        labelVi = 'CO2 tăng (800–1199 ppm)';
      } else {
        labelVi = 'Không khí thông thoáng';
      }
      break;
    }
    case 'pm2_5': {
      thresholdSummaryVi = 'Chuẩn sạch: < 25 µg/m³';
      if (level === 'CRITICAL') {
        labelVi = `Ô nhiễm bụi cao (≥ ${th.pm25Max} µg/m³)`;
      } else if (level === 'WARNING') {
        labelVi = 'Bụi mịn tăng (≥ 25 µg/m³)';
      } else {
        labelVi = 'Không khí trong lành';
      }
      break;
    }
    case 'wifiRssi': {
      thresholdSummaryVi = 'Tín hiệu ổn định: ≥ -67 dBm';
      if (level === 'CRITICAL') {
        labelVi = 'Sóng rất yếu / mất kết nối';
      } else if (level === 'WARNING') {
        labelVi = 'Suy hao tín hiệu (-68..-75 dBm)';
      } else {
        labelVi = 'Kết nối Wi-Fi mạnh';
      }
      break;
    }
  }

  const symbol: MetricStatusGeometricSymbol =
    level === 'CRITICAL' ? '◆' : level === 'WARNING' ? '▲' : '●';

  return {
    level,
    symbol,
    labelVi,
    isExceedingThreshold: level !== 'NORMAL',
    thresholdSummaryVi,
  };
}

export function getRelativeLuminance(rgb: readonly [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getWcagContrastRatio(
  fgRgb: readonly [number, number, number],
  bgRgb: readonly [number, number, number]
): number {
  const l1 = getRelativeLuminance(fgRgb);
  const l2 = getRelativeLuminance(bgRgb);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function simulateColorVisionDeficiency(
  rgb: readonly [number, number, number],
  type: 'deuteranopia' | 'protanopia'
): [number, number, number] {
  const [r, g, b] = rgb;
  if (type === 'deuteranopia') {
    return [
      Math.round(0.625 * r + 0.375 * g),
      Math.round(0.7 * r + 0.3 * g),
      Math.round(0.3 * g + 0.7 * b),
    ];
  }
  return [
    Math.round(0.567 * r + 0.433 * g),
    Math.round(0.558 * r + 0.442 * g),
    Math.round(0.242 * g + 0.758 * b),
  ];
}

export function getContinuousMetricColor(
  layer: HeatmapLayerMetric,
  value: number | null | undefined
): [number, number, number, number] {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return [241, 243, 244, 0.90];
  }

  const stops = WEATHER_PALETTES[layer] || WEATHER_PALETTES.temperature;
  if (value <= stops[0].val) {
    const s = stops[0];
    return [s.r, s.g, s.b, s.a];
  }
  if (value >= stops[stops.length - 1].val) {
    const s = stops[stops.length - 1];
    return [s.r, s.g, s.b, s.a];
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const s1 = stops[i];
    const s2 = stops[i + 1];
    if (value >= s1.val && value <= s2.val) {
      const t = (value - s1.val) / (s2.val - s1.val);
      const r = Math.round(s1.r + (s2.r - s1.r) * t);
      const g = Math.round(s1.g + (s2.g - s1.g) * t);
      const b = Math.round(s1.b + (s2.b - s1.b) * t);
      const a = s1.a + (s2.a - s1.a) * t;
      return [r, g, b, a];
    }
  }

  return [100, 116, 139, 0.40];
}

export function getContinuousMetricColorCss(
  layer: HeatmapLayerMetric,
  value: number | null | undefined
): string {
  const [r, g, b, a] = getContinuousMetricColor(layer, value);
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
}

export function getPaletteCssGradient(layer: HeatmapLayerMetric): string {
  const stops = WEATHER_PALETTES[layer] || WEATHER_PALETTES.temperature;
  const gradientStops = stops
    .map((s, idx) => {
      const pct = Math.round((idx / (stops.length - 1)) * 100);
      return `rgb(${s.r}, ${s.g}, ${s.b}) ${pct}%`;
    })
    .join(', ');
  return `linear-gradient(to right, ${gradientStops})`;
}

export function computeAdaptiveSigma(
  normalizedPolygon: readonly Point2D[] | undefined | null,
  sampleCount: number,
  baseCoverageRadius = 0.26
): number {
  if (!normalizedPolygon || normalizedPolygon.length < 3) {
    return Math.max(0.08, baseCoverageRadius * 0.60);
  }
  const polyArea = Math.abs(computePolygonSignedArea(normalizedPolygon));
  if (polyArea <= 0.0001) {
    return Math.max(0.08, baseCoverageRadius * 0.60);
  }

  const effectiveSamples = Math.max(1, sampleCount);
  const characteristicSpan = Math.sqrt(polyArea / effectiveSamples);
  const rawSigma = characteristicSpan * 0.78;

  const minSigma = polyArea < 0.015 ? 0.052 : 0.085;
  const maxSigma = polyArea < 0.02 ? 0.095 : 0.215;

  return Math.max(minSigma, Math.min(maxSigma, rawSigma));
}

export interface RoomBlindspotAnalysis {

  readonly blindspotRatio: number;

  readonly isUnderCovered: boolean;
  readonly effectiveSigma: number;
}

export function computeRoomBlindspotRatio(
  normalizedPolygon: readonly Point2D[],
  idwSamples: readonly IdwSamplePoint[],
  aspectFactor = 57.2 / 76.0,
  sigmaOverride?: number
): RoomBlindspotAnalysis {
  if (!normalizedPolygon || normalizedPolygon.length < 3) {
    return { blindspotRatio: 0, isUnderCovered: false, effectiveSigma: 0.156 };
  }
  const effectiveSigma =
    sigmaOverride ?? computeAdaptiveSigma(normalizedPolygon, idwSamples.length);

  if (idwSamples.length === 0) {
    return { blindspotRatio: 1, isUnderCovered: true, effectiveSigma };
  }

  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const pt of normalizedPolygon) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const steps = 20;
  const dxStep = (maxX - minX) / steps;
  const dyStep = (maxY - minY) / steps;
  if (dxStep <= 0 || dyStep <= 0) {
    return { blindspotRatio: 0, isUnderCovered: false, effectiveSigma };
  }

  const twoSigmaSq = 2 * effectiveSigma * effectiveSigma;
  let insideCount = 0;
  let blindCount = 0;

  for (let iy = 0; iy <= steps; iy++) {
    const ny = minY + iy * dyStep;
    for (let ix = 0; ix <= steps; ix++) {
      const nx = minX + ix * dxStep;
      if (!isPointInPolygon({ x: nx, y: ny }, normalizedPolygon)) continue;
      insideCount++;

      let sumWeight = 0;
      for (let i = 0; i < idwSamples.length; i++) {
        const s = idwSamples[i];
        const dx = nx - s.x;
        const dy = (ny - s.y) * aspectFactor;
        const distSq = dx * dx + dy * dy;
        sumWeight += Math.exp(-distSq / twoSigmaSq);
      }
      const fieldPresence = 1 - Math.exp(-2.2 * sumWeight);
      if (fieldPresence < 0.25) {
        blindCount++;
      }
    }
  }

  const blindspotRatio = insideCount > 0 ? +(blindCount / insideCount).toFixed(3) : 0;
  return {
    blindspotRatio,
    isUnderCovered: blindspotRatio >= 0.22,
    effectiveSigma,
  };
}

export interface RenderHeatmapOptions {
  readonly normalizedPolygon?: readonly Point2D[];
  readonly showBlindspots?: boolean;
  readonly reliabilityMode?: boolean;
  readonly roomIsStale?: boolean;
  readonly roomIsReferencePreset?: boolean;
  readonly roomIsBlindspot?: boolean;
  readonly skipDarkBase?: boolean;
  readonly onlyExceedingThreshold?: boolean;
  readonly roomExceedsThreshold?: boolean;
  readonly skipCache?: boolean;
}

function applyStaleDesaturation(
  r: number,
  g: number,
  b: number,
  a: number
): [number, number, number, number] {
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return [
    Math.round(r * 0.45 + luma * 0.55),
    Math.round(g * 0.45 + luma * 0.55),
    Math.round(b * 0.45 + luma * 0.55),
    a * 0.65,
  ];
}

function drawDiagonalHatchOverlay(
  ctx: CanvasRenderingContext2D,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  strokeStyle: string
) {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 1.25;
  const span = maxY - minY;
  const step = 12;
  for (let x = minX - span; x <= maxX + span; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, minY);
    ctx.lineTo(x + span, maxY);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStaleStippleOverlay(
  ctx: CanvasRenderingContext2D,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
) {
  ctx.save();
  ctx.fillStyle = 'rgba(107, 119, 128, 0.24)';
  const step = 14;
  for (let y = Math.floor(minY) + 5; y <= maxY; y += step) {
    const offset = ((Math.floor(y / step) % 2) * step) / 2;
    for (let x = Math.floor(minX) + 5 + offset; x <= maxX; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

let sharedOffscreenCanvas: HTMLCanvasElement | null = null;

function getSharedOffscreenCanvas(
  width: number,
  height: number
): HTMLCanvasElement {
  if (!sharedOffscreenCanvas) {
    sharedOffscreenCanvas = document.createElement('canvas');
  }
  if (sharedOffscreenCanvas.width !== width) {
    sharedOffscreenCanvas.width = width;
  }
  if (sharedOffscreenCanvas.height !== height) {
    sharedOffscreenCanvas.height = height;
  }
  return sharedOffscreenCanvas;
}

export const MAX_HEATMAP_CACHE_ENTRIES = 48;
const HEATMAP_BITMAP_CACHE = new Map<string, HTMLCanvasElement>();

function releaseCanvasBackingStore(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

export function getHeatmapBitmapCacheSize(): number {
  return HEATMAP_BITMAP_CACHE.size;
}

export function clearHeatmapBitmapCache(): void {
  for (const canvas of HEATMAP_BITMAP_CACHE.values()) {
    releaseCanvasBackingStore(canvas);
  }
  HEATMAP_BITMAP_CACHE.clear();
  releaseCanvasBackingStore(sharedOffscreenCanvas);
  sharedOffscreenCanvas = null;
}

function acquireCacheCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function buildHeatmapCacheKey(
  layer: HeatmapLayerMetric,
  gridW: number,
  gridH: number,
  roomW: number,
  roomH: number,
  minX: number,
  minY: number,
  canvasWidth: number,
  canvasHeight: number,
  sigma: number,
  revealBlindspots: boolean,
  reliabilityMode: boolean,
  roomIsStale: boolean,
  idwSamples: readonly IdwSamplePoint[]
): string {
  const sampleParts: string[] = [];
  if (idwSamples.length === 1) {
    const s = idwSamples[0];
    const [r, g, b, a] = getContinuousMetricColor(layer, s.value);
    sampleParts.push(
      `${s.x.toFixed(3)},${s.y.toFixed(3)},${r},${g},${b},${a.toFixed(2)}`
    );
  } else {
    for (let i = 0; i < idwSamples.length; i++) {
      const s = idwSamples[i];
      sampleParts.push(`${s.x.toFixed(3)},${s.y.toFixed(3)},${s.value.toFixed(2)}`);
    }
  }
  return [
    layer,
    gridW,
    gridH,
    roomW,
    roomH,
    Math.round(minX),
    Math.round(minY),
    canvasWidth,
    canvasHeight,
    sigma.toFixed(4),
    revealBlindspots ? 1 : 0,
    reliabilityMode ? 1 : 0,
    roomIsStale ? 1 : 0,
    sampleParts.join(';'),
  ].join('|');
}

function getCachedHeatmapBitmap(key: string): HTMLCanvasElement | undefined {
  const hit = HEATMAP_BITMAP_CACHE.get(key);
  if (hit) {
    HEATMAP_BITMAP_CACHE.delete(key);
    HEATMAP_BITMAP_CACHE.set(key, hit);
  }
  return hit;
}

function setCachedHeatmapBitmap(key: string, canvas: HTMLCanvasElement): void {
  if (HEATMAP_BITMAP_CACHE.has(key)) {
    const existing = HEATMAP_BITMAP_CACHE.get(key);
    if (existing && existing !== canvas) {
      releaseCanvasBackingStore(existing);
    }
    HEATMAP_BITMAP_CACHE.delete(key);
  } else if (HEATMAP_BITMAP_CACHE.size >= MAX_HEATMAP_CACHE_ENTRIES) {
    const oldestKey = HEATMAP_BITMAP_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      const evicted = HEATMAP_BITMAP_CACHE.get(oldestKey);
      HEATMAP_BITMAP_CACHE.delete(oldestKey);
      releaseCanvasBackingStore(evicted);
    }
  }
  HEATMAP_BITMAP_CACHE.set(key, canvas);
}

export function renderWeatherDiffusionHeatmap(
  ctx: CanvasRenderingContext2D,
  pixelVertices: readonly Point2D[],
  idwSamples: readonly IdwSamplePoint[],
  layer: HeatmapLayerMetric,
  canvasWidth: number,
  canvasHeight: number,
  fallbackValue: number | null,
  coverageRadius = 0.26,
  options?: RenderHeatmapOptions
): void {
  if (
    !pixelVertices ||
    pixelVertices.length < 3 ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return;
  }

  let minX = canvasWidth;
  let maxX = 0;
  let minY = canvasHeight;
  let maxY = 0;
  for (const pv of pixelVertices) {
    if (!Number.isFinite(pv.x) || !Number.isFinite(pv.y)) continue;
    if (pv.x < minX) minX = pv.x;
    if (pv.x > maxX) maxX = pv.x;
    if (pv.y < minY) minY = pv.y;
    if (pv.y > maxY) maxY = pv.y;
  }
  if (maxX <= minX || maxY <= minY) {
    return;
  }

  const roomW = Math.max(10, Math.ceil(maxX - minX));
  const roomH = Math.max(10, Math.ceil(maxY - minY));

  ctx.save();
  ctx.beginPath();
  pixelVertices.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.clip();

  if (options?.onlyExceedingThreshold && !options?.roomExceedsThreshold) {
    ctx.fillStyle = 'rgba(247, 248, 249, 0.78)';
    ctx.fillRect(minX, minY, roomW, roomH);
    ctx.restore();
    return;
  }

  const revealBlindspots = Boolean(
    options?.showBlindspots || options?.reliabilityMode
  );

  if (idwSamples.length === 0 && fallbackValue === null) {
    ctx.fillStyle = revealBlindspots ? 'rgba(245, 158, 11, 0.22)' : '#F1F3F4';
    ctx.globalAlpha = revealBlindspots ? 0.65 : 0.9;
    ctx.fillRect(minX, minY, roomW, roomH);
    if (revealBlindspots) {
      drawDiagonalHatchOverlay(
        ctx,
        minX,
        minY,
        maxX,
        maxY,
        'rgba(180, 83, 9, 0.35)'
      );
    }
    ctx.restore();
    return;
  }

  if (
    idwSamples.length === 0 &&
    fallbackValue !== null
  ) {
    let [r, g, b, a] = getContinuousMetricColor(layer, fallbackValue);
    const roomUnavailable = Boolean(
      options?.roomIsStale || options?.roomIsBlindspot
    );
    if (roomUnavailable) {
      [r, g, b, a] = applyStaleDesaturation(r, g, b, a);
    }
    const isHatchNeeded = Boolean(
      options?.roomIsBlindspot ||
        (options?.reliabilityMode && options?.roomIsReferencePreset)
    );
    const alphaScale = roomUnavailable ? 0.5 : isHatchNeeded ? 0.55 : 0.92;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(1, a * alphaScale).toFixed(2)})`;
    ctx.fillRect(minX, minY, roomW, roomH);
    if (isHatchNeeded) {
      drawDiagonalHatchOverlay(
        ctx,
        minX,
        minY,
        maxX,
        maxY,
        options?.roomIsBlindspot
          ? 'rgba(180, 83, 9, 0.35)'
          : 'rgba(107, 119, 128, 0.24)'
      );
    }
    if (options?.roomIsStale) {
      drawStaleStippleOverlay(ctx, minX, minY, maxX, maxY);
    }
    ctx.restore();
    return;
  }

  const gridW = Math.max(45, Math.min(130, Math.round(roomW / 3.0)));
  const gridH = Math.max(35, Math.min(95, Math.round(roomH / 3.0)));

  const sigma = options?.normalizedPolygon
    ? computeAdaptiveSigma(options.normalizedPolygon, idwSamples.length, coverageRadius)
    : Math.max(0.08, coverageRadius * 0.60);
  const reliabilityMode = Boolean(options?.reliabilityMode);
  const roomIsStale = Boolean(options?.roomIsStale);
  const skipCache = Boolean(options?.skipCache);

  const blurPx = sigma < 0.09 ? 10 : 16;
  const pad = blurPx;
  const cachedW = Math.max(1, roomW + pad * 2);
  const cachedH = Math.max(1, roomH + pad * 2);
  const cacheKey = skipCache
    ? ''
    : buildHeatmapCacheKey(
        layer,
        gridW,
        gridH,
        roomW,
        roomH,
        minX,
        minY,
        canvasWidth,
        canvasHeight,
        sigma,
        revealBlindspots,
        reliabilityMode,
        roomIsStale,
        idwSamples
      );

  const cached = skipCache ? undefined : getCachedHeatmapBitmap(cacheKey);
  if (cached) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cached, minX - pad, minY - pad, cachedW, cachedH);
    if (roomIsStale) {
      drawStaleStippleOverlay(ctx, minX, minY, maxX, maxY);
    }
    ctx.restore();
    return;
  }

  const offscreen = getSharedOffscreenCanvas(gridW, gridH);
  const offCtx = offscreen.getContext('2d');
  if (!offCtx) {
    ctx.restore();
    return;
  }

  const imgData = offCtx.createImageData(gridW, gridH);
  const data = imgData.data;

  const stepX = roomW / (gridW - 1);
  const stepY = roomH / (gridH - 1);
  const aspectFactor = canvasHeight / canvasWidth;
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);
  const stops = WEATHER_PALETTES[layer] || WEATHER_PALETTES.temperature;
  const firstStop = stops[0];
  const lastStop = stops[stops.length - 1];
  const sampleCount = idwSamples.length;

  let singleR = 241;
  let singleG = 243;
  let singleB = 244;
  let singleA = 0.9;
  if (sampleCount === 1) {
    const baseColor = getContinuousMetricColor(layer, idwSamples[0].value);
    if (roomIsStale) {
      [singleR, singleG, singleB, singleA] = applyStaleDesaturation(
        baseColor[0],
        baseColor[1],
        baseColor[2],
        baseColor[3]
      );
    } else {
      [singleR, singleG, singleB, singleA] = baseColor;
    }
  }

  let ptr = 0;
  for (let gy = 0; gy < gridH; gy++) {
    const curNy = (minY + gy * stepY) / canvasHeight;
    const singleDy =
      sampleCount === 1 ? (curNy - idwSamples[0].y) * aspectFactor : 0;
    const singleDySq = singleDy * singleDy;

    for (let gx = 0; gx < gridW; gx++) {
      const curNx = (minX + gx * stepX) / canvasWidth;

      let sumWeight = 0;
      let sumVal = 0;

      if (sampleCount === 1) {
        const dx = curNx - idwSamples[0].x;
        sumWeight = Math.exp(-(dx * dx + singleDySq) * invTwoSigmaSq);
      } else {
        for (let i = 0; i < sampleCount; i++) {
          const s = idwSamples[i];
          const dx = curNx - s.x;
          const dy = (curNy - s.y) * aspectFactor;
          const w = Math.exp(-(dx * dx + dy * dy) * invTwoSigmaSq);
          sumWeight += w;
          sumVal += w * s.value;
        }
      }

      const fieldPresence = 1 - Math.exp(-2.2 * sumWeight);

      if (revealBlindspots && fieldPresence < 0.25) {
        const stripe = (gx + gy) % 3 === 0 ? 1.0 : 0.28;
        data[ptr] = 245;
        data[ptr + 1] = 158;
        data[ptr + 2] = 11;
        data[ptr + 3] = Math.round(185 * stripe);
      } else if (fieldPresence > 0.01 && sumWeight > 0.0001) {
        let r: number;
        let g: number;
        let b: number;
        let a: number;

        if (sampleCount === 1) {
          r = singleR;
          g = singleG;
          b = singleB;
          a = singleA;
          if (!roomIsStale && reliabilityMode) {
            a =
              fieldPresence >= 0.55
                ? Math.max(0.84, a)
                : Math.min(0.62, a * 0.68);
          }
        } else {
          const val = sumVal / sumWeight;
          if (!Number.isFinite(val)) {
            r = 241;
            g = 243;
            b = 244;
            a = 0.9;
          } else if (val <= firstStop.val) {
            r = firstStop.r;
            g = firstStop.g;
            b = firstStop.b;
            a = firstStop.a;
          } else if (val >= lastStop.val) {
            r = lastStop.r;
            g = lastStop.g;
            b = lastStop.b;
            a = lastStop.a;
          } else {
            r = 100;
            g = 116;
            b = 139;
            a = 0.4;
            for (let i = 0; i < stops.length - 1; i++) {
              const s1 = stops[i];
              const s2 = stops[i + 1];
              if (val >= s1.val && val <= s2.val) {
                const t = (val - s1.val) / (s2.val - s1.val);
                r = Math.round(s1.r + (s2.r - s1.r) * t);
                g = Math.round(s1.g + (s2.g - s1.g) * t);
                b = Math.round(s1.b + (s2.b - s1.b) * t);
                a = s1.a + (s2.a - s1.a) * t;
                break;
              }
            }
          }
          if (roomIsStale) {
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            r = Math.round(r * 0.45 + luma * 0.55);
            g = Math.round(g * 0.45 + luma * 0.55);
            b = Math.round(b * 0.45 + luma * 0.55);
            a = a * 0.65;
          } else if (reliabilityMode) {
            a =
              fieldPresence >= 0.55
                ? Math.max(0.84, a)
                : Math.min(0.62, a * 0.68);
          }
        }

        data[ptr] = r;
        data[ptr + 1] = g;
        data[ptr + 2] = b;
        data[ptr + 3] = Math.round(a * fieldPresence * 240);
      } else {
        data[ptr] = 0;
        data[ptr + 1] = 0;
        data[ptr + 2] = 0;
        data[ptr + 3] = 0;
      }
      ptr += 4;
    }
  }

  offCtx.putImageData(imgData, 0, 0);

  const cachedCanvas = skipCache ? null : acquireCacheCanvas(cachedW, cachedH);
  const cachedCtx = cachedCanvas ? cachedCanvas.getContext('2d') : null;

  if (cachedCanvas && cachedCtx) {
    cachedCtx.imageSmoothingEnabled = true;
    cachedCtx.imageSmoothingQuality = 'high';
    const hasCachedFilter = typeof cachedCtx.filter === 'string';
    if (hasCachedFilter) {
      cachedCtx.filter = `blur(${blurPx}px)`;
    }
    cachedCtx.drawImage(offscreen, 0, 0, cachedW, cachedH);
    if (hasCachedFilter) {
      cachedCtx.filter = 'none';
    }
    setCachedHeatmapBitmap(cacheKey, cachedCanvas);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cachedCanvas, minX - pad, minY - pad, cachedW, cachedH);
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const hasFilter = typeof ctx.filter === 'string';
    if (hasFilter) {
      ctx.filter = `blur(${blurPx}px)`;
    }
    ctx.drawImage(offscreen, minX - pad, minY - pad, cachedW, cachedH);
    if (hasFilter) {
      ctx.filter = 'none';
    }
  }

  if (roomIsStale) {
    drawStaleStippleOverlay(ctx, minX, minY, maxX, maxY);
  }

  ctx.restore();
}
