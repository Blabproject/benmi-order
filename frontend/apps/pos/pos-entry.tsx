// Unified POS SPA Entry — deterministic ESM evaluation order:
// 1. Core runtime (I18N, Audio, Orientation, Auth, Polling, Routing)
import './core/window-adapter';
// 2. Printer, Modals, and Live Order controllers
import './printer/window-adapter';
import './modals/window-adapter';
import './live/window-adapter';
// 3. Synchronously mount <PosApp /> into #pos-root so all layout slots exist
import './mount-pos-root';
// 4. Mount POS feature workspaces & dialogs
import './takeaway/window-adapter';
import './settings-bridge';
import './PosShell';
import './analytics-chat-bridge';
import './LiveOrderQueues';
import './OrderDetail';
import './OrderDetailDialogs';
import './history-entry';
import './reports-bridge';
import './ai-settings-bridge';
import './payment-workspace-bridge';
import './menu-ui-bridge';
import './option-groups-bridge';
import './schedule/bridge';

import { bootstrapPosApp } from './core/env-and-auth';
import {
  getInitialTab,
  initSidebarState,
  initSmartHeaderScroll,
  switchTab,
  updateSidebarActive
} from './core/navigation-and-polling';
import { callSymbol, resolveSymbol } from './core/runtime-helpers';

function initializePosDashboard(): void {
  initSidebarState();
  const initialTab = getInitialTab();
  updateSidebarActive(initialTab);
  const autoBootstrap = Boolean(resolveSymbol<boolean>('__POS_AUTO_BOOTSTRAP'));
  if (autoBootstrap && initialTab !== 'live') {
    switchTab(initialTab);
  }
  if (autoBootstrap) {
    callSymbol('initLiveMobileView');
  }
  callSymbol('applyLanguageToDOM');
  if (autoBootstrap) {
    callSymbol('loadPOSPrinterSettings');
  }
  initSmartHeaderScroll();
  callSymbol('initOrderDetailHeaderScroll');
  if (autoBootstrap) {
    void bootstrapPosApp();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializePosDashboard);
} else {
  initializePosDashboard();
}
