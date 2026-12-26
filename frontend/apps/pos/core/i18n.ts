import { POS_DICTIONARIES, type PosLocale } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../stores/pos-session-store';

export type PosDictionaryMap = Record<PosLocale, Record<string, string>>;

export const I18N: PosDictionaryMap = POS_DICTIONARIES;

let currentLangState: PosLocale = 'zh-TW';
try {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('benmi_lang') : null;
  if (saved === 'vi' || saved === 'zh-TW') {
    currentLangState = saved;
  }
} catch {
  // Ignore blocked storage in sandboxed WebViews.
}

function getRuntimeGlobal(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>;
}

function getRuntimeWindow(): Record<string, unknown> {
  return (typeof window !== 'undefined' ? window : globalThis) as unknown as Record<string, unknown>;
}

function callGlobalFn(name: string, ...args: unknown[]): unknown {
  const g = getRuntimeGlobal();
  if (typeof g[name] === 'function') {
    return (g[name] as (...a: unknown[]) => unknown)(...args);
  }
  const w = getRuntimeWindow();
  if (typeof w[name] === 'function') {
    return (w[name] as (...a: unknown[]) => unknown)(...args);
  }
  return undefined;
}

export function getCurrentLang(): PosLocale {
  const w = getRuntimeWindow();
  const g = getRuntimeGlobal();
  const candidate = w.currentLang ?? g.currentLang ?? currentLangState;
  return candidate === 'vi' ? 'vi' : 'zh-TW';
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  const lang = getCurrentLang();
  const dict = I18N[lang] || I18N['zh-TW'];
  let str = (dict && dict[key]) || (I18N['zh-TW'] && I18N['zh-TW'][key]) || key;
  for (const paramKey of Object.keys(params)) {
    str = str.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(params[paramKey]));
  }
  return str;
}

function setElText(id: string, value: string | undefined, useTextContent = false): void {
  if (typeof document === 'undefined' || value == null) return;
  const el = document.getElementById(id);
  if (!el) return;
  if (useTextContent) {
    el.textContent = value;
  } else {
    el.innerText = value;
  }
}

