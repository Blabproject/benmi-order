import { Card } from '@shared/ui/card';
import { Button } from '@shared/ui/button';
import { ChoiceInput } from '@shared/ui/choice-input';
import { NativeSelect } from '@shared/ui/native-select';
import { Input } from '@shared/ui/input';
import type { PosTranslationKey } from '@shared/i18n/pos-dictionary';
import { usePosT } from '../core/use-pos-t';
import { settingsActions as actions } from './settings-actions';
import { SettingsPanel } from './SettingsPanel';

const labelSizes: Array<{ value: string; labelKey: PosTranslationKey }> = [
  { value: '100x150', labelKey: 'printerOptTspl100x150' },
  { value: '76x130', labelKey: 'printerOptTspl76x130' },
  { value: '50x30', labelKey: 'printerOptTspl50x30' },
  { value: '40x30', labelKey: 'printerOptTspl40x30' }
];

const labelModes: Array<{ value: string; labelKey: PosTranslationKey; className: string }> = [
  { value: 'summary', labelKey: 'printerOptTsplModeSummary', className: 'i18n-opt-tspl-mode-summary' },
  { value: 'item_stickers', labelKey: 'printerOptTsplModeItems', className: 'i18n-opt-tspl-mode-items' }
];

function PrinterStation({ station }: { station: 'cashier' | 'kitchen' }) {
  const t = usePosT();
  const cashier = station === 'cashier';
  return (
    <Card flush className="printer-station-card" id={`printer-station-card-${station}`}>
      <div className="printer-station-header">
        <div className="ps-min-w-0">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <div className="printer-station-title" id={`i18n-printer-${station}-title`}>{t(cashier ? 'printerCashierTitle' : 'printerKitchenTitle')}</div>
            <div
              className="settings-printer-status-pill disconnected"
              id={`printer-${station}-status-pill`}
              style={{ fontSize: "var(--pos-text-meta)", padding: "3px 10px" }}
            >
              <span className="printer-status-dot offline" id={`printer-${station}-status-dot`} />
              <svg
                className="printer-status-check-icon"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <span id={`printer-${station}-status-text`}>{t('printerStatusNone')}</span>
            </div>
          </div>
          <div className="printer-station-desc" id={`i18n-printer-${station}-desc`}>{t(cashier ? 'printerCashierDesc' : 'printerKitchenDesc')}</div>
        </div>
        <label className="ui-switch" htmlFor={`printer-${station}-enabled`}>
          <ChoiceInput type="checkbox" id={`printer-${station}-enabled`} />
          <span className="ui-switch-track">
            <span className="ui-switch-thumb" />
          </span>
          <span className="ui-switch-label i18n-printer-enable-lbl">{t('printerEnableLabel')}</span>
        </label>
      </div>
      <div>
        <label htmlFor={`printer-${station}-protocol`} className="i18n-printer-protocol-lbl printer-field-label">{t('printerProtocolLabel')}</label>
        <NativeSelect
          id={`printer-${station}-protocol`}
          className="form-input form-select"
          onChange={() => actions.onPrinterProtocolChange(station)}
        >
          {cashier
            ? <option value="esc_pos" className="i18n-opt-escpos">{t('printerOptEscPos')}</option>
            : <option value="tspl" className="i18n-opt-tspl">{t('printerOptTspl')}</option>}
        </NativeSelect>
      </div>
      <div>
        <label htmlFor={`printer-${station}-interface`} className="i18n-printer-interface-lbl printer-field-label">{t('printerInterfaceLabel')}</label>
        <NativeSelect
          id={`printer-${station}-interface`}
          className="form-input form-select"
          onChange={() => actions.onPrinterInterfaceChange(station)}
        >
          <option value="network" className="i18n-opt-network">{t('printerInterfaceNetwork')}</option>
          <option value="bluetooth" className="i18n-opt-bluetooth">{t('printerInterfaceBluetooth')}</option>
        </NativeSelect>
      </div>
      <div id={`printer-${station}-network-box`} className="printer-sub-box">
        <div>
          <label htmlFor={`printer-${station}-ip`} className="i18n-printer-ip-lbl printer-field-label">{t('printerIpLabel')}</label>
          <Input
            type="text"
            id={`printer-${station}-ip`}
            className="form-input"
            style={{ fontFamily: "monospace", fontSize: "var(--pos-text-meta)" }}
            placeholder={cashier ? "192.168.1.100" : "192.168.1.101"}
          />
        </div>
        <div>
          <label htmlFor={`printer-${station}-port`} className="i18n-printer-port-lbl printer-field-label">{t('printerPortLabel')}</label>
          <Input type="number" id={`printer-${station}-port`} className="form-input" style={{ fontFamily: "monospace" }} defaultValue="9100" />
        </div>
      </div>
      <div id={`printer-${station}-bt-box`} className="printer-sub-box" style={{ display: "none" }}>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "5px" }}>
            <label className="i18n-printer-bt-lbl printer-field-label" style={{ marginBottom: "0" }}>{t('printerBtDeviceLabel')}</label>
            <Button
              type="button"
              className="btn btn-refresh-bt i18n-printer-bt-refresh"
              onClick={() => actions.refreshPairedBluetoothDevices(station)}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
              <span>{t('printerBtRefreshBtn')}</span>
            </Button>
          </div>
          <NativeSelect id={`printer-${station}-bt-device`} className="form-input form-select">
            <option value="" className="i18n-opt-bt-placeholder">{t('printerBtSelectPlaceholder')}</option>
          </NativeSelect>
          <div id={`printer-${station}-bt-status`} className="printer-bt-status" style={{ fontSize: "var(--pos-text-meta)", marginTop: "6px" }} />
        </div>
      </div>
      <div id={`printer-${station}-escpos-box`} style={cashier ? undefined : { display: "none" }}>
        <label htmlFor={`printer-${station}-paper`} className="i18n-printer-paper-lbl printer-field-label">{t('printerPaperLabel')}</label>
        <NativeSelect id={`printer-${station}-paper`} className="form-input form-select">
          <option value="80" className="i18n-opt-p80">{t('printerPaper80')}</option>
          <option value="58" className="i18n-opt-p58">{t('printerPaper58')}</option>
        </NativeSelect>
        <label className="printer-field-label i18n-printer-feed-before-cut" htmlFor={`printer-${station}-feed-before-cut`}>{t('printerFeedBeforeCut')}</label>
        <Input
          type="number"
          id={`printer-${station}-feed-before-cut`}
          className="form-input"
          min="0"
          max="150"
          step="1"
          defaultValue="80"
          title={t('printerFeedBeforeCutHint')}
        />
      </div>
      <div id={`printer-${station}-tspl-box`} className="printer-sub-box" style={cashier ? { display: "none" } : undefined}>
        <div>
          <label htmlFor={`printer-${station}-tspl-size`} className="i18n-printer-tspl-size-lbl printer-field-label">{t('printerTsplSizeLabel')}</label>
          <NativeSelect id={`printer-${station}-tspl-size`} className="form-input form-select" onChange={() => actions.onTsplSizeChange(station)}>
            {(cashier ? labelSizes : [...labelSizes].reverse()).map(({ value, labelKey }) => (
              <option key={value} value={value} className={`i18n-opt-tspl-${value}`}>{t(labelKey)}</option>
            ))}
            <option value="custom" className="i18n-opt-tspl-custom">{t('printerOptTsplCustom')}</option>
          </NativeSelect>
        </div>
        <div id={`printer-${station}-tspl-custom-size-box`} style={{ display: "none", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <div>
            <label htmlFor={`printer-${station}-tspl-width`} className="i18n-printer-tspl-width-lbl printer-field-label">{t('printerTsplWidthLabel')}</label>
            <Input type="number" id={`printer-${station}-tspl-width`} className="form-input" defaultValue={cashier ? 100 : 40} />
          </div>
          <div>
            <label htmlFor={`printer-${station}-tspl-height`} className="i18n-printer-tspl-height-lbl printer-field-label">{t('printerTsplHeightLabel')}</label>
            <Input type="number" id={`printer-${station}-tspl-height`} className="form-input" defaultValue={cashier ? 150 : 30} />
          </div>
        </div>
        <div>
          <label htmlFor={`printer-${station}-tspl-mode`} className="i18n-printer-tspl-mode-lbl printer-field-label">{t('printerTsplModeLabel')}</label>
          <NativeSelect id={`printer-${station}-tspl-mode`} className="form-input form-select">
            {(cashier ? labelModes : [...labelModes].reverse()).map(({ value, labelKey, className }) => (
              <option key={value} value={value} className={className}>{t(labelKey)}</option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <label htmlFor={`printer-${station}-tspl-dpi`} className="i18n-printer-tspl-dpi-lbl printer-field-label">{t('printerTsplDpiLabel')}</label>
          <NativeSelect id={`printer-${station}-tspl-dpi`} className="form-input form-select" defaultValue="203">
            <option value="203" className="i18n-opt-tspl-dpi-203">{t('printerOptTsplDpi203')}</option>
            <option value="300" className="i18n-opt-tspl-dpi-300">{t('printerOptTsplDpi300')}</option>
          </NativeSelect>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <div>
            <label htmlFor={`printer-${station}-tspl-x-offset`} className="i18n-printer-tspl-x-offset-lbl printer-field-label">{t('printerTsplXOffsetLabel')}</label>
            <Input type="number" id={`printer-${station}-tspl-x-offset`} className="form-input" defaultValue="0" step="0.5" min="-30" max="50" />
          </div>
          <div>
            <label htmlFor={`printer-${station}-tspl-y-offset`} className="i18n-printer-tspl-y-offset-lbl printer-field-label">{t('printerTsplYOffsetLabel')}</label>
            <Input type="number" id={`printer-${station}-tspl-y-offset`} className="form-input" defaultValue="0" step="0.5" min="-20" max="30" />
          </div>
        </div>
      </div>
      <Button type="button" className="btn btn-test-print" onClick={() => actions.testPOSPrinterStation(station)}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: "0" }}
        >
          <polyline points="6 9 6 2 18 2 18 9" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" />
        </svg>
        <span className="i18n-btn-test-print">{t('btnTestPrint')}</span>
      </Button>
    </Card>
  );
}

export function PrinterSettings() {
  const t = usePosT();
  return (
    <SettingsPanel section="printer">
      <div className="printer-reports" data-printer-reports="issues" role="status" aria-live="polite" hidden />
      <div data-slot="card-header" className="settings-panel-actions-header">
        <div>
          <h2 className="settings-card-title" id="i18n-setting-printer-title">{t('settingPrinterTitle')}</h2>
          <div style={{ fontSize: "var(--pos-text-meta)", color: "#64748b", fontWeight: "600", marginTop: "2px" }} id="i18n-setting-printer-sub">{t('settingPrinterSub')}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <Button
            className="settings-printer-status-pill disconnected"
            id="settings-printer-status-bar"
            style={{ display: "none" }}
            onClick={() => actions.switchSettingTab('setting-card-printer')}
            type="button"
          >
            <span className="printer-status-dot offline" id="printer-status-dot" />
            <svg
              className="printer-status-check-icon"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ flexShrink: "0" }}
            >
              <polyline points="6 9 6 2 18 2 18 9" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <rect x="6" y="14" width="12" height="8" />
            </svg>
            <span id="settings-printer-status-text">{t('printerStatusNone')}</span>
          </Button>
          <Button
            type="button"
            className="btn"
            variant="outline"
            onClick={() => actions.openPrinterGuideModal()}
            id="btn-open-printer-guide"
            style={{ padding: "9px 15px", fontSize: "var(--pos-text-meta)", fontWeight: "800", borderRadius: "8px", display: "inline-flex", alignItems: "center", gap: "7px", cursor: "pointer", transition: "all 0.15s ease" }}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
            <span id="i18n-btn-printer-guide">{t('btnPrinterGuide')}</span>
          </Button>
          <p id="printer-save-status" role="status" aria-live="polite" style={{ display: "none" }} />
        </div>
      </div>
      <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "20px" }}>
        <div style={{ background: "#f8fafc", padding: "18px 20px", borderRadius: "14px", border: "1.5px solid var(--border)", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div>
            <div style={{ fontWeight: "1000", fontSize: "var(--pos-text-body)", color: "#0f172a" }} id="i18n-printer-mode-title">{t('printModeTitle')}</div>
            <div style={{ fontSize: "var(--pos-text-meta)", color: "var(--muted)", marginTop: "2px" }} id="i18n-printer-mode-sub">{t('printModeSub')}</div>
          </div>
          <div role="group" aria-labelledby="i18n-printer-mode-title" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "12px", marginTop: "4px" }}>
            <label
              className="setting-mode-card"
              id="mode-card-print-auto"
              style={{ display: "flex", alignItems: "flex-start", gap: "14px", padding: "16px", borderRadius: "14px", border: "1.5px solid var(--border)", background: "#fff", cursor: "pointer" }}
            >
              <ChoiceInput
                type="radio"
                name="printer-mode-radio"
                id="printer-mode-auto"
                value="auto"
                onChange={() => actions.onPrinterModeChange('auto')}
                style={{ marginTop: "2px" }}
              />
              <div>
                <div style={{ fontWeight: "1000", fontSize: "var(--pos-text-body)", color: "#111827" }} id="i18n-print-mode-auto-title">{t('printModeAutoTitle')}</div>
                <div
                  style={{ fontSize: "var(--pos-text-meta)", color: "#4b5563", marginTop: "4px", lineHeight: "1.45" }}
                  id="i18n-print-mode-auto-desc"
                >{t('printModeAutoDesc')}</div>
              </div>
            </label>
            <label
              className="setting-mode-card"
              id="mode-card-print-auto-accept"
              style={{ display: "flex", alignItems: "flex-start", gap: "14px", padding: "16px", minHeight: "48px", borderRadius: "14px", border: "1.5px solid var(--border)", background: "#fff", cursor: "pointer" }}
            >
              <ChoiceInput
                type="radio"
                name="printer-mode-radio"
                id="printer-mode-auto-accept"
                value="auto-accept"
                aria-labelledby="i18n-print-mode-auto-accept-title"
                aria-describedby="i18n-print-mode-auto-accept-desc"
                onChange={() => actions.onPrinterModeChange('auto-accept')}
                style={{ marginTop: "2px" }}
              />
              <div>
                <div style={{ fontWeight: "1000", fontSize: "var(--pos-text-body)", color: "#111827" }} id="i18n-print-mode-auto-accept-title">{t('printModeAutoAcceptTitle')}</div>
                <div
                  style={{ fontSize: "var(--pos-text-meta)", color: "#4b5563", marginTop: "4px", lineHeight: "1.45" }}
                  id="i18n-print-mode-auto-accept-desc"
                >{t('printModeAutoAcceptDesc')}</div>
              </div>
            </label>
            <label
              className="setting-mode-card"
              id="mode-card-print-manual"
              style={{ display: "flex", alignItems: "flex-start", gap: "14px", padding: "16px", borderRadius: "14px", border: "1.5px solid var(--border)", background: "#fff", cursor: "pointer" }}
            >
              <ChoiceInput
                type="radio"
                name="printer-mode-radio"
                id="printer-mode-manual"
                value="manual"
                onChange={() => actions.onPrinterModeChange('manual')}
                style={{ marginTop: "2px" }}
              />
              <div>
                <div style={{ fontWeight: "1000", fontSize: "var(--pos-text-body)", color: "#111827" }} id="i18n-print-mode-manual-title">{t('printModeManualTitle')}</div>
                <div
                  style={{ fontSize: "var(--pos-text-meta)", color: "#4b5563", marginTop: "4px", lineHeight: "1.45" }}
                  id="i18n-print-mode-manual-desc"
                >{t('printModeManualDesc')}</div>
              </div>
            </label>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "16px" }}>
          <PrinterStation station="cashier" />
          <PrinterStation station="kitchen" />
        </div>
      </div>
    </SettingsPanel>
  );
}
