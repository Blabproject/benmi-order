import { settingsActions as actions } from '../settings-actions';

export function BatchTableModal() {
  return (
    <div className="modal settings-modal" id="batchTableModal" style={{ display: 'none' }}>
      <div className="modal-content" style={{ maxWidth: '460px', padding: '24px', borderRadius: '16px' }}>
        <div
          className="modal-title"
          style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <h3 id="batch-table-modal-title" style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: '#111827' }}>
            批次新增桌號
          </h3>
          <div
            className="modal-close"
            onClick={() => actions.closeBatchTableModal()}
            style={{ cursor: 'pointer', padding: '6px', fontSize: '20px', fontWeight: 700, color: '#64748b' }}
          >
            ✕
          </div>
        </div>
        <div className="modal-body">
          <div style={{ marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontWeight: 700, marginBottom: '6px', fontSize: '14px' }}
              id="i18n-batch-table-prefix-label"
            >
              桌號前綴 (選填)
            </label>
            <input
              type="text"
              id="batch-table-prefix"
              placeholder="例：A- 或 桌號"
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
          <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
            <div style={{ flex: 1 }}>
              <label
                style={{ display: 'block', fontWeight: 700, marginBottom: '6px', fontSize: '14px' }}
                id="i18n-batch-table-start-label"
              >
                起始編號
              </label>
              <input
                type="number"
                id="batch-table-start"
                defaultValue={1}
                min={1}
                max={999}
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
            <div style={{ flex: 1 }}>
              <label
                style={{ display: 'block', fontWeight: 700, marginBottom: '6px', fontSize: '14px' }}
                id="i18n-batch-table-end-label"
              >
                結束編號
              </label>
              <input
                type="number"
                id="batch-table-end"
                defaultValue={10}
                min={1}
                max={999}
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
          </div>
          <div style={{ marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontWeight: 700, marginBottom: '6px', fontSize: '14px' }}
              id="i18n-batch-table-sort-label"
            >
              起始排序
            </label>
            <input
              type="number"
              id="batch-table-sort"
              defaultValue={1}
              min={0}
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
        </div>
        <div className="modal-actions two" style={{ marginTop: '20px', display: 'flex', gap: '12px' }}>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ flex: 1, height: '48px', fontWeight: 700 }}
            onClick={() => actions.closeBatchTableModal()}
            id="i18n-batch-table-cancel-btn"
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            id="btn-save-batch-tables"
            style={{ flex: 1, height: '48px', fontWeight: 800 }}
            onClick={() => actions.submitBatchTable()}
          >
            <span id="i18n-batch-table-submit-btn">確認建立</span>
          </button>
        </div>
      </div>
    </div>
  );
}