export function applyLanguageToDOM(): void {
  const lang = getCurrentLang();
  const dict = I18N[lang];
  if (!dict || typeof document === 'undefined') return;

  const labelMap: Record<string, string> = { 'zh-TW': '繁體中文', vi: 'Tiếng Việt' };
  setElText('current-lang-label', labelMap[lang] || lang);

  document.querySelectorAll<HTMLElement>('.lang-dropdown-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.lang === lang);
  });

  setElText('i18n-brand-sub', dict.brandSub);

  const tabMappings: Array<[string, string, string, string]> = [
    ['i18n-tab-live', 'tab-live', dict.sidebarLive || dict.tabLive || '即時訂單', dict.tabLive || '即時訂單'],
    ['i18n-tab-history', 'tab-history', dict.sidebarHistory || dict.tabHistory || '歷史訂單', dict.tabHistory || '歷史訂單'],
    ['i18n-tab-reports', 'tab-reports', dict.tabReports || '營業報表', dict.tabReports || '營業報表'],
    ['i18n-tab-menu', 'tab-menu', dict.sidebarMenu || dict.tabMenu || '菜單管理', dict.tabMenu || '菜單管理'],
    ['i18n-tab-printer', 'tab-printer-quick', dict.sidebarPrinter || dict.tabPrinter || '出單印表機', dict.tabPrinter || '出單印表機'],
    ['i18n-tab-settings', 'tab-settings', dict.sidebarSettings || dict.tabSettings || '系統設定', dict.tabSettings || '系統設定']
  ];
  for (const [labelId, fallbackId, primaryText, fallbackText] of tabMappings) {
    const labelEl = document.getElementById(labelId);
    if (labelEl) {
      labelEl.innerText = primaryText;
    } else {
      setElText(fallbackId, fallbackText);
    }
  }

  setElText('tab-sound', dict.tabSound);
  setElText('i18n-tab-staff-order', dict.tabStaffOrder || (lang === 'vi' ? 'Nhận đơn tại bàn' : '桌邊點餐'));
  setElText('i18n-tab-support', dict.sidebarSupport || '技術支援');

  const w = getRuntimeWindow();
  const mobileSub = document.getElementById('sidebar-mobile-sub');
  const currentStoreStatus = w.currentStoreStatus;
  if (mobileSub && typeof currentStoreStatus === 'string') {
    if (currentStoreStatus === 'open') mobileSub.innerText = dict.statusOpen || '營業中';
    else if (currentStoreStatus === 'busy') mobileSub.innerText = dict.statusBusy || '忙碌中';
    else if (currentStoreStatus === 'paused') mobileSub.innerText = dict.statusPaused || '暫停接單';
    else if (currentStoreStatus === 'closed') mobileSub.innerText = dict.statusClosed || '今日打烊';
  }

  const sidebar = document.getElementById('app-sidebar');
  callGlobalFn('updateSidebarToggleIcon', sidebar ? sidebar.classList.contains('expanded') : false);

  const activeTab = w.activeTab;
  if (typeof activeTab === 'string') {
    callGlobalFn('updatePageMainTitle', activeTab);
  }

  // View Live headers
  setElText('i18n-left-title', dict.panelLeftTitle);
  setElText('i18n-left-sub', dict.panelLeftSub);
  setElText('i18n-right-title', dict.panelRightTitle);
  setElText('i18n-right-sub', dict.panelRightSub);
  setElText('list-left-loading', dict.loading);
  setElText('list-right-loading', dict.loading);
  setElText('i18n-live-mobile-pending', dict.panelLeftTitle);
  setElText('i18n-live-mobile-ready', dict.panelRightTitle);
  const mobileLiveTabs = document.getElementById('live-mobile-tabs');
  if (mobileLiveTabs && dict.liveMobileTabsLabel) {
    mobileLiveTabs.setAttribute('aria-label', dict.liveMobileTabsLabel);
  }
  setElText('i18n-filter-all', dict.filterAll || '全部');
  setElText('i18n-filter-takeaway', dict.filterTakeaway || '外帶');
  setElText('i18n-filter-dinein', dict.filterDineIn || '內用');
  if (dict.diningOption) {
    document.querySelector('#dining-filter-bar .dining-filter-group')?.setAttribute('aria-label', dict.diningOption);
  }

  // Store status dropdown
  setElText('i18n-status-menu-header', dict.statusMenuHeader);
  setElText('i18n-status-opt-open', dict.statusOptOpenTitle);
  setElText('i18n-status-desc-open', dict.statusOptOpenDesc);
  setElText('i18n-status-opt-busy', dict.statusOptBusyTitle);
  setElText('i18n-status-desc-busy', dict.statusOptBusyDesc);
  setElText('i18n-status-opt-paused', dict.statusOptPausedTitle);
  setElText('i18n-status-desc-paused', dict.statusOptPausedDesc);
  setElText('i18n-status-opt-closed', dict.statusOptClosedTitle);
  setElText('i18n-status-desc-closed', dict.statusOptClosedDesc);

  // Alert modal
  const alertEl = document.getElementById('new-alert');
  if (alertEl?.style?.display === 'flex') {
    callGlobalFn('updateNewAlert');
  } else {
    setElText('new-alert-sub', dict.alertSub);
  }

  // Activation modal dynamic texts
  callGlobalFn('applyActivationModalTexts');

  // Menu schedule button & workspace
  if (dict.menuScheduleNavBtn) setElText('i18n-btn-menu-schedule-text', dict.menuScheduleNavBtn);
  const viewSched = document.getElementById('view-menu-schedule');
  if (viewSched?.style && (viewSched.style.display === 'flex' || viewSched.style.display === 'block')) {
    callGlobalFn('renderMenuScheduleWorkspace');
  }

  // Staff & Store PIN data-*-i18n labels
  document.querySelectorAll<HTMLElement>('[data-staff-i18n]').forEach((el) => {
    const k = el.dataset.staffI18n;
    if (k) el.textContent = t(k);
  });
  document.querySelectorAll<HTMLElement>('[data-store-pin-i18n]').forEach((el) => {
    const k = el.dataset.storePinI18n;
    if (k) el.textContent = t(k);
  });
  document.querySelectorAll<HTMLInputElement>('[data-store-pin-placeholder]').forEach((el) => {
    const k = el.dataset.storePinPlaceholder;
    if (k) el.placeholder = t(k);
  });
  callGlobalFn('applyStorePinTexts');
  callGlobalFn('renderStorePinChangeState');
  setElText('i18n-payment-settings-title', dict.paymentSettingsTitle);
  setElText('i18n-payment-settings-sub', dict.paymentSettingsSub);
  setElText('i18n-payment-opt-linepay-title', dict.paymentOptLinePayTitle);
  setElText('i18n-payment-opt-linepay-sub', dict.paymentOptLinePaySub);
  setElText('i18n-payment-opt-cash-title', dict.paymentOptCashTitle);
  setElText('i18n-payment-opt-cash-sub', dict.paymentOptCashSub);
  setElText('i18n-payment-settings-hint', dict.paymentSettingsHint);
  callGlobalFn('renderPaymentMethodsSetting');
  const tableLabel = document.getElementById('table-editor-label') as HTMLInputElement | null;
  if (tableLabel) tableLabel.placeholder = t('tableNamePlaceholder');

  setElText('i18n-setting-maps-url-label', dict.settingMapsUrlLabel);
  setElText('i18n-setting-maps-url-hint', dict.settingMapsUrlHint);
  setElText('i18n-btn-test-maps-url', dict.btnTestMapsUrl);
  const mapsUrlInput = document.getElementById('setting-store-maps-url-input') as HTMLInputElement | null;
  if (mapsUrlInput && dict.settingMapsUrlPlaceholder) {
    mapsUrlInput.placeholder = dict.settingMapsUrlPlaceholder;
  }

  const paymentPos = w.PaymentPOS as { translate?: () => void } | undefined;
  if (paymentPos && typeof paymentPos.translate === 'function') {
    paymentPos.translate();
  }

  callGlobalFn('updateSettingsPrinterStatusDisplay');
  const syncSettings = w.syncPOSSettingsView;
  if (typeof syncSettings === 'function') {
    (syncSettings as () => void)();
  }

  const posHistoryController = w.posHistoryController as { syncContext?: () => void } | undefined;
  posHistoryController?.syncContext?.();
}

