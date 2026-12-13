import { MenuDisplayOrderScreen } from './MenuDisplayOrderScreen';
import { menuUiActions, setInitiallyDisabled } from './menu-ui-actions';

export function MenuWorkspace() {
  return (
    <div className="menu-workspace">
      <div className="menu-workspace-heading" id="menu-workspace-heading">
        <div className="menu-workspace-heading-main">
          <div className="menu-workspace-title-row">
            <button
              type="button"
              className="mobile-nav-toggle-btn menu-header-nav-btn"
              onClick={() => menuUiActions.toggleSidebar(true)}
              aria-label="Mở menu điều hướng"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="4" x2="20" y1="6" y2="6" />
                <line x1="4" x2="20" y1="12" y2="12" />
                <line x1="4" x2="20" y1="18" y2="18" />
              </svg>
            </button>
            <button
              type="button"
              className="menu-mobile-back-btn"
              id="btn-menu-mobile-back"
              onClick={() => menuUiActions.setMenuMobileView('master')}
              style={{ display: 'none' }}
              aria-label="Quay lại danh mục"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <h1 className="menu-workspace-title" id="i18n-menu-workspace-title">菜單管理</h1>
            <div id="menu-workspace-store-slot" className="menu-header-store-slot" />
          </div>
          <p className="menu-workspace-sub" id="i18n-menu-workspace-sub">管理餐點、供應狀態與客製化選項</p>
        </div>
        <div className="menu-workspace-heading-actions">
          <button
            type="button"
            className="btn btn-primary menu-action-btn"
            id="btn-menu-save"
            ref={setInitiallyDisabled}
            onClick={() => menuUiActions.saveMenuData()}
          >
            <svg className="menu-save-check-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span id="btn-menu-save-text">儲存變更</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost menu-action-btn"
            id="btn-menu-ai-translate"
            ref={setInitiallyDisabled}
            onClick={() => menuUiActions.translateMissingMenuWithAI()}
            style={{ display: 'none' }}
          >
            <svg className="ai-btn-idle-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span id="i18n-btn-menu-ai-translate-text">AI 一鍵翻譯缺漏</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost menu-action-btn"
            id="btn-menu-schedule-builder"
            style={{ display: 'none' }}
            onClick={() => menuUiActions.switchTab('menu-schedule')}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="21" x2="14" y1="4" y2="4" />
              <line x1="10" x2="3" y1="4" y2="4" />
              <line x1="21" x2="12" y1="12" y2="12" />
              <line x1="8" x2="3" y1="12" y2="12" />
              <line x1="21" x2="16" y1="20" y2="20" />
              <line x1="12" x2="3" y1="20" y2="20" />
              <line x1="14" x2="14" y1="2" y2="6" />
              <line x1="8" x2="8" y1="10" y2="14" />
              <line x1="16" x2="16" y1="18" y2="22" />
            </svg>
            <span id="i18n-btn-menu-schedule-text">進階設定</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost menu-action-btn menu-order-entry-btn"
            id="btn-menu-manage-cats"
            ref={setInitiallyDisabled}
            onClick={() => menuUiActions.openCategoriesManager()}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3v18M4 7l4-4 4 4M16 21V3m-4 14 4 4 4-4" />
            </svg>
            <span id="i18n-btn-manage-cats-text">顯示排序</span>
          </button>
        </div>
      </div>

      <div className="split menu-split" id="menu-standard-workspace">
        <div className="menu-loading" id="menu-loading" hidden>
          <div className="menu-loading-status" role="status" aria-live="polite" aria-atomic="true">
            <span className="menu-loading-spinner" aria-hidden="true" />
            <span id="i18n-menu-loading">載入菜單中...</span>
          </div>
          <div className="menu-loading-preview" aria-hidden="true">
            <div className="menu-loading-row">
              <span className="menu-loading-thumb" />
              <span className="menu-loading-lines"><span /><span /></span>
              <span className="menu-loading-price" />
            </div>
            <div className="menu-loading-row">
              <span className="menu-loading-thumb" />
              <span className="menu-loading-lines"><span /><span /></span>
              <span className="menu-loading-price" />
            </div>
            <div className="menu-loading-row">
              <span className="menu-loading-thumb" />
              <span className="menu-loading-lines"><span /><span /></span>
              <span className="menu-loading-price" />
            </div>
          </div>
        </div>

        <div className="panel menu-sidebar-panel" id="menu-sidebar-panel">
          <div className="menu-sidebar-tabs">
            <div className="menu-sidebar-segmented-toggle" role="tablist" id="menu-mode-tabs" aria-label="菜單管理模式">
              <button
                type="button"
                className="menu-seg-btn active"
                id="btn-seg-products"
                role="tab"
                aria-selected="true"
                onClick={() => menuUiActions.setMenuSidebarTab('products')}
              >
                <span id="i18n-seg-products">餐點</span>
              </button>
              <button
                type="button"
                className="menu-seg-btn"
                id="btn-seg-options"
                role="tab"
                aria-selected="false"
                onClick={() => menuUiActions.setMenuSidebarTab('options')}
              >
                <span id="i18n-seg-options">選項</span>
              </button>
            </div>
          </div>
          <div className="panel-body menu-categories-body" id="menu-categories" style={{ padding: 0, background: '#fff' }} />
          <div className="menu-sidebar-footer" id="menu-sidebar-footer">
            <span id="menu-sidebar-footer-cats">分類總數：--</span>
            <span className="menu-sidebar-footer-active" id="menu-sidebar-footer-items">-- 項餐點供應中</span>
          </div>
        </div>

        <div className="panel menu-editor-panel" id="menu-editor-panel">
          <div className="panel-header menu-editor-header">
            <div className="menu-editor-title-group">
              <button
                type="button"
                className="menu-editor-back-btn"
                id="btn-editor-back"
                onClick={() => menuUiActions.setMenuMobileView('master')}
                aria-label="Quay lại"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <div className="panel-title" id="menu-editor-title">分類項目</div>
              <button
                type="button"
                className="cat-title-action-btn"
                id="btn-option-group-edit"
                hidden
                aria-label="編輯選項群組"
                title="編輯選項群組"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                </svg>
              </button>
              <details className="menu-help" id="menu-editor-help">
                <summary id="menu-help-toggle" aria-label="編輯說明" aria-describedby="i18n-menu-edit-sub">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v6m0 3v1" />
                  </svg>
                </summary>
                <div className="menu-help-text" id="i18n-menu-edit-sub">拖曳排序，點擊欄位直接修改</div>
              </details>
              <div className="cat-title-actions" id="cat-title-actions">
                <button
                  type="button"
                  className="cat-title-action-btn"
                  id="btn-category-rename"
                  style={{ display: 'none' }}
                  hidden
                  onClick={() => menuUiActions.promptRenameCategory()}
                  title="重新命名"
                  aria-label="重新命名分類"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="cat-title-action-btn cat-title-delete-btn"
                  id="btn-category-delete"
                  style={{ display: 'none' }}
                  hidden
                  onClick={() => menuUiActions.deleteActiveCategory()}
                  title="刪除分類"
                  aria-label="刪除分類"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    <line x1="10" x2="10" y1="11" y2="17" />
                    <line x1="14" x2="14" y1="11" y2="17" />
                  </svg>
                </button>
              </div>
            </div>
            <div className="menu-header-actions">
              <button type="button" className="btn menu-action-btn" id="btn-option-add" hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>新增選項</span>
              </button>
              <button
                type="button"
                className="btn btn-yellow menu-action-btn"
                id="btn-menu-add-cat-top"
                style={{ display: 'none' }}
                onClick={() => menuUiActions.openAddCategoryModal()}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" x2="12" y1="5" y2="19" />
                  <line x1="5" x2="19" y1="12" y2="12" />
                </svg>
                <span id="i18n-btn-add-cat-top-text">新增分類</span>
              </button>
              <button
                type="button"
                className="btn btn-yellow menu-action-btn"
                id="btn-menu-create-unified"
                onClick={() => menuUiActions.handleMenuCreateClick()}
                style={{ minHeight: '48px', display: 'none' }}
                title="新增項目 / Thêm mới"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" x2="12" y1="5" y2="19" />
                  <line x1="5" x2="19" y1="12" y2="12" />
                </svg>
                <span id="i18n-btn-create-unified-text">建立新項目</span>
              </button>
              <span id="btn-menu-add-item" style={{ display: 'none' }} aria-hidden="true">
                <span id="i18n-btn-add-item-text" />
              </span>
              <button
                type="button"
                className="btn btn-ghost menu-action-btn"
                id="btn-menu-manage-close"
                style={{ display: 'none' }}
                onClick={() => menuUiActions.closeCategoriesManager()}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
                <span id="i18n-btn-manage-close-text">關閉</span>
              </button>
            </div>
          </div>
          <div className="panel-body menu-editor-body" id="menu-editor-body">
            <div style={{ textAlign: 'center', padding: '22px', color: '#999' }} id="i18n-menu-select-prompt">
              請先從左側選擇分類
            </div>
          </div>
          <div className="menu-editor-footer" id="menu-editor-footer" style={{ display: 'none' }}>
            <div className="menu-footer-info">
              <span id="menu-footer-showing-count">顯示餐點</span>
            </div>
            <div className="menu-footer-sync">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              <span id="menu-footer-sync-status">POS 即時同步更新</span>
            </div>
          </div>
        </div>
      </div>

      <MenuDisplayOrderScreen />
    </div>
  );
}
