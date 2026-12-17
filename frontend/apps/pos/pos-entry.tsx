// Unified POS SPA Entry — single createRoot mounting the entire POS React tree:
// 1. Core runtime & imperative adapters (I18N, Audio, Orientation, Auth, Polling, Printer, Live, Modals, Takeaway, Menu)
import './core/window-adapter';
import './printer/window-adapter';
import './modals/window-adapter';
import './live/window-adapter';
import './takeaway/window-adapter';
import './menu/window-adapter';

import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PosApp } from './PosApp';
import { installPosShellAlertApi } from './PosShell';
import { installPosLiveOrdersApi } from './LiveOrderQueues';
import { installPosOrderDetailApi } from './OrderDetail';
import { installPosOrderDetailDialogsApi } from './OrderDetailDialogs';
import { installPosCancellationsApi } from './cancellations/cancellations-store';
import { initPosSettingsRuntime } from './settings/PosSettingsWorkspace';
import { initPosHistoryRuntime } from './PosHistoryWorkspace';
import { initPosReportsRuntime } from './PosReportsWorkspace';
import { initPosAiSettingsRuntime } from './PosAiSettingsWorkspace';
import { initPosPaymentWorkspaceRuntime } from './PosPaymentWorkspaceContainer';
import { initOptionGroupsRuntime } from './PosOptionGroupsRuntime';
import { initPosScheduleRuntime } from './schedule/ScheduleWorkspaceContainer';
import { bootstrapPosApp } from './core/env-and-auth';
import {
  getInitialTab,
  initSidebarState,
  initSmartHeaderScroll,
  switchTab,
  updateSidebarActive
} from './core/navigation-and-polling';
import { callSymbol, resolveSymbol } from './core/runtime-helpers';

// 2. Register feature runtime controllers before initial render
installPosShellAlertApi();
installPosLiveOrdersApi();
installPosOrderDetailApi();
installPosOrderDetailDialogsApi();
installPosCancellationsApi();
initPosSettingsRuntime();
initPosHistoryRuntime();
initPosReportsRuntime();
initPosAiSettingsRuntime();
initPosPaymentWorkspaceRuntime();
initOptionGroupsRuntime();
initPosScheduleRuntime();

// 3. Synchronously mount the single unified <PosApp /> tree into #pos-root
const rootEl = document.getElementById('pos-root');
if (rootEl) {
  flushSync(() => {
    createRoot(rootEl).render(<PosApp />);
  });
  callSymbol('syncPOSSettingsView');
}

// 4. Run dashboard startup & bootstrap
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
