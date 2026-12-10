var currentLang = "zh-TW";
try { currentLang = localStorage.getItem("benmi_lang") || "zh-TW"; } catch (e) {}
window.currentLang = currentLang;

function t(key, params = {}) {
  const lang = window.currentLang || currentLang || "zh-TW";
  let str = (I18N[lang] && I18N[lang][key]) || (I18N["zh-TW"] && I18N["zh-TW"][key]) || key;
  Object.keys(params).forEach(p => {
    str = str.replace(new RegExp(`\\{${p}\\}`, 'g'), params[p]);
  });
  return str;
}

function selectLanguage(lang) {
  setLanguage(lang);
  const dd = document.getElementById("lang-dropdown");
  if (dd) dd.classList.remove("open");
}

// Click outside to close dropdown
document.addEventListener("click", (e) => {
  const dd = document.getElementById("lang-dropdown");
  if (dd && !dd.contains(e.target)) {
    dd.classList.remove("open");
  }
});

function setLanguage(lang) {
  currentLang = lang;
  window.currentLang = lang;
  try { localStorage.setItem("benmi_lang", lang); } catch (e) {}
  applyLanguageToDOM();
  if (typeof updatePrintActionAvailability === "function") updatePrintActionAvailability();
  if (typeof renderAll === "function") renderAll();
  if (typeof activeTab !== "undefined") {
    if (activeTab === "settings") {
      if (typeof renderOperatingHours === "function") {
        if (typeof syncOperatingHoursFromDOM === "function") syncOperatingHoursFromDOM();
        renderOperatingHours();
      }
      if (typeof renderScheduledPickupSetting === "function") renderScheduledPickupSetting();
      if (typeof renderDineInSetting === "function") renderDineInSetting();
    } else if (activeTab === "menu") {
      if (typeof renderMenuCategories === "function") renderMenuCategories();
      if (typeof renderMenuCategoryEditor === "function" && typeof activeCategoryIndex !== "undefined" && activeCategoryIndex >= 0) {
        renderMenuCategoryEditor(activeCategoryIndex);
      }
      if (typeof updateMenuSaveState === "function") updateMenuSaveState();
      if (typeof renderItemModifiersEditor === "function" && document.getElementById("itemModifiersModal")?.style.display === "flex") {
        renderItemModifiersEditor();
      }
      if (typeof renderBundleGroupConfigPanel === "function" && document.getElementById("modal-bundle-editor")?.style.display !== "none") {
        renderBundleGroupConfigPanel();
      }
    } else if (activeTab === "menu-schedule" && typeof renderMenuScheduleWorkspace === "function") {
      renderMenuScheduleWorkspace();
    }
  }
}

