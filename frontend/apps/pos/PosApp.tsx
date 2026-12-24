import { switchTab, toggleSidebar } from './core/navigation-and-polling';
import { PosOrderAlertLayer, PosSidebar, PosStoreStatus, PosTopbarLeft, PosTopbarStaff } from './PosShell';
import { DiningFilters, LiveQueueBody, MobileStations } from './LiveOrderQueues';
import { PosOrderDetailSlot } from './OrderDetail';
import { PosOrderDetailDialogSlot } from './OrderDetailDialogs';
import { PosHistoryWorkspace } from './PosHistoryWorkspace';
import { PosPaymentWorkspaceContainer } from './PosPaymentWorkspaceContainer';
import { PosReportsWorkspace } from './PosReportsWorkspace';
import { PosAnalyticsChatWorkspace } from './PosAnalyticsChatWorkspace';
import { PosOptionGroupsDrawerSlot } from './PosOptionGroupsRuntime';
import { PosSettingsNavigationSlot } from './settings/PosSettingsWorkspace';
import { PosSettingsPanels } from './settings/PosSettingsPanels';
import { PosSettingsModals } from './settings/modals/PosSettingsModals';
import { MenuWorkspace } from './menu/components/MenuWorkspace';
import { PosMenuModals } from './menu/components/PosMenuModals';
import { ScheduleWorkspaceContainer } from './schedule/ScheduleWorkspaceContainer';
import { TakeawayDialogs } from './takeaway/TakeawayDialogs';
import { BlabContactModal } from './modals/BlabContactModal';
import { StartShiftModal } from './modals/StartShiftModal';
import { StoreActivationModal } from './modals/StoreActivationModal';
import { CancellationBanner } from './cancellations/CancellationBanner';
import { CancellationModal } from './cancellations/CancellationModal';

export function PosApp() {
  return (
    <>
      <div className="app app-layout">
        <aside className="app-sidebar" id="app-sidebar">
          <PosSidebar />
        </aside>
        <div
          className="sidebar-backdrop"
          id="sidebar-backdrop"
          aria-label="Đóng menu"
          onClick={() => toggleSidebar(false)}
        />

        <main className="main-layout" id="main-layout">
          <header className="main-topbar" id="main-topbar">
            <div className="main-topbar-left" id="pos-topbar-left">
              <PosTopbarLeft />
            </div>
            <div className="main-topbar-right" id="main-topbar-right-slot">
              <span id="pos-topbar-staff" style={{ display: 'contents' }}>
                <PosTopbarStaff />
              </span>
              <div className="store-status-dropdown" id="store-status-dropdown">
                <PosStoreStatus />
              </div>
            </div>
          </header>

          <div className="content" id="view-live">
            <button
              type="button"
              id="payment-live-alert"
              className="payment-live-alert"
              onClick={() => {
                switchTab('payments');
                const paymentPos = (window as unknown as { PaymentPOS?: { setView?: (v: string) => void } }).PaymentPOS;
                paymentPos?.setView?.('attention');
              }}
              hidden
              aria-live="polite"
            />
            <CancellationBanner />
            <div className="dining-filter-bar" id="dining-filter-bar" hidden>
              <DiningFilters />
            </div>
            <div className="live-mobile-tabs" id="live-mobile-tabs" role="tablist" aria-label="訂單狀態" hidden>
              <MobileStations />
            </div>

            <div className="split live-split station-pending">
              <div className="live-panel" id="live-panel-pending">
                <div className="live-panel-header">
                  <div className="panel-header-title-group">
                    <span className="panel-title" id="i18n-left-title">
                      待處理
                    </span>
                    <span className="badge wait live-count-badge" id="count-left">
                      0
                    </span>
                  </div>
                </div>
                <div className="panel-body live-panel-body" id="list-left">
                  <LiveQueueBody station="pending" />
                </div>
              </div>

              <div className="live-panel" id="live-panel-ready">
                <div className="live-panel-header">
                  <div className="panel-header-title-group">
                    <span className="panel-title" id="i18n-right-title">
                      待取餐
                    </span>
                    <span className="badge done live-count-badge" id="count-right">
                      0
                    </span>
                  </div>
                </div>
                <div className="panel-body live-panel-body" id="list-right">
                  <LiveQueueBody station="ready" />
                </div>
              </div>
            </div>
          </div>

          <div className="content" id="view-history" style={{ display: 'none' }}>
            <PosHistoryWorkspace />
          </div>

          <div className="content payment-workspace" id="view-payments" style={{ display: 'none' }}>
            <PosPaymentWorkspaceContainer />
          </div>

          <div className="content" id="view-reports" style={{ display: 'none' }}>
            <PosReportsWorkspace />
          </div>

          <div className="content" id="view-settings" style={{ display: 'none' }}>
            <div className="split settings-split">
              <div className="settings-toc-panel" id="pos-settings-navigation-root">
                <PosSettingsNavigationSlot />
              </div>
              <div className="settings-content-panel">
                <div className="settings-content-body" id="settings-scroll-container">
                  <PosSettingsPanels />
                </div>
              </div>
            </div>
          </div>

          <div className="content" id="view-menu" style={{ display: 'none' }}>
            <MenuWorkspace />
          </div>

          <div className="content" id="view-menu-schedule" style={{ display: 'none' }}>
            <ScheduleWorkspaceContainer />
          </div>

          <div className="content" id="view-staff-order" style={{ display: 'none' }}>
            <iframe
              id="staff-order-iframe"
              src="about:blank"
              style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
              title="桌邊點餐 / Nhận đơn tại bàn"
            />
          </div>
        </main>
      </div>

      <PosOrderAlertLayer />

      <div
        id="reviewModal"
        className="modal order-detail-fullpage"
        style={{ display: 'none' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-header-title"
        tabIndex={-1}
      >
        <PosOrderDetailSlot />
      </div>
      <div
        id="quickStickerModal"
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-sticker-title"
        style={{ display: 'none' }}
      >
        <PosOrderDetailDialogSlot kind="sticker" />
      </div>
      <div id="changeModal" className="modal" role="dialog" aria-modal="true" aria-labelledby="order-change-title">
        <PosOrderDetailDialogSlot kind="change" />
      </div>
      <div id="rejectModal" className="modal" role="dialog" aria-modal="true" aria-labelledby="order-reject-title">
        <PosOrderDetailDialogSlot kind="reject" />
      </div>

      <div id="pos-takeaway-dialogs-root">
        <TakeawayDialogs />
      </div>
      <div id="pos-settings-modals-root">
        <PosSettingsModals />
      </div>
      <div id="pos-menu-modals-root">
        <PosMenuModals />
      </div>

      <BlabContactModal />
      <StartShiftModal />
      <StoreActivationModal />
      <CancellationModal />

      <PosOptionGroupsDrawerSlot />
      <PosAnalyticsChatWorkspace />
    </>
  );
}
