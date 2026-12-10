import { AI_ANALYTICS_I18N } from "./pos/ai-analytics";
import { HISTORY_REPORTS_I18N } from "./pos/history-reports";
import { MENU_QR_I18N } from "./pos/menu-qr";
import { OPTION_GROUPS_I18N } from "./pos/option-groups";
import { PAYMENTS_I18N } from "./pos/payments";

export type PosLocale = "zh-TW" | "vi";

const POS_ENTRIES = {
  ...HISTORY_REPORTS_I18N,
  ...AI_ANALYTICS_I18N,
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
