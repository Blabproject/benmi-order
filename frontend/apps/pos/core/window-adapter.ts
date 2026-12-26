import { installPosI18nGlobals } from './i18n';
import { installPosAudioGlobals } from './audio';
import { installPosOrientationGlobals } from './orientation';
import {
  POS_AUTH_STORAGE_PREFIX,
  POS_AUTH_MODE_STORAGE_PREFIX,
  applyTenantBranding,
  bootstrapPosApp,
  buildPosAuthHeaders,
  canOpenMenuScheduleWorkspace,
  clearPosAuthMode,
  clearPosSessionToken,
  ensureTenantCustomizations,
  evictOtherTenantCaches,
  getCachedTenantFeatures,
  getPosAuthMode,
  getPosSessionToken,
  getTenantAiTargetLocales,
  getTenantIdFromUrl,
  getTenantSupportedLocales,
  handlePosUnauthorizedResponse,
  initTenantBranding,
  isNativeAppPlatform,
  isPosAuthLocked,
  isPosWebLoginEnabled,
  isTenantMultilingualEnabled,
  lockPosForLogin,
  lookupItemPrice,
  mergePosRequestHeaders,
  normalizeTenantSupportedLocales,
  posApiFetch,
  posHistoryHost,
  resolveEnvFlags,
  safePosStorageSet,
  setPosAuthLockedState,
  setPosAuthMode,
  setPosSessionToken,
  setTenantLocaleConfig,
  shouldHideWebPrinter,
  syncPlatformClasses,
  unlockPosAfterLogin,
  updatePosCatalogPriceMap,
  updatePosOptionIdMap,
  verifyStoredPosSession
} from './env-and-auth';
import {
  POS_SVG,
  countItemsFromContent,
  escapeHtml,
  formatDineInElapsedTime,
  formatDineInTimeDisplay,
  formatEta,
  formatOrderSubmissionTime,
  formatOrderTotal,
  formatPickupTimeDisplay,
  formatSubmissionElapsedTime,
  getOrderEffectiveDineInTimeMs,
  isDineInSupported,
  isOrderElapsedMode,
  parsePickupTimeMs,
  parsePortionCustomizations,
  shortItems,
  sortByPickupTimeAsc
} from './order-formatters';
import {
  VALID_POS_TABS,
  closeModal,
  copyToClipboard,
  fetchOrders,
  flushPendingStaffAppendOrder,
  getInitialTab,
  initMobileBrandInfo,
  initSidebarState,
  initSmartHeaderScroll,
  initStaffOrderFrame,
  notifyStaffOrderTablesChanged,
  openStaffAddRoundForOrder,
  renderAll,
  showToast,
  startPosCoreListenersAndTimers,
  switchTab,
  syncStoreStatusPlacement,
  toggleSidebar,
  updatePageMainTitle,
  updateSidebarActive,
  updateSidebarToggleIcon
} from './navigation-and-polling';
import { getGlobalObj, getWindowObj, writeSymbol } from './runtime-helpers';
import { usePosSessionStore } from '../stores/pos-session-store';

let coreInstalled = false;

