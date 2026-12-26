import { resolveWorkerBase } from '@shared/infra/http';
import type { PosLocale } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../../stores/pos-session-store';
import { usePosSettingsStore, type PosStoreStatus } from '../settings-store';
import type { OperatingShift } from '../store-status-logic';
import type { RestaurantTableItem } from '../table-qr-logic';

export interface OperatingShiftItem {
  id: string;
  name: string;
  shiftType: 'operating' | 'menu_window';
  displayMode: string;
  diningPolicy: string;
  sortOrder: number;
  isActive: boolean;
  windows: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isActive: boolean;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

export interface QrChannelItem {
  id?: string;
  code: string;
  label: string;
  defaultShiftId?: string | null;
  defaultLocale?: string | null;
  diningPolicy?: string | null;
  isActive?: boolean;
  is_active?: number;
  [key: string]: unknown;
}

export interface ActiveQrModalDescriptor {
  id: string;
  label: string;
  customQrUrl?: string;
  isChannelQr?: boolean;
  badgeSubtitle?: string;
  subtitle?: string;
  badgePrefix?: string;
  fileSlug?: string;
  [key: string]: unknown;
}

export interface StaffOrderingCapabilities {
  pos_entry?: boolean;
  create?: boolean;
  tables_read?: boolean;
  tables_write?: boolean;
  [key: string]: unknown;
}

export interface PrinterStationConfig {
  enabled?: boolean;
  protocol?: string;
  interface_type?: string;
  ip?: string;
  port?: number;
  mac_address?: string;
  device_name?: string;
  paperWidth?: number;
  feedBeforeCutMm?: number;
  tspl_label_size?: string;
  tspl_custom_width_mm?: number;
  tspl_custom_height_mm?: number;
  tspl_mode?: string;
  tspl_dpi?: number;
  tspl_x_offset_mm?: number;
  tspl_y_offset_mm?: number;
  autoCut?: boolean;
}

export interface PrinterSettingsPayload {
  autoPrintNewOrders?: boolean;
  autoAcceptNewOrders?: boolean;
  cashier?: PrinterStationConfig;
  kitchen?: PrinterStationConfig;
}

export interface PrinterServiceApi {
  getSettings(): PrinterSettingsPayload | null | undefined;
  saveSettings(settings: PrinterSettingsPayload): boolean;
  renderPrintReports(): void;
  getPrintCapabilities(): { bill: boolean; stickers: boolean };
  isPrinterBusy(): boolean;
  isStationConfigured(station: string): boolean;
  getPairedBluetoothDevices(): Promise<{ devices?: Array<{ name: string; address: string }> }>;
  testConnection?(config: PrinterStationConfig): Promise<unknown>;
  testPrint(station: string, config: PrinterStationConfig): Promise<void>;
  transmitReceiptBitmap(base64Png: string, config: PrinterStationConfig | undefined, jobName: string): Promise<void>;
}

export interface SettingsHostWindow extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  currentLanguage?: string;
  currentTenantLocale?: string;
  currentTenantBrandName?: string;
  currentTenantLiffId?: string;
  currentTenantFeatures?: string[];
  __posConfigLiffResolved?: boolean;
  __posLiffTenantId?: string;
  __posFeaturesResolved?: boolean;
  activeTab?: string;
  storeOperatingShifts?: OperatingShiftItem[];
  storeQrChannels?: QrChannelItem[];
  dineInTableMode?: string;
  allowDineIn?: boolean;
  hasTableQrOrdering?: boolean;
  staffOrderingCapabilities?: StaffOrderingCapabilities;
  isStaffOrderingEnabled?: boolean;
  activeQrModalTable?: ActiveQrModalDescriptor | null;
  posShellBranding?: { liffId?: string; liff_id?: string };
  storeConfig?: { liff_id?: string; liffId?: string };
  PrinterService?: PrinterServiceApi;
  posHistoryController?: { syncContext?: () => void };
  PaymentPOS?: { returnFromPinChange: (origin: { scope: string }, saved?: boolean) => void };
  TakeawayPOS?: { refresh: () => Promise<void> | void };
  StoreNoticeFormat?: {
    escapeHtml: (value: unknown) => string;
    renderBody: (text: unknown) => string;
  };
  t?: (key: string, params?: Record<string, string | number> | string) => string;
  showToast?: (message: string, kind?: string) => void;
  getTenantIdFromUrl?: () => string;
  posApiFetch?: typeof fetch;
  switchTab?: (tab: string) => void;
  updateSidebarActive?: (tab: string) => void;
  confirmLeaveMenu?: () => boolean;
  setTenantLocaleConfig?: (locale: string, supportedLocales?: string[], i18nEnabled?: boolean) => void;
  isTenantMultilingualEnabled?: () => boolean;
  getTenantSupportedLocales?: () => string[];
  isPosWebLoginEnabled?: (tenantId?: string) => boolean;
  getPosSessionToken?: (tenantId?: string) => string | null;
  setPosSessionToken?: (token: string, tenantId?: string) => void;
  clearPosSessionToken?: (tenantId?: string) => void;
  lockPosForLogin?: (tenantId?: string) => void;
  handlePosUnauthorizedResponse?: (tenantId?: string) => void;
  showStoreActivationModal?: () => void;
  autoAcceptPendingOrders?: () => Promise<void>;
  loadAISettings?: () => void;
  renderMenuCategoryEditor?: () => void;
  renderMenuScheduleWorkspace?: () => void;
  switchMenuScheduleScreen?: (screen: string) => void;
  syncMenuScheduleEntryButtonVisibility?: () => void;
  syncLiveDiningFilter?: (allowDineIn: boolean, features?: string[]) => void;
  syncPOSSettingsView?: () => void;
  renderPOSOperatingHours?: (days: string[], hours: Record<number, OperatingShift[]>) => void;
  renderPOSRestaurantTables?: (payload: {
    state: 'loading' | 'error' | 'ready';
    tables?: RestaurantTableItem[];
    canWrite?: boolean;
  }) => void;
  loadPOSScreenOrientationSetting?: () => Promise<void>;
  acceptMenuShiftsSnapshot?: (data: { operatingShifts: OperatingShiftItem[]; scheduleRevision?: unknown }) => void;
}

