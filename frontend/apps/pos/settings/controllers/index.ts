import {
  clearStorePinChangeForm,
  cancelStorePinChangeReturn,
  beginStorePinChangeForPayments,
  logoutPosSession,
  promptUnlinkStoreDevice,
  renderStorePairingSection,
  renderStorePinChangeState,
  resetStorePinChangeForm,
  setStorePinFeedback,
  submitStorePinChange,
  toggleStorePinVisibility
} from './pin-and-pairing-controller';
import {
  attachPrinterAutoSave,
  isPOSSettingAvailable,
  loadPOSPrinterSettings,
  onPrinterInterfaceChange,
  onPrinterModeChange,
  onPrinterProtocolChange,
  onTsplSizeChange,
  refreshPairedBluetoothDevices,
  savePOSPrinterSettings,
  switchSettingTab as switchSettingTabImpl,
  testPOSPrinterStation,
  updatePrintActionAvailability,
  updatePrintModeCardStyles,
  updateSettingsPrinterStatusDisplay,
  verifyPOSPrinterConnection
} from './printer-and-nav-controller';
import {
  byId,
  DAY_NAMES,
  initSettingsStateFromWindow,
  settingsState,
  syncStoreSnapshot
} from './shared';
import {
  addShift,
  applyOptionCardStyle,
  applyStoreNoticeFormat,
  createDefaultOperatingHours,
  deleteStoreLogoSetting,
  fillStoreNoticeForm,
  handleSettingLogoSelect,
  loadOperatingHours as loadOperatingHoursImpl,
  onDineInModeChange,
  onPickupModeChange,
  openPaymentSettingsFromWorkspace as openPaymentSettingsFromWorkspaceImpl,
  openReportsFromSettings,
  readStoreNoticeForm,
  removeShift,
  renderCustomerSupportedLocalesSetting,
  renderDineInSetting as renderDineInSettingImpl,
  renderLanguageSetting,
  renderOperatingHours,
  renderPaymentMethodsSetting,
  renderPOSLanguageChoice,
  renderReportsSetting,
  renderScheduledPickupSetting as renderScheduledPickupSettingImpl,
  renderStoreLogoUI,
  renderStoreNoticePreview,
  saveAllStoreInfoSettings,
  saveCustomerSupportedLocalesSetting,
  saveDineInSetting,
  saveOperatingHours as saveOperatingHoursImpl,
  saveOperatingSettings as saveOperatingSettingsImpl,
  savePaymentMethodsSetting,
  saveScheduledPickupSetting,
  saveStoreAddressSetting,
  normalizeStoreMapsUrlInput,
  syncStoreMapsUrlTestButton,
  testStoreMapsUrlSetting,
  saveStoreAnnouncementSetting,
  saveStoreLogoSetting,
  saveStoreNoticeSetting,
  syncOperatingHoursFromDOM,
  toggleCustomerLocaleCheckbox,
  toggleDayStatus,
  togglePaymentCardStyle,
  updateDineInCardStyles,
  updateModeCardStyles
} from './store-profile-controller';
import {
  ensureParsedOperatingHours as ensureParsedOperatingHoursImpl,
  hasDineInFeatureEnabled,
  isMenuScheduleFeatureEnabled,
  isMenuScheduleWorkspaceAvailable,
  loadStoreStatus as loadStoreStatusImpl,
  openCustomAutoReopenPrompt,
  openCustomPrepTimePrompt,
  openSettings as openSettingsImpl,
  renderAutoOpenBeforeMinutesUI,
  renderStorePrepTimeUI,
  renderStoreStatusUI,
  setAutoOpenBeforeMinutes,
  setStorePrepTime,
  setStoreStatus,
  toggleStoreStatusMenu
} from './store-status-controller';
import {
  acceptMenuShiftsSnapshot,
  buildChannelQrDescriptor,
  checkStaffOrderingCapability,
  closeBatchTableModal,
  closeTableEditorModal,
  closeTableQrModal,
  copyTableQrUrl,
  createQuickQrChannel,
  downloadTableQrPng,
  ensurePosTenantLiffId,
  formatScheduleError,
  generateCollectionQrUrl,
  generateTableQrUrl,
  getNextRestaurantTableSortOrder,
  getOrderPortalBaseUrl,
  loadRestaurantTables,
  loadRestaurantTablesSetting,
  openAddTableModal,
  openBatchTableModal,
  openChannelQrModal,
  openCollectionQrModal,
  openEditTableModal,
  openStaffOrderWindow,
  openTableQrModal,
  printAllQrChannelsA4,
  printAllTablesQrA4,
  printSingleTableQrA4,
  printTableQrToPrinter,
  refreshCollectionQrPreview,
  renderRestaurantTablesList,
  sortRestaurantTablesList,
  submitBatchTable,
  submitTableEditor,
  toggleTableActive
} from './tables-and-qr-controller';

