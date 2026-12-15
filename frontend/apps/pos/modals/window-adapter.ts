import {
  applyActivationModalTexts,
  closeBlabContactModal,
  closeBundleGuideModal,
  closePrinterGuideModal,
  closeStoreActivationModal,
  getActivationPinToggleSvg,
  getStoreActivationPinOnly,
  openBlabContactModal,
  openBundleGuideModal,
  openPrinterGuideModal,
  setPosBackgroundInert,
  setStoreActivationPinOnly,
  showStoreActivationModal,
  submitStoreActivation,
  syncActivationModalBranding,
  syncStoreActivationModalMode,
  toggleActivationPinVisibility,
} from './global-modals-controller';
import {
  cancelOrderFromReview,
  closeQuickStickerModal,
  completeOrderFromReview,
  confirmAction,
  fetchTenantMenuItems,
  getOrderBaseTime,
  getQuickStickerGroups,
  getQuickStickerOrderKey,
  initOrderDetailHeaderScroll,
  openQuickStickerModal,
  openReview,
  printQuickModifierOption,
  refreshOrderDetail,
  registerOrderModalEscHandler,
  reviewOpenChange,
  reviewOpenReject,
  setQuickStickerOrderKey,
  showModalFromTop,
} from './order-detail-controller';

export function installPosModalsWindowAdapter(): void {
  const root = (typeof globalThis !== 'undefined' ? globalThis : {}) as Record<string, unknown>;
  const win = (
    root.window && typeof root.window === 'object'
      ? root.window
      : typeof window !== 'undefined'
        ? window
        : root
  ) as Record<string, unknown>;

  const bindings: Record<string, unknown> = {
    showModalFromTop,
    initOrderDetailHeaderScroll,
    openReview,
    refreshOrderDetail,
    completeOrderFromReview,
    cancelOrderFromReview,
    getOrderBaseTime,
    fetchTenantMenuItems,
    reviewOpenChange,
    reviewOpenReject,
    confirmAction,
    openBlabContactModal,
    closeBlabContactModal,
    openPrinterGuideModal,
    closePrinterGuideModal,
    openBundleGuideModal,
    closeBundleGuideModal,
    getActivationPinToggleSvg,
    toggleActivationPinVisibility,
    syncActivationModalBranding,
    applyActivationModalTexts,
    setPosBackgroundInert,
    syncStoreActivationModalMode,
    showStoreActivationModal,
    closeStoreActivationModal,
    submitStoreActivation,
    openQuickStickerModal,
    closeQuickStickerModal,
    getQuickStickerGroups,
    printQuickModifierOption,
  };

  Object.assign(win, bindings);
  if (root && root !== win) {
    Object.assign(root, bindings);
  }

  for (const target of root && root !== win ? [win, root] : [win]) {
    Object.defineProperty(target, '__storeActivationPinOnly', {
      configurable: true,
      get: () => getStoreActivationPinOnly(),
      set: (v: boolean) => setStoreActivationPinOnly(v),
    });
    Object.defineProperty(target, 'quickStickerOrderKey', {
      configurable: true,
      get: () => getQuickStickerOrderKey(),
      set: (v: string | null) => setQuickStickerOrderKey(v),
    });
  }

  registerOrderModalEscHandler();
  // Pre-fetch menu items for instant modal responsiveness
  void fetchTenantMenuItems();
}

installPosModalsWindowAdapter();
