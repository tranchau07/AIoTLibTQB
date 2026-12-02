import { TIMING_CONFIG } from '@/config/floorplan-hmi.config';
import { getActiveLocale, getMessages, type Locale } from '@/i18n';

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

function extractParts(date: Date, locale: 'en-US' | 'en-GB'): Record<string, string> {
  const parts = new Intl.DateTimeFormat(locale, {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: locale === 'en-US' ? 'short' : '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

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

export function formatVietnamDateTime(
  isoString: string | null | undefined,
  locale: Locale = getActiveLocale()
): string {
  return formatDateTime(isoString, locale);
}

export function formatRelativeTime(
  isoString: string | null | undefined,
  nowMs: number = Date.now(),
  locale: Locale = getActiveLocale()
): string {
  const msg = getMessages(locale).common;
  if (!isoString) return msg.neverConnected;
  const targetMs = new Date(isoString).getTime();
  if (Number.isNaN(targetMs)) return msg.neverConnected;

  const diffSeconds = Math.max(0, Math.floor((nowMs - targetMs) / 1000));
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
  if (Number.isNaN(targetMs)) return false;
  return nowMs - targetMs > staleTelemetryMs;
}
