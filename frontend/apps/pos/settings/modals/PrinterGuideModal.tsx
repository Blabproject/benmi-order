import { settingsActions as actions } from '../settings-actions';

export function PrinterGuideModal() {
  return (
    <div
      className="modal settings-modal"
      id="printerGuideModal"
      style={{ display: 'none' }}
      onClick={event => {
        if (event.target === event.currentTarget) {
          actions.closePrinterGuideModal();
        }
      }}
    >
      <div
        className="modal-content"
        style={{
          maxWidth: '820px',
          borderRadius: '18px',
          padding: '24px',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.18)'
        }}
      >
        <div
          className="modal-title"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: '14px',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'var(--settings-green-surface)',
                border: '1px solid var(--settings-green-line)',
                color: 'var(--settings-green-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 1000, fontSize: 'var(--pos-text-body)', color: '#0f172a' }} id="i18n-printer-guide-title">
                出單與印表機功能使用指南
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#64748b', marginTop: '2px' }} id="i18n-printer-guide-sub">
                深入了解自動出單、單據規格與 3 段式列印操作技巧
              </div>
            </div>
          </div>
          <div className="modal-close" onClick={() => actions.closePrinterGuideModal()}>
            ✕
          </div>
        </div>

        <div className="modal-body" style={{ padding: '18px 4px 10px 4px', maxHeight: '70vh', overflowY: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ fontWeight: 900, fontSize: 'var(--pos-text-body)', color: '#1e293b' }} id="i18n-printer-guide-mode-title">
                1. 列印出單模式
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--settings-green-text)' }} id="i18n-printer-guide-mode-auto-title">
                  確認後自動列印
                </strong>
                <br />
                <span id="i18n-printer-guide-mode-auto-desc">
                  客人送出訂單後，系統先發出提示音。店員檢查內容並確認接單成功後，才自動列印「1 張收銀明細」與「全部餐點貼紙」。店員自行建立的訂單，送出即視為確認。
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--settings-green-text)' }} id="i18n-printer-guide-mode-auto-accept-title">
                  自動接單並列印
                </strong>
                <br />
                <span id="i18n-printer-guide-mode-auto-accept-desc">
                  啟用並設定至少一台印表機後，系統會自動接受並列印待確認的新訂單。加點或已修改的訂單仍由店員確認。
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5, marginTop: '4px' }}>
                <strong style={{ color: '#3b82f6' }} id="i18n-printer-guide-mode-manual-title">
                  手動列印模式 (Manual-print)
                </strong>
                <br />
                <span id="i18n-printer-guide-mode-manual-desc">
                  收到新單時僅發出通知音，店員需點進訂單詳細頁確認餐點內容後，點選 [整單全印] 才會出單。適合需先確認庫存或客製化說明門市。
                </span>
              </div>
            </div>

            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ fontWeight: 900, fontSize: 'var(--pos-text-body)', color: '#1e293b' }} id="i18n-printer-guide-levels-title">
                2. 訂單詳細頁 3 段式列印控制
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-full-title">
                  整單全印 (明細+標籤）
                </strong>
                <br />
                <span id="i18n-printer-guide-level-full-desc">
                  一鍵送出：1 張櫃檯明細 (給客人或留底) + N 張廚房貼紙 (每份餐點 1 張獨立杯貼/盒貼)。
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-bill-title">
                  僅印收銀明細
                </strong>
                <br />
                <span id="i18n-printer-guide-level-bill-desc">
                  僅出單張收據小票，適合結帳找零、補開客人明細或退換貨核對。
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-single-title">
                  單品貼紙列印與備餐勾選
                </strong>
                <br />
                <span id="i18n-printer-guide-level-single-desc">
                  每道餐點左側設有 [ ] 勾選方塊供廚房備餐核對；右側設有 [印單品貼紙] 鈕，遇卡紙或貼紙破損時可單獨補印該品項。
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-custom-title">
                  補印客製/緊急貼紙
                </strong>
                <br />
                <span id="i18n-printer-guide-level-custom-desc">
                  點開可快選常見備註 (如：不要香菜、去冰、微辣) 或手動輸入特殊要求，立即印出獨立小貼紙貼在餐盒上。
                </span>
              </div>
            </div>

            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ fontWeight: 900, fontSize: 'var(--pos-text-body)', color: '#1e293b' }} id="i18n-printer-guide-hardware-title">
                3. 雙印表機 (Dual-Station) 建議設定
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }} id="i18n-printer-guide-hw-cashier">
                • 櫃檯印表機：建議使用 ESC/POS 協定熱感應小票機 (80mm 或 58mm)，連接 Wi-Fi (Port 9100) 或藍牙。
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }} id="i18n-printer-guide-hw-kitchen">
                • 廚房/吧台印表機：建議使用 TSPL 協定標籤貼紙機 (如 Aimo, Xprinter 40x30mm / 50x30mm)，模式選「單品/杯貼標籤」。
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }} id="i18n-printer-guide-hw-test">
                • 每日開班前建議點選「測試列印」確認連線通暢。
              </div>
            </div>

            <section
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '16px',
                color: '#475569',
                lineHeight: 1.6,
                fontSize: 'var(--pos-text-meta)'
              }}
              aria-labelledby="printer-guide-align-Title"
            >
              <h3 id="printer-guide-align-Title" style={{ margin: '0 0 12px', color: '#1e293b' }}>
                4. 列印位置與裁切
              </h3>
              <h4
                id="printer-guide-align-BillHeading"
                style={{
                  display: 'inline-block',
                  margin: '4px 0 6px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: '#dbeafe',
                  color: '#1d4ed8',
                  fontSize: 'var(--pos-text-body)'
                }}
              >
                RECEIPT · 收據列印
              </h4>
              <p id="printer-guide-align-Receipt" />
              <figure style={{ margin: '12px 0' }}>
                <svg viewBox="0 0 360 150" style={{ width: '100%', maxWidth: '360px' }} aria-hidden="true" fill="none" stroke="#475569" strokeWidth="2">
                  <path fill="white" d="M45 5h270v135H45z" />
                  <path d="M65 25h145m-145 18h230m-230 18h230m-230 18h100" />
                  <path style={{ fill: 'var(--settings-green-hover)' }} stroke="none" d="M46 90h268v35H46z" />
                  <path style={{ stroke: 'var(--settings-green-text)' }} strokeDasharray="6 4" d="M25 125h310" />
                </svg>
                <figcaption id="printer-guide-align-ReceiptCaption" />
              </figure>
              <h4
                id="printer-guide-align-LabelHeading"
                style={{
                  display: 'inline-block',
                  margin: '10px 0 6px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: 'var(--settings-green-hover)',
                  color: 'var(--settings-green-text)',
                  fontSize: 'var(--pos-text-body)'
                }}
              >
                LABEL · 貼紙列印
              </h4>
              <p id="printer-guide-align-Label" />
              <figure style={{ margin: '12px 0 0' }}>
                <svg viewBox="0 0 360 150" style={{ width: '100%', maxWidth: '360px' }} aria-hidden="true" fill="none" stroke="#475569" strokeWidth="2">
                  <rect x="45" y="10" width="270" height="130" rx="8" fill="white" />
                  <path strokeDasharray="4 4" d="M65 30h130v65H65z" />
                  <path style={{ stroke: 'var(--settings-green-text)' }} d="M95 60h130v65H95zM65 20h170m-8-6 8 6-8 6M55 30v95m-6-8 6 8 6-8" />
                  <text x="245" y="26" style={{ fill: 'var(--settings-green-text)' }} stroke="none" fontSize="16">
                    +X
                  </text>
                  <text x="20" y="140" style={{ fill: 'var(--settings-green-text)' }} stroke="none" fontSize="16">
                    +Y
                  </text>
                </svg>
                <figcaption id="printer-guide-align-LabelCaption" />
              </figure>
            </section>
          </div>
        </div>

        <div
          className="modal-actions"
          style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', marginTop: '14px', display: 'flex', justifyContent: 'flex-end' }}
        >
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => actions.closePrinterGuideModal()}
            style={{ padding: '10px 24px', fontWeight: 800, borderRadius: '8px' }}
            id="i18n-btn-close-guide"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
}
