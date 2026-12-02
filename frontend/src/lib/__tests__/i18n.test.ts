import { afterEach, describe, expect, it } from 'vitest';
import {
  FLOORPLAN_UI_MESSAGES,
  LOCALE_STORAGE_KEY,
  MESSAGES_EN,
  MESSAGES_VI,
  useLocaleStore,
} from '@/i18n';
import { formatDateTime } from '@/lib/format/datetime';
import {
  formatMetrics,
  formatNumber,
  formatThresholdComparison,
} from '@/lib/format/metrics';
import { parseRoomDisplay, resolveDynamicFloors } from '@/lib/format/roomDisplay';

describe('Bilingual i18n, formatting & roomDisplay helpers', () => {
  afterEach(() => {
    useLocaleStore.getState().setLocale('vi', false);
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
    }
  });

  it('keeps identical nested key structures and zero empty strings across VI and EN dictionaries', () => {
    function collectLeaves(obj: unknown, prefix = ''): Map<string, string> {
      const map = new Map<string, string>();
      if (obj === null || obj === undefined) return map;
      if (typeof obj === 'string') {
        map.set(prefix, obj);
        return map;
      }
      if (typeof obj === 'function') {
        map.set(prefix, '[Function]');
        return map;
      }
      if (Array.isArray(obj)) {
        obj.forEach((item, idx) => {
          for (const [k, v] of collectLeaves(item, `${prefix}[${idx}]`)) {
            map.set(k, v);
          }
        });
        return map;
      }
      if (typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
          const nextPrefix = prefix ? `${prefix}.${k}` : k;
          for (const [lk, lv] of collectLeaves(v, nextPrefix)) {
            map.set(lk, lv);
          }
        }
      }
      return map;
    }

    const pairs = [
      [collectLeaves(MESSAGES_VI), collectLeaves(MESSAGES_EN)],
      [
        collectLeaves(FLOORPLAN_UI_MESSAGES.vi),
        collectLeaves(FLOORPLAN_UI_MESSAGES.en),
      ],
    ] as const;

    for (const [viLeaves, enLeaves] of pairs) {
      expect(Array.from(viLeaves.keys()).sort()).toEqual(
        Array.from(enLeaves.keys()).sort()
      );
      for (const [key, value] of viLeaves) {
        expect(value.trim().length, `Empty VI i18n key: ${key}`).toBeGreaterThan(0);
      }
      for (const [key, value] of enLeaves) {
        expect(value.trim().length, `Empty EN i18n key: ${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('persists locale changes to localStorage and html[lang]', () => {
    useLocaleStore.getState().setLocale('en', false);
    expect(useLocaleStore.getState().locale).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    useLocaleStore.getState().setLocale('vi', false);
    expect(useLocaleStore.getState().locale).toBe('vi');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('vi');
    expect(document.documentElement.lang).toBe('vi');
  });

  it('formats numbers with comma in VI and dot in EN, and threshold comparisons as 84,6 / 80 dBA', () => {
    expect(formatMetrics.temperature(23.6, 'vi')).toBe('23,6 °C');
    expect(formatMetrics.temperature(23.6, 'en')).toBe('23.6 °C');
    expect(formatThresholdComparison(84.6, 80.0, 1, 'dBA', 'vi')).toBe(
      '84,6 / 80 dBA'
    );
    expect(formatThresholdComparison(84.6, 80.0, 1, 'dBA', 'en')).toBe(
      '84.6 / 80 dBA'
    );
    expect(formatNumber(null, 1, '°C', 'vi')).toBe('--');
  });

  it('formats date-time strictly as DD/MM/YYYY HH:mm in VI and readable timestamp in EN', () => {

    const iso = '2026-12-01T10:14:00Z';
    expect(formatDateTime(iso, 'vi')).toBe('01/12/2026 17:14');
    expect(formatDateTime(iso, 'en')).toBe('Dec 01, 2026 17:14');
    expect(formatDateTime(null, 'vi')).toBe('--');
  });

  it('splits short room name, code, and areaM2 cleanly and resolves dynamic floors', () => {
    const parsed = parseRoomDisplay({
      code: 'P506',
      name: 'Phòng Thảo Luận Nhóm 506 (37.7 m²)',
      floor: 5,
    });
    expect(parsed.shortName).toBe('Phòng Thảo Luận Nhóm 506');
    expect(parsed.code).toBe('P506');
    expect(parsed.areaM2).toBe(37.7);

    const dynamicFloors = resolveDynamicFloors([
      { floor: 3 },
      { floor: 0 },
      { floor: 5 },
      { floor: 3 },
      { floor: 1 },
    ]);
    expect(dynamicFloors).toEqual([0, 1, 3, 5]);
  });
});
