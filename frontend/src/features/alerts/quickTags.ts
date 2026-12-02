import { getActiveLocale, getMessages, type Locale } from '@/i18n';
import type { AlertResponse } from '@/types/api';

export interface QuickResolutionTagOption {
  readonly code: string;
  readonly labelVi: string;
  readonly defaultNoteVi: string;
}

function toOption(item: {
  code: string;
  label: string;
  defaultNote: string;
}): QuickResolutionTagOption {
  return {
    code: item.code,
    labelVi: item.label,
    defaultNoteVi: item.defaultNote,
  };
}

export const NOISE_QUICK_TAGS: readonly QuickResolutionTagOption[] =
  getMessages('vi').quickTags.noise.map(toOption);

export const AIR_QUICK_TAGS: readonly QuickResolutionTagOption[] =
  getMessages('vi').quickTags.air.map(toOption);

export const DEVICE_QUICK_TAGS: readonly QuickResolutionTagOption[] =
  getMessages('vi').quickTags.device.map(toOption);

export function resolveQuickTagsForAlert(
  alert: Pick<AlertResponse, 'type' | 'metricType'>,
  locale: Locale = getActiveLocale()
): readonly QuickResolutionTagOption[] {
  const qt = getMessages(locale).quickTags;
  if (alert.type === 'NOISE_EXCEEDED') {
    return qt.noise.map(toOption);
  }
  if (
    alert.type === 'DEVICE_OFFLINE' ||
    alert.type === 'SENSOR_MALFUNCTION' ||
    alert.metricType === 'DEVICE_OFFLINE' ||
    alert.metricType === 'SENSOR_MALFUNCTION'
  ) {
    return qt.device.map(toOption);
  }
  return qt.air.map(toOption);
}

export function resolveResolutionTagLabel(
  tagCode: string | null | undefined,
  locale: Locale = getActiveLocale()
): string | null {
  if (!tagCode) return null;
  const qt = getMessages(locale).quickTags;
  if (tagCode === 'AUTO_STABILIZED') {
    return qt.autoStabilized;
  }
  const all = [...qt.noise, ...qt.air, ...qt.device];
  return all.find((t) => t.code === tagCode)?.label ?? tagCode;
}

export function resolveResolutionTagLabelVi(
  tagCode: string | null | undefined
): string | null {
  return resolveResolutionTagLabel(tagCode);
}
