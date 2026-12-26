import {
  byId,
  getCurrentLocale,
  getHost,
  inputById,
  type PrinterSettingsPayload,
  type PrinterStationConfig,
  selectById,
  showSettingsToast,
  tr
} from './shared';
import { applyOptionCardStyle } from './store-profile-controller';

export interface PrinterNavControllerDeps {
  resetStorePinChangeForm: (preserveOrigin?: boolean) => void;
}

export type PrinterStationId = 'cashier' | 'kitchen';
export type PrinterConnectionState = 'unconfigured' | 'checking' | 'connected' | 'disconnected';

interface StationConnectionRecord {
  targetKey: string;
  state: PrinterConnectionState;
  error?: string;
}

function createDefaultConnectionMap(): Record<PrinterStationId, StationConnectionRecord> {
  return {
    cashier: { targetKey: '', state: 'unconfigured' },
    kitchen: { targetKey: '', state: 'unconfigured' }
  };
}

let printerAutoSaveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let stationConnectionMap: Record<PrinterStationId, StationConnectionRecord> = createDefaultConnectionMap();
let stationProbeSeq: Record<PrinterStationId, number> = { cashier: 0, kitchen: 0 };
let pairedBtDeviceCount: Record<PrinterStationId, number | null> = { cashier: null, kitchen: null };
let pairedBtScanError: Record<PrinterStationId, string | null> = { cashier: null, kitchen: null };
let pairedBtScanning: Record<PrinterStationId, boolean> = { cashier: false, kitchen: false };
let btProbeChain: Promise<void> = Promise.resolve();

export function resetPrinterConnectionStateForTest(): void {
  if (printerAutoSaveDebounceTimer !== null) {
    clearTimeout(printerAutoSaveDebounceTimer);
    printerAutoSaveDebounceTimer = null;
  }
  stationConnectionMap = createDefaultConnectionMap();
  stationProbeSeq = { cashier: 0, kitchen: 0 };
  pairedBtDeviceCount = { cashier: null, kitchen: null };
  pairedBtScanError = { cashier: null, kitchen: null };
  pairedBtScanning = { cashier: false, kitchen: false };
  btProbeChain = Promise.resolve();
}

function toStationId(station: string): PrinterStationId {
  return station === 'kitchen' ? 'kitchen' : 'cashier';
}

function getStationTargetKey(cfg: PrinterStationConfig | undefined | null): string {
  if (!cfg || !cfg.enabled) return '';
  if (cfg.interface_type === 'bluetooth') {
    const mac = String(cfg.mac_address || '').trim();
    return mac ? `bluetooth|${mac}` : '';
  }
  const ip = String(cfg.ip || '').trim();
  const port = Number(cfg.port) || 9100;
  return ip ? `network|${ip}:${port}` : '';
}

function isPrinterSettingsPanelActive(): boolean {
  return Boolean(byId('setting-card-printer')?.classList.contains('active'));
}

function trParams(key: string, params: Record<string, string | number>, fallback: string): string {
  const host = getHost();
  let template = fallback;
  if (typeof host.t === 'function') {
    const val = host.t(key, params);
    if (typeof val === 'string' && val.length > 0 && val !== key) {
      template = val;
    }
  }
  let out = template;
  for (const [paramKey, paramValue] of Object.entries(params)) {
    out = out.split(`{${paramKey}}`).join(String(paramValue));
  }
  return out;
}

function createCheckCircleSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '10');
  svg.appendChild(circle);

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'm9 12 2 2 4-4');
  svg.appendChild(path);

  return svg;
}

function isViLocale(): boolean {
  const host = getHost();
  return (
    getCurrentLocale() === 'vi' ||
    host.currentLang === 'vi' ||
    host.currentLanguage === 'vi'
  );
}

function renderBluetoothStatusLine(station: PrinterStationId, stationCfg: PrinterStationConfig): void {
  const statusEl = byId(station === 'kitchen' ? 'printer-kitchen-bt-status' : 'printer-cashier-bt-status');
  if (!statusEl) return;

  const isVi = isViLocale();
  const selectEl = selectById(station === 'kitchen' ? 'printer-kitchen-bt-device' : 'printer-cashier-bt-device');
  const mac = String(stationCfg.mac_address || '').trim();
  const selectedOptName =
    mac && selectEl && selectEl.value === mac ? selectEl.selectedOptions?.[0]?.dataset?.name || '' : '';
  const deviceName = String(stationCfg.device_name || selectedOptName || mac).trim();
  const targetKey = getStationTargetKey(stationCfg);

  statusEl.textContent = '';

  if (pairedBtScanning[station]) {
    statusEl.className = 'printer-bt-status is-checking';
    statusEl.dataset.state = 'checking';
    statusEl.textContent = tr(
      'printerBtConnecting',
      isVi ? 'Đang tìm thiết bị Bluetooth đã ghép đôi...' : '正在搜尋已配對裝置...'
    );
    return;
  }

  const scanError = pairedBtScanError[station];
  if (scanError && !mac) {
    statusEl.className = 'printer-bt-status is-disconnected';
    statusEl.dataset.state = 'error';
    statusEl.textContent = scanError
      ? trParams(
          'printerBtScanFailed',
          { reason: scanError },
          isVi ? 'Không thể lấy danh sách Bluetooth: {reason}' : '無法取得藍牙裝置清單：{reason}'
        )
      : tr(
          'printerBtScanFailedGeneric',
          isVi ? 'Không thể lấy danh sách Bluetooth' : '無法取得藍牙裝置清單'
        );
    return;
  }

  if (!mac) {
    statusEl.className = 'printer-bt-status';
    statusEl.dataset.state = 'idle';
    const count = pairedBtDeviceCount[station];
    if (count === 0) {
      statusEl.textContent = tr(
        'printerBtNoDevices',
        isVi
          ? 'Chưa tìm thấy máy in Bluetooth nào. Vui lòng ghép đôi trong Cài đặt Android trước'
          : '未發現已配對裝置，請先至 Android 設定中完成配對'
      );
    } else if (count !== null && count > 0) {
      statusEl.textContent = trParams(
        'printerBtSelectToConnect',
        { count },
        isVi
          ? 'Tìm thấy {count} thiết bị đã ghép đôi, vui lòng chọn máy in'
          : '已找到 {count} 個已配對裝置，請選擇印表機'
      );
    }
    return;
  }

  if (!stationCfg.enabled) {
    statusEl.className = 'printer-bt-status';
    statusEl.dataset.state = 'idle';
    statusEl.textContent = trParams(
      'printerBtSelectedDisabled',
      { name: deviceName },
      isVi
        ? 'Đã chọn {name} (vui lòng kích hoạt máy in để kết nối)'
        : '已選擇 {name}（請先啟用印表機以連線）'
    );
    return;
  }

  const conn = stationConnectionMap[station];
  if (targetKey && conn.targetKey === targetKey && conn.state === 'connected') {
    statusEl.className = 'printer-bt-status is-connected';
    statusEl.dataset.state = 'connected';
    statusEl.appendChild(createCheckCircleSvg());
    const textSpan = document.createElement('span');
    textSpan.textContent = trParams(
      'printerBtConnected',
      { name: deviceName },
      isVi ? 'Đã kết nối: {name}' : '已連線：{name}'
    );
    statusEl.appendChild(textSpan);
    return;
  }

  if (targetKey && conn.targetKey === targetKey && conn.state === 'checking') {
    statusEl.className = 'printer-bt-status is-checking';
    statusEl.dataset.state = 'checking';
    statusEl.textContent = trParams(
      'printerBtCheckingConnection',
      { name: deviceName },
      isVi ? 'Đang kiểm tra kết nối với {name}...' : '正在確認與 {name} 的連線...'
    );
    return;
  }

  statusEl.className = 'printer-bt-status is-disconnected';
  statusEl.dataset.state = 'error';
  statusEl.textContent = trParams(
    'printerBtConnectionFailed',
    { name: deviceName },
    isVi
      ? 'Chưa kết nối được tới {name}, hãy kiểm tra máy in đã bật'
      : '無法連線至 {name}，請確認印表機已開機'
  );
}

