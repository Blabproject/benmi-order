import { translatePos, type PosTranslationKey } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../stores/pos-session-store';

/** Reactive POS translator bound to the current session locale. */
export function usePosT(): (key: PosTranslationKey, params?: Record<string, string | number>) => string {
  const locale = usePosSessionStore(state => state.locale);
  return (key, params) => translatePos(locale, key, params);
}
