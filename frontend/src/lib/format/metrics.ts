import { getActiveLocale, type Locale } from '@/i18n';
import type { BucketInterval } from '@/types/api';

export const MISSING_METRIC_PLACEHOLDER = '--';

export function formatDecimalForLocale(
  formattedDotString: string,
  locale: Locale = getActiveLocale()
): string {
  return locale === 'vi'
    ? formattedDotString.replace(/\./g, ',')
    : formattedDotString;
}

export function formatNumber(
  value: number | null | undefined,
  decimals: number,
  unit?: string,
  locale: Locale = getActiveLocale()
): string {
  if (
    value === null ||
    value === undefined ||
    Number.isNaN(value) ||
    !Number.isFinite(value)
  ) {
    return MISSING_METRIC_PLACEHOLDER;
  }
  const raw = value.toFixed(decimals);
  const localized = formatDecimalForLocale(raw, locale);
  return unit ? `${localized} ${unit}` : localized;
}

export function formatCompactThreshold(
  threshold: number | null | undefined,
  decimals: number,
  locale: Locale = getActiveLocale()
): string {
  if (
    threshold === null ||
    threshold === undefined ||
    Number.isNaN(threshold) ||
    !Number.isFinite(threshold)
  ) {
    return MISSING_METRIC_PLACEHOLDER;
  }
  const effectiveDecimals = Number.isInteger(threshold) ? 0 : decimals;
  return formatNumber(threshold, effectiveDecimals, undefined, locale);
}

export function formatThresholdComparison(
  currentValue: number | null | undefined,
  threshold: number | null | undefined,
  decimals: number,
  unit?: string,
  locale: Locale = getActiveLocale()
): string {
  const curStr = formatNumber(currentValue, decimals, undefined, locale);
  const thrStr = formatCompactThreshold(threshold, decimals, locale);
  const base = `${curStr} / ${thrStr}`;
  return unit ? `${base} ${unit}` : base;
}

export const formatMetrics = {
  temperature: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 1, '°C', locale),
  humidity: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 0, '%RH', locale),
  lux: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 0, 'lux', locale),
  co2: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 0, 'ppm', locale),
  noise: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 1, 'dBA', locale),
  pm: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 1, 'µg/m³', locale),
  comfortScore: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 0, undefined, locale),
  rssi: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 0, 'dBm', locale),
  area: (v?: number | null, locale?: Locale) =>
    formatNumber(v, 1, 'm²', locale),
} as const;

const INTERVAL_SECONDS: Record<BucketInterval, number> = {
  '15m': 900,
  '1h': 3600,
  '1d': 86400,
};

export function computeBucketCount(
  startIso: string | Date,
  endIso: string | Date,
  interval: BucketInterval
): number {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
    return 0;
  }
  const durationSeconds = Math.floor((endMs - startMs) / 1000);
  const intervalSeconds = INTERVAL_SECONDS[interval];
  return Math.floor((durationSeconds + intervalSeconds - 1) / intervalSeconds);
}

export function validateBucketRange(
  startIso: string | Date,
  endIso: string | Date,
  interval: BucketInterval,
  maxBuckets = 1000
): { valid: boolean; errorCode?: 7001 | 7002; bucketCount: number } {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
    return { valid: false, errorCode: 7001, bucketCount: 0 };
  }
  const bucketCount = computeBucketCount(startIso, endIso, interval);
  if (bucketCount > maxBuckets) {
    return { valid: false, errorCode: 7002, bucketCount };
  }
  return { valid: true, bucketCount };
}

export function recommendIntervalForRange(
  startIso: string | Date,
  endIso: string | Date
): BucketInterval {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  const hours = (endMs - startMs) / (1000 * 3600);
  if (hours <= 24) return '15m';
  if (hours <= 24 * 7) return '1h';
  return '1d';
}