function reconcileStationConnectionMap(): void {
  const printerService = getHost().PrinterService;
  if (!printerService) return;
  const settings = printerService.getSettings() || {};
  (['cashier', 'kitchen'] as const).forEach(st => {
    const targetKey = getStationTargetKey(settings[st] || {});
    if (!targetKey) {
      stationProbeSeq[st] += 1;
      stationConnectionMap[st] = { targetKey: '', state: 'unconfigured' };
    } else if (stationConnectionMap[st].targetKey !== targetKey) {
      stationProbeSeq[st] += 1;
      stationConnectionMap[st] = { targetKey, state: 'disconnected' };
    }
  });
}

export async function verifyPOSPrinterConnection(
  station: string,
  options?: { force?: boolean }
): Promise<boolean> {
  const st = toStationId(station);
  const printerService = getHost().PrinterService;
  if (!printerService) return false;

  const settings = printerService.getSettings() || {};
  const stationCfg: PrinterStationConfig = settings[st] || {};
  const targetKey = getStationTargetKey(stationCfg);

  if (!targetKey) {
    stationProbeSeq[st] += 1;
    stationConnectionMap[st] = { targetKey: '', state: 'unconfigured' };
    updateSettingsPrinterStatusDisplay();
    return false;
  }

  const currentConn = stationConnectionMap[st];
  if (
    !options?.force &&
    currentConn.targetKey === targetKey &&
    (currentConn.state === 'connected' || currentConn.state === 'checking')
  ) {
    updateSettingsPrinterStatusDisplay();
    return currentConn.state === 'connected';
  }

  if (typeof printerService.testConnection !== 'function') {
    stationProbeSeq[st] += 1;
    stationConnectionMap[st] = { targetKey, state: 'disconnected' };
    updateSettingsPrinterStatusDisplay();
    return false;
  }

  if (stationCfg.interface_type === 'bluetooth' && printerService.isPrinterBusy?.()) {
    if (currentConn.targetKey !== targetKey) {
      stationConnectionMap[st] = { targetKey, state: 'disconnected' };
    }
    updateSettingsPrinterStatusDisplay();
    return stationConnectionMap[st].state === 'connected';
  }

  const seq = ++stationProbeSeq[st];
  stationConnectionMap[st] = { targetKey, state: 'checking' };
  updateSettingsPrinterStatusDisplay();

  const runProbe = async (): Promise<boolean> => {
    const preCheckCfg: PrinterStationConfig = (printerService.getSettings() || {})[st] || {};
    if (stationProbeSeq[st] !== seq || getStationTargetKey(preCheckCfg) !== targetKey) {
      return false;
    }

    if (stationCfg.interface_type === 'bluetooth' && printerService.isPrinterBusy?.()) {
      return false;
    }

    try {
      const result = await printerService.testConnection!(stationCfg);
      const latestCfg: PrinterStationConfig = (printerService.getSettings() || {})[st] || {};
      if (stationProbeSeq[st] !== seq || getStationTargetKey(latestCfg) !== targetKey) {
        return false;
      }
      if (result && typeof result === 'object' && (result as { success?: boolean }).success === false) {
        stationConnectionMap[st] = { targetKey, state: 'disconnected' };
        updateSettingsPrinterStatusDisplay();
        return false;
      }
      stationConnectionMap[st] = { targetKey, state: 'connected' };
      updateSettingsPrinterStatusDisplay();
      return true;
    } catch (err) {
      const latestCfg: PrinterStationConfig = (printerService.getSettings() || {})[st] || {};
      if (stationProbeSeq[st] !== seq || getStationTargetKey(latestCfg) !== targetKey) {
        return false;
      }
      const msg = err instanceof Error ? err.message : String(err);
      stationConnectionMap[st] = { targetKey, state: 'disconnected', error: msg };
      updateSettingsPrinterStatusDisplay();
      return false;
    }
  };

  if (stationCfg.interface_type === 'bluetooth') {
    let probeResult = false;
    const queued = btProbeChain.then(
      async () => {
        probeResult = await runProbe();
      },
      async () => {
        probeResult = await runProbe();
      }
    );
    btProbeChain = queued;
    await queued;
    return probeResult;
  }

  return runProbe();
}

function verifyConfiguredPrinters(options?: { force?: boolean }): Promise<[boolean, boolean]> {
  return Promise.all([
    verifyPOSPrinterConnection('cashier', options),
    verifyPOSPrinterConnection('kitchen', options)
  ]);
}

