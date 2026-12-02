'use client';

import { create } from 'zustand';
import type { Locale } from './types';

export const LOCALE_STORAGE_KEY = 'aiot_locale';
export const LOCALE_CHANNEL_NAME = 'aiot_locale_channel';

function isValidLocale(value: unknown): value is Locale {
  return value === 'vi' || value === 'en';
}

function applyHtmlLang(locale: Locale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

interface LocaleState {
  locale: Locale;
  hydrated: boolean;
  setLocale: (next: Locale, broadcast?: boolean) => void;
  hydrateLocale: () => Locale;
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: 'vi',
  hydrated: false,

  setLocale: (next, broadcast = true) => {
    set({ locale: next, hydrated: true });
    applyHtmlLang(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {

      }
      if (broadcast && typeof BroadcastChannel !== 'undefined') {
        try {
          const ch = new BroadcastChannel(LOCALE_CHANNEL_NAME);
          ch.postMessage({ type: 'LOCALE_CHANGE', locale: next });
          ch.close();
        } catch {

        }
      }
    }
  },

  hydrateLocale: () => {
    let resolved: Locale = 'vi';
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
        if (isValidLocale(stored)) {
          resolved = stored;
        }
      } catch {

      }
    }
    set({ locale: resolved, hydrated: true });
    applyHtmlLang(resolved);
    return resolved;
  },
}));