export const DAY_NAMES: Record<PosLocale, string[]> = {
  'zh-TW': ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'],
  vi: ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
};

export interface SettingsControllerState {
  currentStoreStatus: PosStoreStatus;
  rawStoreStatus: string;
  storeOperatingHours: Record<number, OperatingShift[]> | null;
  storeOperatingShifts: OperatingShiftItem[];
  storeScheduleRevision: unknown;
  allowScheduledPickup: boolean;
  allowDineIn: boolean;
  currentTenantFeatures: string[];
  currentStoreLogoUrl: string | null;
  pendingLogoDataUri: string | null;
  currentAutoOpenBeforeMinutes: number;
  currentPrepTimeMinutes: number;
  currentPaymentMethods: string[];
  isLinePayConfigured: boolean;
  storePinChangePending: boolean;
  storePinFormRevision: number;
  storePinChangeOrigin: { scope: string } | null;
  currentRestaurantTables: RestaurantTableItem[];
  activeQrModalTable: ActiveQrModalDescriptor | null;
  currentTenantLiffId: string;
}

export const settingsState: SettingsControllerState = {
  currentStoreStatus: 'open',
  rawStoreStatus: 'open',
  storeOperatingHours: null,
  storeOperatingShifts: [],
  storeScheduleRevision: undefined,
  allowScheduledPickup: true,
  allowDineIn: true,
  currentTenantFeatures: [],
  currentStoreLogoUrl: null,
  pendingLogoDataUri: null,
  currentAutoOpenBeforeMinutes: 60,
  currentPrepTimeMinutes: 5,
  currentPaymentMethods: ['line_pay'],
  isLinePayConfigured: false,
  storePinChangePending: false,
  storePinFormRevision: 0,
  storePinChangeOrigin: null,
  currentRestaurantTables: [],
  activeQrModalTable: null,
  currentTenantLiffId: ''
};