export function onTsplSizeChange(station: string): void {
  const isKitchen = station === 'kitchen';
  const sizeSel = selectById(isKitchen ? 'printer-kitchen-tspl-size' : 'printer-cashier-tspl-size');
  const customBox = byId(isKitchen ? 'printer-kitchen-tspl-custom-size-box' : 'printer-cashier-tspl-custom-size-box');
  const size = sizeSel ? sizeSel.value : '100x150';
  if (customBox) {
    customBox.style.display = size === 'custom' ? 'grid' : 'none';
  }
}

export function onPrinterProtocolChange(station: string): void {
  const isKitchen = station === 'kitchen';
  const protoSel = selectById(isKitchen ? 'printer-kitchen-protocol' : 'printer-cashier-protocol');
  const escBox = byId(isKitchen ? 'printer-kitchen-escpos-box' : 'printer-cashier-escpos-box');
  const tsplBox = byId(isKitchen ? 'printer-kitchen-tspl-box' : 'printer-cashier-tspl-box');

  const protocol = isKitchen ? 'tspl' : 'esc_pos';
  if (protoSel) protoSel.value = protocol;
  if (protocol === 'tspl') {
    if (escBox) escBox.style.display = 'none';
    if (tsplBox) tsplBox.style.display = 'flex';
    onTsplSizeChange(station);
  } else {
    if (escBox) escBox.style.display = 'block';
    if (tsplBox) tsplBox.style.display = 'none';
  }
}

function ensureSavedBtOptionSelected(selectEl: HTMLSelectElement | null, mac?: string, deviceName?: string): void {
  if (!selectEl) return;
  const cleanMac = String(mac || '').trim();
  if (!cleanMac) return;
  const cleanName = String(deviceName || '').trim();
  const existing = Array.from(selectEl.options || []).find(opt => opt.value === cleanMac);
  if (existing) {
    existing.selected = true;
    if (cleanName && !existing.dataset.name) existing.dataset.name = cleanName;
  } else {
    const opt = document.createElement('option');
    opt.value = cleanMac;
    opt.innerText = cleanName && cleanName !== cleanMac ? `${cleanName} (${cleanMac})` : cleanMac;
    opt.dataset.name = cleanName || cleanMac;
    opt.selected = true;
    selectEl.appendChild(opt);
  }
  selectEl.value = cleanMac;
}

export async function refreshPairedBluetoothDevices(
  station = 'all',
  targetMacs: Record<string, string> | null = null
): Promise<void> {
  const printerService = getHost().PrinterService;
  if (!printerService) return;
  const stations: PrinterStationId[] = station === 'all' ? ['cashier', 'kitchen'] : [toStationId(station)];
  const savedSettings = printerService.getSettings() || {};

  for (const st of stations) {
    const selectEl = selectById(st === 'kitchen' ? 'printer-kitchen-bt-device' : 'printer-cashier-bt-device');
    const savedSt: PrinterStationConfig = (st === 'kitchen' ? savedSettings.kitchen : savedSettings.cashier) || {};
    const explicitMac = targetMacs && targetMacs[st] !== undefined ? targetMacs[st] : null;
    const preservedMac = (explicitMac !== null ? explicitMac : selectEl?.value || savedSt.mac_address || '').trim();
    const preservedName = (selectEl?.selectedOptions?.[0]?.dataset?.name || savedSt.device_name || '').trim();

    pairedBtScanning[st] = true;
    pairedBtScanError[st] = null;
    renderBluetoothStatusLine(st, savedSt);

    let scanFailed = false;
    try {
      const res = await printerService.getPairedBluetoothDevices();
      const devices = res?.devices || [];
      pairedBtDeviceCount[st] = devices.length;
      pairedBtScanError[st] = null;

      if (selectEl) {
        const currentVal = preservedMac || selectEl.value || '';
        selectEl.innerHTML = `<option value="">${tr('printerBtSelectPlaceholder', '-- 請選擇已配對的藍牙印表機 --')}</option>`;

        if (devices.length === 0) {
          if (currentVal) {
            ensureSavedBtOptionSelected(selectEl, currentVal, preservedName);
          }
        } else {
          let matched = false;
          devices.forEach(dev => {
            const opt = document.createElement('option');
            opt.value = dev.address;
            opt.innerText = `${dev.name} (${dev.address})`;
            opt.dataset.name = dev.name;
            if (dev.address === currentVal) {
              opt.selected = true;
              matched = true;
            }
            selectEl.appendChild(opt);
          });
          if (currentVal && !matched) {
            ensureSavedBtOptionSelected(selectEl, currentVal, preservedName);
          }
        }
      }
    } catch (err) {
      scanFailed = true;
      console.warn('[PrinterSettings] BT scan error:', err);
      if (selectEl && preservedMac) {
        ensureSavedBtOptionSelected(selectEl, preservedMac, preservedName);
      }
      const msg = err instanceof Error ? err.message : String(err);
      pairedBtScanError[st] = msg || tr('printerBtScanFailedGeneric', '無法取得藍牙裝置清單');
    } finally {
      pairedBtScanning[st] = false;
    }

    const currentSettings = printerService.getSettings() || {};
    const currentStCfg: PrinterStationConfig = currentSettings[st] || {};
    const targetKey = getStationTargetKey(currentStCfg);

    if (scanFailed && targetKey.startsWith('bluetooth|')) {
      stationProbeSeq[st] += 1;
      stationConnectionMap[st] = { targetKey, state: 'disconnected', error: pairedBtScanError[st] || undefined };
    }

    updateSettingsPrinterStatusDisplay();

    if (!scanFailed && isPrinterSettingsPanelActive() && targetKey.startsWith('bluetooth|')) {
      void verifyPOSPrinterConnection(st, { force: targetMacs === null });
    }
  }
}

export function onPrinterInterfaceChange(station: string, shouldRefreshBt = true): void {
  const isKitchen = station === 'kitchen';
  const sel = selectById(isKitchen ? 'printer-kitchen-interface' : 'printer-cashier-interface');
  const netBox = byId(isKitchen ? 'printer-kitchen-network-box' : 'printer-cashier-network-box');
  const btBox = byId(isKitchen ? 'printer-kitchen-bt-box' : 'printer-cashier-bt-box');

  const iface = sel ? sel.value : 'network';
  if (iface === 'bluetooth') {
    if (netBox) netBox.style.display = 'none';
    if (btBox) btBox.style.display = 'flex';
    if (shouldRefreshBt !== false) {
      void refreshPairedBluetoothDevices(station);
    }
  } else {
    if (netBox) netBox.style.display = 'flex';
    if (btBox) btBox.style.display = 'none';
  }
}

