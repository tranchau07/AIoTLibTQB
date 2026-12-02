'use client';

import { useLocaleStore } from './store';
import { MESSAGES_EN } from './en';
import { MESSAGES_VI } from './vi';
import {
  FLOORPLAN_UI_MESSAGES,
  type FloorplanUiMessages,
} from './floorplanMessages';
import type { Locale, Messages } from './types';

export const MESSAGES: Record<Locale, Messages> = {
  vi: MESSAGES_VI,
  en: MESSAGES_EN,
};

export function getActiveLocale(): Locale {
  return useLocaleStore.getState().locale;
}

export function getMessages(locale: Locale = getActiveLocale()): Messages {
  return MESSAGES[locale] ?? MESSAGES_VI;
}

export function getFloorplanMessages(
  locale: Locale = getActiveLocale()
): FloorplanUiMessages {
  return FLOORPLAN_UI_MESSAGES[locale] ?? FLOORPLAN_UI_MESSAGES.vi;
}

export function useI18n() {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return {
    locale,
    setLocale,
    t: MESSAGES[locale] ?? MESSAGES_VI,
  };
}

export function useFloorplanI18n() {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return {
    locale,
    setLocale,
    fp: FLOORPLAN_UI_MESSAGES[locale] ?? FLOORPLAN_UI_MESSAGES.vi,
  };
}
