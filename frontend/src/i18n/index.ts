export type { Locale, Messages, QuickTagItem } from './types';
export type { FloorplanUiMessages } from './floorplanMessages';
export {
  LOCALE_CHANNEL_NAME,
  LOCALE_STORAGE_KEY,
  useLocaleStore,
} from './store';
export { MESSAGES_VI } from './vi';
export { MESSAGES_EN } from './en';
export { FLOORPLAN_UI_MESSAGES } from './floorplanMessages';
export {
  getActiveLocale,
  getFloorplanMessages,
  getMessages,
  MESSAGES,
  useFloorplanI18n,
  useI18n,
} from './useI18n';