let listenersInstalled = false;

function defineReactiveGlobal<K extends keyof typeof settingsState>(
  win: Record<string, unknown>,
  prop: K,
  onSet?: () => void
): void {
  Object.defineProperty(win, prop, {
    configurable: true,
    enumerable: true,
    get: () => settingsState[prop],
    set: (value: (typeof settingsState)[K]) => {
      settingsState[prop] = value;
      onSet?.();
    }
  });
}

export function installSettingsGlobals(): void {
  if (typeof window === 'undefined') return;
  initSettingsStateFromWindow();

  const win = window as unknown as Record<string, unknown>;

  const ensureParsedOperatingHours = (raw: unknown) =>
    ensureParsedOperatingHoursImpl(raw, createDefaultOperatingHours);

  const profileDeps = {
    ensureParsedOperatingHours: ensureParsedOperatingHoursImpl,
    renderStoreStatusUI,
    renderStorePrepTimeUI,
    hasDineInFeatureEnabled,
    formatScheduleError
  };

  const loadOperatingHours = () => loadOperatingHoursImpl(profileDeps);
  const renderScheduledPickupSetting = () => renderScheduledPickupSettingImpl({ renderStorePrepTimeUI });
  const renderDineInSetting = () => renderDineInSettingImpl({ hasDineInFeatureEnabled });
  const saveOperatingHours = () => saveOperatingHoursImpl(profileDeps);
  const saveOperatingSettings = (bodyPayload: Record<string, unknown>, buttonId: string) =>
    saveOperatingSettingsImpl(bodyPayload, buttonId, profileDeps);
  const switchSettingTab = (cardId: string) => switchSettingTabImpl(cardId, { resetStorePinChangeForm });
  const openPaymentSettingsFromWorkspace = () => openPaymentSettingsFromWorkspaceImpl(switchSettingTab);

  const statusDeps = {
    createDefaultOperatingHours,
    loadOperatingHours,
    loadRestaurantTablesSetting,
    renderLanguageSetting,
    renderDineInSetting,
    renderReportsSetting,
    renderPaymentMethodsSetting,
    renderStorePairingSection,
    loadPOSPrinterSettings,
    switchSettingTab,
    resetStorePinChangeForm
  };

  const loadStoreStatus = (options?: { background?: boolean }) => loadStoreStatusImpl(statusDeps, options);
  const openSettings = () => openSettingsImpl(statusDeps);

  defineReactiveGlobal(win, 'currentStoreStatus', syncStoreSnapshot);
  defineReactiveGlobal(win, 'rawStoreStatus');
  defineReactiveGlobal(win, 'storeOperatingHours', syncStoreSnapshot);
  defineReactiveGlobal(win, 'storeOperatingShifts');
  defineReactiveGlobal(win, 'storeScheduleRevision');
  defineReactiveGlobal(win, 'allowScheduledPickup', syncStoreSnapshot);
  defineReactiveGlobal(win, 'allowDineIn', syncStoreSnapshot);
  defineReactiveGlobal(win, 'currentTenantFeatures', syncStoreSnapshot);
  defineReactiveGlobal(win, 'currentAutoOpenBeforeMinutes', syncStoreSnapshot);
  defineReactiveGlobal(win, 'currentPrepTimeMinutes', syncStoreSnapshot);
  defineReactiveGlobal(win, 'currentPaymentMethods');
  defineReactiveGlobal(win, 'isLinePayConfigured');
  defineReactiveGlobal(win, 'currentRestaurantTables', syncStoreSnapshot);
  defineReactiveGlobal(win, 'activeQrModalTable');
  defineReactiveGlobal(win, 'currentTenantLiffId');

  Object.defineProperty(win, 'DAY_NAMES', {
    configurable: true,
    enumerable: true,
    get: () => DAY_NAMES
  });

  Object.assign(win, {
    isMenuScheduleFeatureEnabled,
    hasDineInFeatureEnabled,
    isMenuScheduleWorkspaceAvailable,
    toggleStoreStatusMenu,
    renderStoreStatusUI,
    renderStorePrepTimeUI,
    setStorePrepTime,
    openCustomPrepTimePrompt,
    renderAutoOpenBeforeMinutesUI,
    setAutoOpenBeforeMinutes,
    openCustomAutoReopenPrompt,
    setStoreStatus,
    ensureParsedOperatingHours,
    loadStoreStatus,
    openSettings,
    loadOperatingHours,
    renderScheduledPickupSetting,
    applyOptionCardStyle,
    updateModeCardStyles,
    onPickupModeChange,
    saveScheduledPickupSetting,
    togglePaymentCardStyle,
    renderPaymentMethodsSetting,
    savePaymentMethodsSetting,
    openPaymentSettingsFromWorkspace,
    renderDineInSetting,
    updateDineInCardStyles,
    onDineInModeChange,
    saveDineInSetting,
    createDefaultOperatingHours,
    renderOperatingHours,
    syncOperatingHoursFromDOM,
    toggleDayStatus,
    addShift,
    removeShift,
    saveOperatingHours,
    saveOperatingSettings,
    saveStoreAddressSetting,
    normalizeStoreMapsUrlInput,
    syncStoreMapsUrlTestButton,
    testStoreMapsUrlSetting,
    saveStoreAnnouncementSetting,
    fillStoreNoticeForm,
    readStoreNoticeForm,
    renderStoreNoticePreview,
    applyStoreNoticeFormat,
    saveStoreNoticeSetting,
    renderStoreLogoUI,
    handleSettingLogoSelect,
    saveStoreLogoSetting,
    deleteStoreLogoSetting,
    saveAllStoreInfoSettings,
    renderPOSLanguageChoice,
    renderLanguageSetting,
    toggleCustomerLocaleCheckbox,
    renderCustomerSupportedLocalesSetting,
    saveCustomerSupportedLocalesSetting,
    renderReportsSetting,
    openReportsFromSettings,
    onPrinterProtocolChange,
    onTsplSizeChange,
    onPrinterInterfaceChange,
    onPrinterModeChange,
    updatePrintModeCardStyles,
    updatePrintActionAvailability,
    attachPrinterAutoSave,
    refreshPairedBluetoothDevices,
    loadPOSPrinterSettings,
    savePOSPrinterSettings,
    testPOSPrinterStation,
    updateSettingsPrinterStatusDisplay,
    verifyPOSPrinterConnection,
    isPOSSettingAvailable,
    switchSettingTab,
    scrollToSettingSection: switchSettingTab,
    renderStorePinChangeState,
    setStorePinFeedback,
    resetStorePinChangeForm,
    clearStorePinChangeForm,
    beginStorePinChangeForPayments,
    cancelStorePinChangeReturn,
    toggleStorePinVisibility,
    submitStorePinChange,
    renderStorePairingSection,
    promptUnlinkStoreDevice,
    logoutPosSession,
    checkStaffOrderingCapability,
    loadRestaurantTablesSetting,
    sortRestaurantTablesList,
    getNextRestaurantTableSortOrder,
    loadRestaurantTables,
    renderRestaurantTablesList,
    openAddTableModal,
    openEditTableModal,
    closeTableEditorModal,
    submitTableEditor,
    toggleTableActive,
    openStaffOrderWindow,
    ensurePosTenantLiffId,
    getOrderPortalBaseUrl,
    generateTableQrUrl,
    generateCollectionQrUrl,
    openCollectionQrModal,
    refreshCollectionQrPreview,
    createQuickQrChannel,
    buildChannelQrDescriptor,
    openChannelQrModal,
    openTableQrModal,
    closeTableQrModal,
    copyTableQrUrl,
    downloadTableQrPng,
    printTableQrToPrinter,
    printSingleTableQrA4,
    printAllQrChannelsA4,
    printAllTablesQrA4,
    openBatchTableModal,
    closeBatchTableModal,
    submitBatchTable,
    acceptMenuShiftsSnapshot,
    formatScheduleError
  });

  if (!listenersInstalled) {
    listenersInstalled = true;
    document.addEventListener('click', e => {
      const dd = byId('store-status-dropdown');
      const target = e.target as Node | null;
      if (dd && target && !dd.contains(target)) {
        dd.classList.remove('open');
      }
    });
    window.addEventListener('pagehide', () => {
      resetStorePinChangeForm();
    });
    setInterval(() => {
      if (typeof settingsState.rawStoreStatus === 'string' && settingsState.rawStoreStatus.startsWith('closed:')) {
        renderStoreStatusUI(settingsState.rawStoreStatus);
      }
    }, 30000);
  }
}
