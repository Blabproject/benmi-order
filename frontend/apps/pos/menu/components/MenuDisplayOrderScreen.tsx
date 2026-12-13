import { menuUiActions, setInitiallyDisabled } from './menu-ui-actions';

export function MenuDisplayOrderScreen() {
  return (
    <section id="menu-display-order-screen" className="menu-display-order-screen" hidden aria-labelledby="menu-order-title">
      <div className="menu-order-header">
        <div className="menu-order-header-left">
          <button
            type="button"
            className="btn menu-order-back-btn"
            id="btn-menu-order-back"
            onClick={() => menuUiActions.closeCategoriesManager()}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 19-7-7 7-7" />
            </svg>
            <span id="btn-menu-order-back-text">Quay lại</span>
          </button>
          <div className="menu-order-title-block">
            <div className="menu-order-title-row">
              <h2 id="menu-order-title" tabIndex={-1}>Sắp xếp hiển thị</h2>
              <div className="menu-order-store-badge" id="menu-order-store-badge">
                <span className="store-badge-dot" />
                <span id="menu-order-store-status-text">Đang mở quán</span>
              </div>
            </div>
            <div className="menu-order-breadcrumb" id="menu-order-breadcrumb">
              <span id="menu-order-bc-mgmt">Quản lý thực đơn</span> • <span className="bc-store-name" id="menu-order-store-name">Quán Ăn Đài Loan</span> • <span id="menu-order-bc-dining">Bàn / Mang đi</span>
            </div>
          </div>
        </div>
        <div className="menu-order-header-actions">
          <div className="menu-order-save-status is-saved" id="menu-order-save-status">
            <svg className="save-status-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
            <span id="menu-order-save-status-text">Đã tự động lưu</span>
          </div>
          <button
            type="button"
            className="btn btn-primary menu-order-save-btn"
            id="btn-menu-order-save"
            ref={setInitiallyDisabled}
            onClick={() => menuUiActions.saveMenuData()}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
            <span id="btn-menu-order-save-text">Lưu thay đổi</span>
          </button>
        </div>
      </div>

      <div className="menu-order-tablet-banner" id="menu-order-tablet-banner">
        <div className="tablet-banner-left">
          <div className="tablet-banner-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          </div>
          <div className="tablet-banner-text">
            <strong id="tablet-tip-label">Mẹo sắp xếp cho Tablet:</strong>
            <span id="tablet-tip-desc">
              Chạm và giữ thanh kéo <span className="tablet-tip-symbol font-mono">⠿</span> hoặc dùng các nút mũi tên <span className="tablet-tip-arrows">▲ ▼</span> để định vị món. Chạm vào thẻ bên trái để trực tiếp tải danh sách món tương ứng sang bên phải.
            </span>
          </div>
        </div>
      </div>

      <p id="menu-order-description" className="menu-order-description" style={{ display: 'none' }} />
      <div id="menu-order-panels" className="menu-order-columns" />
    </section>
  );
}