export function updatePrintModeCardStyles(selectedMode: string | undefined): void {
  document.querySelectorAll<HTMLInputElement>('input[name="printer-mode-radio"]').forEach(radio => {
    applyOptionCardStyle(radio.closest('.setting-mode-card'), radio.value === selectedMode);
  });
}

export function updatePrintActionAvailability(): void {
  const printerService = getHost().PrinterService;
  if (!printerService) return;
  printerService.renderPrintReports();
  const capabilities = printerService.getPrintCapabilities();
  const disabledBillTitle = tr('printDisabledBill', '請先啟用並設定 Bill 印表機');
  const disabledStickersTitle = tr('printDisabledStickers', '請先啟用並設定貼紙印表機');
  const disabledFullTitle = tr('printDisabledFull', '整單列印需要同時啟用 Bill 與貼紙印表機');

  document.querySelectorAll<HTMLButtonElement>('[data-print-action]').forEach(control => {
    const action = control.dataset.printAction;
    const enabled =
      action === 'bill'
        ? capabilities.bill
        : action === 'stickers'
          ? capabilities.stickers
          : capabilities.bill && capabilities.stickers;
    const disabledTitle =
      action === 'bill' ? disabledBillTitle : action === 'stickers' ? disabledStickersTitle : disabledFullTitle;

    control.disabled = !enabled || printerService.isPrinterBusy();
    control.setAttribute('aria-disabled', String(control.disabled));
    control.classList.toggle('is-printer-disabled', !enabled);
    if (!enabled) control.setAttribute('title', disabledTitle);
    else if (control.dataset.printActionTitle) control.setAttribute('title', control.dataset.printActionTitle);
    else control.removeAttribute('title');
  });
}

export function updateSettingsPrinterStatusDisplay(): void {
  const host = getHost();
  const isVi = isViLocale();

  const lblCashier = tr('printerStationCashierShort', isVi ? 'Thu ngân' : '櫃檯');
  const lblKitchen = tr('printerStationKitchenShort', isVi ? 'Bếp' : '廚房');
  const lblBT = tr('printerTypeBluetooth', isVi ? 'Bluetooth' : '藍牙');
  const lblLAN = tr('printerTypeLAN', isVi ? 'Mạng LAN' : '區網');
  const lblDisabled = tr('printerDisabled', isVi ? 'Đã tắt' : '已停用');
  const lblNone = tr('printerStatusNone', isVi ? 'Chưa kết nối máy in' : '未連線印表機');
  const lblNotConfigured = tr('printerNotConfigured', isVi ? 'Chưa thiết lập' : '未設定連線');
  const lblChecking = tr('printerStatusChecking', isVi ? 'Đang kiểm tra kết nối...' : '連線確認中...');
  const lblDisconnected = tr('printerStatusDisconnectedShort', isVi ? 'Chưa kết nối' : '未連線');

  let cashier: PrinterStationConfig = {};
  let kitchen: PrinterStationConfig = {};

  const printerService = host.PrinterService;
  if (printerService) {
    const settings = printerService.getSettings() || {};
    cashier = settings.cashier || {};
    kitchen = settings.kitchen || {};
  } else {
    const cashEl = inputById('printer-cashier-enabled');
    cashier.enabled = cashEl ? cashEl.checked : false;
    const kitEl = inputById('printer-kitchen-enabled');
    kitchen.enabled = kitEl ? kitEl.checked : false;
  }

  const getStationSummary = (station: PrinterStationId, stationCfg: PrinterStationConfig) => {
    const targetKey = getStationTargetKey(stationCfg);
    const conn = stationConnectionMap[station];
    const effectiveState: PrinterConnectionState = !targetKey
      ? 'unconfigured'
      : conn.targetKey === targetKey
        ? conn.state
        : 'disconnected';
    let desc = '';
    if (stationCfg.interface_type === 'bluetooth') {
      const name = String(stationCfg.device_name || stationCfg.mac_address || '').trim();
      if (name) desc = `${name} (${lblBT})`;
    } else if (String(stationCfg.ip || '').trim()) {
      desc = `${String(stationCfg.ip).trim()}:${stationCfg.port || 9100} (${lblLAN})`;
    }
    return { targetKey, effectiveState, desc };
  };

  const updateStationPill = (
    station: PrinterStationId,
    stationCfg: PrinterStationConfig,
    pillId: string,
    dotId: string,
    textId: string
  ) => {
    const pill = byId(pillId);
    const dot = byId(dotId);
    const text = byId(textId);
    if (!pill || !text) return;
    if (!stationCfg.enabled) {
      if (dot) dot.className = 'printer-status-dot offline';
      pill.className = 'settings-printer-status-pill disconnected';
      text.textContent = lblDisabled;
      return;
    }
    const { targetKey, effectiveState, desc } = getStationSummary(station, stationCfg);
    if (!targetKey || !desc) {
      if (dot) dot.className = 'printer-status-dot offline';
      pill.className = 'settings-printer-status-pill disconnected';
      text.textContent = lblNotConfigured;
      return;
    }
    if (effectiveState === 'connected') {
      if (dot) dot.className = 'printer-status-dot online';
      pill.className = 'settings-printer-status-pill connected';
      text.textContent = desc;
    } else if (effectiveState === 'checking') {
      if (dot) dot.className = 'printer-status-dot checking';
      pill.className = 'settings-printer-status-pill checking';
      text.textContent = `${desc} · ${lblChecking}`;
    } else {
      if (dot) dot.className = 'printer-status-dot offline';
      pill.className = 'settings-printer-status-pill disconnected';
      text.textContent = `${desc} · ${lblDisconnected}`;
    }
  };

  updateStationPill('cashier', cashier, 'printer-cashier-status-pill', 'printer-cashier-status-dot', 'printer-cashier-status-text');
  updateStationPill('kitchen', kitchen, 'printer-kitchen-status-pill', 'printer-kitchen-status-dot', 'printer-kitchen-status-text');

  renderBluetoothStatusLine('cashier', cashier);
  renderBluetoothStatusLine('kitchen', kitchen);

  const statusBar = byId('settings-printer-status-bar');
  const statusDot = byId('printer-status-dot');
  const statusText = byId('settings-printer-status-text');
  if (statusBar && statusText) {
    const cashierInfo = getStationSummary('cashier', cashier);
    const kitchenInfo = getStationSummary('kitchen', kitchen);
    const connectedPrinters: string[] = [];

    if (cashier.enabled && cashierInfo.targetKey && cashierInfo.effectiveState === 'connected') {
      const name =
        cashier.interface_type === 'bluetooth'
          ? String(cashier.device_name || cashier.mac_address || '').trim()
          : `${String(cashier.ip || '').trim()}:${cashier.port || 9100}`;
      connectedPrinters.push(`${lblCashier}: ${name}`);
    }
    if (kitchen.enabled && kitchenInfo.targetKey && kitchenInfo.effectiveState === 'connected') {
      const name =
        kitchen.interface_type === 'bluetooth'
          ? String(kitchen.device_name || kitchen.mac_address || '').trim()
          : `${String(kitchen.ip || '').trim()}:${kitchen.port || 9100}`;
      connectedPrinters.push(`${lblKitchen}: ${name}`);
    }

    const anyChecking =
      (cashier.enabled && cashierInfo.targetKey && cashierInfo.effectiveState === 'checking') ||
      (kitchen.enabled && kitchenInfo.targetKey && kitchenInfo.effectiveState === 'checking');

    if (connectedPrinters.length > 0) {
      if (statusDot) statusDot.className = 'printer-status-dot online';
      statusBar.className = 'settings-printer-status-pill connected';
      statusText.textContent = connectedPrinters.join(' | ');
    } else if (anyChecking) {
      if (statusDot) statusDot.className = 'printer-status-dot checking';
      statusBar.className = 'settings-printer-status-pill checking';
      statusText.textContent = lblChecking;
    } else {
      if (statusDot) statusDot.className = 'printer-status-dot offline';
      statusBar.className = 'settings-printer-status-pill disconnected';
      statusText.textContent = lblNone;
    }
  }
}

