import { getActiveLocale, type Locale } from '@/i18n';
import type { ComfortGrade, RoomThresholdConfig, RoomType } from '@/types/api';

export interface GradeStyle {
  grade: ComfortGrade | 'N/A';
  labelVi: string;
  labelEn: string;
  hex: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  minScore: number;
}

export const GRADE_STYLES: Record<ComfortGrade | 'N/A', GradeStyle> = {
  Platinum: {
    grade: 'Platinum',
    labelVi: 'Tối ưu',
    labelEn: 'Optimal',
    hex: '#2E6B4F',
    bgClass: 'bg-status-ok-bg',
    textClass: 'text-status-ok',
    borderClass: 'border-status-ok/30',
    minScore: 90,
  },
  Gold: {
    grade: 'Gold',
    labelVi: 'Tốt',
    labelEn: 'Good',
    hex: '#2E6B4F',
    bgClass: 'bg-status-ok-bg',
    textClass: 'text-status-ok',
    borderClass: 'border-status-ok/30',
    minScore: 75,
  },
  Silver: {
    grade: 'Silver',
    labelVi: 'Trung bình',
    labelEn: 'Moderate',
    hex: '#7A5600',
    bgClass: 'bg-status-warn-bg',
    textClass: 'text-status-warn',
    borderClass: 'border-status-warn/30',
    minScore: 60,
  },
  Bronze: {
    grade: 'Bronze',
    labelVi: 'Kém',
    labelEn: 'Poor',
    hex: '#A33636',
    bgClass: 'bg-status-danger-bg',
    textClass: 'text-status-danger',
    borderClass: 'border-status-danger/30',
    minScore: 45,
  },
  Poor: {
    grade: 'Poor',
    labelVi: 'Kém',
    labelEn: 'Poor',
    hex: '#A33636',
    bgClass: 'bg-status-danger-bg',
    textClass: 'text-status-danger',
    borderClass: 'border-status-danger/30',
    minScore: 0,
  },
  'N/A': {
    grade: 'N/A',
    labelVi: 'Không có dữ liệu',
    labelEn: 'No data',
    hex: '#5B6770',
    bgClass: 'bg-status-empty-bg',
    textClass: 'text-status-empty',
    borderClass: 'border-border-base',
    minScore: -1,
  },
};

export function resolveGradeFromScore(
  score: number | null | undefined
): ComfortGrade | 'N/A' {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return 'N/A';
  }
  if (score >= 90) return 'Platinum';
  if (score >= 75) return 'Gold';
  if (score >= 60) return 'Silver';
  if (score >= 45) return 'Bronze';
  return 'Poor';
}

export function getGradeStyle(
  grade?: ComfortGrade | 'N/A' | string | null,
  fallbackScore?: number | null
): GradeStyle {
  if (grade && grade in GRADE_STYLES) {
    return GRADE_STYLES[grade as ComfortGrade | 'N/A'];
  }
  return GRADE_STYLES[resolveGradeFromScore(fallbackScore)];
}

export function getGradeLabel(
  grade?: ComfortGrade | 'N/A' | string | null,
  fallbackScore?: number | null,
  locale: Locale = getActiveLocale()
): string {
  const style = getGradeStyle(grade, fallbackScore);
  return locale === 'en' ? style.labelEn : style.labelVi;
}

export type HeatmapLayerMetric =
  | 'comfortScore'
  | 'noiseAvg'
  | 'pm2_5'
  | 'temperature'
  | 'humidity'
  | 'lux'
  | 'co2'
  | 'wifiRssi';

export interface ResolvedRoomThresholds {
  readonly noiseAvgMax: number;
  readonly noisePeakMax: number;
  readonly noisePeakImmediate: number;
  readonly tempMin: number;
  readonly tempMax: number;
  readonly humidityMin: number;
  readonly humidityMax: number;
  readonly pm25Max: number;
}

export type MetricEvaluationStatus =
  | 'NORMAL'
  | 'WARNING'
  | 'CRITICAL'
  | 'NO_DATA';

export type WifiRssiLevel = 'strong' | 'fair' | 'weak' | 'unknown';