export function escapeCsvCell(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  let str = String(value);
  const startsWithFormulaTrigger =
    /^\s*[=+\-@|\t\r]/.test(str) && !/^\s*-\d+(\.\d+)?$/.test(str);
  if (startsWithFormulaTrigger) {
    str = `'${str}`;
  }
  if (
    str.includes(',') ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r')
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function localizeValueWithUnit(raw: string, locale: Locale): string {
  if (locale === 'en') return raw;
  return raw.replace(/(\d+)\.(\d+)/g, '$1,$2');
}

export function formatBottleneckReason(
  reason: string | null | undefined,
  locale: Locale = getActiveLocale()
): string {
  if (!reason) return '';
  const rawTrimmed = reason.trim();
  const multiNodeMatch = rawTrimmed.match(/(\s*\[Ghi nhận tại (\d+) trạm trong phòng\])$/);
  const multiNodeCount = multiNodeMatch ? Number(multiNodeMatch[2]) : null;
  const trimmed = multiNodeMatch
    ? rawTrimmed.slice(0, rawTrimmed.length - multiNodeMatch[0].length).trim()
    : rawTrimmed;

  const withSuffix = (text: string) => {
    if (!multiNodeCount) return text;
    return locale === 'en'
      ? `${text} (${multiNodeCount} sensors)`
      : `${text} (${multiNodeCount} cảm biến)`;
  };

  const noiseAvgMatch = trimmed.match(
    /^Average noise level \(([^)]+)\) exceeded threshold \(([^)]+)\)$/i
  );
  if (noiseAvgMatch) {
    const val = localizeValueWithUnit(noiseAvgMatch[1], locale);
    const thr = localizeValueWithUnit(noiseAvgMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `Average noise (${val}) exceeded threshold (${thr})`
        : `Độ ồn trung bình (${val}) vượt ngưỡng (${thr})`
    );
  }

  const noisePeakMatch = trimmed.match(
    /^Peak noise spike \(([^)]+)\) exceeded threshold \(([^)]+)\)$/i
  );
  if (noisePeakMatch) {
    const val = localizeValueWithUnit(noisePeakMatch[1], locale);
    const thr = localizeValueWithUnit(noisePeakMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `Peak noise (${val}) exceeded threshold (${thr})`
        : `Độ ồn đỉnh (${val}) vượt ngưỡng (${thr})`
    );
  }

  const pmFineMatch = trimmed.match(
    /^PM2\.5 fine dust \(([^)]+)\) exceeded threshold \(([^)]+)\)$/i
  );
  if (pmFineMatch) {
    const val = localizeValueWithUnit(pmFineMatch[1], locale);
    const thr = localizeValueWithUnit(pmFineMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `PM2.5 (${val}) exceeded threshold (${thr})`
        : `Bụi mịn PM2,5 (${val}) vượt ngưỡng (${thr})`
    );
  }

  const pmParticulateMatch = trimmed.match(
    /^PM2\.5 particulate level \(([^)]+)\) exceeded threshold \(([^)]+)\)$/i
  );
  if (pmParticulateMatch) {
    const val = localizeValueWithUnit(pmParticulateMatch[1], locale);
    const thr = localizeValueWithUnit(pmParticulateMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `PM2.5 (${val}) exceeded threshold (${thr})`
        : `Bụi mịn PM2,5 (${val}) vượt ngưỡng (${thr})`
    );
  }

  const tempRangeMatch = trimmed.match(
    /^Temperature \(([^)]+)\) out of optimal range \(([^)]+)\)$/i
  );
  if (tempRangeMatch) {
    const val = localizeValueWithUnit(tempRangeMatch[1], locale);
    const thr = localizeValueWithUnit(tempRangeMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `Temperature (${val}) out of range (${thr})`
        : `Nhiệt độ (${val}) ngoài ngưỡng (${thr})`
    );
  }

  const tempExceedMatch = trimmed.match(
    /^Temperature \(([^)]+)\) exceeded threshold \(([^)]+)\)$/i
  );
  if (tempExceedMatch) {
    const val = localizeValueWithUnit(tempExceedMatch[1], locale);
    const thr = localizeValueWithUnit(tempExceedMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `Temperature (${val}) exceeded threshold (${thr})`
        : `Nhiệt độ (${val}) vượt ngưỡng (${thr})`
    );
  }

  const humidityHighMatch = trimmed.match(
    /^(?:Book storage )?humidity \(([^)]+)\) exceeded max threshold \(([^)]+)\)$/i
  );
  if (humidityHighMatch) {
    const val = localizeValueWithUnit(humidityHighMatch[1], locale);
    const thr = localizeValueWithUnit(humidityHighMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `Storage humidity (${val}) exceeded max threshold (${thr})`
        : `Độ ẩm kho sách (${val}) vượt ngưỡng (${thr})`
    );
  }

  const humidityLowMatch = trimmed.match(
    /^(?:Book storage )?humidity \(([^)]+)\) dropped below min threshold \(([^)]+)\)$/i
  );
  if (humidityLowMatch) {
    const val = localizeValueWithUnit(humidityLowMatch[1], locale);
    const thr = localizeValueWithUnit(humidityLowMatch[2], locale);
    return withSuffix(
      locale === 'en'
        ? `Storage humidity (${val}) dropped below min threshold (${thr})`
        : `Độ ẩm kho sách (${val}) dưới ngưỡng (${thr})`
    );
  }

  const offlineMatch = trimmed.match(
    /^Device is offline:\s*hardwareId=(.+)$/i
  );
  if (offlineMatch) {
    const hw = offlineMatch[1].trim();
    return withSuffix(
      locale === 'en'
        ? `Device offline (${hw})`
        : `Thiết bị mất kết nối (${hw})`
    );
  }

  if (/^Sub-optimal comfort index$/i.test(trimmed)) {
    return withSuffix(
      locale === 'en'
        ? 'Comfort score below optimal threshold'
        : 'Chỉ số tiện nghi dưới mức đạt chuẩn'
    );
  }

  return localizeValueWithUnit(rawTrimmed, locale);
}

export function formatBottleneckReasonVi(
  reason: string | null | undefined
): string {
  return formatBottleneckReason(reason);
}