export function savePOSPrinterSettings(silent = false): boolean {
  const printerService = getHost().PrinterService;
  if (!printerService) return false;

  const mode = document.querySelector<HTMLInputElement>('input[name="printer-mode-radio"]:checked')?.value;

  const cashEnabled = inputById('printer-cashier-enabled');
  const cashInterface = selectById('printer-cashier-interface');
  const cashIp = inputById('printer-cashier-ip');
  const cashPort = inputById('printer-cashier-port');
  const cashBtSelect = selectById('printer-cashier-bt-device');
  const cashPaper = selectById('printer-cashier-paper');
  const cashFeed = inputById('printer-cashier-feed-before-cut');
  const cashTsplSize = selectById('printer-cashier-tspl-size');
  const cashTsplW = inputById('printer-cashier-tspl-width');
  const cashTsplH = inputById('printer-cashier-tspl-height');
  const cashTsplMode = selectById('printer-cashier-tspl-mode');
  const cashTsplDpi = selectById('printer-cashier-tspl-dpi');
  const cashTsplXOffset = inputById('printer-cashier-tspl-x-offset');
  const cashTsplYOffset = inputById('printer-cashier-tspl-y-offset');

  const cashBtOpt = cashBtSelect?.selectedOptions?.[0];
  const cashMac = cashBtSelect ? cashBtSelect.value : '';
  const cashDevName = cashBtOpt?.dataset?.name || '';

  const kitEnabled = inputById('printer-kitchen-enabled');
  const kitInterface = selectById('printer-kitchen-interface');
  const kitIp = inputById('printer-kitchen-ip');
  const kitPort = inputById('printer-kitchen-port');
  const kitBtSelect = selectById('printer-kitchen-bt-device');
  const kitPaper = selectById('printer-kitchen-paper');
  const kitFeed = inputById('printer-kitchen-feed-before-cut');
  const kitTsplSize = selectById('printer-kitchen-tspl-size');
  const kitTsplW = inputById('printer-kitchen-tspl-width');
  const kitTsplH = inputById('printer-kitchen-tspl-height');
  const kitTsplMode = selectById('printer-kitchen-tspl-mode');
  const kitTsplDpi = selectById('printer-kitchen-tspl-dpi');
  const kitTsplXOffset = inputById('printer-kitchen-tspl-x-offset');
  const kitTsplYOffset = inputById('printer-kitchen-tspl-y-offset');

  const kitBtOpt = kitBtSelect?.selectedOptions?.[0];
  const kitMac = kitBtSelect ? kitBtSelect.value : '';
  const kitDevName = kitBtOpt?.dataset?.name || '';

  const newSettings: PrinterSettingsPayload = {
    autoPrintNewOrders: mode === 'auto' || mode === 'auto-accept',
    autoAcceptNewOrders: mode === 'auto-accept',
    cashier: {
      enabled: cashEnabled ? cashEnabled.checked : true,
      protocol: 'esc_pos',
      interface_type: cashInterface ? cashInterface.value : 'network',
      tspl_label_size: cashTsplSize ? cashTsplSize.value : '100x150',
      tspl_custom_width_mm: cashTsplW ? Number(cashTsplW.value) || 100 : 100,
      tspl_custom_height_mm: cashTsplH ? Number(cashTsplH.value) || 150 : 150,
      tspl_mode: cashTsplMode ? cashTsplMode.value : 'summary',
      tspl_dpi: cashTsplDpi ? Number(cashTsplDpi.value) || 203 : 203,
      tspl_x_offset_mm: cashTsplXOffset ? Number(cashTsplXOffset.value) || 0 : 0,
      tspl_y_offset_mm: cashTsplYOffset ? Number(cashTsplYOffset.value) || 0 : 0,
      ip: cashIp ? cashIp.value.trim() : '192.168.1.100',
      port: cashPort ? Number(cashPort.value) || 9100 : 9100,
      mac_address: cashMac,
      device_name: cashDevName,
      paperWidth: cashPaper ? Number(cashPaper.value) || 80 : 80,
      feedBeforeCutMm: cashFeed ? Math.max(0, Math.min(150, Number(cashFeed.value) || 80)) : 80,
      autoCut: true
    },
    kitchen: {
      enabled: kitEnabled ? kitEnabled.checked : true,
      protocol: 'tspl',
      interface_type: kitInterface ? kitInterface.value : 'network',
      tspl_label_size: kitTsplSize ? kitTsplSize.value : '40x30',
      tspl_custom_width_mm: kitTsplW ? Number(kitTsplW.value) || 40 : 40,
      tspl_custom_height_mm: kitTsplH ? Number(kitTsplH.value) || 30 : 30,
      tspl_mode: kitTsplMode ? kitTsplMode.value : 'item_stickers',
      tspl_dpi: kitTsplDpi ? Number(kitTsplDpi.value) || 203 : 203,
      tspl_x_offset_mm: kitTsplXOffset ? Number(kitTsplXOffset.value) || 0 : 0,
      tspl_y_offset_mm: kitTsplYOffset ? Number(kitTsplYOffset.value) || 0 : 0,
      ip: kitIp ? kitIp.value.trim() : '192.168.1.101',
      port: kitPort ? Number(kitPort.value) || 9100 : 9100,
      mac_address: kitMac,
      device_name: kitDevName,
      paperWidth: kitPaper ? Number(kitPaper.value) || 80 : 80,
      feedBeforeCutMm: kitFeed ? Math.max(0, Math.min(150, Number(kitFeed.value) || 80)) : 80,
      autoCut: true
    }
  };

  const success = printerService.saveSettings(newSettings);
  const stationsToVerify: PrinterStationId[] = [];
  (['cashier', 'kitchen'] as const).forEach(st => {
    const nextKey = getStationTargetKey(newSettings[st]);
    if (!nextKey) {
      stationProbeSeq[st] += 1;
      stationConnectionMap[st] = { targetKey: '', state: 'unconfigured' };
    } else if (stationConnectionMap[st].targetKey !== nextKey) {
      stationProbeSeq[st] += 1;
      stationConnectionMap[st] = { targetKey: nextKey, state: 'disconnected' };
      if (isPrinterSettingsPanelActive()) {
        stationsToVerify.push(st);
      }
    }
  });
  updateSettingsPrinterStatusDisplay();
  updatePrintActionAvailability();
  for (const st of stationsToVerify) {
    void verifyPOSPrinterConnection(st, { force: true });
  }
  const status = byId('printer-save-status');
  if (status) {
    status.textContent = tr(success ? 'printerSavedLocally' : 'printerSaveFailed');
    status.dataset.state = success ? 'saved' : 'error';
  }
  if (!silent && !success) alert(tr('printerSaveFailed'));
  return success;
}