export interface WifiRssiClassification {
  readonly level: WifiRssiLevel;
  readonly tone: 'ok' | 'warn' | 'danger' | 'empty';
  readonly isWeak: boolean;
}

export const DEFAULT_ROOM_THRESHOLDS: Record<RoomType, ResolvedRoomThresholds> = {
  BOOK_STORAGE: {
    noiseAvgMax: 70.0,
    noisePeakMax: 80.0,
    noisePeakImmediate: 85.0,
    tempMin: 18.0,
    tempMax: 24.0,
    humidityMin: 45.0,
    humidityMax: 60.0,
    pm25Max: 35.0,
  },
  CIRCULATION_HALL: {
    noiseAvgMax: 70.0,
    noisePeakMax: 80.0,
    noisePeakImmediate: 85.0,
    tempMin: 20.0,
    tempMax: 32.0,
    humidityMin: 35.0,
    humidityMax: 70.0,
    pm25Max: 50.0,
  },
  STUDY_ROOM: {
    noiseAvgMax: 65.0,
    noisePeakMax: 75.0,
    noisePeakImmediate: 85.0,
    tempMin: 18.0,
    tempMax: 32.0,
    humidityMin: 35.0,
    humidityMax: 70.0,
    pm25Max: 50.0,
  },
};

function pickFiniteOverride(
  override: number | null | undefined,
  fallback: number
): number {
  return typeof override === 'number' && Number.isFinite(override)
    ? override
    : fallback;
}

export function resolveRoomThresholds(
  roomType: RoomType | null | undefined = 'STUDY_ROOM',
  overrides?: RoomThresholdConfig | null
): ResolvedRoomThresholds {
  const effectiveType: RoomType =
    roomType === 'BOOK_STORAGE' ||
    roomType === 'CIRCULATION_HALL' ||
    roomType === 'STUDY_ROOM'
      ? roomType
      : 'STUDY_ROOM';
  const base = DEFAULT_ROOM_THRESHOLDS[effectiveType];
  if (!overrides) {
    return base;
  }
  return {
    noiseAvgMax: pickFiniteOverride(overrides.noiseAvgMax, base.noiseAvgMax),
    noisePeakMax: pickFiniteOverride(overrides.noisePeakMax, base.noisePeakMax),
    noisePeakImmediate: pickFiniteOverride(
      overrides.noisePeakImmediate,
      base.noisePeakImmediate
    ),
    tempMin: pickFiniteOverride(overrides.tempMin, base.tempMin),
    tempMax: pickFiniteOverride(overrides.tempMax, base.tempMax),
    humidityMin: pickFiniteOverride(overrides.humidityMin, base.humidityMin),
    humidityMax: pickFiniteOverride(overrides.humidityMax, base.humidityMax),
    pm25Max: pickFiniteOverride(overrides.pm25Max, base.pm25Max),
  };
}

export function classifyWifiRssi(
  rssi: number | null | undefined
): WifiRssiClassification {
  if (rssi === null || rssi === undefined || !Number.isFinite(rssi)) {
    return { level: 'unknown', tone: 'empty', isWeak: false };
  }
  if (rssi >= -67) {
    return { level: 'strong', tone: 'ok', isWeak: false };
  }
  if (rssi >= -75) {
    return { level: 'fair', tone: 'warn', isWeak: false };
  }
  return { level: 'weak', tone: 'danger', isWeak: true };
}