function applyLanguageToDOM() {
  const dict = I18N[currentLang];
  if (!dict) return;
  // Topbar
  const labelMap = { "zh-TW": "繁體中文", "vi": "Tiếng Việt" };
  const currentLabel = document.getElementById("current-lang-label");
  if (currentLabel) currentLabel.innerText = labelMap[currentLang] || currentLang;

  document.querySelectorAll(".lang-dropdown-item").forEach(item => {
    item.classList.toggle("active", item.dataset.lang === currentLang);
  });

  const brandSub = document.getElementById("i18n-brand-sub");
  if (brandSub) brandSub.innerText = dict.brandSub;

  const labelLive = document.getElementById("i18n-tab-live");
  if (labelLive) {
    labelLive.innerText = dict.sidebarLive || dict.tabLive || "即時訂單";
  } else {
    const tabLive = document.getElementById("tab-live");
    if (tabLive) tabLive.innerText = dict.tabLive;
  }

  const labelHistory = document.getElementById("i18n-tab-history");
  if (labelHistory) {
    labelHistory.innerText = dict.sidebarHistory || dict.tabHistory || "歷史訂單";
  } else {
    const tabHistory = document.getElementById("tab-history");
    if (tabHistory) tabHistory.innerText = dict.tabHistory;
  }

  const labelReports = document.getElementById("i18n-tab-reports");
  if (labelReports) {
    labelReports.innerText = dict.tabReports;
  } else {
    const tabReports = document.getElementById("tab-reports");
    if (tabReports) tabReports.innerText = dict.tabReports;
  }

  const tabSound = document.getElementById("tab-sound");
  if (tabSound) tabSound.innerText = dict.tabSound;

  const labelMenu = document.getElementById("i18n-tab-menu");
  if (labelMenu) {
    labelMenu.innerText = dict.sidebarMenu || dict.tabMenu || "菜單管理";
  } else {
    const tabMenu = document.getElementById("tab-menu");
    if (tabMenu) tabMenu.innerText = dict.tabMenu;
  }

  const labelStaffOrder = document.getElementById("i18n-tab-staff-order");
  if (labelStaffOrder) {
    labelStaffOrder.innerText = dict.tabStaffOrder || (currentLang === "vi" ? "Nhận đơn tại bàn" : "桌邊點餐");
  }

  const labelPrinter = document.getElementById("i18n-tab-printer");
  if (labelPrinter) {
    labelPrinter.innerText = dict.sidebarPrinter || dict.tabPrinter || "出單印表機";
  } else {
    const tabPrinter = document.getElementById("tab-printer-quick");
    if (tabPrinter) tabPrinter.innerText = dict.tabPrinter;
  }

  const labelSettings = document.getElementById("i18n-tab-settings");
  if (labelSettings) {
    labelSettings.innerText = dict.sidebarSettings || dict.tabSettings || "系統設定";
  } else {
    const tabSettings = document.getElementById("tab-settings");
    if (tabSettings) tabSettings.innerText = dict.tabSettings;
  }

  const labelSupport = document.getElementById("i18n-tab-support");
  if (labelSupport) {
    labelSupport.innerText = dict.sidebarSupport || "技術支援";
  }

  const mobileSub = document.getElementById("sidebar-mobile-sub");
  if (mobileSub && typeof currentStoreStatus !== "undefined") {
    if (currentStoreStatus === 'open') mobileSub.innerText = dict.statusOpen || "營業中";
    else if (currentStoreStatus === 'busy') mobileSub.innerText = dict.statusBusy || "忙碌中";
    else if (currentStoreStatus === 'paused') mobileSub.innerText = dict.statusPaused || "暫停接單";
    else if (currentStoreStatus === 'closed') mobileSub.innerText = dict.statusClosed || "今日打烊";
  }

  if (typeof updateSidebarToggleIcon === "function") {
    const sidebar = document.getElementById("app-sidebar");
    updateSidebarToggleIcon(sidebar ? sidebar.classList.contains("expanded") : false);
  }

  if (typeof updatePageMainTitle === "function" && typeof activeTab !== "undefined") {
    updatePageMainTitle(activeTab);
  }

  // View Live Headers
  const leftTitle = document.getElementById("i18n-left-title");
  if (leftTitle) leftTitle.innerText = dict.panelLeftTitle;
  const leftSub = document.getElementById("i18n-left-sub");
  if (leftSub) leftSub.innerText = dict.panelLeftSub;
  const rightTitle = document.getElementById("i18n-right-title");
  if (rightTitle) rightTitle.innerText = dict.panelRightTitle;
  const rightSub = document.getElementById("i18n-right-sub");
  if (rightSub) rightSub.innerText = dict.panelRightSub;
  const pendingLoading = document.getElementById("list-left-loading");
  if (pendingLoading) pendingLoading.innerText = dict.loading;
  const readyLoading = document.getElementById("list-right-loading");
  if (readyLoading) readyLoading.innerText = dict.loading;

  const mobilePendingTitle = document.getElementById("i18n-live-mobile-pending");
  if (mobilePendingTitle) mobilePendingTitle.innerText = dict.panelLeftTitle;
  const mobileReadyTitle = document.getElementById("i18n-live-mobile-ready");
  if (mobileReadyTitle) mobileReadyTitle.innerText = dict.panelRightTitle;
  const mobileLiveTabs = document.getElementById("live-mobile-tabs");
  if (mobileLiveTabs) mobileLiveTabs.setAttribute("aria-label", dict.liveMobileTabsLabel);

  const fAll = document.getElementById("i18n-filter-all");
  if (fAll) fAll.innerText = dict.filterAll || "全部";
  const fTakeaway = document.getElementById("i18n-filter-takeaway");
  if (fTakeaway) fTakeaway.innerText = dict.filterTakeaway || "外帶";
  const fDinein = document.getElementById("i18n-filter-dinein");
  if (fDinein) fDinein.innerText = dict.filterDineIn || "內用";
  document.querySelector('#dining-filter-bar .dining-filter-group')?.setAttribute('aria-label', dict.diningOption);

  // BLAB Support & Contact Modal
  const blabSupportLabels = {
    "i18n-blab-support-channel": "blabSupportChannel",
    "i18n-blab-support-direct-title": "blabSupportDirectTitle",
    "i18n-blab-support-direct-badge": "blabSupportDirectBadge",
    "i18n-blab-support-direct-desc": "blabSupportDirectDesc",
    "i18n-blab-upgrade-tag-dine-in": "blabUpgradeTagDineIn",
    "i18n-blab-upgrade-tag-reports": "blabUpgradeTagReports",
    "i18n-blab-upgrade-tag-history": "blabUpgradeTagHistory"
  };
  Object.entries(blabSupportLabels).forEach(([id, key]) => {
    const node = document.getElementById(id);
    if (node) node.textContent = dict[key];
  });
  const blabSupportClose = document.getElementById("blab-support-close");
  if (blabSupportClose) blabSupportClose.setAttribute("aria-label", dict.btnModalBlabClose);
  const mBlabT = document.getElementById("i18n-modal-blab-title");
  if (mBlabT) mBlabT.innerText = dict.modalBlabTitle;
  const mBlabSub = document.getElementById("i18n-modal-blab-subtitle");
  if (mBlabSub) mBlabSub.innerText = dict.modalBlabSubtitle;
  const mBlabStatus = document.getElementById("i18n-blab-status-online");
  if (mBlabStatus) mBlabStatus.innerText = dict.blabStatusOnline;
  const mBlabDirectSub = document.getElementById("i18n-blab-support-direct-sub");
  if (mBlabDirectSub) mBlabDirectSub.innerText = dict.blabSupportDirectSub;
  const btnMBlabLine = document.getElementById("i18n-btn-modal-blab-line");
  if (btnMBlabLine) btnMBlabLine.innerText = dict.btnModalBlabLine;
  const mBlabUpgT = document.getElementById("i18n-blab-upgrade-title");
  if (mBlabUpgT) mBlabUpgT.innerText = dict.blabUpgradeTitle;
  const mBlabUpgS = document.getElementById("i18n-blab-upgrade-sub");
  if (mBlabUpgS) mBlabUpgS.innerText = dict.blabUpgradeSub;
  const btnMBlabUpg = document.getElementById("i18n-btn-modal-blab-upgrade");
  if (btnMBlabUpg) btnMBlabUpg.innerText = dict.btnModalBlabUpgrade;
  const mBlabHours = document.getElementById("i18n-blab-hours-commitment");
  if (mBlabHours) mBlabHours.innerText = dict.blabHoursCommitment;
  const mBlabD = document.getElementById("i18n-modal-blab-desc");
  if (mBlabD) mBlabD.innerText = dict.modalBlabDesc;
  const blabExpT = document.getElementById("i18n-blab-export-title");
  if (blabExpT) blabExpT.innerText = dict.blabExportTitle;
  const blabExpS = document.getElementById("i18n-blab-export-sub");
  if (blabExpS) blabExpS.innerText = dict.blabExportSub;
  const btnMBlabExp = document.getElementById("i18n-btn-modal-blab-export");
  if (btnMBlabExp) btnMBlabExp.innerText = dict.btnModalBlabExport;
  const btnMBlabCls = document.getElementById("i18n-btn-modal-blab-close");
  if (btnMBlabCls) btnMBlabCls.innerText = dict.btnModalBlabClose;

  // Start Shift Modal
  const startShiftT = document.getElementById("i18n-start-shift-title");
  if (startShiftT) startShiftT.innerText = dict.startShiftTitle;
  const startShiftD = document.getElementById("i18n-start-shift-desc");
  if (startShiftD) startShiftD.innerText = dict.startShiftDesc;
  const startShiftS = document.getElementById("i18n-start-shift-status");
  if (startShiftS && dict.startShiftStatus) startShiftS.innerText = dict.startShiftStatus;
  const btnStartShiftText = document.getElementById("i18n-btn-start-shift-text");
  if (btnStartShiftText) btnStartShiftText.innerText = dict.btnStartShift;

  // Alert modal
  const alertEl = document.getElementById("new-alert");
  if (alertEl?.style?.display === "flex" && typeof updateNewAlert === "function") {
    updateNewAlert();
  } else {
    const alertSub = document.getElementById("new-alert-sub");
    if (alertSub) alertSub.innerText = dict.alertSub;
  }
  // Settings
  if (typeof updateSettingsPrinterStatusDisplay === "function") {
    updateSettingsPrinterStatusDisplay();
  }
  const setStT = document.getElementById("i18n-setting-store-status-title");
  if (setStT) setStT.innerText = dict.settingStoreStatusTitle;
  const setStS = document.getElementById("i18n-setting-store-status-sub");
  if (setStS) setStS.innerText = dict.settingStoreStatusSub;
  const boxOpenT = document.getElementById("i18n-box-open-title");
  if (boxOpenT) boxOpenT.innerText = dict.boxOpenTitle;
  const boxOpenD = document.getElementById("i18n-box-open-desc");
  if (boxOpenD) boxOpenD.innerText = dict.boxOpenDesc;
  const boxBusyT = document.getElementById("i18n-box-busy-title");
  if (boxBusyT) boxBusyT.innerText = dict.boxBusyTitle;
  const boxBusyD = document.getElementById("i18n-box-busy-desc");
  if (boxBusyD) boxBusyD.innerText = dict.boxBusyDesc;
  const boxPausedT = document.getElementById("i18n-box-paused-title");
  if (boxPausedT) boxPausedT.innerText = dict.boxPausedTitle;
  const boxPausedD = document.getElementById("i18n-box-paused-desc");
  if (boxPausedD) boxPausedD.innerText = dict.boxPausedDesc;
  const boxClosedT = document.getElementById("i18n-box-closed-title");
  if (boxClosedT) boxClosedT.innerText = dict.boxClosedTitle;
  const boxClosedD = document.getElementById("i18n-box-closed-desc");
  if (boxClosedD) boxClosedD.innerText = dict.boxClosedDesc;

  // Store Status Dropdown
  const stMenuH = document.getElementById("i18n-status-menu-header");
  if (stMenuH) stMenuH.innerText = dict.statusMenuHeader;

  const btnMenuSchedText = document.getElementById("i18n-btn-menu-schedule-text");
  if (btnMenuSchedText && dict.menuScheduleNavBtn) btnMenuSchedText.innerText = dict.menuScheduleNavBtn;
  if (typeof window !== "undefined" && typeof window.renderMenuScheduleWorkspace === "function") {
    const viewSched = document.getElementById("view-menu-schedule");
    if (viewSched && viewSched.style && (viewSched.style.display === "flex" || viewSched.style.display === "block")) {
      window.renderMenuScheduleWorkspace();
    }
  }
  const stOptOpenT = document.getElementById("i18n-status-opt-open");
  if (stOptOpenT) stOptOpenT.innerText = dict.statusOptOpenTitle;
  const stOptOpenD = document.getElementById("i18n-status-desc-open");
  if (stOptOpenD) stOptOpenD.innerText = dict.statusOptOpenDesc;
  const stOptBusyT = document.getElementById("i18n-status-opt-busy");
  if (stOptBusyT) stOptBusyT.innerText = dict.statusOptBusyTitle;
  const stOptBusyD = document.getElementById("i18n-status-desc-busy");
  if (stOptBusyD) stOptBusyD.innerText = dict.statusOptBusyDesc;
  const stOptPausedT = document.getElementById("i18n-status-opt-paused");
  if (stOptPausedT) stOptPausedT.innerText = dict.statusOptPausedTitle;
  const stOptPausedD = document.getElementById("i18n-status-desc-paused");
  if (stOptPausedD) stOptPausedD.innerText = dict.statusOptPausedDesc;
  const stOptClosedT = document.getElementById("i18n-status-opt-closed");
  if (stOptClosedT) stOptClosedT.innerText = dict.statusOptClosedTitle;
  const stOptClosedD = document.getElementById("i18n-status-desc-closed");
  if (stOptClosedD) stOptClosedD.innerText = dict.statusOptClosedDesc;


  const prepTT = document.getElementById("i18n-status-preptime-title");
  if (prepTT) prepTT.innerText = dict.prepTimeTitle;
  const prepTD = document.getElementById("i18n-status-preptime-desc");
  if (prepTD) prepTD.innerText = dict.prepTimeSub;
  const setPrepTT = document.getElementById("i18n-setting-preptime-title");
  if (setPrepTT) setPrepTT.innerText = dict.settingPrepTimeTitle;
  const setPrepTS = document.getElementById("i18n-setting-preptime-sub");
  if (setPrepTS) setPrepTS.innerText = dict.settingPrepTimeSub;
  if (typeof renderStorePrepTimeUI === "function" && typeof currentPrepTimeMinutes !== "undefined") {
    renderStorePrepTimeUI(currentPrepTimeMinutes);
  }

  if (typeof renderStoreStatusUI === "function" && typeof currentStoreStatus !== "undefined") {
    renderStoreStatusUI(currentStoreStatus);
  }

  const autoReopenT = document.getElementById("i18n-auto-reopen-title");
  if (autoReopenT) autoReopenT.innerText = dict.autoReopenTitle;
  const autoReopenS = document.getElementById("i18n-auto-reopen-desc");
  if (autoReopenS) autoReopenS.innerText = dict.autoReopenSub;
  const chipReopen0 = document.getElementById("i18n-chip-reopen-0");
  if (chipReopen0) chipReopen0.innerText = dict.autoReopen0Min;
  const chipReopen30 = document.getElementById("i18n-chip-reopen-30");
  if (chipReopen30) chipReopen30.innerText = dict.autoReopen30Min;
  const chipReopen60 = document.getElementById("i18n-chip-reopen-60");
  if (chipReopen60) chipReopen60.innerText = dict.autoReopen60Min;
  const chipReopen120 = document.getElementById("i18n-chip-reopen-120");
  if (chipReopen120) chipReopen120.innerText = dict.autoReopen120Min;
  const chipReopenCustom = document.getElementById("i18n-chip-reopen-custom");
  if (chipReopenCustom) chipReopenCustom.innerText = dict.autoReopenCustom;
  if (typeof renderAutoOpenBeforeMinutesUI === "function" && typeof currentAutoOpenBeforeMinutes !== "undefined") {
    renderAutoOpenBeforeMinutesUI(currentAutoOpenBeforeMinutes);
  }

  window.syncPOSSettingsView?.();
  const btnStaffOrder = document.getElementById("i18n-btn-staff-order");
  if (btnStaffOrder) btnStaffOrder.innerText = dict.btnStaffOrder;
  const setTablesT = document.getElementById("i18n-setting-tables-title");
  if (setTablesT) setTablesT.innerText = dict.tabTables;
  const btnAddTable = document.getElementById("i18n-table-add-btn");
  if (btnAddTable) {
    const span = btnAddTable.querySelector("span");
    if (span) span.innerText = dict.tableAddBtn;
    else btnAddTable.innerText = dict.tableAddBtn;
  }
  const thTableName = document.getElementById("i18n-th-table-name");
  if (thTableName) thTableName.innerText = dict.tableName;
  const thTableSort = document.getElementById("i18n-th-table-sort");
  if (thTableSort) thTableSort.innerText = dict.tableSort;
  const thTableStatus = document.getElementById("i18n-th-table-status");
  if (thTableStatus) thTableStatus.innerText = dict.tableStatus;
  const thTableAction = document.getElementById("i18n-th-table-action");
  if (thTableAction) thTableAction.innerText = dict.tableAction;
  if (typeof renderRestaurantTablesList === 'function' && typeof currentRestaurantTables !== 'undefined' && Array.isArray(currentRestaurantTables)) {
    renderRestaurantTablesList();
  }
  const btnPrintAllTables = document.getElementById("i18n-table-print-all-btn");
  if (btnPrintAllTables) {
    const span = btnPrintAllTables.querySelector("span");
    if (span) span.innerText = dict.tableQrPrintAllA4;
  }
  const btnBatchTable = document.getElementById("i18n-table-batch-btn");
  if (btnBatchTable) {
    const span = btnBatchTable.querySelector("span");
    if (span) span.innerText = dict.tableBatchAddBtn;
  }
  const noticeTables = document.getElementById("i18n-setting-tables-notice");
  if (noticeTables) noticeTables.innerText = dict.tableHistoryNotice;
  const modalQrTitle = document.getElementById("table-qr-modal-title");
  if (modalQrTitle) modalQrTitle.innerText = dict.tableQrTitle;
  const qrDineInBadge = document.getElementById("i18n-table-qr-dinein-badge");
  if (qrDineInBadge) qrDineInBadge.innerText = dict.tableQrDineInBadge;
  const qrInstruction = document.getElementById("i18n-table-qr-instruction-text");
  if (qrInstruction) qrInstruction.innerText = dict.tableQrInstruction;
  const qrSubInstruction = document.getElementById("i18n-table-qr-sub-text");
  if (qrSubInstruction) qrSubInstruction.innerText = dict.tableQrSubInstruction;
  const qrCopyBtn = document.getElementById("i18n-table-qr-copy-btn");
  if (qrCopyBtn) qrCopyBtn.innerText = dict.tableQrCopyLink;
  const btnQrPos = document.getElementById("i18n-btn-qr-print-pos");
  if (btnQrPos) btnQrPos.innerText = dict.tableQrPrintPos;
  const btnQrDown = document.getElementById("i18n-btn-qr-download");
  if (btnQrDown) btnQrDown.innerText = dict.tableQrDownloadPng;
  const btnQrA4 = document.getElementById("i18n-btn-qr-print-a4");
  if (btnQrA4) btnQrA4.innerText = dict.tableQrPrintA4;
  const colShiftLabel = document.getElementById("qr-col-shift-label");
  if (colShiftLabel) colShiftLabel.innerText = dict.collectionQrShiftLabel;
  const colLangLabel = document.getElementById("qr-col-lang-label");
  if (colLangLabel) colLangLabel.innerText = dict.collectionQrLangLabel;
  const colChannelLabel = document.getElementById("qr-col-channel-label");
  if (colChannelLabel) colChannelLabel.innerText = dict.collectionQrChannelLabel;
  const colNewInput = document.getElementById("qr-col-new-label");
  if (colNewInput) colNewInput.placeholder = dict.collectionQrNewPlaceholder;
  const colAddBtn = document.getElementById("qr-col-add-btn");
  if (colAddBtn) colAddBtn.innerText = dict.collectionQrAddBtn;

  const modalBatchTitle = document.getElementById("batch-table-modal-title");
  if (modalBatchTitle) modalBatchTitle.innerText = dict.tableBatchAddTitle;
  const batchPrefixLabel = document.getElementById("i18n-batch-table-prefix-label");
  if (batchPrefixLabel) batchPrefixLabel.innerText = dict.tableBatchPrefix;
  const batchStartLabel = document.getElementById("i18n-batch-table-start-label");
  if (batchStartLabel) batchStartLabel.innerText = dict.tableBatchStart;
  const batchEndLabel = document.getElementById("i18n-batch-table-end-label");
  if (batchEndLabel) batchEndLabel.innerText = dict.tableBatchEnd;
  const batchSortLabel = document.getElementById("i18n-batch-table-sort-label");
  if (batchSortLabel) batchSortLabel.innerText = dict.tableBatchSort;
  const batchCancelBtn = document.getElementById("i18n-batch-table-cancel-btn");
  if (batchCancelBtn) batchCancelBtn.innerText = dict.tableCancel;
  const batchSubmitBtn = document.getElementById("i18n-batch-table-submit-btn");
  if (batchSubmitBtn) batchSubmitBtn.innerText = dict.paymentConfirm;

  // Language Setting Card
  const setLangT = document.getElementById("i18n-setting-lang-title");
  if (setLangT) setLangT.innerText = dict.settingLangTitle;
  const setLangS = document.getElementById("i18n-setting-lang-sub");
  if (setLangS) setLangS.innerText = dict.settingLangSub;
  [
    ["i18n-setting-cust-lang-title", "settingCustLangTitle"],
    ["i18n-setting-cust-lang-sub", "settingCustLangSub"],
    ["i18n-cust-lang-primary-title", "custLangPrimaryTitle"],
    ["i18n-cust-lang-primary-desc", "custLangPrimaryDesc"],
    ["i18n-cust-lang-primary-badge", "custLangPrimaryBadge"],
    ["i18n-cust-lang-en-title", "custLangEnTitle"],
    ["i18n-cust-lang-en-desc", "custLangEnDesc"],
    ["i18n-cust-lang-vi-title", "custLangViTitle"],
    ["i18n-cust-lang-vi-desc", "custLangViDesc"],
    ["i18n-btn-save-cust-lang", "btnSaveCustLang"],
    ["i18n-cust-lang-locked-title", "custLangLockedTitle"],
    ["i18n-cust-lang-locked-desc", "custLangLockedDesc"],
    ["i18n-btn-contact-upgrade-i18n", "btnContactUpgrade"],
  ].forEach(([elId, key]) => {
    const el = document.getElementById(elId);
    if (el && dict[key]) el.innerText = dict[key];
  });
  if (typeof renderPOSLanguageChoice === "function") renderPOSLanguageChoice();

  // Reports Setting Card
  const setRepT = document.getElementById("i18n-setting-reports-title");
  if (setRepT) setRepT.innerText = dict.settingReportsTitle;
  const setRepS = document.getElementById("i18n-setting-reports-sub");
  if (setRepS) setRepS.innerText = dict.settingReportsSub;
  const repUnName = document.getElementById("i18n-reports-unlocked-name");
  if (repUnName) repUnName.innerText = dict.reportsUnlockedName;
  const repUnDesc = document.getElementById("i18n-reports-unlocked-desc");
  if (repUnDesc) repUnDesc.innerText = dict.reportsUnlockedDesc;
  const btnOpRep = document.getElementById("i18n-btn-open-reports");
  if (btnOpRep) btnOpRep.innerText = dict.btnOpenReports;
  const repLkT = document.getElementById("i18n-reports-locked-title");
  if (repLkT) repLkT.innerText = dict.reportsLockedTitle;
  const repLkD = document.getElementById("i18n-reports-locked-desc");
  if (repLkD) repLkD.innerText = dict.reportsLockedDesc;
  const btnUpRep = document.getElementById("i18n-btn-contact-upgrade-rep");
  if (btnUpRep) btnUpRep.innerText = dict.btnContactUpgrade;

  const ordMT = document.getElementById("i18n-ordermode-title");
  if (ordMT) ordMT.innerText = dict.orderModeTitle;
  const ordMS = document.getElementById("i18n-ordermode-sub");
  if (ordMS) ordMS.innerText = dict.orderModeSub;
  const btnSavePick = document.getElementById("btn-save-pickup-setting");
  if (btnSavePick) btnSavePick.innerText = dict.btnSaveSetting;
  const modeSchT = document.getElementById("i18n-mode-scheduled-title");
  if (modeSchT) modeSchT.innerText = dict.modeScheduledTitle;
  const modeSchS = document.getElementById("i18n-mode-scheduled-sub");
  if (modeSchS) modeSchS.innerText = dict.modeScheduledSub;
  const modeAsapT = document.getElementById("i18n-mode-asap-title");
  if (modeAsapT) modeAsapT.innerText = dict.modeAsapTitle;
  const modeAsapS = document.getElementById("i18n-mode-asap-sub");
  if (modeAsapS) modeAsapS.innerText = dict.modeAsapSub;

  const paySetT = document.getElementById("i18n-payment-settings-title");
  if (paySetT) paySetT.innerText = dict.paymentSettingsTitle;
  const paySetS = document.getElementById("i18n-payment-settings-sub");
  if (paySetS) paySetS.innerText = dict.paymentSettingsSub;
  const btnSavePay = document.getElementById("btn-save-payment-setting");
  if (btnSavePay) btnSavePay.innerText = dict.btnSavePaymentSetting;
  const payOptLinePayT = document.getElementById("i18n-payment-opt-linepay-title");
  if (payOptLinePayT) payOptLinePayT.innerText = dict.paymentOptLinePayTitle;
  const payOptLinePayS = document.getElementById("i18n-payment-opt-linepay-sub");
  if (payOptLinePayS) payOptLinePayS.innerText = dict.paymentOptLinePaySub;
  const payOptCashT = document.getElementById("i18n-payment-opt-cash-title");
  if (payOptCashT) payOptCashT.innerText = dict.paymentOptCashTitle;
  const payOptCashS = document.getElementById("i18n-payment-opt-cash-sub");
  if (payOptCashS) payOptCashS.innerText = dict.paymentOptCashSub;
  const paySetHint = document.getElementById("i18n-payment-settings-hint");
  if (paySetHint) paySetHint.innerText = dict.paymentSettingsHint;
  if (typeof renderPaymentMethodsSetting === "function") {
    renderPaymentMethodsSetting();
  }

  const hrsT = document.getElementById("i18n-hours-title");
  if (hrsT) hrsT.innerText = dict.hoursTitle;
  const hrsS = document.getElementById("i18n-hours-sub");
  if (hrsS) hrsS.innerText = dict.hoursSub;
  const btnSaveHrs = document.getElementById("btn-save-hours");
  if (btnSaveHrs) btnSaveHrs.innerText = dict.btnSaveHours;

  const setStoreInfoT = document.getElementById("i18n-setting-store-info-title");
  if (setStoreInfoT) setStoreInfoT.innerText = dict.settingStoreInfoTitle;
  const setStoreInfoS = document.getElementById("i18n-setting-store-info-sub");
  if (setStoreInfoS) setStoreInfoS.innerText = dict.settingStoreInfoSub;
  const btnSaveAllStoreInfo = document.getElementById("btn-save-all-store-info");
  if (btnSaveAllStoreInfo) btnSaveAllStoreInfo.innerText = dict.btnSaveAllStoreInfo;

  const setAddrT = document.getElementById("i18n-setting-address-title");
  if (setAddrT) setAddrT.innerText = dict.settingAddressTitle;
  const setAddrS = document.getElementById("i18n-setting-address-sub");
  if (setAddrS) setAddrS.innerText = dict.settingAddressSub;
  const setAddrInp = document.getElementById("setting-store-address-input");
  if (setAddrInp) setAddrInp.placeholder = dict.settingAddressPlaceholder;
  const btnSaveAddr = document.getElementById("btn-save-address-setting");
  if (btnSaveAddr) btnSaveAddr.innerText = dict.btnSaveAddress;

  const setAnnT = document.getElementById("i18n-setting-announcement-title");
  if (setAnnT) setAnnT.innerText = dict.settingAnnouncementTitle;
  const setAnnS = document.getElementById("i18n-setting-announcement-sub");
  if (setAnnS) setAnnS.innerText = dict.settingAnnouncementSub;
  const setAnnInp = document.getElementById("setting-store-announcement-input");
  if (setAnnInp) setAnnInp.placeholder = dict.settingAnnouncementPlaceholder;
  const btnSaveAnn = document.getElementById("btn-save-announcement-setting");
  if (btnSaveAnn) btnSaveAnn.innerText = dict.btnSaveAnnouncement;

  const storeNoticeText = {
    "i18n-setting-store-notice-title": "settingStoreNoticeTitle",
    "i18n-setting-store-notice-sub": "settingStoreNoticeSub",
    "i18n-store-notice-enable": "storeNoticeEnable",
    "i18n-store-notice-title-label": "storeNoticeTitleLabel",
    "i18n-store-notice-body-label": "storeNoticeBodyLabel",
    "i18n-store-notice-format-hint": "storeNoticeFormatHint",
    "i18n-store-notice-preview": "storeNoticePreview",
    "btn-save-store-notice": "btnSaveStoreNotice"
  };
  Object.entries(storeNoticeText).forEach(([id, key]) => {
    const node = document.getElementById(id);
    if (node) node.textContent = dict[key];
  });
  const noticeTitleInp = document.getElementById("setting-store-notice-title-input");
  if (noticeTitleInp) noticeTitleInp.placeholder = dict.storeNoticeTitlePlaceholder;
  const noticeBodyInp = document.getElementById("setting-store-notice-body-input");
  if (noticeBodyInp) noticeBodyInp.placeholder = dict.storeNoticeBodyPlaceholder;
  [["btn-store-notice-bold", "storeNoticeBold"], ["btn-store-notice-list", "storeNoticeList"]].forEach(([id, key]) => {
    const node = document.getElementById(id);
    if (node) { node.setAttribute("aria-label", dict[key]); node.setAttribute("title", dict[key]); }
  });
  if (typeof renderStoreNoticePreview === "function") renderStoreNoticePreview();

  const setLogoT = document.getElementById("i18n-setting-logo-title");
  if (setLogoT) setLogoT.innerText = dict.settingLogoTitle;
  const setLogoS = document.getElementById("i18n-setting-logo-sub");
  if (setLogoS) setLogoS.innerText = dict.settingLogoSub;
  const btnChooseLogoTxt = document.getElementById("i18n-btn-choose-logo-text");
  if (btnChooseLogoTxt) {
    btnChooseLogoTxt.innerText = dict.btnChooseLogo;
  } else {
    const btnChooseLogo = document.getElementById("btn-setting-choose-logo");
    if (btnChooseLogo) btnChooseLogo.innerText = dict.btnChooseLogo;
  }
  const logoHint = document.getElementById("i18n-logo-hint");
  if (logoHint) logoHint.innerText = dict.logoHint;
  const btnSaveLogo = document.getElementById("btn-save-logo-setting");
  if (btnSaveLogo) btnSaveLogo.innerText = dict.btnSaveLogo;
  const btnDeleteLogo = document.getElementById("btn-delete-logo-setting");
  if (btnDeleteLogo) btnDeleteLogo.innerText = dict.btnDeleteLogo;

  // Menu Editor
  const segProducts = document.getElementById("i18n-seg-products");
  if (segProducts) segProducts.innerText = dict.segProducts || "餐點";
  const segOptions = document.getElementById("i18n-seg-options");
  if (segOptions) segOptions.innerText = dict.segOptions || "客製選項";

  const menuCatT = document.getElementById("i18n-menu-cat-title");
  if (menuCatT) menuCatT.innerText = dict.menuCatTitle;
  const menuCatS = document.getElementById("i18n-menu-cat-sub");
  if (menuCatS) menuCatS.innerText = dict.menuCatSub || "";

  const btnManageCats = document.getElementById("btn-menu-manage-cats");
  if (btnManageCats) {
    const label = btnManageCats.querySelector('span');
    if (label) label.innerText = dict.btnManageCategories;
  }
  const menuOrderTitle = document.getElementById("menu-order-title");
  if (menuOrderTitle) menuOrderTitle.textContent = dict.manageCategoriesTitle || "Sắp xếp hiển thị";
  const btnMenuOrderBackText = document.getElementById("btn-menu-order-back-text");
  if (btnMenuOrderBackText) btnMenuOrderBackText.textContent = dict.btnBack || "Quay lại";
  const tabletTipLabel = document.getElementById("tablet-tip-label");
  if (tabletTipLabel) tabletTipLabel.textContent = dict.tabletSortTipLabel || "Mẹo sắp xếp cho Tablet:";
  const tabletTipDesc = document.getElementById("tablet-tip-desc");
  if (tabletTipDesc) tabletTipDesc.textContent = dict.tabletSortTipDesc || "";
  const tabletModeBadge = document.getElementById("tablet-mode-badge");
  if (tabletModeBadge) tabletModeBadge.textContent = dict.posTouchModeBadge || "Chế độ cảm ứng POS";
  const btnMenuOrderRevertText = document.getElementById("btn-menu-order-revert-text");
  if (btnMenuOrderRevertText) btnMenuOrderRevertText.textContent = dict.btnRevertSort || "Khôi phục";
  const btnMenuOrderSaveText = document.getElementById("btn-menu-order-save-text");
  if (btnMenuOrderSaveText) btnMenuOrderSaveText.textContent = dict.btnSaveSortChanges || "Lưu thay đổi";
  const bcMgmt = document.getElementById("menu-order-bc-mgmt");
  if (bcMgmt) bcMgmt.textContent = dict.menuSortBreadcrumbMenu || "Quản lý thực đơn";
  const bcDining = document.getElementById("menu-order-bc-dining");
  if (bcDining) bcDining.textContent = dict.menuSortBreadcrumbDineTakeaway || "Bàn / Mang đi";
  const btnManageClose = document.getElementById("btn-menu-manage-close");
  if (btnManageClose) btnManageClose.innerText = dict.btnCloseManager;
  const btnAddCatTop = document.getElementById("btn-menu-add-cat-top");
  if (btnAddCatTop) btnAddCatTop.innerText = dict.btnAddCategory;
  const btnCatDel = document.getElementById("btn-category-delete");
  if (btnCatDel) {
    if (btnCatDel.classList.contains("cat-title-action-btn")) {
      btnCatDel.setAttribute("title", dict.btnCatDelete || dict.btnCategoryDelete || "刪除分類");
      btnCatDel.setAttribute("aria-label", dict.btnCatDelete || dict.btnCategoryDelete || "刪除分類");
    } else {
      btnCatDel.innerHTML = `${(typeof POS_SVG !== 'undefined' && POS_SVG.trash) || ''} <span>${dict.btnCategoryDelete}</span>`;
    }
  }
  const btnCatRen = document.getElementById("btn-category-rename");
  if (btnCatRen) {
    if (btnCatRen.classList.contains("cat-title-action-btn")) {
      btnCatRen.setAttribute("title", dict.btnCatRename || dict.btnCategoryRename || "重新命名");
      btnCatRen.setAttribute("aria-label", dict.btnCatRename || dict.btnCategoryRename || "重新命名");
    } else {
      btnCatRen.innerHTML = `${(typeof POS_SVG !== 'undefined' && POS_SVG.edit) || ''} <span>${dict.btnCategoryRename}</span>`;
    }
  }
  const addCatModT = document.getElementById("i18n-add-cat-modal-title");
  if (addCatModT) addCatModT.innerText = dict.addCategoryModalTitle;
  const addCatLblN = document.getElementById("i18n-add-cat-label-name");
  if (addCatLblN) addCatLblN.innerText = dict.categoryNameLabel;
  const addCatInpN = document.getElementById("add-cat-input-name");
  if (addCatInpN) addCatInpN.placeholder = dict.categoryNamePlaceholder;
  const addCatLblSN = document.getElementById("i18n-add-cat-label-short-name");
  if (addCatLblSN) addCatLblSN.innerText = dict.categoryShortNameLabel;
  const addCatInpSN = document.getElementById("add-cat-input-short-name");
  if (addCatInpSN) addCatInpSN.placeholder = dict.categoryShortNamePlaceholder;
  const addCatLblT = document.getElementById("i18n-add-cat-label-type");
  if (addCatLblT) addCatLblT.innerText = dict.categoryTypeLabel;
  const addCatOptCat = document.getElementById("i18n-add-cat-opt-catalog");
  if (addCatOptCat) addCatOptCat.innerText = dict.categoryTypeCatalog;
  const addCatOptMod = document.getElementById("i18n-add-cat-opt-modifier");
  if (addCatOptMod) addCatOptMod.innerText = dict.categoryTypeModifier;
  const addCatOptCust = document.getElementById("i18n-add-cat-opt-customization");
  if (addCatOptCust) addCatOptCust.innerText = dict.categoryTypeCustomization;
  const addCatCustLbl = document.getElementById("i18n-add-cat-customization-label");
  if (addCatCustLbl) addCatCustLbl.innerText = dict.allowCustomizationLabel;
  const addCatCustDesc = document.getElementById("i18n-add-cat-customization-desc");
  if (addCatCustDesc) addCatCustDesc.innerText = dict.allowCustomizationDesc;
  const allowCustLbl = document.getElementById("i18n-allow-customization-label");
  if (allowCustLbl) allowCustLbl.innerText = dict.allowCustomizationLabel;
  const allowCustDesc = document.getElementById("i18n-allow-customization-desc");
  if (allowCustDesc) allowCustDesc.innerText = dict.allowCustomizationDesc;
  const btnAddCatCnf = document.getElementById("btn-add-cat-confirm");
  if (btnAddCatCnf) btnAddCatCnf.innerText = dict.btnConfirm || "確認";
  const btnAddCatCan = document.getElementById("btn-add-cat-cancel");
  if (btnAddCatCan) btnAddCatCan.innerText = dict.btnCancel || "取消";
  const menuEdT = document.getElementById("menu-editor-title");
  if (menuEdT && (typeof currentMenuData === 'undefined' || !currentMenuData || typeof activeCategoryIndex === 'undefined' || activeCategoryIndex < 0)) menuEdT.innerText = dict.menuEditorTitle;
  const menuEdS = document.getElementById("i18n-menu-edit-sub");
  if (menuEdS) menuEdS.innerText = dict.menuEditSub;
  const btnMenuAdd = document.getElementById("btn-menu-add-item");
  const btnMenuAddText = document.getElementById("i18n-btn-add-item-text");
  if (btnMenuAddText) btnMenuAddText.innerText = dict.btnMenuAddItem;
  else if (btnMenuAdd) btnMenuAdd.innerText = dict.btnMenuAddItem;
  const btnCreateUnifiedText = document.getElementById("i18n-btn-create-unified-text");
  if (btnCreateUnifiedText) {
    const curCat = (typeof currentMenuData !== 'undefined' && currentMenuData && typeof activeCategoryIndex !== 'undefined' && activeCategoryIndex >= 0) ? currentMenuData[activeCategoryIndex] : null;
    const isFlavor = curCat && (typeof isCustomizationCategory === 'function' ? isCustomizationCategory(curCat) : (curCat.type === 'order_customization' || curCat.id === 'sec-flavor'));
    const isCombo = curCat && (typeof isComboCategory === 'function' && isComboCategory(curCat));
    btnCreateUnifiedText.innerText = isFlavor
      ? (dict.btnMenuAddCustomGroup || "新增客製化分組")
      : isCombo
      ? (dict.btnCreateComboWizard || "建立特惠套餐")
      : (dict.btnMenuAddItem || "新增餐點");
  }
  const btnCatRename = document.getElementById("btn-category-rename");
  if (btnCatRename) {
    if (typeof btnCatRename.setAttribute === "function") {
      btnCatRename.setAttribute("title", dict.btnCatRename || dict.btnCategoryRename || "重新命名");
      btnCatRename.setAttribute("aria-label", dict.btnCatRename || dict.btnCategoryRename || "重新命名");
    } else {
      btnCatRename.title = dict.btnCatRename || dict.btnCategoryRename || "重新命名";
    }
  }
  const btnCatDelete = document.getElementById("btn-category-delete");
  if (btnCatDelete) {
    if (typeof btnCatDelete.setAttribute === "function") {
      btnCatDelete.setAttribute("title", dict.btnCatDelete || dict.btnCategoryDelete || "刪除分類");
      btnCatDelete.setAttribute("aria-label", dict.btnCatDelete || dict.btnCategoryDelete || "刪除分類");
    } else {
      btnCatDelete.title = dict.btnCatDelete || dict.btnCategoryDelete || "刪除分類";
    }
  }
  const btnMenuCreateType = document.getElementById("i18n-btn-create-type-text");
  if (btnMenuCreateType) btnMenuCreateType.innerText = dict.btnMenuCreateType;
  const createTypeT = document.getElementById("i18n-create-type-title");
  if (createTypeT) createTypeT.innerText = dict.createTypeModalTitle;
  const createTypeS = document.getElementById("i18n-create-type-sub");
  if (createTypeS) createTypeS.innerText = dict.createTypeModalSub;
  const tStdTitle = document.getElementById("i18n-type-std-title");
  if (tStdTitle) tStdTitle.innerText = dict.createTypeStandardTitle;
  const tStdDesc = document.getElementById("i18n-type-std-desc");
  if (tStdDesc) tStdDesc.innerText = dict.createTypeStandardDesc;
  const tModTitle = document.getElementById("i18n-type-mod-title");
  if (tModTitle) tModTitle.innerText = dict.createTypeModifiersTitle;
  const tModDesc = document.getElementById("i18n-type-mod-desc");
  if (tModDesc) tModDesc.innerText = dict.createTypeModifiersDesc;
  const t1Title = document.getElementById("i18n-type-1-title");
  if (t1Title) t1Title.innerText = dict.createType1Title;
  const t1Desc = document.getElementById("i18n-type-1-desc");
  if (t1Desc) t1Desc.innerText = dict.createType1Desc;
  const t3Title = document.getElementById("i18n-type-3-title");
  if (t3Title) t3Title.innerText = dict.createType3Title;
  const t3Desc = document.getElementById("i18n-type-3-desc");
  if (t3Desc) t3Desc.innerText = dict.createType3Desc;
  const btnCreationTypeClose = document.getElementById("btn-creation-type-close");
  if (btnCreationTypeClose) btnCreationTypeClose.innerText = dict.btnClose || "關閉";

  document.querySelectorAll("#itemModifiersModal .item-modifiers-close-btn, #itemDetailModal .item-detail-modal-close-btn").forEach(button => {
    const label = button.classList.contains("item-modifiers-close-btn") ? dict.btnBack : dict.btnClose;
    button.setAttribute("aria-label", label);
    button.setAttribute("title", `${label} (Esc)`);
  });

  // Item Modifiers Modal (Unified Library Assignment)
  const itemModT = document.getElementById("item-modifiers-modal-title");
  if (itemModT) itemModT.innerText = dict.itemModifiersModalTitle;
  const itemModS = document.getElementById("item-modifiers-modal-sub");
  if (itemModS) itemModS.innerText = dict.itemModifiersModalSub;
  const btnGotoCustom = document.getElementById("btn-goto-customizations");
  if (btnGotoCustom) btnGotoCustom.innerText = dict.itemModCreateGroup;
  const btnItemModCan = document.getElementById("btn-item-mod-cancel");
  if (btnItemModCan) btnItemModCan.innerText = dict.btnCancel;
  const btnItemModSv = document.getElementById("btn-item-mod-save");
  if (btnItemModSv) btnItemModSv.innerText = dict.btnItemModSave || dict.btnSaveModifiers;

  if (typeof updateMenuSaveState === "function") updateMenuSaveState();
  if (typeof renderComboWizard === "function" && document.getElementById('bundle-wizard')?.style.display === 'flex') renderComboWizard();
  const menuHelp = document.getElementById("menu-help-toggle");
  if (menuHelp) menuHelp.setAttribute("aria-label", dict.menuHelp);
  const menuPrompt = document.getElementById("i18n-menu-select-prompt");
  if (menuPrompt) menuPrompt.innerText = dict.menuSelectPrompt;
  [
    ['i18n-menu-workspace-title', 'menuWorkspaceTitle'],
    ['i18n-menu-workspace-sub', 'menuWorkspaceSub'],
    ['i18n-menu-loading', 'menuLoading'],
    ['menu-filter-label', 'filterLabel'],
    ['filter-all-label', 'filterAll'],
    ['filter-instock-label', 'filterInStock'],
    ['filter-oos-label', 'filterOutOfStock'],
    ['menu-footer-sync-status', 'menuFooterPosSync']
  ].forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = dict[key];
  });
  const searchInput = document.getElementById('menu-items-search-input');
  if (searchInput) searchInput.setAttribute('placeholder', dict.menuSearchPlaceholder || '');
  document.getElementById('menu-mode-tabs')?.setAttribute('aria-label', dict.menuModeLabel);

  // Image Modal
  const imgModT = document.getElementById("image-modal-title");
  if (imgModT && (typeof currentImageItemName === 'undefined' || !currentImageItemName)) imgModT.innerText = dict.imageModalTitle;
  const btnImgSel = document.getElementById("btn-image-select");
  if (btnImgSel) btnImgSel.innerText = dict.btnImageSelect;
  const btnImgDel = document.getElementById("btn-delete-image");
  if (btnImgDel) btnImgDel.innerText = dict.btnImageDelete;
  const btnImgCls = document.getElementById("btn-image-close");
  if (btnImgCls) btnImgCls.innerText = dict.btnClose;

  // Stock Modal
  const stkModT = document.getElementById("stock-modal-title");
  if (stkModT) stkModT.innerText = dict.stockModalTitle;
  const stkLblSt = document.getElementById("i18n-stock-label-status");
  if (stkLblSt) stkLblSt.innerText = dict.stockLabelStatus;
  const stkOptIn = document.getElementById("stock-opt-in-stock");
  if (stkOptIn) stkOptIn.innerText = dict.stockOptInStock;
  const stkOptOut = document.getElementById("stock-opt-out-stock");
  if (stkOptOut) stkOptOut.innerText = dict.stockOptOutOfStock;
  const stkLblDur = document.getElementById("i18n-stock-label-duration");
  if (stkLblDur) stkLblDur.innerText = dict.stockLabelDuration;
  const stkOptTd = document.getElementById("stock-opt-today");
  if (stkOptTd) stkOptTd.innerText = dict.stockOptToday;
  const stkOptMd = document.getElementById("stock-opt-multiple-days");
  if (stkOptMd) stkOptMd.innerText = dict.stockOptMultipleDays;
  const stkOptInd = document.getElementById("stock-opt-indefinite");
  if (stkOptInd) stkOptInd.innerText = dict.stockOptIndefinite;
  const stkLblDt = document.getElementById("i18n-stock-label-date");
  if (stkLblDt) stkLblDt.innerText = dict.stockLabelDate;
  const btnStkSv = document.getElementById("btn-stock-save");
  if (btnStkSv) btnStkSv.innerText = dict.btnStockSave;
  const btnStkCan = document.getElementById("btn-stock-cancel");
  if (btnStkCan) btnStkCan.innerText = dict.btnCancel;
  [
    ['stock-drawer-hint', 'stockDrawerHint'],
    ['stock-today-hint', 'stockTodayHint'],
    ['stock-date-choice-hint', 'stockDateChoiceHint'],
    ['stock-indefinite-hint', 'stockIndefiniteHint'],
    ['stock-date-hint', 'stockDateHint'],
    ['stock-linked-notice', 'stockLinkedNotice'],
    ['btn-stock-restore', 'stockRestore']
  ].forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = dict[key];
  });
  document.getElementById('btn-stock-close')?.setAttribute('aria-label', dict.btnClose);
  if (typeof updateStockSaveState === 'function') updateStockSaveState();

  // Dine-in Settings
  const setDineInT = document.getElementById("i18n-setting-dinein-title");
  if (setDineInT) setDineInT.innerText = dict.settingDineInTitle;
  const setDineInS = document.getElementById("i18n-setting-dinein-sub");
  if (setDineInS) setDineInS.innerText = dict.settingDineInSub;
  const btnSaveDineIn = document.getElementById("btn-save-dinein-setting");
  if (btnSaveDineIn) btnSaveDineIn.innerText = dict.btnSaveDineInSetting;
  const modeDineInTT = document.getElementById("i18n-mode-dinein-true-title");
  if (modeDineInTT) modeDineInTT.innerText = dict.settingDineInTrueTitle;
  const modeDineInTS = document.getElementById("i18n-mode-dinein-true-sub");
  if (modeDineInTS) modeDineInTS.innerText = dict.settingDineInTrueSub;
  const modeDineInFT = document.getElementById("i18n-mode-dinein-false-title");
  if (modeDineInFT) modeDineInFT.innerText = dict.settingDineInFalseTitle;
  const modeDineInFS = document.getElementById("i18n-mode-dinein-false-sub");
  if (modeDineInFS) modeDineInFS.innerText = dict.settingDineInFalseSub;

  const featLockT = document.getElementById("i18n-feature-locked-title");
  if (featLockT) featLockT.innerText = dict.featureLockedTitle;
  const featLockD = document.getElementById("i18n-feature-locked-desc");
  if (featLockD) featLockD.innerText = dict.featureLockedDesc;
  const btnContUpgTxt = document.getElementById("i18n-btn-contact-upgrade-text");
  if (btnContUpgTxt) {
    btnContUpgTxt.innerText = dict.btnContactUpgrade;
  } else {
    const btnContUpg = document.getElementById("i18n-btn-contact-upgrade");
    if (btnContUpg) btnContUpg.innerText = dict.btnContactUpgrade;
  }

  // Thermal Printer Settings DOM mappings
  const setPrnT = document.getElementById("i18n-setting-printer-title");
  if (setPrnT) setPrnT.innerText = dict.settingPrinterTitle;
  const setPrnS = document.getElementById("i18n-setting-printer-sub");
  if (setPrnS) setPrnS.innerText = dict.settingPrinterSub;
  const prnAutoT = document.getElementById("i18n-printer-autoprint-title");
  if (prnAutoT) prnAutoT.innerText = dict.printerAutoPrintTitle;
  const prnAutoD = document.getElementById("i18n-printer-autoprint-desc");
  if (prnAutoD) prnAutoD.innerText = dict.printerAutoPrintDesc;
  const prnModeT = document.getElementById("i18n-printer-mode-title");
  if (prnModeT) prnModeT.innerText = dict.printModeTitle;
  const prnModeS = document.getElementById("i18n-printer-mode-sub");
  if (prnModeS) prnModeS.innerText = dict.printModeSub;
  const prnAutoTitle = document.getElementById("i18n-print-mode-auto-title");
  if (prnAutoTitle) prnAutoTitle.innerText = dict.printModeAutoTitle;
  const prnAutoDesc = document.getElementById("i18n-print-mode-auto-desc");
  if (prnAutoDesc) prnAutoDesc.innerText = dict.printModeAutoDesc;
  const prnAutoAcceptTitle = document.getElementById("i18n-print-mode-auto-accept-title");
  if (prnAutoAcceptTitle) prnAutoAcceptTitle.innerText = dict.printModeAutoAcceptTitle;
  const prnAutoAcceptDesc = document.getElementById("i18n-print-mode-auto-accept-desc");
  if (prnAutoAcceptDesc) prnAutoAcceptDesc.innerText = dict.printModeAutoAcceptDesc;
  const prnManualTitle = document.getElementById("i18n-print-mode-manual-title");
  if (prnManualTitle) prnManualTitle.innerText = dict.printModeManualTitle;
  const prnManualDesc = document.getElementById("i18n-print-mode-manual-desc");
  if (prnManualDesc) prnManualDesc.innerText = dict.printModeManualDesc;

  // Printer Usage Guide DOM mappings
  const gTitle = document.getElementById("i18n-printer-guide-title");
  if (gTitle) gTitle.innerText = dict.printerGuideTitle;
  const gSub = document.getElementById("i18n-printer-guide-sub");
  if (gSub) gSub.innerText = dict.printerGuideSub;
  const gModeT = document.getElementById("i18n-printer-guide-mode-title");
  if (gModeT) gModeT.innerText = dict.printerGuideModeTitle;
  const gModeAutoT = document.getElementById("i18n-printer-guide-mode-auto-title");
  if (gModeAutoT) gModeAutoT.innerText = dict.printerGuideModeAutoTitle;
  const gModeAutoD = document.getElementById("i18n-printer-guide-mode-auto-desc");
  if (gModeAutoD) gModeAutoD.innerText = dict.printerGuideModeAutoDesc;
  const gModeAutoAcceptT = document.getElementById("i18n-printer-guide-mode-auto-accept-title");
  if (gModeAutoAcceptT) gModeAutoAcceptT.innerText = dict.printModeAutoAcceptTitle;
  const gModeAutoAcceptD = document.getElementById("i18n-printer-guide-mode-auto-accept-desc");
  if (gModeAutoAcceptD) gModeAutoAcceptD.innerText = dict.printerGuideModeAutoAcceptDesc;
  const gModeManualT = document.getElementById("i18n-printer-guide-mode-manual-title");
  if (gModeManualT) gModeManualT.innerText = dict.printerGuideModeManualTitle;
  const gModeManualD = document.getElementById("i18n-printer-guide-mode-manual-desc");
  if (gModeManualD) gModeManualD.innerText = dict.printerGuideModeManualDesc;
  const gLevelsT = document.getElementById("i18n-printer-guide-levels-title");
  if (gLevelsT) gLevelsT.innerText = dict.printerGuideLevelsTitle;
  const gLevelFullT = document.getElementById("i18n-printer-guide-level-full-title");
  if (gLevelFullT) gLevelFullT.innerText = dict.printerGuideLevelFullTitle;
  const gLevelFullD = document.getElementById("i18n-printer-guide-level-full-desc");
  if (gLevelFullD) gLevelFullD.innerText = dict.printerGuideLevelFullDesc;
  const gLevelBillT = document.getElementById("i18n-printer-guide-level-bill-title");
  if (gLevelBillT) gLevelBillT.innerText = dict.printerGuideLevelBillTitle;
  const gLevelBillD = document.getElementById("i18n-printer-guide-level-bill-desc");
  if (gLevelBillD) gLevelBillD.innerText = dict.printerGuideLevelBillDesc;
  const gLevelSingleT = document.getElementById("i18n-printer-guide-level-single-title");
  if (gLevelSingleT) gLevelSingleT.innerText = dict.printerGuideLevelSingleTitle;
  const gLevelSingleD = document.getElementById("i18n-printer-guide-level-single-desc");
  if (gLevelSingleD) gLevelSingleD.innerText = dict.printerGuideLevelSingleDesc;
  const gLevelCustomT = document.getElementById("i18n-printer-guide-level-custom-title");
  if (gLevelCustomT) gLevelCustomT.innerText = dict.printerGuideLevelCustomTitle;
  const gLevelCustomD = document.getElementById("i18n-printer-guide-level-custom-desc");
  if (gLevelCustomD) gLevelCustomD.innerText = dict.printerGuideLevelCustomDesc;
  const gHwT = document.getElementById("i18n-printer-guide-hardware-title");
  if (gHwT) gHwT.innerText = dict.printerGuideHardwareTitle;
  const gHwCashier = document.getElementById("i18n-printer-guide-hw-cashier");
  if (gHwCashier) gHwCashier.innerText = dict.printerGuideHwCashier;
  const gHwKitchen = document.getElementById("i18n-printer-guide-hw-kitchen");
  if (gHwKitchen) gHwKitchen.innerText = dict.printerGuideHwKitchen;
  ['Title', 'BillHeading', 'Receipt', 'LabelHeading', 'Label', 'ReceiptCaption', 'LabelCaption'].forEach(suffix => {
    const el = document.getElementById('printer-guide-align-' + suffix);
    if (el) el.innerText = dict['printerGuideAlign' + suffix];
  });
  const printerSaveStatus = document.getElementById('printer-save-status');
  document.querySelectorAll('.i18n-printer-feed-before-cut').forEach(el => { el.textContent = dict.printerFeedBeforeCut || el.textContent; });
  if (printerSaveStatus) printerSaveStatus.textContent = dict[printerSaveStatus.dataset?.state === 'error' ? 'printerSaveFailed' : printerSaveStatus.dataset?.state === 'saved' ? 'printerSavedLocally' : 'printerAutoSaveHint'];
  const gHwTest = document.getElementById("i18n-printer-guide-hw-test");
  if (gHwTest) gHwTest.innerText = dict.printerGuideHwTest;
  const btnPGuide = document.getElementById("i18n-btn-printer-guide");
  if (btnPGuide) btnPGuide.innerText = dict.btnPrinterGuide;
  const btnCloseG = document.getElementById("i18n-btn-close-guide");
  if (btnCloseG) btnCloseG.innerText = dict.btnCloseGuide;

  if (typeof refreshOrderDetail === "function") refreshOrderDetail();
  window.PosOrderDetailDialogs?.refresh();

  const prnCashT = document.getElementById("i18n-printer-cashier-title");
  if (prnCashT) prnCashT.innerText = dict.printerCashierTitle;
  const prnCashD = document.getElementById("i18n-printer-cashier-desc");
  if (prnCashD) prnCashD.innerText = dict.printerCashierDesc;
  const prnKitT = document.getElementById("i18n-printer-kitchen-title");
  if (prnKitT) prnKitT.innerText = dict.printerKitchenTitle;
  const prnKitD = document.getElementById("i18n-printer-kitchen-desc");
  if (prnKitD) prnKitD.innerText = dict.printerKitchenDesc;
  const btnSvPrn = document.getElementById("i18n-btn-save-printer-settings");
  if (btnSvPrn) btnSvPrn.innerText = dict.btnSavePrinterSettings;

  // Bluetooth & Interface DOM Labels
  const labelsEnable = document.querySelectorAll(".i18n-printer-enable-lbl");
  labelsEnable.forEach(el => el.innerText = dict.printerEnableLabel);

  const optsBtPlaceholder = document.querySelectorAll(".i18n-opt-bt-placeholder");
  optsBtPlaceholder.forEach(el => el.innerText = dict.printerBtDevicePlaceholder);

  const labelsInterface = document.querySelectorAll(".i18n-printer-interface-lbl");
  labelsInterface.forEach(el => el.innerText = dict.printerInterfaceLabel);

  const labelsBt = document.querySelectorAll(".i18n-printer-bt-lbl");
  labelsBt.forEach(el => el.innerText = dict.printerBtDeviceLabel);

  const btRefreshBtns = document.querySelectorAll(".i18n-printer-bt-refresh");
  btRefreshBtns.forEach(el => el.innerText = dict.printerBtRefreshBtn);

  const labelsIp = document.querySelectorAll(".i18n-printer-ip-lbl");
  labelsIp.forEach(el => el.innerText = dict.printerIpLabel);

  const labelsPaper = document.querySelectorAll(".i18n-printer-paper-lbl");
  labelsPaper.forEach(el => el.innerText = dict.printerPaperLabel);

  const optNets = document.querySelectorAll(".i18n-opt-network");
  optNets.forEach(el => el.innerText = dict.printerInterfaceNetwork);

  const optBts = document.querySelectorAll(".i18n-opt-bluetooth");
  optBts.forEach(el => el.innerText = dict.printerInterfaceBluetooth);

  const optP80s = document.querySelectorAll(".i18n-opt-p80");
  optP80s.forEach(el => el.innerText = dict.printerPaper80);

  const optP58s = document.querySelectorAll(".i18n-opt-p58");
  optP58s.forEach(el => el.innerText = dict.printerPaper58);

  // Protocol & TSPL Labels
  const labelsProto = document.querySelectorAll(".i18n-printer-protocol-lbl");
  labelsProto.forEach(el => el.innerText = dict.printerProtocolLabel);

  const optEscs = document.querySelectorAll(".i18n-opt-escpos");
  optEscs.forEach(el => el.innerText = dict.printerOptEscPos);

  const optTspls = document.querySelectorAll(".i18n-opt-tspl");
  optTspls.forEach(el => el.innerText = dict.printerOptTspl);

  const labelsTsplSize = document.querySelectorAll(".i18n-printer-tspl-size-lbl");
  labelsTsplSize.forEach(el => el.innerText = dict.printerTsplSizeLabel);

  const optTspl100s = document.querySelectorAll(".i18n-opt-tspl-100x150");
  optTspl100s.forEach(el => el.innerText = dict.printerOptTspl100x150);

  const optTspl76s = document.querySelectorAll(".i18n-opt-tspl-76x130");
  optTspl76s.forEach(el => el.innerText = dict.printerOptTspl76x130);

  const optTspl50s = document.querySelectorAll(".i18n-opt-tspl-50x30");
  optTspl50s.forEach(el => el.innerText = dict.printerOptTspl50x30);

  const optTspl40s = document.querySelectorAll(".i18n-opt-tspl-40x30");
  optTspl40s.forEach(el => el.innerText = dict.printerOptTspl40x30);

  const optTsplCustoms = document.querySelectorAll(".i18n-opt-tspl-custom");
  optTsplCustoms.forEach(el => el.innerText = dict.printerOptTsplCustom);

  const labelsTsplW = document.querySelectorAll(".i18n-printer-tspl-width-lbl");
  labelsTsplW.forEach(el => el.innerText = dict.printerTsplWidthLabel);

  const labelsTsplH = document.querySelectorAll(".i18n-printer-tspl-height-lbl");
  labelsTsplH.forEach(el => el.innerText = dict.printerTsplHeightLabel);

  const labelsTsplMode = document.querySelectorAll(".i18n-printer-tspl-mode-lbl");
  labelsTsplMode.forEach(el => el.innerText = dict.printerTsplModeLabel);

  const optTsplModSums = document.querySelectorAll(".i18n-opt-tspl-mode-summary");
  optTsplModSums.forEach(el => el.innerText = dict.printerOptTsplModeSummary);

  const optTsplModIts = document.querySelectorAll(".i18n-opt-tspl-mode-items");
  optTsplModIts.forEach(el => el.innerText = dict.printerOptTsplModeItems);

  const labelsTsplDpi = document.querySelectorAll(".i18n-printer-tspl-dpi-lbl");
  labelsTsplDpi.forEach(el => el.innerText = dict.printerTsplDpiLabel);

  const optTsplDpi203s = document.querySelectorAll(".i18n-opt-tspl-dpi-203");
  optTsplDpi203s.forEach(el => el.innerText = dict.printerOptTsplDpi203);

  const optTsplDpi300s = document.querySelectorAll(".i18n-opt-tspl-dpi-300");
  optTsplDpi300s.forEach(el => el.innerText = dict.printerOptTsplDpi300);

  const labelsTsplXOff = document.querySelectorAll(".i18n-printer-tspl-x-offset-lbl");
  labelsTsplXOff.forEach(el => el.innerText = dict.printerTsplXOffsetLabel);

  const labelsTsplYOff = document.querySelectorAll(".i18n-printer-tspl-y-offset-lbl");
  labelsTsplYOff.forEach(el => el.innerText = dict.printerTsplYOffsetLabel);

  const labelsTestPrint = document.querySelectorAll(".i18n-btn-test-print");
  labelsTestPrint.forEach(el => el.innerText = dict.btnTestPrint);

  // Store Pairing DOM mappings
  const setPairT = document.getElementById("i18n-setting-pairing-title");
  if (setPairT) setPairT.innerText = dict.settingPairingTitle;
  const setPairS = document.getElementById("i18n-setting-pairing-sub");
  if (setPairS) setPairS.innerText = dict.settingPairingSub;
  const pairTLbl = document.getElementById("i18n-pairing-tenant-label");
  if (pairTLbl) pairTLbl.innerText = dict.pairingTenantLabel;
  const pairStLbl = document.getElementById("i18n-pairing-status-label");
  if (pairStLbl) pairStLbl.innerText = dict.pairingStatusLabel;
  const pairStConn = document.getElementById("i18n-pairing-status-connected");
  if (pairStConn) pairStConn.innerText = dict.pairingStatusConnected;
  document.querySelectorAll("[data-store-pin-i18n]").forEach(el => {
    el.textContent = t(el.dataset.storePinI18n);
  });
  if (typeof renderStorePinChangeState === "function") renderStorePinChangeState();
  if (typeof renderAISettings === "function") renderAISettings();
  const unlT = document.getElementById("i18n-unlink-title");
  if (unlT) unlT.innerText = dict.unlinkTitle;
  const unlD = document.getElementById("i18n-unlink-desc");
  if (unlD) unlD.innerText = dict.unlinkDesc;
  const btnUnlSt = document.getElementById("i18n-btn-unlink-store");
  if (btnUnlSt) btnUnlSt.innerText = dict.btnUnlinkStore;

  const logoutT = document.getElementById("i18n-pos-logout-title");
  if (logoutT) logoutT.innerText = dict.posLogoutTitle;
  const logoutD = document.getElementById("i18n-pos-logout-desc");
  if (logoutD) logoutD.innerText = dict.posLogoutDesc;
  const btnLogout = document.getElementById("i18n-btn-pos-logout");
  if (btnLogout) btnLogout.innerText = dict.btnPosLogout;

  // Store Activation Modal DOM mappings
  const actModT = document.getElementById("i18n-modal-activation-title");
  if (actModT) actModT.innerText = dict.modalActivationTitle;
  const actModS = document.getElementById("i18n-modal-activation-sub");
  if (actModS) actModS.innerText = dict.modalActivationSub;
  const actTLbl = document.getElementById("i18n-activation-tenant-label");
  if (actTLbl) actTLbl.innerText = dict.activationTenantLabel;
  const actInpT = document.getElementById("activation-tenant-id");
  if (actInpT) actInpT.placeholder = dict.activationTenantPlaceholder;
  const actPLbl = document.getElementById("i18n-activation-pin-label");
  if (actPLbl) actPLbl.innerText = dict.activationPinLabel;
  const actInpP = document.getElementById("activation-pin");
  if (actInpP) actInpP.placeholder = dict.activationPinPlaceholder;
  const btnActTxt = document.getElementById("i18n-btn-submit-activation-text");
  if (btnActTxt) btnActTxt.innerText = dict.btnSubmitActivation;
  if (typeof applyActivationModalTexts === "function") {
    applyActivationModalTexts();
  }

  // Bundle Editor Modal DOM mappings
  const bndlModT = document.getElementById("i18n-bundle-modal-title");
  if (bndlModT) bndlModT.innerText = dict.modalBundleTitle;
  const bndlModS = document.getElementById("i18n-bundle-modal-sub");
  if (bndlModS) bndlModS.innerText = dict.modalBundleSub;
  const bndlGrpT = document.getElementById("i18n-bundle-groups-title");
  if (bndlGrpT) bndlGrpT.innerText = dict.bundleGroupListTitle;
  const btnAddBndlG = document.getElementById("i18n-btn-add-bundle-group");
  if (btnAddBndlG) btnAddBndlG.innerText = dict.btnAddBundleGroup;
  const btnDelBndlC = document.getElementById("i18n-btn-delete-bundle-config");
  if (btnDelBndlC) btnDelBndlC.innerText = dict.btnRemoveBundleConfig;
  const btnBndlCancel = document.getElementById("i18n-btn-bundle-cancel");
  if (btnBndlCancel) btnBndlCancel.innerText = dict.btnBundleCancel;
  const btnBndlSave = document.getElementById("i18n-btn-bundle-save");
  if (btnBndlSave) btnBndlSave.innerText = dict.btnBundleSave;
  const bndlTipT = document.getElementById("i18n-bundle-tip-title");
  if (bndlTipT) bndlTipT.innerText = dict.bundleTipTitle;
  const bndlTipD = document.getElementById("i18n-bundle-tip-desc");
  if (bndlTipD) bndlTipD.innerText = dict.bundleTipDesc;
  const bndlDangerT = document.getElementById("i18n-bundle-danger-title");
  if (bndlDangerT) bndlDangerT.innerText = dict.bundleDangerZoneTitle;
  const bndlDangerD = document.getElementById("i18n-bundle-danger-desc");
  if (bndlDangerD) bndlDangerD.innerText = dict.bundleDangerZoneDesc;
  const bndlGrdB = document.getElementById("i18n-btn-bundle-guide");
  if (bndlGrdB) bndlGrdB.innerText = dict.btnBundleGuide;
  const bndlSbG = document.getElementById("i18n-btn-bundle-sidebar-guide");
  if (bndlSbG) bndlSbG.innerText = dict.btnBundleSidebarGuide;
  const bndlGMTitle = document.getElementById("i18n-bundle-guide-modal-title");
  if (bndlGMTitle) bndlGMTitle.innerText = dict.bundleGuideModalTitle;
  const bndlGMSub = document.getElementById("i18n-bundle-guide-modal-sub");
  if (bndlGMSub) bndlGMSub.innerText = dict.bundleGuideModalSub;
  const bndlGWhatTag = document.getElementById("i18n-bundle-guide-what-tag");
  if (bndlGWhatTag) bndlGWhatTag.innerText = dict.bundleGuideWhatTag;
  const bndlGWhatT = document.getElementById("i18n-bundle-guide-what-title");
  if (bndlGWhatT) bndlGWhatT.innerText = dict.bundleGuideWhatTitle;
  const bndlGWhatD = document.getElementById("i18n-bundle-guide-what-desc");
  if (bndlGWhatD) bndlGWhatD.innerHTML = dict.bundleGuideWhatDesc;
  const bndlGStepsTag = document.getElementById("i18n-bundle-guide-steps-tag");
  if (bndlGStepsTag) bndlGStepsTag.innerText = dict.bundleGuideStepsTag;
  const bndlGStepsT = document.getElementById("i18n-bundle-guide-steps-title");
  if (bndlGStepsT) bndlGStepsT.innerText = dict.bundleGuideStepsTitle;
  const bndlGS1Tag = document.getElementById("i18n-bundle-guide-step1-tag");
  if (bndlGS1Tag) bndlGS1Tag.innerText = dict.bundleGuideStep1Tag;
  const bndlGS1T = document.getElementById("i18n-bundle-guide-step1-title");
  if (bndlGS1T) bndlGS1T.innerText = dict.bundleGuideStep1Title;
  const bndlGS1D = document.getElementById("i18n-bundle-guide-step1-desc");
  if (bndlGS1D) bndlGS1D.innerHTML = dict.bundleGuideStep1Desc;
  const bndlGS2Tag = document.getElementById("i18n-bundle-guide-step2-tag");
  if (bndlGS2Tag) bndlGS2Tag.innerText = dict.bundleGuideStep2Tag;
  const bndlGS2T = document.getElementById("i18n-bundle-guide-step2-title");
  if (bndlGS2T) bndlGS2T.innerText = dict.bundleGuideStep2Title;
  const bndlGS2D = document.getElementById("i18n-bundle-guide-step2-desc");
  if (bndlGS2D) bndlGS2D.innerHTML = dict.bundleGuideStep2Desc;
  const bndlGS3Tag = document.getElementById("i18n-bundle-guide-step3-tag");
  if (bndlGS3Tag) bndlGS3Tag.innerText = dict.bundleGuideStep3Tag;
  const bndlGS3T = document.getElementById("i18n-bundle-guide-step3-title");
  if (bndlGS3T) bndlGS3T.innerText = dict.bundleGuideStep3Title;
  const bndlGS3D = document.getElementById("i18n-bundle-guide-step3-desc");
  if (bndlGS3D) bndlGS3D.innerHTML = dict.bundleGuideStep3Desc;
  const bndlGExTag = document.getElementById("i18n-bundle-guide-examples-tag");
  if (bndlGExTag) bndlGExTag.innerText = dict.bundleGuideExamplesTag;
  const bndlGExT = document.getElementById("i18n-bundle-guide-examples-title");
  if (bndlGExT) bndlGExT.innerText = dict.bundleGuideExamplesTitle;
  const bndlEx1T = document.getElementById("i18n-bundle-ex1-title");
  if (bndlEx1T) bndlEx1T.innerText = dict.bundleEx1Title;
  const bndlEx1B = document.getElementById("i18n-bundle-ex1-badge");
  if (bndlEx1B) bndlEx1B.innerText = dict.bundleEx1Badge;
  const bndlEx1D = document.getElementById("i18n-bundle-ex1-desc");
  if (bndlEx1D) bndlEx1D.innerHTML = dict.bundleEx1Desc;
  const bndlEx2T = document.getElementById("i18n-bundle-ex2-title");
  if (bndlEx2T) bndlEx2T.innerText = dict.bundleEx2Title;
  const bndlEx2B = document.getElementById("i18n-bundle-ex2-badge");
  if (bndlEx2B) bndlEx2B.innerText = dict.bundleEx2Badge;
  const bndlEx2D = document.getElementById("i18n-bundle-ex2-desc");
  if (bndlEx2D) bndlEx2D.innerHTML = dict.bundleEx2Desc;
  const bndlEx3T = document.getElementById("i18n-bundle-ex3-title");
  if (bndlEx3T) bndlEx3T.innerText = dict.bundleEx3Title;
  const bndlEx3B = document.getElementById("i18n-bundle-ex3-badge");
  if (bndlEx3B) bndlEx3B.innerText = dict.bundleEx3Badge;
  const bndlEx3D = document.getElementById("i18n-bundle-ex3-desc");
  if (bndlEx3D) bndlEx3D.innerHTML = dict.bundleEx3Desc;
  const btnBndlGGotIt = document.getElementById("i18n-btn-bundle-guide-gotit");
  if (btnBndlGGotIt) btnBndlGGotIt.innerText = dict.btnBundleGuideGotIt;

  window.PosItemDetailForm?.refreshLanguage();
  const spanModSave = document.getElementById("i18n-btn-item-mod-save");
  if (spanModSave) spanModSave.innerText = dict.btnItemModSave || dict.btnSave || "完成設定";

  const btnMenuAiTranslateText = document.getElementById("i18n-btn-menu-ai-translate-text");
  if (btnMenuAiTranslateText) btnMenuAiTranslateText.innerText = dict.btnMenuAiTranslate;
  const itemI18nSectionTitle = document.getElementById("i18n-item-i18n-section-title");
  if (itemI18nSectionTitle) {
    itemI18nSectionTitle.innerText = typeof formatMenuI18nSectionTitle === "function"
      ? formatMenuI18nSectionTitle()
      : dict.itemI18nSectionTitle;
  }

}

window.I18N = I18N;

const originalStaffLanguageDOM = applyLanguageToDOM;
applyLanguageToDOM = function () {
  originalStaffLanguageDOM();
  document.querySelectorAll('[data-staff-i18n]').forEach(el=>{el.textContent=t(el.dataset.staffI18n);});
  const tableLabel=document.getElementById('table-editor-label');
  if (tableLabel) tableLabel.placeholder=t('tableNamePlaceholder');
  if (window.PaymentPOS && typeof PaymentPOS.translate === 'function') PaymentPOS.translate();
  if (typeof posHistoryController !== "undefined") posHistoryController?.syncContext();
};