export function onPrinterModeChange(mode: string): void {
  updatePrintModeCardStyles(mode);
  const autoAccept = getHost().autoAcceptPendingOrders;
  if (savePOSPrinterSettings(true) && mode === 'auto-accept' && typeof autoAccept === 'function') {
    void autoAccept().catch(console.error);
  }
}

export function attachPrinterAutoSave(): void {
  const card = byId('setting-card-printer');
  if (!card || card.dataset.autosaveAttached === 'true') return;
  card.dataset.autosaveAttached = 'true';

  card.addEventListener('input', e => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) {
      if (printerAutoSaveDebounceTimer !== null) clearTimeout(printerAutoSaveDebounceTimer);
      printerAutoSaveDebounceTimer = setTimeout(() => {
        savePOSPrinterSettings(true);
      }, 400);
    }
  });

  card.addEventListener('change', e => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) {
      if (printerAutoSaveDebounceTimer !== null) clearTimeout(printerAutoSaveDebounceTimer);
      queueMicrotask(() => savePOSPrinterSettings(true));
    }
  });
}

export function loadPOSPrinterSettings(): void {
  const printerService = getHost().PrinterService;
  if (!printerService) return;
  const settings = printerService.getSettings();
  if (!settings) return;

  const mode = (settings.autoPrintNewOrders && (settings.autoAcceptNewOrders ? 'auto-accept' : 'auto')) || 'manual';
  document.querySelectorAll<HTMLInputElement>('input[name="printer-mode-radio"]').forEach(radio => {
    radio.checked = radio.value === mode;
  });
  updatePrintModeCardStyles(mode);

  const cashEnabled = inputById('printer-cashier-enabled');
  if (cashEnabled) cashEnabled.checked = Boolean(settings.cashier?.enabled);
  const cashProto = selectById('printer-cashier-protocol');
  if (cashProto) cashProto.value = 'esc_pos';
  const cashInterface = selectById('printer-cashier-interface');
  if (cashInterface) cashInterface.value = settings.cashier?.interface_type || 'network';
  const cashIp = inputById('printer-cashier-ip');
  if (cashIp) cashIp.value = settings.cashier?.ip || '';
  const cashPort = inputById('printer-cashier-port');
  if (cashPort) cashPort.value = String(settings.cashier?.port || 9100);
  const cashPaper = selectById('printer-cashier-paper');
  const cashFeed = inputById('printer-cashier-feed-before-cut');
  if (cashPaper) cashPaper.value = String(settings.cashier?.paperWidth || 80);
  if (cashFeed) cashFeed.value = String(settings.cashier?.feedBeforeCutMm ?? 80);
  const cashTsplSize = selectById('printer-cashier-tspl-size');
  if (cashTsplSize) cashTsplSize.value = settings.cashier?.tspl_label_size || '100x150';
  const cashTsplW = inputById('printer-cashier-tspl-width');
  if (cashTsplW) cashTsplW.value = String(settings.cashier?.tspl_custom_width_mm || 100);
  const cashTsplH = inputById('printer-cashier-tspl-height');
  if (cashTsplH) cashTsplH.value = String(settings.cashier?.tspl_custom_height_mm || 150);
  const cashTsplMode = selectById('printer-cashier-tspl-mode');
  if (cashTsplMode) cashTsplMode.value = settings.cashier?.tspl_mode || 'summary';
  const cashTsplDpi = selectById('printer-cashier-tspl-dpi');
  if (cashTsplDpi) cashTsplDpi.value = String(settings.cashier?.tspl_dpi || 203);
  const cashTsplXOffset = inputById('printer-cashier-tspl-x-offset');
  if (cashTsplXOffset) cashTsplXOffset.value = String(settings.cashier?.tspl_x_offset_mm ?? 0);
  const cashTsplYOffset = inputById('printer-cashier-tspl-y-offset');
  if (cashTsplYOffset) cashTsplYOffset.value = String(settings.cashier?.tspl_y_offset_mm ?? 0);

  const cashBtSelect = selectById('printer-cashier-bt-device');
  if (cashBtSelect && settings.cashier?.mac_address) {
    ensureSavedBtOptionSelected(cashBtSelect, settings.cashier.mac_address, settings.cashier.device_name);
  }

  onPrinterProtocolChange('cashier');
  onPrinterInterfaceChange('cashier', false);

  const kitEnabled = inputById('printer-kitchen-enabled');
  if (kitEnabled) kitEnabled.checked = Boolean(settings.kitchen?.enabled);
  const kitProto = selectById('printer-kitchen-protocol');
  if (kitProto) kitProto.value = 'tspl';
  const kitInterface = selectById('printer-kitchen-interface');
  if (kitInterface) kitInterface.value = settings.kitchen?.interface_type || 'network';
  const kitIp = inputById('printer-kitchen-ip');
  if (kitIp) kitIp.value = settings.kitchen?.ip || '';
  const kitPort = inputById('printer-kitchen-port');
  if (kitPort) kitPort.value = String(settings.kitchen?.port || 9100);
  const kitPaper = selectById('printer-kitchen-paper');
  const kitFeed = inputById('printer-kitchen-feed-before-cut');
  if (kitPaper) kitPaper.value = String(settings.kitchen?.paperWidth || 80);
  if (kitFeed) kitFeed.value = String(settings.kitchen?.feedBeforeCutMm ?? 80);
  const kitTsplSize = selectById('printer-kitchen-tspl-size');
  if (kitTsplSize) kitTsplSize.value = settings.kitchen?.tspl_label_size || '40x30';
  const kitTsplW = inputById('printer-kitchen-tspl-width');
  if (kitTsplW) kitTsplW.value = String(settings.kitchen?.tspl_custom_width_mm || 40);
  const kitTsplH = inputById('printer-kitchen-tspl-height');
  if (kitTsplH) kitTsplH.value = String(settings.kitchen?.tspl_custom_height_mm || 30);
  const kitTsplMode = selectById('printer-kitchen-tspl-mode');
  if (kitTsplMode) kitTsplMode.value = settings.kitchen?.tspl_mode || 'item_stickers';
  const kitTsplDpi = selectById('printer-kitchen-tspl-dpi');
  if (kitTsplDpi) kitTsplDpi.value = String(settings.kitchen?.tspl_dpi || 203);
  const kitTsplXOffset = inputById('printer-kitchen-tspl-x-offset');
  if (kitTsplXOffset) kitTsplXOffset.value = String(settings.kitchen?.tspl_x_offset_mm ?? 0);
  const kitTsplYOffset = inputById('printer-kitchen-tspl-y-offset');
  if (kitTsplYOffset) kitTsplYOffset.value = String(settings.kitchen?.tspl_y_offset_mm ?? 0);

  const kitBtSelect = selectById('printer-kitchen-bt-device');
  if (kitBtSelect && settings.kitchen?.mac_address) {
    ensureSavedBtOptionSelected(kitBtSelect, settings.kitchen.mac_address, settings.kitchen.device_name);
  }

  onPrinterProtocolChange('kitchen');
  onPrinterInterfaceChange('kitchen', false);

  const targetMacs = {
    cashier: settings.cashier?.mac_address || '',
    kitchen: settings.kitchen?.mac_address || ''
  };
  void refreshPairedBluetoothDevices('all', targetMacs);

  attachPrinterAutoSave();
  reconcileStationConnectionMap();
  updateSettingsPrinterStatusDisplay();
  updatePrintActionAvailability();
  if (isPrinterSettingsPanelActive()) {
    void verifyConfiguredPrinters();
  }
}