export function evaluateMetricStatus(
  metric: HeatmapLayerMetric,
  value: number | null | undefined,
  roomType: RoomType | null | undefined = 'STUDY_ROOM',
  overrides?: RoomThresholdConfig | null
): MetricEvaluationStatus {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'NO_DATA';
  }
  const effectiveType: RoomType =
    roomType === 'BOOK_STORAGE' ||
    roomType === 'CIRCULATION_HALL' ||
    roomType === 'STUDY_ROOM'
      ? roomType
      : 'STUDY_ROOM';
  const th = resolveRoomThresholds(effectiveType, overrides);

  switch (metric) {
    case 'comfortScore': {
      if (value < 60) return 'CRITICAL';
      if (value < 75) return 'WARNING';
      return 'NORMAL';
    }
    case 'noiseAvg': {
      const warnMax =
        effectiveType === 'CIRCULATION_HALL' || effectiveType === 'BOOK_STORAGE'
          ? Math.min(60, th.noiseAvgMax)
          : Math.min(50, th.noiseAvgMax);
      if (value >= th.noiseAvgMax) return 'CRITICAL';
      if (value >= warnMax) return 'WARNING';
      return 'NORMAL';
    }
    case 'temperature': {
      const tMaxWarn =
        effectiveType === 'BOOK_STORAGE'
          ? Math.min(22.0, th.tempMax)
          : Math.min(26.0, th.tempMax);
      const tMinCrit = Math.min(17.0, th.tempMin);
      if (value >= th.tempMax || value < tMinCrit) return 'CRITICAL';
      if (value >= tMaxWarn || value < th.tempMin) return 'WARNING';
      return 'NORMAL';
    }
    case 'humidity': {
      if (effectiveType === 'BOOK_STORAGE') {
        const hWarnHigh = Math.max(th.humidityMin, th.humidityMax - 2.5);
        if (value > th.humidityMax || value < Math.min(32.0, th.humidityMin)) {
          return 'CRITICAL';
        }
        if (value >= hWarnHigh || value < th.humidityMin) {
          return 'WARNING';
        }
        return 'NORMAL';
      }
      if (value > th.humidityMax || value < Math.min(30.0, th.humidityMin)) {
        return 'CRITICAL';
      }
      if (value > Math.min(65.0, th.humidityMax) || value < th.humidityMin) {
        return 'WARNING';
      }
      return 'NORMAL';
    }
    case 'lux': {
      if (value < 120 || value >= 850) return 'CRITICAL';
      if (value < 220 || value > 650) return 'WARNING';
      return 'NORMAL';
    }
    case 'co2': {
      if (value >= 1200) return 'CRITICAL';
      if (value >= 800) return 'WARNING';
      return 'NORMAL';
    }
    case 'pm2_5': {
      const pmWarn = Math.min(25.0, th.pm25Max);
      if (value >= th.pm25Max) return 'CRITICAL';
      if (value >= pmWarn) return 'WARNING';
      return 'NORMAL';
    }
    case 'wifiRssi': {
      const wifi = classifyWifiRssi(value);
      if (wifi.level === 'weak') return 'CRITICAL';
      if (wifi.level === 'fair') return 'WARNING';
      return 'NORMAL';
    }
  }
}

export function isMetricExceedingAlertThreshold(
  metric: 'temperature' | 'humidity' | 'noiseAvg' | 'pm2_5',
  value: number | null | undefined,
  roomType: RoomType | null | undefined = 'STUDY_ROOM',
  overrides?: RoomThresholdConfig | null
): boolean {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return false;
  }
  const th = resolveRoomThresholds(roomType, overrides);
  switch (metric) {
    case 'temperature':
      return value >= th.tempMax || value < th.tempMin;
    case 'noiseAvg':
      return value >= th.noiseAvgMax;
    case 'pm2_5':
      return value >= th.pm25Max;
    case 'humidity': {
      const hasCustomHumidity =
        (typeof overrides?.humidityMin === 'number' &&
          Number.isFinite(overrides.humidityMin)) ||
        (typeof overrides?.humidityMax === 'number' &&
          Number.isFinite(overrides.humidityMax));
      if (roomType !== 'BOOK_STORAGE' && !hasCustomHumidity) {
        return false;
      }
      return value < th.humidityMin || value > th.humidityMax;
    }
  }
}

export function getMetricColorHex(
  metric: HeatmapLayerMetric,
  value: number | null | undefined,
  roomType: RoomType | null | undefined = 'STUDY_ROOM',
  overrides?: RoomThresholdConfig | null
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return GRADE_STYLES['N/A'].hex;
  }

  if (metric === 'comfortScore') {
    return GRADE_STYLES[resolveGradeFromScore(value)].hex;
  }

  const status = evaluateMetricStatus(metric, value, roomType, overrides);
  if (status === 'CRITICAL') return '#A33636';
  if (status === 'WARNING') return '#7A5600';
  if (status === 'NORMAL') return '#2E6B4F';
  return GRADE_STYLES['N/A'].hex;
}
