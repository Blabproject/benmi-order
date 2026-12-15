import { switchTab } from './core/navigation-and-polling';
import { BlabContactModal } from './modals/BlabContactModal';
import { StartShiftModal } from './modals/StartShiftModal';
import { StoreActivationModal } from './modals/StoreActivationModal';

export function PosApp() {
  return (
    <>
      <div className="app app-layout">
        <aside className="app-sidebar" id="app-sidebar" />
        <div className="sidebar-backdrop" id="sidebar-backdrop" aria-label="Đóng menu" />

        <main className="main-layout" id="main-layout">
          <header className="main-topbar" id="main-topbar">
            <div className="main-topbar-left" id="pos-topbar-left" />
            <div className="main-topbar-right" id="main-topbar-right-slot">
              <span id="pos-topbar-staff" style={{ display: 'contents' }} />
              <div className="store-status-dropdown" id="store-status-dropdown">
                <button type="button" className="store-status-pill open" disabled>
                  <span className="status-dot dot-open" />
                  <span className="status-label">營業中</span>
                  <svg
                    className="status-arrow"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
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
            <div className="dining-filter-bar" id="dining-filter-bar" hidden />
            <div className="live-mobile-tabs" id="live-mobile-tabs" role="tablist" aria-label="訂單狀態" hidden />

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
                  <div className="live-order-loading" id="list-left-loading" role="status">
                    載入中...
                  </div>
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
                  <div className="live-order-loading" id="list-right-loading" role="status">
                    載入中...
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="content" id="view-history" style={{ display: 'none' }}>
            <div id="pos-history-react-root" className="pos-history-mount blab-modern-root" />
          </div>

          <div className="content payment-workspace" id="view-payments" style={{ display: 'none' }}>
            <div id="pos-payment-workspace-react-root" className="pos-payment-workspace-mount blab-modern-root" />
          </div>

          <div className="content" id="view-reports" style={{ display: 'none' }}>
            <div id="pos-reports-react-root" className="pos-reports-mount blab-modern-root" />
          </div>

          <div className="content" id="view-settings" style={{ display: 'none' }}>
            <div className="split settings-split">
              <div className="settings-toc-panel" id="pos-settings-navigation-root" />
              <div className="settings-content-panel">
                <div className="settings-content-body" id="settings-scroll-container" />
              </div>
            </div>
          </div>

          <div className="content" id="view-menu" style={{ display: 'none' }} />

          <div className="content" id="view-menu-schedule" style={{ display: 'none' }}>
            <div id="menu-schedule-workspace-root" />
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

      <div className="new-alert" id="new-alert" />
      <div id="pos-staff-alert" hidden />

      <div
        id="reviewModal"
        className="modal order-detail-fullpage"
        style={{ display: 'none' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-header-title"
        tabIndex={-1}
      />
      <div
        id="quickStickerModal"
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-sticker-title"
        style={{ display: 'none' }}
      />
      <div id="changeModal" className="modal" role="dialog" aria-modal="true" aria-labelledby="order-change-title" />
      <div id="rejectModal" className="modal" role="dialog" aria-modal="true" aria-labelledby="order-reject-title" />

      <div id="pos-takeaway-dialogs-root" />
      <div id="pos-settings-modals-root" />
      <div id="pos-menu-modals-root" />

      <BlabContactModal />
      <StartShiftModal />
      <StoreActivationModal />

      <div id="pos-option-groups-drawer-root" />
      <div id="pos-analytics-chat-root" className="blab-modern-root" />
    </>
  );
}