export function initSettingsStateFromWindow(): void {
  if (typeof window === 'undefined') return;
  const win = getHost();
  if (Array.isArray(win.currentTenantFeatures)) {
    settingsState.currentTenantFeatures = win.currentTenantFeatures;
  }
  if (Array.isArray(win.storeOperatingShifts)) {
    settingsState.storeOperatingShifts = win.storeOperatingShifts;
  }
  if (typeof win.allowDineIn === 'boolean') {
    settingsState.allowDineIn = win.allowDineIn;
  }
  if (typeof win.currentTenantLiffId === 'string') {
    settingsState.currentTenantLiffId = win.currentTenantLiffId;
  }
}

export function getHost(): SettingsHostWindow {
  return window as unknown as SettingsHostWindow;
}

export function getTenantId(): string {
  const host = getHost();
  if (typeof host.getTenantIdFromUrl === 'function') {
    return String(host.getTenantIdFromUrl() || '').trim();
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('tenant') || params.get('tenant_id') || '').trim();
  } catch {
    return '';
  }
}

export function getWorkerBase(): string {
  const host = getHost();
  if (typeof host.WORKER_BASE === 'string' && host.WORKER_BASE.trim()) {
    return host.WORKER_BASE.trim();
  }
  return resolveWorkerBase(window.location);
}

export function getCurrentLocale(): PosLocale {
  const host = getHost();
  return host.currentLang === 'vi' ? 'vi' : 'zh-TW';
}

export function tr(key: string, paramsOrFallback?: Record<string, string | number> | string): string {
  const host = getHost();
  if (typeof host.t === 'function') {
    const val = host.t(key, paramsOrFallback);
    if (typeof val === 'string' && val.length > 0 && val !== key) {
      return val;
    }
    if (typeof paramsOrFallback === 'string') {
      return paramsOrFallback;
    }
    return typeof val === 'string' ? val : key;
  }
  return typeof paramsOrFallback === 'string' ? paramsOrFallback : key;
}

export function settingsApiFetch(url: string, options?: RequestInit): Promise<Response> {
  const host = getHost();
  const fetcher = typeof host.posApiFetch === 'function' ? host.posApiFetch : fetch;
  return fetcher(url, options);
}

export function showSettingsToast(message: string, kind?: string): void {
  const host = getHost();
  if (typeof host.showToast === 'function') {
    host.showToast(message, kind);
  }
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

export function inputById(id: string): HTMLInputElement | null {
  return document.getElementById(id) as HTMLInputElement | null;
}

export function selectById(id: string): HTMLSelectElement | null {
  return document.getElementById(id) as HTMLSelectElement | null;
}

export function buttonById(id: string): HTMLButtonElement | null {
  return document.getElementById(id) as HTMLButtonElement | null;
}

export function updateLocalTenantBranding(patch: Record<string, unknown>): void {
  try {
    const tenantId = getTenantId();
    const key = `tenant_branding_${tenantId}`;
    const raw = localStorage.getItem(key) || localStorage.getItem(`tenant_theme_${tenantId}`);
    const obj = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    Object.assign(obj, patch);
    localStorage.setItem(key, JSON.stringify(obj));
    localStorage.setItem(`tenant_theme_${tenantId}`, JSON.stringify(obj));
  } catch {
    // Ignore storage errors in sandboxed contexts.
  }
}

export function syncStoreSnapshot(): void {
  const store = usePosSettingsStore.getState();
  store.setStoreStatus(settingsState.currentStoreStatus);
  store.setPrepTimeMinutes(settingsState.currentPrepTimeMinutes);
  store.setAutoOpenBeforeMinutes(settingsState.currentAutoOpenBeforeMinutes);
  store.setScheduledPickupEnabled(settingsState.allowScheduledPickup);
  store.setDineInAllowed(settingsState.allowDineIn);
  if (settingsState.storeOperatingHours) {
    store.setOperatingHours(settingsState.storeOperatingHours);
  }
  store.setTables(settingsState.currentRestaurantTables);
  usePosSessionStore.getState().setFeatures(settingsState.currentTenantFeatures);
}
