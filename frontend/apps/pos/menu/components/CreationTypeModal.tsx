import { menuUiActions } from './menu-ui-actions';

export function CreationTypeModal() {
  return (
    <div
      className="modal"
      id="creationTypeModal"
      style={{ display: 'none' }}
      onClick={e => {
        if (e.target === e.currentTarget) menuUiActions.closeCreationTypeModal();
      }}
    >
      <div className="modal-content" style={{ maxWidth: '620px', width: '95vw', padding: '24px', borderRadius: '16px' }}>
        <div className="modal-title" style={{ marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3 id="i18n-create-type-title" style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
              選擇菜單設定類型
            </h3>
            <p id="i18n-create-type-sub" style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b' }}>
              請選擇要新增的餐點或客製化類型
            </p>
          </div>
          <div className="modal-close" onClick={() => menuUiActions.closeCreationTypeModal()}>✕</div>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '8px 0' }}>
          <div
            className="create-type-card"
            onClick={() => menuUiActions.handleSelectCreateType('standard_item')}
            style={{ border: '2px solid #e2e8f0', borderRadius: '12px', padding: '16px', cursor: 'pointer', display: 'flex', gap: '14px', alignItems: 'flex-start' }}
          >
            <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span id="i18n-type-std-title" style={{ fontWeight: 800, fontSize: '15px', color: '#1e293b' }}>單品餐點</span>
                <span style={{ fontSize: '11px', fontWeight: 800, background: '#dcfce7', color: '#15803d', padding: '2px 7px', borderRadius: '6px' }}>Single Item</span>
              </div>
              <div id="i18n-type-std-desc" style={{ fontSize: '13px', color: '#64748b', marginTop: '4px', lineHeight: 1.4 }}>
                新增單品餐點，設定價格、圖片與推薦標籤，並可隨時配置專屬客製選項。
              </div>
            </div>
          </div>

          <div
            className="create-type-card"
            onClick={() => menuUiActions.handleSelectCreateType('bundle')}
            style={{ border: '2px solid #e2e8f0', borderRadius: '12px', padding: '16px', cursor: 'pointer', display: 'flex', gap: '14px', alignItems: 'flex-start' }}
          >
            <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 2 7 12 12 22 7 12 2" />
                <polyline points="2 17 12 22 22 17" />
                <polyline points="2 12 12 17 22 12" />
              </svg>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span id="i18n-type-1-title" style={{ fontWeight: 800, fontSize: '15px', color: '#1e293b' }}>特惠套餐 (組合選擇)</span>
                <span style={{ fontSize: '11px', fontWeight: 800, background: '#dbeafe', color: '#1e40af', padding: '2px 7px', borderRadius: '6px' }}>Combo</span>
              </div>
              <div id="i18n-type-1-desc" style={{ fontSize: '13px', color: '#64748b', marginTop: '4px', lineHeight: 1.4 }}>
                顧客必須從指定分類中任選 N 樣餐點，支援重複與單品客製。
              </div>
            </div>
          </div>

          <div
            className="create-type-card"
            onClick={() => menuUiActions.handleSelectCreateType('global_customization')}
            style={{ border: '2px solid #e2e8f0', borderRadius: '12px', padding: '16px', cursor: 'pointer', display: 'flex', gap: '14px', alignItems: 'flex-start' }}
          >
            <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#faf5ff', color: '#9333ea', border: '1px solid #e9d5ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span id="i18n-type-3-title" style={{ fontWeight: 800, fontSize: '15px', color: '#1e293b' }}>整單客製化 (全單設定)</span>
                <span style={{ fontSize: '11px', fontWeight: 800, background: '#f3e8ff', color: '#7e22ce', padding: '2px 7px', borderRadius: '6px' }}>Global</span>
              </div>
              <div id="i18n-type-3-desc" style={{ fontSize: '13px', color: '#64748b', marginTop: '4px', lineHeight: 1.4 }}>
                適用於整筆訂單的通用偏好設定 (餐具、整單辣度、通用備註)。
              </div>
            </div>
          </div>
        </div>
        <div className="modal-actions" style={{ marginTop: '14px', borderTop: '1px solid #f1f5f9', paddingTop: '12px', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-ghost"
            id="btn-creation-type-close"
            onClick={() => menuUiActions.closeCreationTypeModal()}
            style={{ minHeight: '48px', padding: '0 20px' }}
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