export async function testPOSPrinterStation(station: string): Promise<void> {
  const printerService = getHost().PrinterService;
  if (!printerService) return;
  const isKitchen = station === 'kitchen';
  const ifaceSelect = selectById(isKitchen ? 'printer-kitchen-interface' : 'printer-cashier-interface');
  const ipInput = inputById(isKitchen ? 'printer-kitchen-ip' : 'printer-cashier-ip');
  const portInput = inputById(isKitchen ? 'printer-kitchen-port' : 'printer-cashier-port');
  const btSelect = selectById(isKitchen ? 'printer-kitchen-bt-device' : 'printer-cashier-bt-device');
  const paperInput = selectById(isKitchen ? 'printer-kitchen-paper' : 'printer-cashier-paper');
  const feedInput = inputById(isKitchen ? 'printer-kitchen-feed-before-cut' : 'printer-cashier-feed-before-cut');
  const tsplSizeSelect = selectById(isKitchen ? 'printer-kitchen-tspl-size' : 'printer-cashier-tspl-size');
  const tsplWInput = inputById(isKitchen ? 'printer-kitchen-tspl-width' : 'printer-cashier-tspl-width');
  const tsplHInput = inputById(isKitchen ? 'printer-kitchen-tspl-height' : 'printer-cashier-tspl-height');
  const tsplModeSelect = selectById(isKitchen ? 'printer-kitchen-tspl-mode' : 'printer-cashier-tspl-mode');
  const tsplDpiSelect = selectById(isKitchen ? 'printer-kitchen-tspl-dpi' : 'printer-cashier-tspl-dpi');
  const tsplXOffsetInput = inputById(isKitchen ? 'printer-kitchen-tspl-x-offset' : 'printer-cashier-tspl-x-offset');
  const tsplYOffsetInput = inputById(isKitchen ? 'printer-kitchen-tspl-y-offset' : 'printer-cashier-tspl-y-offset');

  const protocol = isKitchen ? 'tspl' : 'esc_pos';
  const iface = ifaceSelect ? ifaceSelect.value : 'network';
  const paperWidth = paperInput ? Number(paperInput.value) || 80 : 80;

  const targetConfig: PrinterStationConfig = {
    protocol,
    interface_type: iface,
    paperWidth,
    feedBeforeCutMm: feedInput ? Math.max(0, Math.min(150, Number(feedInput.value) || 80)) : 80,
    tspl_label_size: tsplSizeSelect ? tsplSizeSelect.value : isKitchen ? '40x30' : '100x150',
    tspl_custom_width_mm: tsplWInput ? Number(tsplWInput.value) || (isKitchen ? 40 : 100) : isKitchen ? 40 : 100,
    tspl_custom_height_mm: tsplHInput ? Number(tsplHInput.value) || (isKitchen ? 30 : 150) : isKitchen ? 30 : 150,
    tspl_mode: tsplModeSelect ? tsplModeSelect.value : isKitchen ? 'item_stickers' : 'summary',
    tspl_dpi: tsplDpiSelect ? Number(tsplDpiSelect.value) || 203 : 203,
    tspl_x_offset_mm: tsplXOffsetInput ? Number(tsplXOffsetInput.value) || 0 : 0,
    tspl_y_offset_mm: tsplYOffsetInput ? Number(tsplYOffsetInput.value) || 0 : 0,
    autoCut: true
  };

  if (iface === 'bluetooth') {
    const mac = btSelect ? btSelect.value : '';
    const name = btSelect?.selectedOptions?.[0]?.dataset?.name || mac;
    if (!mac) {
      alert('請先選擇已配對的藍牙印表機 (Please select a paired Bluetooth printer)');
      return;
    }
    targetConfig.mac_address = mac;
    targetConfig.device_name = name;
    savePOSPrinterSettings(true);
    const st = toStationId(station);
    const testedTargetKey = getStationTargetKey((printerService.getSettings() || {})[st]);

    showSettingsToast(`📡 正在傳送測試列印 [${protocol.toUpperCase()}] 至藍牙印表機 [${name}]...`);
    try {
      await printerService.testPrint(station, targetConfig);
      if (testedTargetKey && getStationTargetKey((printerService.getSettings() || {})[st]) === testedTargetKey) {
        stationProbeSeq[st] += 1;
        stationConnectionMap[st] = { targetKey: testedTargetKey, state: 'connected' };
        updateSettingsPrinterStatusDisplay();
      }
      showSettingsToast(`✅ 藍牙測試列印成功 [${name}]`);
    } catch (err) {
      console.error('BT Test print error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      if (testedTargetKey && getStationTargetKey((printerService.getSettings() || {})[st]) === testedTargetKey) {
        stationProbeSeq[st] += 1;
        stationConnectionMap[st] = { targetKey: testedTargetKey, state: 'disconnected', error: msg };
        updateSettingsPrinterStatusDisplay();
      }
      showSettingsToast(`❌ 藍牙列印失敗: ${msg}`);
    }
  } else {
    const ip = ipInput ? ipInput.value.trim() : '';
    const port = portInput ? Number(portInput.value) || 9100 : 9100;

    if (!ip) {
      alert('請先輸入印表機 IP 位址 (例如: 192.168.1.100)');
      return;
    }
    targetConfig.ip = ip;
    targetConfig.port = port;
    savePOSPrinterSettings(true);
    const st = toStationId(station);
    const testedTargetKey = getStationTargetKey((printerService.getSettings() || {})[st]);

    showSettingsToast(`🖨️ 正在傳送測試列印 [${protocol.toUpperCase()}] 至 ${ip}:${port}...`);
    try {
      await printerService.testPrint(station, targetConfig);
      if (testedTargetKey && getStationTargetKey((printerService.getSettings() || {})[st]) === testedTargetKey) {
        stationProbeSeq[st] += 1;
        stationConnectionMap[st] = { targetKey: testedTargetKey, state: 'connected' };
        updateSettingsPrinterStatusDisplay();
      }
      showSettingsToast(`✅ 測試列印已送出至 ${ip}:${port}`);
    } catch (err) {
      console.error('Test print error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      if (testedTargetKey && getStationTargetKey((printerService.getSettings() || {})[st]) === testedTargetKey) {
        stationProbeSeq[st] += 1;
        stationConnectionMap[st] = { targetKey: testedTargetKey, state: 'disconnected', error: msg };
        updateSettingsPrinterStatusDisplay();
      }
      showSettingsToast(`❌ 測試列印失敗: ${msg}`);
    }
  }
}

