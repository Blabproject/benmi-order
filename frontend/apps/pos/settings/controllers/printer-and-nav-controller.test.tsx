import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translatePos, type PosLocale, type PosTranslationKey } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../../stores/pos-session-store';
import { PrinterSettings } from '../PrinterSettings';
import {
  loadPOSPrinterSettings,
  refreshPairedBluetoothDevices,
  resetPrinterConnectionStateForTest,
  savePOSPrinterSettings,
  updateSettingsPrinterStatusDisplay,
  verifyPOSPrinterConnection
} from './printer-and-nav-controller';
import type { PrinterServiceApi, PrinterSettingsPayload, PrinterStationConfig, SettingsHostWindow } from './shared';

const CJK_RE = /[\u4e00-\u9fff]/;

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeDefaultSettings(overrides?: {
  cashier?: Partial<PrinterStationConfig>;
  kitchen?: Partial<PrinterStationConfig>;
}): PrinterSettingsPayload {
  return {
    autoPrintNewOrders: false,
    autoAcceptNewOrders: false,
    cashier: {
      enabled: true,
      protocol: 'esc_pos',
      interface_type: 'bluetooth',
      ip: '',
      port: 9100,
      mac_address: '',
      device_name: '',
      paperWidth: 80,
      feedBeforeCutMm: 80,
      autoCut: true,
      ...overrides?.cashier
    },
    kitchen: {
      enabled: false,
      protocol: 'tspl',
      interface_type: 'network',
      ip: '',
      port: 9100,
      mac_address: '',
      device_name: '',
      paperWidth: 80,
      feedBeforeCutMm: 80,
      autoCut: true,
      ...overrides?.kitchen
    }
  };
}

function flushMicrotasks(): Promise<void> {
  return Promise.resolve()
    .then(() => Promise.resolve())
    .then(() => Promise.resolve());
}

