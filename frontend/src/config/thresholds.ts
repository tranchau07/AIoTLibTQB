import { getActiveLocale, type Locale } from '@/i18n';
import type { ComfortGrade } from '@/types/api';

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
  if (score === null || score === undefined || Number.isNaN(score)) {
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

export function getMetricColorHex(
  metric: HeatmapLayerMetric,
  value: number | null | undefined
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return GRADE_STYLES['N/A'].hex;
  }

  switch (metric) {
    case 'comfortScore':
      return GRADE_STYLES[resolveGradeFromScore(value)].hex;
    case 'noiseAvg':
      if (value < 50) return '#2E6B4F';
      if (value < 65) return '#7A5600';
      return '#A33636';
    case 'pm2_5':
      if (value < 25) return '#2E6B4F';
      if (value < 50) return '#7A5600';
      return '#A33636';
    case 'temperature':
      if (value >= 20 && value <= 26) return '#2E6B4F';
      if (value >= 18 && value < 32) return '#7A5600';
      return '#A33636';
    case 'humidity':
      if (value >= 40 && value <= 60) return '#2E6B4F';
      if (value >= 35 && value <= 70) return '#7A5600';
      return '#A33636';
    case 'lux':
      if (value >= 240 && value <= 650) return '#2E6B4F';
      if (value >= 160 && value <= 750) return '#7A5600';
      return '#A33636';
    case 'co2':
      if (value < 800) return '#2E6B4F';
      if (value < 1200) return '#7A5600';
      return '#A33636';
    case 'wifiRssi':
      if (value >= -67) return '#2E6B4F';
      if (value >= -75) return '#7A5600';
      return '#A33636';
  }
}