export function isPOSSettingAvailable(cardId: string): boolean {
  const root = document.documentElement;
  if (cardId === 'setting-card-reports') return !root?.matches?.('.is-native-app');
  if (cardId === 'setting-card-printer') return !root?.matches?.('.hide-web-printer, .is-web-platform.is-prod-env');
  return true;
}

export function switchSettingTab(cardId: string, deps: PrinterNavControllerDeps): void {
  const host = getHost();
  const section = (cardId || 'status').replace(/^(setting-card-|toc-item-)/, '');
  const resolvedSection = ['address', 'announcement', 'logo'].includes(section) ? 'store-info' : section;
  if (resolvedSection === 'tables') {
    host.switchMenuScheduleScreen?.('qr');
    host.switchTab?.('menu-schedule');
    host.switchMenuScheduleScreen?.('qr');
    return;
  }
  if (host.activeTab !== undefined && host.activeTab !== 'settings') {
    host.activeTab = 'settings';
    document.body?.classList?.remove('is-menu-schedule-active');
    document.querySelectorAll<HTMLElement>('.content').forEach(c => {
      c.style.display = 'none';
    });
    const viewSettings = byId('view-settings');
    if (viewSettings) viewSettings.style.display = 'block';
    host.updateSidebarActive?.('settings');
  }

  let targetId = `setting-card-${resolvedSection}`;
  let targetCard = byId(targetId);
  if (!targetCard || !isPOSSettingAvailable(targetId)) {
    targetId = 'setting-card-status';
    targetCard = byId(targetId);
  }
  if (!targetCard) return;

  if (targetId !== 'setting-card-store-pairing') {
    deps.resetStorePinChangeForm();
  }

  document.querySelectorAll('.settings-card').forEach(card => {
    card.classList.remove('active');
  });
  targetCard.classList.add('active');
  if (targetId === 'setting-card-ai' && typeof host.loadAISettings === 'function') {
    host.loadAISettings();
  }

  host.syncPOSSettingsView?.();

  const printerStatusBar = byId('settings-printer-status-bar');
  if (printerStatusBar) {
    printerStatusBar.style.display = targetId === 'setting-card-printer' ? 'inline-flex' : 'none';
  }
  if (targetId === 'setting-card-printer') {
    updateSettingsPrinterStatusDisplay();
    void verifyConfiguredPrinters({ force: true });
  }

  const container = byId('settings-scroll-container');
  if (container) {
    container.scrollTop = 0;
  }

  try {
    sessionStorage.setItem('last_settings_tab', targetId);
  } catch {
    // Ignore storage access errors.
  }
}
