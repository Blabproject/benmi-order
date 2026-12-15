import {
  captureReturnContext,
  dismissNewAlert,
  dismissReviewModal,
  finishReviewFlow,
  formatAlertAppendOrderLabel,
  getAlertAppendState,
  getRemainingNewOrderKey,
  renderLiveOrderLists,
  reviewNextNewOrder,
  setDiningFilter,
  syncDiningFilterButtons,
  syncLiveDiningFilter,
  updateDiningFilterStats,
  updateNewAlert,
} from './alerts-and-flow';
import {
  captureLiveScrollPositions,
  initLiveMobileSwipe,
  initLiveMobileView,
  isLiveMobilePortrait,
  resetLiveScrollPositions,
  restoreLiveScrollPositions,
  setLiveMobileStation,
  syncLiveMobileView,
} from './mobile-view';
import {
  copyRawOrderContent,
  extractBundleFromItem,
  extractCustomerChanges,
  extractCustomizationsFromLines,
  extractFlavorSettings,
  formatContentHtml,
  formatLiveOrderTimeDisplay,
  getLegacyOrderReviewData,
  getOrderTableNumber,
  isOrderDineIn,
  isOrderMetadataText,
  renderBundleComponentsHtml,
  renderCustomizationsHtml,
  renderItemRowHtml,
  renderReviewGroupHtml,
  renderReviewLegacyPortionContent,
  renderReviewNoteHtml,
  reviewPortionNumber,
  toggleRawOrderViewer,
} from './order-helpers';
import {
  autoAcceptPendingOrders,
  markReadyFromReview,
  reviewAccept,
  reviewForceCancel,
  updateStatus,
} from './status-controller';
import { posLiveStore } from './store';
import type { LiveDiningFilter, LiveMobileStation, PosReturnContext } from './types';

export function installPosLiveWindowAdapter(): void {
  const root = (typeof globalThis !== 'undefined' ? globalThis : {}) as Record<string, unknown>;
  const win = (
    root.window && typeof root.window === 'object'
      ? root.window
      : typeof window !== 'undefined'
        ? window
        : root
  ) as Record<string, unknown>;

  const bindings: Record<string, unknown> = {
    isLiveMobilePortrait,
    captureLiveScrollPositions,
    restoreLiveScrollPositions,
    resetLiveScrollPositions,
    syncLiveMobileView,
    setLiveMobileStation,
    initLiveMobileSwipe,
    initLiveMobileView,
    isOrderDineIn,
    getOrderTableNumber,
    formatLiveOrderTimeDisplay,
    syncDiningFilterButtons,
    setDiningFilter,
    isOrderMetadataText,
    syncLiveDiningFilter,
    updateDiningFilterStats,
    renderLiveOrderLists,
    getAlertAppendState,
    formatAlertAppendOrderLabel,
    updateNewAlert,
    dismissNewAlert,
    captureReturnContext,
    getRemainingNewOrderKey,
    finishReviewFlow,
    dismissReviewModal,
    reviewNextNewOrder,
    extractCustomizationsFromLines,
    renderCustomizationsHtml,
    extractFlavorSettings,
    extractCustomerChanges,
    toggleRawOrderViewer,
    copyRawOrderContent,
    extractBundleFromItem,
    renderBundleComponentsHtml,
    renderReviewNoteHtml,
    renderReviewGroupHtml,
    reviewPortionNumber,
    renderReviewLegacyPortionContent,
    renderItemRowHtml,
    getLegacyOrderReviewData,
    formatContentHtml,
    autoAcceptPendingOrders,
    updateStatus,
    reviewAccept,
    markReadyFromReview,
    reviewForceCancel,
  };

  Object.assign(win, bindings);
  if (root && root !== win) {
    Object.assign(root, bindings);
  }

  for (const target of root && root !== win ? [win, root] : [win]) {
    Object.defineProperty(target, 'currentDiningFilter', {
      configurable: true,
      get: () => posLiveStore.getState().currentDiningFilter,
      set: (value: LiveDiningFilter) => posLiveStore.setState({ currentDiningFilter: value }),
    });
    Object.defineProperty(target, 'liveDiningFeatures', {
      configurable: true,
      get: () => posLiveStore.getState().liveDiningFeatures,
      set: (value: string[]) => posLiveStore.setState({ liveDiningFeatures: value }),
    });
    Object.defineProperty(target, 'liveMobileStation', {
      configurable: true,
      get: () => posLiveStore.getState().liveMobileStation,
      set: (value: LiveMobileStation) => posLiveStore.setState({ liveMobileStation: value }),
    });
    Object.defineProperty(target, 'posReturnContext', {
      configurable: true,
      get: () => posLiveStore.getState().posReturnContext,
      set: (value: PosReturnContext | null) => posLiveStore.setState({ posReturnContext: value }),
    });
  }
}

installPosLiveWindowAdapter();
