import { settingsActions as actions } from '../settings-actions';

export function TableQrModal() {
  return (
    <>
      <div className="modal settings-modal" id="tableQrModal" style={{ display: 'none' }}>
        <div className="modal-content" style={{ maxWidth: '480px', padding: '24px', borderRadius: '16px' }}>
          <div
            className="modal-title"
            style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <h3 id="table-qr-modal-title" style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: '#111827' }}>
              桌號 QR Code
            </h3>
            <div
              className="modal-close"
              onClick={() => actions.closeTableQrModal()}
              style={{ cursor: 'pointer', padding: '6px', fontSize: '20px', fontWeight: 700, color: '#64748b' }}
            >
              ✕
            </div>
          </div>
          <div className="modal-body" style={{ padding: '4px 0' }}>
            <div
              id="collection-qr-controls"
              style={{
                display: 'none',
                marginBottom: '14px',
                textAlign: 'left',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '12px'
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span id="qr-col-shift-label" style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  菜單集合 / 時段
                </span>
                <select
                  id="qr-col-shift-select"
                  onChange={() => actions.refreshCollectionQrPreview()}
                  style={{
                    minHeight: '48px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: '1.5px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#0f172a',
                    fontSize: '14px',
                    fontWeight: 600
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '10px' }}>
                <span id="qr-col-channel-label" style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  客群 / 歸因渠道
                </span>
                <select
                  id="qr-col-channel-select"
                  onChange={() => actions.refreshCollectionQrPreview()}
                  style={{
                    minHeight: '48px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: '1.5px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#0f172a',
                    fontSize: '14px',
                    fontWeight: 600
                  }}
                />
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px' }}>
                <input
                  type="text"
                  id="qr-col-new-label"
                  placeholder="新增客群名稱 (例如：資訊系、男宿A棟)"
                  style={{
                    flex: 1,
                    minHeight: '48px',
                    padding: '8px 12px',
                    borderRadius: '10px',
                    border: '1.5px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#0f172a',
                    fontSize: '14px'
                  }}
                />
                <button
                  type="button"
                  id="qr-col-add-btn"
                  onClick={() => actions.createQuickQrChannel()}
                  style={{
                    minHeight: '48px',
                    padding: '0 16px',
                    borderRadius: '10px',
                    border: '1.5px solid #059669',
                    background: '#ecfdf5',
                    color: '#065f46',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  建立渠道
                </button>
              </div>
            </div>
            <div
              id="table-qr-card-preview"
              style={{
                background: '#ffffff',
                border: '2px solid #e2e8f0',
                borderRadius: '16px',
                padding: '20px 16px',
                textAlign: 'center',
                boxShadow: '0 4px 12px rgba(0,0,0,0.03)'
              }}
            >
              <div id="table-qr-brand-display" style={{ fontWeight: 900, fontSize: '17px', color: '#0f172a', wordBreak: 'break-word' }}>
                -
              </div>
              <div
                id="table-qr-badge-box"
                style={{
                  margin: '10px auto',
                  display: 'inline-block',
                  background: 'var(--settings-green-surface)',
                  border: '1.5px solid var(--settings-green-line)',
                  borderRadius: '10px',
                  padding: '6px 20px'
                }}
              >
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--settings-green-text)', display: 'block' }} id="i18n-table-qr-dinein-badge">
                  內用桌號
                </span>
                <span
                  id="table-qr-label-display"
                  style={{ fontSize: '26px', fontWeight: 1000, color: 'var(--settings-green-text)', letterSpacing: '0.5px' }}
                >
                  -
                </span>
              </div>
              <div id="table-qr-canvas-wrap" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', margin: '12px auto', minHeight: '200px' }}>
                {/* Canvas or Img populated dynamically */}
              </div>
              <div id="i18n-table-qr-instruction-text" style={{ fontWeight: 900, fontSize: '15px', color: '#1e293b' }}>
                請掃描 QR Code 線上點餐
              </div>
              <div id="i18n-table-qr-sub-text" style={{ fontSize: '12.5px', color: '#64748b', marginTop: '3px' }}>
                掃描上方 QR Code 開啟菜單並送出訂單
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', marginTop: '14px', alignItems: 'center' }}>
              <input
                type="text"
                id="table-qr-url-input"
                readOnly
                style={{
                  flex: 1,
                  height: '46px',
                  padding: '8px 12px',
                  fontSize: '12.5px',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  color: '#475569',
                  boxSizing: 'border-box'
                }}
              />
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: '46px', padding: '0 14px', fontWeight: 700, borderRadius: '8px', whiteSpace: 'nowrap', minHeight: '46px' }}
                onClick={() => actions.copyTableQrUrl()}
                id="i18n-table-qr-copy-btn"
              >
                複製連結
              </button>
            </div>
          </div>
          <div className="modal-actions" style={{ marginTop: '20px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
            <button
              type="button"
              className="btn btn-ghost"
              id="btn-print-pos-table-qr"
              style={{
                height: '48px',
                fontWeight: 800,
                borderRadius: '8px',
                padding: '0 8px',
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
              onClick={() => actions.printTableQrToPrinter()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
              <span id="i18n-btn-qr-print-pos">出單機列印</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              id="btn-download-table-qr"
              style={{
                height: '48px',
                fontWeight: 800,
                borderRadius: '8px',
                padding: '0 8px',
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
              onClick={() => actions.downloadTableQrPng()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span id="i18n-btn-qr-download">下載圖片</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              id="btn-print-a4-table-qr"
              style={{
                height: '48px',
                fontWeight: 800,
                borderRadius: '8px',
                padding: '0 8px',
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
              onClick={() => actions.printSingleTableQrA4()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
              <span id="i18n-btn-qr-print-a4">A4 列印</span>
            </button>
          </div>
        </div>
      </div>
      <div id="tables-qr-print-sheet" className="tables-qr-print-sheet" style={{ display: 'none' }} />
    </>
  );
}
