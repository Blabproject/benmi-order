import { create } from 'zustand';
import { resolveWorkerBase } from '@shared/infra/http';
import type { PosLocale } from '@shared/i18n/pos-dictionary';

export type PosTabId =
  | 'live'
  | 'history'
  | 'payments'
  | 'reports'
  | 'settings'
  | 'menu'
  | 'menu-schedule'
  | 'staff-order';

export type PosAuthMode = 'store_pin' | 'power_user' | null;

export interface PosSessionSnapshot {
  tenantId: string;
  locale: PosLocale;
  workerBase: string;
  features: readonly string[];
  isNativeApp: boolean;
  isProdEnv: boolean;
  authToken: string;
  authMode: PosAuthMode;
  activeTab: PosTabId;
}

export interface PosSessionState extends PosSessionSnapshot {
  setTenantId: (tenantId: string) => void;
  setLocale: (locale: PosLocale) => void;
  setWorkerBase: (workerBase: string) => void;
  setFeatures: (features: readonly string[]) => void;
  setAuthToken: (token: string) => void;
  setAuthMode: (authMode: PosAuthMode) => void;
  setActiveTab: (tab: PosTabId) => void;
  hasFeature: (feature: string) => boolean;
  syncFromLegacyWindow: () => void;
}

interface LegacyPosWindow extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  currentTenantId?: string;
  __INITIAL_TENANT_ID?: string;
  currentTenantFeatures?: unknown;
  IS_NATIVE_APP?: boolean;
  IS_PROD_ENV?: boolean;
  activeTab?: string;
  getTenantIdFromUrl?: () => string;
}

const VALID_TABS = new Set<PosTabId>([
  'live',
  'history',
  'payments',
  'reports',
  'settings',
  'menu',
  'menu-schedule',
  'staff-order'
]);

function readStorageToken(tenantId: string): string {
  if (!tenantId || typeof window === 'undefined') return '';
  const storageKey = `pos_session_token_${tenantId}`;
  try {
    const localToken = window.localStorage?.getItem(storageKey)?.trim();
    if (localToken) return localToken;
  } catch {
    // Ignore storage access restrictions in private mode / sandboxed WebView.
  }
  try {
    const sessionToken = window.sessionStorage?.getItem(storageKey)?.trim();
    if (sessionToken) return sessionToken;
  } catch {
    // Ignore storage access restrictions.
  }
  return '';
}

function readStorageAuthMode(tenantId: string): PosAuthMode {
  if (!tenantId || typeof window === 'undefined') return null;
  const storageKey = `pos_auth_mode_${tenantId}`;
  try {
    const localVal = window.localStorage?.getItem(storageKey)?.trim();
    if (localVal === 'power_user' || localVal === 'store_pin') return localVal;
  } catch {
    // Ignore storage access restrictions.
  }
  try {
    const sessionVal = window.sessionStorage?.getItem(storageKey)?.trim();
    if (sessionVal === 'power_user' || sessionVal === 'store_pin') return sessionVal;
  } catch {
    // Ignore storage access restrictions.
  }
  return null;
}

function readTabFromWindow(win: LegacyPosWindow): PosTabId {
  const candidate = typeof win.activeTab === 'string' ? win.activeTab.trim() : '';
  if (VALID_TABS.has(candidate as PosTabId)) {
    return candidate as PosTabId;
  }
  try {
    const params = new URLSearchParams(win.location.search);
    const tabParam = params.get('tab')?.trim() || '';
    if (VALID_TABS.has(tabParam as PosTabId)) {
      return tabParam as PosTabId;
    }
  } catch {
    // Ignore invalid location objects in non-browser tests.
  }
  return 'live';
}

export function readLegacyPosWindowSnapshot(): PosSessionSnapshot {
  if (typeof window === 'undefined') {
    return {
      tenantId: '',
      locale: 'zh-TW',
      workerBase: 'https://benmi-worker-official.thuanmnc.workers.dev',
      features: [],
      isNativeApp: false,
      isProdEnv: true,
      authToken: '',
      authMode: null,
      activeTab: 'live'
    };
  }

  const win = window as unknown as LegacyPosWindow;
  const fromGetter = typeof win.getTenantIdFromUrl === 'function' ? String(win.getTenantIdFromUrl() || '').trim() : '';
  const fromCurrent = typeof win.currentTenantId === 'string' ? win.currentTenantId.trim() : '';
  const fromInitial = typeof win.__INITIAL_TENANT_ID === 'string' ? win.__INITIAL_TENANT_ID.trim() : '';
  let fromQuery = '';
  try {
    const params = new URLSearchParams(win.location.search);
    fromQuery = (params.get('tenant') || params.get('tenant_id') || '').trim();
  } catch {
    fromQuery = '';
  }

  const tenantId = fromGetter || fromCurrent || fromInitial || fromQuery;
  const locale: PosLocale = win.currentLang === 'vi' ? 'vi' : 'zh-TW';
  const workerBase =
    typeof win.WORKER_BASE === 'string' && win.WORKER_BASE.trim()
      ? win.WORKER_BASE.trim()
      : resolveWorkerBase(win.location);
  const features = Array.isArray(win.currentTenantFeatures)
    ? win.currentTenantFeatures.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  return {
    tenantId,
    locale,
    workerBase,
    features,
    isNativeApp: Boolean(win.IS_NATIVE_APP),
    isProdEnv: win.IS_PROD_ENV !== false,
    authToken: readStorageToken(tenantId),
    authMode: readStorageAuthMode(tenantId),
    activeTab: readTabFromWindow(win)
  };
}

export const usePosSessionStore = create<PosSessionState>((set, get) => ({
  ...readLegacyPosWindowSnapshot(),
  setTenantId: tenantId => set({ tenantId: tenantId.trim() }),
  setLocale: locale => set({ locale }),
  setWorkerBase: workerBase => set({ workerBase: workerBase.trim() }),
  setFeatures: features => set({ features: [...features] }),
  setAuthToken: authToken => set({ authToken }),
  setAuthMode: authMode => set({ authMode }),
  setActiveTab: activeTab => set({ activeTab }),
  hasFeature: feature => get().features.includes(feature),
  syncFromLegacyWindow: () => set(readLegacyPosWindowSnapshot())
}));
