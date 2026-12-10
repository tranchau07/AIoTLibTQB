import { TIMING_CONFIG } from '@/config/floorplan-hmi.config';
import { getActiveLocale, getMessages, type Locale } from '@/i18n';

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

const FORMATTER_EN_US = new Intl.DateTimeFormat('en-US', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const FORMATTER_EN_GB = new Intl.DateTimeFormat('en-GB', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const FORMATTER_EN_US_SEC = new Intl.DateTimeFormat('en-US', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const FORMATTER_EN_GB_SEC = new Intl.DateTimeFormat('en-GB', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function extractParts(date: Date, locale: 'en-US' | 'en-GB'): Record<string, string> {
  const formatter = locale === 'en-US' ? FORMATTER_EN_US : FORMATTER_EN_GB;
  const parts = formatter.formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return map;
}

export function formatDateTime(
  isoString: string | null | undefined,
  locale: Locale = getActiveLocale()
): string {
  if (!isoString) return '--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--';

  if (locale === 'en') {
    const p = extractParts(date, 'en-US');
    const hour = p.hour === '24' ? '00' : p.hour;
    return `${p.month} ${p.day}, ${p.year} ${hour}:${p.minute}`;
  }

  const p = extractParts(date, 'en-GB');
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${p.day}/${p.month}/${p.year} ${hour}:${p.minute}`;
}

export function formatDateTimeWithSeconds(
  isoString: string | null | undefined,
  locale: Locale = getActiveLocale()
): string {
  if (!isoString) return '--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--';

  const formatter = locale === 'en' ? FORMATTER_EN_US_SEC : FORMATTER_EN_GB_SEC;
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  if (locale === 'en') {
    return `${map.month} ${map.day}, ${map.year} ${hour}:${map.minute}:${map.second}`;
  }
  return `${map.day}/${map.month}/${map.year} ${hour}:${map.minute}:${map.second}`;
}

export function formatVietnamDateTime(
  isoString: string | null | undefined,
  locale: Locale = getActiveLocale()
): string {
  return formatDateTime(isoString, locale);
}

export function formatChartAxisTick(
  isoString: string | null | undefined,
  options: { showDate: boolean; showTime: boolean; locale?: Locale }
): string {
  if (!isoString) return '--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--';
  const locale = options.locale ?? getActiveLocale();
  const p = extractParts(date, locale === 'en' ? 'en-US' : 'en-GB');
  const hour = p.hour === '24' ? '00' : p.hour;
  const datePart = locale === 'en' ? `${p.month} ${p.day}` : `${p.day}/${p.month}`;
  const timePart = `${hour}:${p.minute}`;
  if (options.showDate && options.showTime) return `${datePart} ${timePart}`;
  if (options.showDate) return datePart;
  return timePart;
}

export function formatRelativeTime(
  isoString: string | null | undefined,
  nowMs: number = Date.now(),
  locale: Locale = getActiveLocale()
): string {
  const msg = getMessages(locale).common;
  if (!isoString) return msg.neverConnected;
  const targetMs = new Date(isoString).getTime();
  if (!Number.isFinite(targetMs)) return msg.neverConnected;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();

  const diffSeconds = Math.max(0, Math.floor((safeNowMs - targetMs) / 1000));
  if (diffSeconds < 15) return msg.justNow;
  if (diffSeconds < 60) return msg.secondsAgo(diffSeconds);

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return msg.minutesAgo(diffMinutes);

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return msg.hoursAgo(diffHours);

  const diffDays = Math.floor(diffHours / 24);
  return msg.daysAgo(diffDays);
}

export function formatRelativeTimeVi(
  isoString: string | null | undefined,
  nowMs: number = Date.now()
): string {
  return formatRelativeTime(isoString, nowMs);
}

export const STALE_TELEMETRY_MS = TIMING_CONFIG.staleTelemetryMs;

export function isTelemetryStale(
  isoString: string | null | undefined,
  nowMs: number = Date.now(),
  isSynthetic?: boolean,
  staleTelemetryMs: number = TIMING_CONFIG.staleTelemetryMs
): boolean {
  if (isSynthetic) return false;
  if (!isoString) return false;
  const targetMs = new Date(isoString).getTime();
  if (!Number.isFinite(targetMs)) return false;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const safeThreshold =
    Number.isFinite(staleTelemetryMs) && staleTelemetryMs >= 0
      ? staleTelemetryMs
      : TIMING_CONFIG.staleTelemetryMs;
  return safeNowMs - targetMs > safeThreshold;
}
