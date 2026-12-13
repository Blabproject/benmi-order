import { menuUiActions } from './menu-ui-actions';

export function BundleEditorDrawer() {
  return (
    <div
      id="modal-bundle-editor"
      className="modal menu-editor-drawer order-detail-fullpage bundle-editor-fullpage"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bundle-modal-item-title"
      style={{ display: 'none' }}
    >
      <div className="order-detail-page-container bundle-editor-page-container bundle-editor-modal-content">
        <div className="order-detail-topbar bundle-modal-topbar">
          <div className="order-detail-topbar-left bundle-modal-topbar-left">
            <button
              type="button"
              className="order-detail-circle-btn bundle-modal-close-btn"
              onClick={() => menuUiActions.closeBundleEditorModal()}
              aria-label="Close"
              title="Đóng (Esc)"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
            <div className="bundle-modal-badge-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.9a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
                <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
                <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
              </svg>
            </div>
            <div className="order-detail-header-text bundle-modal-header-text">
              <div className="bundle-modal-header-row">
                <h1 className="order-detail-title bundle-modal-title" id="bundle-modal-item-title">
                  <span id="i18n-bundle-modal-title">設定套餐組合</span>
                  <span className="order-title-dot">•</span>
                  <span id="bundle-modal-item-name" className="bundle-target-item-name">--</span>
                  <span id="bundle-modal-item-price" className="bundle-target-item-price" />
                </h1>
                <button
                  type="button"
                  className="btn bundle-guide-topbar-btn"
                  onClick={() => menuUiActions.openBundleGuideModal()}
                  id="btn-open-bundle-guide"
                  title="說明與範例 / Hướng dẫn & Ví dụ"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                  <span id="i18n-btn-bundle-guide">套餐說明與範例</span>
                </button>
              </div>
              <p className="bundle-modal-sub" id="i18n-bundle-modal-sub">設定該套餐所包含的自選群組、選菜來源與數量規則</p>
            </div>
          </div>
        </div>

        <div className="bundle-editor-body" id="bundle-editor-modal-body">
          <div className="bundle-groups-sidebar">
            <div className="bundle-sidebar-header">
              <span className="bundle-section-heading" id="i18n-bundle-groups-title">自選分組列表</span>
              <span className="bundle-group-count-badge" id="bundle-group-count-badge">0</span>
            </div>
            <div className="bundle-groups-list" id="bundle-groups-list" />
            <button
              type="button"
              className="btn bundle-add-group-btn"
              id="btn-add-bundle-group"
              onClick={() => menuUiActions.addBundleGroup()}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span id="i18n-btn-add-bundle-group">新增自選分組</span>
            </button>
            <div className="bundle-sidebar-tip">
              <div className="bundle-sidebar-tip-title">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
                <span id="i18n-bundle-tip-title">提示說明</span>
              </div>
              <p id="i18n-bundle-tip-desc">顧客在點餐時必須逐一完成每個分組的選擇數量，方可加入購物車。</p>
              <button
                type="button"
                className="bundle-sidebar-guide-link"
                onClick={() => menuUiActions.openBundleGuideModal()}
                id="btn-open-bundle-sidebar-guide"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
                <span id="i18n-btn-bundle-sidebar-guide">查看 Combo 說明與範例</span>
              </button>
            </div>
          </div>

          <div className="bundle-editor-right-col">
            <div className="bundle-group-config-panel" id="bundle-group-config-panel" />

            <div className="bundle-danger-zone-card" id="bundle-danger-zone-card" style={{ display: 'none' }}>
              <div className="bundle-danger-zone-header">
                <div className="bundle-danger-zone-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </div>
                <div className="bundle-danger-zone-text">
                  <h4 className="bundle-danger-zone-title" id="i18n-bundle-danger-title">變更餐點類型</h4>
                  <p className="bundle-danger-zone-desc" id="i18n-bundle-danger-desc">
                    此餐點目前已設定為自選組合。若要改為普通單點販售（無需自選配菜），可解除組合設定。
                  </p>
                </div>
              </div>
              <div className="bundle-danger-zone-action">
                <button
                  type="button"
                  className="btn bundle-btn-delete-config"
                  id="btn-bundle-remove-config"
                  onClick={() => menuUiActions.clearBundleConfig()}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                  </svg>
                  <span id="i18n-btn-delete-bundle-config">解除組合 (轉為一般單點)</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="order-detail-topbar-right bundle-modal-topbar-right menu-editor-footer">
          <button
            type="button"
            className="btn btn-ghost bundle-footer-btn"
            onClick={() => menuUiActions.closeBundleEditorModal()}
            id="btn-bundle-modal-cancel"
          >
            <span id="i18n-btn-bundle-cancel">關閉</span>
          </button>
          <button
            type="button"
            className="btn btn-primary bundle-footer-btn bundle-btn-save"
            id="btn-bundle-modal-save"
            onClick={() => menuUiActions.saveBundleConfig()}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
              <polyline points="17 21 17 13 7 13 7 21" />
              <polyline points="7 3 7 8 15 8" />
            </svg>
            <span id="i18n-btn-bundle-save">儲存設定</span>
          </button>
        </div>
      </div>
    </div>
  );
}