export function installPosCoreGlobals(): void {
  installPosI18nGlobals();
  installPosAudioGlobals();
  installPosOrientationGlobals();

  const { workerBase, isProd } = resolveEnvFlags();
  const win = getWindowObj();
  const initialAuthLocked =
    typeof document !== 'undefined' &&
    document.documentElement?.classList &&
    typeof document.documentElement.classList.contains === 'function'
      ? document.documentElement.classList.contains('pos-auth-locked')
      : false;

  const initialTab =
    typeof win.activeTab === 'string' && VALID_POS_TABS.includes(win.activeTab as (typeof VALID_POS_TABS)[number])
      ? (win.activeTab as (typeof VALID_POS_TABS)[number])
      : getInitialTab();

  const stateBindings: Record<string, unknown> = {
    WORKER_BASE: workerBase,
    _isProdEnv: isProd,
    POS_SVG,
    POS_AUTH_STORAGE_PREFIX,
    POS_AUTH_MODE_STORAGE_PREFIX,
    __posSessionTokens:
      win.__posSessionTokens && typeof win.__posSessionTokens === 'object' ? win.__posSessionTokens : {},
    __posAuthLocked: initialAuthLocked,
    posHistoryHost,
    posHistoryController: win.posHistoryController ?? null,
    tenantCustomizations: Array.isArray(win.tenantCustomizations) ? win.tenantCustomizations : [],
    tenantItemPriceMap:
      win.tenantItemPriceMap && typeof win.tenantItemPriceMap === 'object' ? win.tenantItemPriceMap : {},
    VALID_POS_TABS,
    latestOrders: Array.isArray(win.latestOrders) ? win.latestOrders : [],
    pendingNewOrders: Array.isArray(win.pendingNewOrders) ? win.pendingNewOrders : [],
    reviewingOrder: win.reviewingOrder ?? null,
    currentOrderKey: win.currentOrderKey ?? null,
    activeTab: initialTab,
    newAlertSnoozeUntilMs: typeof win.newAlertSnoozeUntilMs === 'number' ? win.newAlertSnoozeUntilMs : 0,
    snoozedNewOrderKeys: win.snoozedNewOrderKeys instanceof Set ? win.snoozedNewOrderKeys : new Set<string>(),
    newAlertSnoozeTimerId: win.newAlertSnoozeTimerId ?? null,
    localOverrides: win.localOverrides && typeof win.localOverrides === 'object' ? win.localOverrides : {},
    knownOrderKeys: win.knownOrderKeys instanceof Set ? win.knownOrderKeys : new Set<string>(),
    knownOrderRounds: win.knownOrderRounds instanceof Map ? win.knownOrderRounds : new Map<string, number>(),
    knownOrderModified: win.knownOrderModified instanceof Set ? win.knownOrderModified : new Set<string>(),
    unacknowledgedAppends:
      win.unacknowledgedAppends instanceof Map ? win.unacknowledgedAppends : new Map<string, unknown>(),
    processingKeys: win.processingKeys instanceof Set ? win.processingKeys : new Set<string>(),
    isFirstLoad: win.isFirstLoad !== undefined ? win.isFirstLoad : true,
    lastOrdersETag: typeof win.lastOrdersETag === 'string' ? win.lastOrdersETag : ''
  };

  const fnBindings: Record<string, unknown> = {
    isNativeAppPlatform:
      typeof win.isNativeAppPlatform === 'function' ? win.isNativeAppPlatform : isNativeAppPlatform,
    shouldHideWebPrinter,
    syncPlatformClasses,
    getTenantIdFromUrl,
    evictOtherTenantCaches,
    safePosStorageSet,
    getPosSessionToken,
    setPosSessionToken,
    clearPosSessionToken,
    getPosAuthMode,
    setPosAuthMode,
    clearPosAuthMode,
    getCachedTenantFeatures,
    isPosWebLoginEnabled,
    isPosAuthLocked,
    setPosAuthLockedState,
    mergePosRequestHeaders,
    buildPosAuthHeaders,
    lockPosForLogin,
    handlePosUnauthorizedResponse,
    posApiFetch,
    verifyStoredPosSession,
    unlockPosAfterLogin,
    bootstrapPosApp,
    isTenantMultilingualEnabled,
    normalizeTenantSupportedLocales,
    setTenantLocaleConfig,
    getTenantSupportedLocales,
    getTenantAiTargetLocales,
    canOpenMenuScheduleWorkspace,
    applyTenantBranding,
    updatePosCatalogPriceMap,
    lookupItemPrice,
    updatePosOptionIdMap,
    initTenantBranding,
    ensureTenantCustomizations,
    escapeHtml,
    parsePickupTimeMs,
    getOrderEffectiveDineInTimeMs,
    sortByPickupTimeAsc,
    formatEta,
    isOrderElapsedMode,
    formatOrderSubmissionTime,
    formatSubmissionElapsedTime,
    formatDineInElapsedTime,
    formatDineInTimeDisplay,
    shortItems,
    countItemsFromContent,
    formatPickupTimeDisplay,
    formatOrderTotal,
    parsePortionCustomizations,
    isDineInSupported,
    getInitialTab,
    switchTab,
    flushPendingStaffAppendOrder,
    openStaffAddRoundForOrder,
    initStaffOrderFrame,
    notifyStaffOrderTablesChanged,
    fetchOrders,
    renderAll,
    copyToClipboard,
    closeModal,
    toggleSidebar,
    updateSidebarToggleIcon,
    initSidebarState,
    initMobileBrandInfo,
    updateSidebarActive,
    updatePageMainTitle,
    initSmartHeaderScroll,
    syncStoreStatusPlacement,
    showToast
  };

  const g = getGlobalObj();
  Object.assign(g, stateBindings, fnBindings);
  if (win !== g) {
    Object.assign(win, stateBindings, fnBindings);
  }

  usePosSessionStore.getState().setWorkerBase(workerBase);
  usePosSessionStore.getState().setActiveTab(initialTab);
  usePosSessionStore.getState().syncFromLegacyWindow();

  if (!coreInstalled) {
    coreInstalled = true;
    syncPlatformClasses();
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', syncPlatformClasses);
    }
    writeSymbol('__posBrandingPromise', initTenantBranding());
    startPosCoreListenersAndTimers();
  }
}

installPosCoreGlobals();