export function setLanguage(lang: string): void {
  const nextLang: PosLocale = lang === 'vi' ? 'vi' : 'zh-TW';
  currentLangState = nextLang;
  const g = getRuntimeGlobal();
  const w = getRuntimeWindow();
  g.currentLang = nextLang;
  w.currentLang = nextLang;
  try {
    localStorage.setItem('benmi_lang', nextLang);
  } catch {
    // Ignore blocked storage.
  }
  usePosSessionStore.getState().setLocale(nextLang);
  if (typeof w.applyLanguageToDOM === 'function') {
    (w.applyLanguageToDOM as () => void)();
  } else {
    applyLanguageToDOM();
  }
  callGlobalFn('updatePrintActionAvailability');
  callGlobalFn('renderAll');

  const activeTab = w.activeTab;
  if (activeTab === 'menu-schedule') {
    callGlobalFn('renderMenuScheduleWorkspace');
  }
}

export function selectLanguage(lang: string): void {
  setLanguage(lang);
  if (typeof document !== 'undefined') {
    document.getElementById('lang-dropdown')?.classList.remove('open');
  }
}

let dropdownListenerBound = false;

export function installPosI18nGlobals(): void {
  const g = getRuntimeGlobal();
  const w = getRuntimeWindow();

  const bindings: Record<string, unknown> = {
    I18N,
    currentLang: currentLangState,
    t,
    setLanguage,
    selectLanguage,
    applyLanguageToDOM
  };

  Object.assign(g, bindings);
  if (w !== g) {
    Object.assign(w, bindings);
  }

  usePosSessionStore.getState().setLocale(currentLangState);

  if (!dropdownListenerBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    dropdownListenerBound = true;
    document.addEventListener('click', (e) => {
      const dd = document.getElementById('lang-dropdown');
      if (dd && e.target instanceof Node && !dd.contains(e.target)) {
        dd.classList.remove('open');
      }
    });
  }
}