describe('printer-and-nav-controller connection status state machine', () => {
  let currentSettings: PrinterSettingsPayload;
  let testConnectionMock: ReturnType<typeof vi.fn<(config: PrinterStationConfig) => Promise<unknown>>>;
  let getPairedBluetoothDevicesMock: ReturnType<
    typeof vi.fn<() => Promise<{ devices?: Array<{ name: string; address: string }> }>>
  >;
  let isPrinterBusyMock: ReturnType<typeof vi.fn<() => boolean>>;
  let mockService: PrinterServiceApi;

  function setLocale(locale: PosLocale) {
    const win = window as unknown as SettingsHostWindow;
    win.currentLang = locale;
    win.currentLanguage = locale;
    win.t = (key: string, params?: Record<string, string | number> | string) => {
      if (typeof params === 'string') {
        try {
          return translatePos(locale, key as PosTranslationKey);
        } catch {
          return params;
        }
      }
      try {
        return translatePos(locale, key as PosTranslationKey, params);
      } catch {
        return key;
      }
    };
    act(() => {
      usePosSessionStore.getState().setLocale(locale);
    });
  }

  function mountSettings(options?: { active?: boolean; locale?: PosLocale }) {
    const rendered = render(<PrinterSettings />);
    const card = rendered.container.querySelector('#setting-card-printer');
    if (card) {
      if (options?.active !== false) card.classList.add('active');
      else card.classList.remove('active');
    }
    setLocale(options?.locale ?? 'zh-TW');
    return rendered;
  }

  beforeEach(() => {
    resetPrinterConnectionStateForTest();
    currentSettings = makeDefaultSettings();
    testConnectionMock = vi.fn(async () => ({ success: true }));
    getPairedBluetoothDevicesMock = vi.fn(async () => ({
      devices: [
        { name: 'Xprinter XP-58', address: 'AA:BB:CC:DD:EE:01' },
        { name: 'Epson TM-T88', address: 'AA:BB:CC:DD:EE:02' }
      ]
    }));
    isPrinterBusyMock = vi.fn(() => false);

    mockService = {
      getSettings: () => currentSettings,
      saveSettings: next => {
        currentSettings = next;
        return true;
      },
      renderPrintReports: vi.fn(),
      getPrintCapabilities: () => ({
        bill: Boolean(
          currentSettings.cashier?.enabled &&
            (currentSettings.cashier.interface_type === 'bluetooth'
              ? currentSettings.cashier.mac_address
              : currentSettings.cashier.ip)
        ),
        stickers: Boolean(
          currentSettings.kitchen?.enabled &&
            (currentSettings.kitchen.interface_type === 'bluetooth'
              ? currentSettings.kitchen.mac_address
              : currentSettings.kitchen.ip)
        )
      }),
      isPrinterBusy: isPrinterBusyMock,
      isStationConfigured: station => {
        const cfg = station === 'kitchen' ? currentSettings.kitchen : currentSettings.cashier;
        if (!cfg?.enabled) return false;
        return cfg.interface_type === 'bluetooth' ? Boolean(cfg.mac_address) : Boolean(cfg.ip);
      },
      getPairedBluetoothDevices: getPairedBluetoothDevicesMock,
      testConnection: testConnectionMock,
      testPrint: vi.fn(async () => {}),
      transmitReceiptBitmap: vi.fn(async () => {})
    };

    const win = window as unknown as SettingsHostWindow;
    win.PrinterService = mockService;
    setLocale('zh-TW');
  });

  afterEach(() => {
    resetPrinterConnectionStateForTest();
    vi.restoreAllMocks();
    act(() => {
      usePosSessionStore.getState().setLocale('zh-TW');
    });
  });

  it('shows neutral prompt without green check when BT devices are paired but none selected', async () => {
    mountSettings({ active: true, locale: 'vi' });
    loadPOSPrinterSettings();
    await refreshPairedBluetoothDevices('cashier');

    const btStatus = document.getElementById('printer-cashier-bt-status')!;
    const stationPill = document.getElementById('printer-cashier-status-pill')!;
    const headerBar = document.getElementById('settings-printer-status-bar')!;

    expect(btStatus.dataset.state).toBe('idle');
    expect(btStatus.classList.contains('is-connected')).toBe(false);
    expect(btStatus.querySelector('svg')).toBeNull();
    expect(btStatus.textContent).not.toContain('✅');
    expect(btStatus.textContent).toContain('2');

    expect(stationPill.classList.contains('disconnected')).toBe(true);
    expect(stationPill.classList.contains('connected')).toBe(false);
    expect(headerBar.classList.contains('disconnected')).toBe(true);
    expect(headerBar.classList.contains('connected')).toBe(false);
    expect(testConnectionMock).not.toHaveBeenCalled();
  });

  it('shows checking while probing a selected BT printer, then connected with green check SVG on success', async () => {
    const deferred = createDeferred<{ success: boolean }>();
    testConnectionMock.mockReturnValueOnce(deferred.promise);

    mountSettings({ active: true, locale: 'vi' });
    loadPOSPrinterSettings();
    await refreshPairedBluetoothDevices('cashier');

    const btSelect = document.getElementById('printer-cashier-bt-device') as HTMLSelectElement;
    btSelect.value = 'AA:BB:CC:DD:EE:01';
    savePOSPrinterSettings(true);

    const btStatus = document.getElementById('printer-cashier-bt-status')!;
    const stationPill = document.getElementById('printer-cashier-status-pill')!;
    const headerBar = document.getElementById('settings-printer-status-bar')!;

    expect(btStatus.dataset.state).toBe('checking');
    expect(stationPill.classList.contains('checking')).toBe(true);
    expect(stationPill.classList.contains('connected')).toBe(false);
    expect(headerBar.classList.contains('checking')).toBe(true);
    expect(headerBar.classList.contains('connected')).toBe(false);

    await flushMicrotasks();
    expect(testConnectionMock).toHaveBeenCalledTimes(1);

    deferred.resolve({ success: true });
    await flushMicrotasks();
    await flushMicrotasks();

    expect(btStatus.dataset.state).toBe('connected');
    expect(btStatus.classList.contains('is-connected')).toBe(true);
    expect(btStatus.querySelector('svg')).not.toBeNull();
    expect(btStatus.textContent).toContain('Xprinter XP-58');

    expect(stationPill.classList.contains('connected')).toBe(true);
    expect(stationPill.querySelector('.printer-status-check-icon')).not.toBeNull();
    expect(headerBar.classList.contains('connected')).toBe(true);
    expect(headerBar.textContent).toContain('Xprinter XP-58');
  });

  it('keeps all status surfaces disconnected when testConnection rejects for a selected BT printer', async () => {
    testConnectionMock.mockRejectedValueOnce(new Error('Printer offline'));

    mountSettings({ active: true, locale: 'vi' });
    loadPOSPrinterSettings();
    await refreshPairedBluetoothDevices('cashier');

    const btSelect = document.getElementById('printer-cashier-bt-device') as HTMLSelectElement;
    btSelect.value = 'AA:BB:CC:DD:EE:01';
    savePOSPrinterSettings(true);
    await flushMicrotasks();
    await flushMicrotasks();

    const btStatus = document.getElementById('printer-cashier-bt-status')!;
    const stationPill = document.getElementById('printer-cashier-status-pill')!;
    const headerBar = document.getElementById('settings-printer-status-bar')!;

    expect(btStatus.dataset.state).toBe('error');
    expect(btStatus.classList.contains('is-disconnected')).toBe(true);
    expect(btStatus.querySelector('svg')).toBeNull();
    expect(stationPill.classList.contains('disconnected')).toBe(true);
    expect(stationPill.classList.contains('connected')).toBe(false);
    expect(headerBar.classList.contains('disconnected')).toBe(true);
    expect(headerBar.classList.contains('connected')).toBe(false);
  });

  it('clears connected state immediately when selection changes or clears and discards stale probes', async () => {
    const firstProbe = createDeferred<{ success: boolean }>();
    const secondProbe = createDeferred<{ success: boolean }>();
    testConnectionMock
      .mockReturnValueOnce(firstProbe.promise)
      .mockReturnValueOnce(secondProbe.promise);

    mountSettings({ active: true, locale: 'zh-TW' });
    loadPOSPrinterSettings();
    await refreshPairedBluetoothDevices('cashier');

    const btSelect = document.getElementById('printer-cashier-bt-device') as HTMLSelectElement;
    btSelect.value = 'AA:BB:CC:DD:EE:01';
    savePOSPrinterSettings(true);
    await flushMicrotasks();
    expect(testConnectionMock).toHaveBeenCalledTimes(1);

    // Switch to a second printer while the first probe is genuinely in-flight
    btSelect.value = 'AA:BB:CC:DD:EE:02';
    savePOSPrinterSettings(true);

    // Resolve stale first probe
    firstProbe.resolve({ success: true });
    await flushMicrotasks();
    await flushMicrotasks();

    const stationPill = document.getElementById('printer-cashier-status-pill')!;
    const headerBar = document.getElementById('settings-printer-status-bar')!;
    const btStatus = document.getElementById('printer-cashier-bt-status')!;

    // Stale first probe MUST NOT mark the second printer as connected
    expect(stationPill.classList.contains('connected')).toBe(false);
    expect(headerBar.classList.contains('connected')).toBe(false);

    secondProbe.resolve({ success: true });
    await flushMicrotasks();
    await flushMicrotasks();

    expect(testConnectionMock).toHaveBeenCalledTimes(2);
    expect(stationPill.classList.contains('connected')).toBe(true);
    expect(btStatus.textContent).toContain('Epson TM-T88');

    // Clearing selection immediately removes connected state
    btSelect.value = '';
    savePOSPrinterSettings(true);
    expect(stationPill.classList.contains('disconnected')).toBe(true);
    expect(headerBar.classList.contains('disconnected')).toBe(true);
    expect(btStatus.dataset.state).toBe('idle');
    expect(btStatus.querySelector('svg')).toBeNull();
  });

  it('immediately clears connected state when a connected station is disabled', async () => {
    mountSettings({ active: true, locale: 'vi' });
    loadPOSPrinterSettings();
    await refreshPairedBluetoothDevices('cashier');

    const btSelect = document.getElementById('printer-cashier-bt-device') as HTMLSelectElement;
    btSelect.value = 'AA:BB:CC:DD:EE:01';
    savePOSPrinterSettings(true);
    await flushMicrotasks();
    await flushMicrotasks();

    expect(document.getElementById('printer-cashier-status-pill')!.classList.contains('connected')).toBe(true);
    expect(document.getElementById('settings-printer-status-bar')!.classList.contains('connected')).toBe(true);

    const enabledToggle = document.getElementById('printer-cashier-enabled') as HTMLInputElement;
    enabledToggle.checked = false;
    savePOSPrinterSettings(true);

    expect(document.getElementById('printer-cashier-status-pill')!.classList.contains('disconnected')).toBe(true);
    expect(document.getElementById('settings-printer-status-bar')!.classList.contains('disconnected')).toBe(true);
    expect(document.getElementById('printer-cashier-bt-status')!.dataset.state).toBe('idle');
    expect(document.getElementById('printer-cashier-bt-status')!.querySelector('svg')).toBeNull();
  });

  it('handles LAN/network station: empty IP stays disconnected, valid IP requires passing testConnection', async () => {
    currentSettings = makeDefaultSettings({
      cashier: { enabled: true, interface_type: 'network', ip: '', port: 9100 }
    });
    mountSettings({ active: true, locale: 'vi' });
    loadPOSPrinterSettings();
    await flushMicrotasks();

    const stationPill = document.getElementById('printer-cashier-status-pill')!;
    const headerBar = document.getElementById('settings-printer-status-bar')!;
    expect(stationPill.classList.contains('disconnected')).toBe(true);
    expect(headerBar.classList.contains('disconnected')).toBe(true);
    expect(testConnectionMock).not.toHaveBeenCalled();

    const ipInput = document.getElementById('printer-cashier-ip') as HTMLInputElement;
    ipInput.value = '192.168.1.120';

    testConnectionMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    savePOSPrinterSettings(true);
    await flushMicrotasks();
    expect(stationPill.classList.contains('disconnected')).toBe(true);
    expect(headerBar.classList.contains('disconnected')).toBe(true);

    testConnectionMock.mockResolvedValueOnce({ success: true });
    await verifyPOSPrinterConnection('cashier', { force: true });
    expect(stationPill.classList.contains('connected')).toBe(true);
    expect(headerBar.classList.contains('connected')).toBe(true);
    expect(headerBar.textContent).toContain('192.168.1.120:9100');
  });

  it('does not probe testConnection during cold-start when printer settings panel is inactive', async () => {
    currentSettings = makeDefaultSettings({
      cashier: {
        enabled: true,
        interface_type: 'bluetooth',
        mac_address: 'AA:BB:CC:DD:EE:01',
        device_name: 'Xprinter XP-58'
      }
    });
    mountSettings({ active: false, locale: 'zh-TW' });
    loadPOSPrinterSettings();
    await flushMicrotasks();

    expect(testConnectionMock).not.toHaveBeenCalled();
    expect(document.getElementById('printer-cashier-status-pill')!.classList.contains('disconnected')).toBe(true);
    expect(document.getElementById('settings-printer-status-bar')!.classList.contains('disconnected')).toBe(true);
  });

  it('keeps Vietnamese status text completely free of CJK characters across all states', async () => {
    mountSettings({ active: true, locale: 'vi' });
    loadPOSPrinterSettings();
    await refreshPairedBluetoothDevices('cashier');

    const checkNoCjk = () => {
      expect(document.getElementById('printer-cashier-bt-status')!.textContent || '').not.toMatch(CJK_RE);
      expect(document.getElementById('printer-cashier-status-pill')!.textContent || '').not.toMatch(CJK_RE);
      expect(document.getElementById('settings-printer-status-bar')!.textContent || '').not.toMatch(CJK_RE);
    };

    // Unselected paired state
    checkNoCjk();

    // Connected state
    const btSelect = document.getElementById('printer-cashier-bt-device') as HTMLSelectElement;
    btSelect.value = 'AA:BB:CC:DD:EE:01';
    savePOSPrinterSettings(true);
    checkNoCjk(); // checking
    await flushMicrotasks();
    await flushMicrotasks();
    checkNoCjk(); // connected

    // Error state
    testConnectionMock.mockRejectedValueOnce(new Error('timeout'));
    await verifyPOSPrinterConnection('cashier', { force: true });
    checkNoCjk();

    // Switching locale re-renders BT status line cleanly
    setLocale('zh-TW');
    updateSettingsPrinterStatusDisplay();
    expect(document.getElementById('printer-cashier-bt-status')!.textContent || '').toContain('無法連線');
    setLocale('vi');
    updateSettingsPrinterStatusDisplay();
    checkNoCjk();
  });
});
