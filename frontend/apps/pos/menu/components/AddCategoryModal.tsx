import { menuUiActions } from './menu-ui-actions';

export function AddCategoryModal() {
  return (
    <div className="modal" id="addCategoryModal" style={{ display: 'none' }}>
      <div className="modal-content" style={{ maxWidth: '440px', padding: '24px', borderRadius: '16px' }}>
        <div className="modal-title" style={{ marginBottom: '16px' }}>
          <h3 style={{ fontSize: 'var(--pos-text-body)', fontWeight: 800, margin: 0, color: '#111827' }} id="i18n-add-cat-modal-title">
            新增菜單分類
          </h3>
          <div className="modal-close" onClick={() => menuUiActions.closeAddCategoryModal()}>✕</div>
        </div>

        <div className="modal-body">
          <div style={{ marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontSize: 'var(--pos-text-meta)', fontWeight: 700, color: '#374151', marginBottom: '6px' }}
              id="i18n-add-cat-label-name"
            >
              分類名稱
            </label>
            <input
              type="text"
              id="add-cat-input-name"
              className="input"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                fontSize: 'var(--pos-text-body)',
                borderRadius: '8px',
                border: '1.5px solid var(--border)'
              }}
              placeholder="例: 豆漿 意仁漿, 經典主食"
            />
          </div>
          <div style={{ marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontSize: 'var(--pos-text-meta)', fontWeight: 700, color: '#374151', marginBottom: '6px' }}
              id="i18n-add-cat-label-short-name"
            >
              導航簡稱 (選填，手機版頁籤顯示)
            </label>
            <input
              type="text"
              id="add-cat-input-short-name"
              className="input"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                fontSize: 'var(--pos-text-body)',
                borderRadius: '8px',
                border: '1.5px solid var(--border)'
              }}
              placeholder="留空則與分類名稱相同"
            />
          </div>

          <div
            id="add-cat-customization-group"
            style={{
              marginBottom: '20px',
              background: '#f8fafc',
              padding: '12px 14px',
              borderRadius: '10px',
              border: '1.5px solid #e2e8f0'
            }}
          >
            <div className="help-title-row" style={{ marginBottom: '8px' }}>
              <div style={{ fontWeight: 700, fontSize: 'var(--pos-text-meta)', color: '#1e293b' }} id="i18n-add-cat-customization-label">
                適用客製化選項 (加料 / 辣度 / 備註)
              </div>
              <details className="menu-help">
                <summary aria-labelledby="i18n-add-cat-customization-label">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v6m0 3v1" />
                  </svg>
                </summary>
                <div className="menu-help-text" id="i18n-add-cat-customization-desc">
                  預設為全部勾選，亦可依需求勾選
                </div>
              </details>
            </div>
            <div id="add-cat-modifiers-list" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} />
          </div>
        </div>

        <div className="modal-actions two">
          <button
            className="btn btn-primary btn-block"
            onClick={() => menuUiActions.confirmAddCategory()}
            id="btn-add-cat-confirm"
          >
            確認
          </button>
          <button
            className="btn btn-ghost btn-block"
            onClick={() => menuUiActions.closeAddCategoryModal()}
            id="btn-add-cat-cancel"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
