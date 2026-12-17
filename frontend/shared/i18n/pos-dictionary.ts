import comboBundleI18n from "../../../i18n/pos/locales/combo-bundle.json";
import coreI18n from "../../../i18n/pos/locales/core.json";
import liveOrdersI18n from "../../../i18n/pos/locales/live-orders.json";
import menuEditorI18n from "../../../i18n/pos/locales/menu-editor.json";
import paymentsLegacyI18n from "../../../i18n/pos/locales/payments.json";
import printerI18n from "../../../i18n/pos/locales/printer.json";
import settingsI18n from "../../../i18n/pos/locales/settings.json";
import staffTablesI18n from "../../../i18n/pos/locales/staff-tables.json";
import stockI18n from "../../../i18n/pos/locales/stock.json";
import { AI_ANALYTICS_I18N } from "./pos/ai-analytics";
import { CANCELLATIONS_I18N } from "./pos/cancellations";
import { HISTORY_REPORTS_I18N } from "./pos/history-reports";
import { MENU_QR_I18N } from "./pos/menu-qr";
import { OPTION_GROUPS_I18N } from "./pos/option-groups";
import { PAYMENTS_I18N } from "./pos/payments";

export type PosLocale = "zh-TW" | "vi";

const POS_ENTRIES = {
  ...comboBundleI18n,
  ...coreI18n,
  ...liveOrdersI18n,
  ...menuEditorI18n,
  ...paymentsLegacyI18n,
  ...printerI18n,
  ...settingsI18n,
  ...staffTablesI18n,
  ...stockI18n,
  ...HISTORY_REPORTS_I18N,
  ...AI_ANALYTICS_I18N,
  ...CANCELLATIONS_I18N,
  ...OPTION_GROUPS_I18N,
  ...MENU_QR_I18N,
  ...PAYMENTS_I18N
} as const satisfies Record<string, Record<PosLocale, string>>;

export type PosTranslationKey = keyof typeof POS_ENTRIES;

/** Resolves localized string with compile-time parity between zh-TW and vi. */
export function translatePos(
  locale: PosLocale,
  key: PosTranslationKey,
  params?: Record<string, string | number>
): string {
  let message: string = POS_ENTRIES[key][locale];
  if (params) {
    for (const [paramKey, paramValue] of Object.entries(params)) {
      message = message.split(`{${paramKey}}`).join(String(paramValue));
    }
  }
  return message;
}

export function getAllPosTranslationKeys(): PosTranslationKey[] {
  return Object.keys(POS_ENTRIES) as PosTranslationKey[];
}

export function hasMatchingDictionaryKeys(): boolean {
  return getAllPosTranslationKeys().every(
    (key) => typeof POS_ENTRIES[key]["zh-TW"] === "string" && typeof POS_ENTRIES[key].vi === "string"
  );
}

/** Flat per-locale dictionaries derived from the single-source POS_ENTRIES table. */
export const POS_DICTIONARIES: Record<PosLocale, Record<string, string>> = (() => {
  const zhTW: Record<string, string> = {};
  const vi: Record<string, string> = {};
  for (const [key, entry] of Object.entries(POS_ENTRIES)) {
    zhTW[key] = entry["zh-TW"];
    vi[key] = entry.vi;
  }
  return { "zh-TW": zhTW, vi };
})();
