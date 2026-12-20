import { usePosT } from '../../core/use-pos-t';
import { settingsActions as actions } from '../settings-actions';

export function PrinterGuideModal() {
  const t = usePosT();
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
                {t('printerGuideTitle')}
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#64748b', marginTop: '2px' }} id="i18n-printer-guide-sub">
                {t('printerGuideSub')}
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
                {t('printerGuideModeTitle')}
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--settings-green-text)' }} id="i18n-printer-guide-mode-auto-title">
                  {t('printerGuideModeAutoTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-mode-auto-desc">
                  {t('printerGuideModeAutoDesc')}
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--settings-green-text)' }} id="i18n-printer-guide-mode-auto-accept-title">
                  {t('printModeAutoAcceptTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-mode-auto-accept-desc">
                  {t('printerGuideModeAutoAcceptDesc')}
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5, marginTop: '4px' }}>
                <strong style={{ color: '#3b82f6' }} id="i18n-printer-guide-mode-manual-title">
                  {t('printerGuideModeManualTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-mode-manual-desc">
                  {t('printerGuideModeManualDesc')}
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
                {t('printerGuideLevelsTitle')}
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-full-title">
                  {t('printerGuideLevelFullTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-level-full-desc">
                  {t('printerGuideLevelFullDesc')}
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-bill-title">
                  {t('printerGuideLevelBillTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-level-bill-desc">
                  {t('printerGuideLevelBillDesc')}
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-single-title">
                  {t('printerGuideLevelSingleTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-level-single-desc">
                  {t('printerGuideLevelSingleDesc')}
                </span>
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }}>
                <strong style={{ color: '#0f172a' }} id="i18n-printer-guide-level-custom-title">
                  {t('printerGuideLevelCustomTitle')}
                </strong>
                <br />
                <span id="i18n-printer-guide-level-custom-desc">
                  {t('printerGuideLevelCustomDesc')}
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
                {t('printerGuideHardwareTitle')}
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }} id="i18n-printer-guide-hw-cashier">
                {t('printerGuideHwCashier')}
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }} id="i18n-printer-guide-hw-kitchen">
                {t('printerGuideHwKitchen')}
              </div>
              <div style={{ fontSize: 'var(--pos-text-meta)', color: '#475569', lineHeight: 1.5 }} id="i18n-printer-guide-hw-test">
                {t('printerGuideHwTest')}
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
                {t('printerGuideAlignTitle')}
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
                {t('printerGuideAlignBillHeading')}
              </h4>
              <p id="printer-guide-align-Receipt">{t('printerGuideAlignReceipt')}</p>
              <figure style={{ margin: '12px 0' }}>
                <svg viewBox="0 0 360 150" style={{ width: '100%', maxWidth: '360px' }} aria-hidden="true" fill="none" stroke="#475569" strokeWidth="2">
                  <path fill="white" d="M45 5h270v135H45z" />
                  <path d="M65 25h145m-145 18h230m-230 18h230m-230 18h100" />
                  <path style={{ fill: 'var(--settings-green-hover)' }} stroke="none" d="M46 90h268v35H46z" />
                  <path style={{ stroke: 'var(--settings-green-text)' }} strokeDasharray="6 4" d="M25 125h310" />
                </svg>
                <figcaption id="printer-guide-align-ReceiptCaption">{t('printerGuideAlignReceiptCaption')}</figcaption>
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
                {t('printerGuideAlignLabelHeading')}
              </h4>
              <p id="printer-guide-align-Label">{t('printerGuideAlignLabel')}</p>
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
                <figcaption id="printer-guide-align-LabelCaption">{t('printerGuideAlignLabelCaption')}</figcaption>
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
            {t('btnCloseGuide')}
          </button>
        </div>
      </div>
    </div>
  );
}
