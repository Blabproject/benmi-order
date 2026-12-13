import { settingsActions as actions } from '../settings-actions';

export function TableEditorModal() {
  return (
    <div className="modal settings-modal" id="tableEditorModal" style={{ display: 'none' }}>
      <div className="modal-content" style={{ maxWidth: '460px', padding: '24px', borderRadius: '16px' }}>
        <div
          className="modal-title"
          style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <h3 id="table-editor-modal-title" style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: '#111827' }}>
            新增桌號
          </h3>
          <div className="modal-close" onClick={() => actions.closeTableEditorModal()} style={{ cursor: 'pointer', padding: '6px' }}>
            ✕
          </div>
        </div>
        <div className="modal-body">
          <input type="hidden" id="table-editor-id" defaultValue="" />
          <div style={{ marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontWeight: 700, marginBottom: '6px', fontSize: '14px' }}
              data-staff-i18n="tableName"
              id="i18n-label-table-name"
            >
              桌號名稱
            </label>
            <input
              type="text"
              id="table-editor-label"
              placeholder="例：A-01, 1號桌..."
              style={{
                width: '100%',
                height: '48px',
                padding: '10px 14px',
                border: '1.5px solid var(--border)',
                borderRadius: '8px',
                fontSize: '15px',
                boxSizing: 'border-box'
              }}
            />
          </div>
          <div style={{ marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontWeight: 700, marginBottom: '6px', fontSize: '14px' }}
              data-staff-i18n="tableSort"
              id="i18n-label-table-sort"
            >
              排列順序
            </label>
            <input
              type="number"
              id="table-editor-sort"
              placeholder="0"
              defaultValue={0}
              style={{
                width: '100%',
                height: '48px',
                padding: '10px 14px',
                border: '1.5px solid var(--border)',
                borderRadius: '8px',
                fontSize: '15px',
                boxSizing: 'border-box'
              }}
            />
          </div>
          <div id="table-editor-active-group" style={{ marginBottom: '16px', display: 'none' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', minHeight: '48px' }}>
              <input
                type="checkbox"
                id="table-editor-active"
                defaultChecked
                style={{ width: '20px', height: '20px', accentColor: 'var(--primary)' }}
              />
              <span style={{ fontWeight: 700, fontSize: '15px' }} data-staff-i18n="tableStatusActive" id="i18n-label-table-active">
                啟用此桌號
              </span>
            </label>
          </div>
        </div>
        <div className="modal-actions two" style={{ marginTop: '20px', display: 'flex', gap: '12px' }}>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ flex: 1, height: '48px', fontWeight: 700 }}
            onClick={() => actions.closeTableEditorModal()}
            data-staff-i18n="tableCancel"
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            id="btn-save-table-editor"
            style={{ flex: 1, height: '48px', fontWeight: 800 }}
            onClick={() => actions.submitTableEditor()}
            data-staff-i18n="tableSave"
          >
            儲存
          </button>
        </div>
      </div>
    </div>
  );
}
