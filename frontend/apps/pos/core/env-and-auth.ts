import { callSymbol, getWindowObj, resolveSymbol, writeSymbol } from './runtime-helpers';
import { usePosSessionStore, type PosAuthMode } from '../stores/pos-session-store';

export interface TenantBrandingData {
  brandName?: string;
  name?: string;
  logoUrl?: string;
  liffId?: string | null;
  features?: string[];
  locale?: string;
  supportedLocales?: string[];
  i18nEnabled?: boolean;
}

export interface PosHistoryControllerLike {
  syncContext?: () => void;
  open?: (force?: boolean) => void;
  receiveFinishedOrders?: (orders: unknown[], isActive: boolean) => void;
}

const HEAVY_TENANT_CACHE_PREFIXES = ['tenant_bootstrap_', 'tenant_catalog_', 'tenant_customizations_'];
const LIGHT_TENANT_CACHE_PREFIXES = ['tenant_theme_', 'tenant_branding_'];
const RESERVED_PATHS = [
  'orders', 'orders.html', 'index', 'index.html',
  'landing', 'landing.html', 'marketplace', 'marketplace.html',
  'css', 'js', 'icons', 'fonts', 'sound', 'audio', 'dist', 'api'
];

export const POS_AUTH_STORAGE_PREFIX = 'pos_session_token_';
export const POS_AUTH_MODE_STORAGE_PREFIX = 'pos_auth_mode_';

let posHistoryControllerRef: PosHistoryControllerLike | null = null;
let posHistoryReadyTenant = '';
let posSessionVersion = 0;

export function getPosSessionVersion(): number {
  return posSessionVersion;
}

export function getPosHistoryController(): PosHistoryControllerLike | null {
  return posHistoryControllerRef || resolveSymbol<PosHistoryControllerLike>('posHistoryController') || null;
}

export function setPosHistoryController(controller: PosHistoryControllerLike | null): void {
  posHistoryControllerRef = controller;
  writeSymbol('posHistoryController', controller);
}

export function resolveEnvFlags(): { workerBase: string; isDev: boolean; isStaging: boolean; isProd: boolean } {
  const win = getWindowObj();
  const loc = (win.location || (typeof location !== 'undefined' ? location : { hostname: '', search: '' })) as {
    hostname?: string;
    search?: string;
  };
  const hostname = String(loc.hostname || '');
  const params =
    typeof URLSearchParams === 'function' ? new URLSearchParams(String(loc.search || '')) : null;
  let overrideEnv: string | null = null;
  try {
    overrideEnv = typeof localStorage !== 'undefined' ? localStorage.getItem('pos_env_override') : null;
  } catch {
    overrideEnv = null;
  }
  const forcedEnv = (win.POS_BUNDLED_ENV as string | undefined) || params?.get('env') || overrideEnv;

  const isDev = Boolean(
    forcedEnv === 'dev' ||
      ((hostname === 'localhost' || hostname === '127.0.0.1' || !hostname) && forcedEnv !== 'prod') ||
      hostname.startsWith('dev.') ||
      hostname.includes('.dev.') ||
      hostname.includes('-dev.') ||
      hostname.startsWith('dev-') ||
      (!forcedEnv &&
        hostname.endsWith('.pages.dev') &&
        !['benmi-order.pages.dev', 'staging.benmi-order.pages.dev'].includes(hostname))
  );
  const isStaging = Boolean(
    forcedEnv === 'staging' ||
      hostname.startsWith('staging.') ||
      hostname.includes('.staging.') ||
      hostname.includes('-staging.') ||
      hostname.startsWith('test.') ||
      hostname.includes('.test.') ||
      hostname.includes('-test.')
  );
  const isProd = !isDev && !isStaging;
  const workerBase = isDev
    ? 'https://platform-worker-dev.thuanmnc.workers.dev'
    : isStaging
      ? 'https://platform-worker-staging.thuanmnc.workers.dev'
      : 'https://benmi-worker-official.thuanmnc.workers.dev';

  return { workerBase, isDev, isStaging, isProd };
}

export function getWorkerBase(): string {
  const existing = resolveSymbol<string>('WORKER_BASE');
  if (typeof existing === 'string' && existing.trim()) return existing.trim();
  return resolveEnvFlags().workerBase;
}

export function isNativeAppPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const win = getWindowObj();
  if (win.IS_NATIVE_APP === true) return true;
  try {
    const loc = win.location as { search?: string } | undefined;
    const params = new URLSearchParams(String(loc?.search || ''));
    const p = params.get('platform');
    if (p === 'app' || params.get('app') === '1') return true;
    if (p === 'web' || params.get('web') === '1') return false;
    const cap = win.Capacitor as
      | {
          isNativePlatform?: () => boolean;
          getPlatform?: () => string;
          isPluginAvailable?: (name: string) => boolean;
        }
      | undefined;
    if (cap) {
      if (typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) return true;
      if (typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web') return true;
      if (typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('ThermalPrinter')) return true;
    }
    if (win.AndroidBridge || win.androidBridge) return true;
    if (typeof navigator !== 'undefined' && navigator.userAgent && navigator.userAgent.includes('BenmiPOS')) return true;
  } catch {
    // Ignore invalid location/navigator in tests.
  }
  return Boolean(win.IS_NATIVE_APP);
}

export function shouldHideWebPrinter(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeAppPlatform()) return false;
  const isProd = resolveEnvFlags().isProd;
  try {
    const loc = getWindowObj().location as { search?: string } | undefined;
    const params = new URLSearchParams(String(loc?.search || ''));
    const hp = params.get('hide_printer');
    if (hp === '1') return true;
    if (hp === '0') return false;
    return Boolean(isProd);
  } catch {
    return Boolean(isProd);
  }
}

export function syncPlatformClasses(): void {
  const isApp = isNativeAppPlatform();
  const hideWebPrinter = shouldHideWebPrinter();
  const { isProd } = resolveEnvFlags();
  writeSymbol('IS_NATIVE_APP', isApp);
  writeSymbol('_isProdEnv', isProd);
  if (typeof document !== 'undefined') {
    [document.documentElement, document.body].forEach((el) => {
      if (el && el.classList && typeof el.classList.toggle === 'function') {
        el.classList.toggle('is-native-app', isApp);
        el.classList.toggle('is-web-platform', !isApp);
        el.classList.toggle('is-prod-env', isProd);
        el.classList.toggle('is-non-prod-env', !isProd);
        el.classList.toggle('hide-web-printer', hideWebPrinter);
      }
    });
  }
  callSymbol('syncPOSSettingsView');
}

export function getTenantIdFromUrl(): string {
  const win = getWindowObj();
  const loc = (win.location || (typeof location !== 'undefined' ? location : { search: '', pathname: '' })) as {
    search?: string;
    pathname?: string;
  };
  const params = typeof URLSearchParams === 'function' ? new URLSearchParams(String(loc.search || '')) : null;
  const fromUrl = params?.get('tenant') || params?.get('tenant_id');
  if (fromUrl && fromUrl.trim()) {
    return fromUrl.trim();
  }

  if (loc.pathname) {
    const pathParts = String(loc.pathname).split('/').filter(Boolean);
    if (pathParts.length >= 2 && pathParts[1] === 'orders') {
      const candidate = (pathParts[0] || '').trim();
      if (candidate && !RESERVED_PATHS.includes(candidate)) {
        return candidate;
      }
    }
    if (pathParts.length === 1) {
      const candidate = (pathParts[0] || '').trim();
      if (candidate && !candidate.includes('.') && !RESERVED_PATHS.includes(candidate)) {
        return candidate;
      }
    }
  }

  try {
    const savedTenant = typeof localStorage !== 'undefined' ? localStorage.getItem('pos_device_tenant_id') : null;
    if (savedTenant && savedTenant.trim()) {
      return savedTenant.trim();
    }
  } catch {
    // Ignore blocked storage.
  }

  if (!isNativeAppPlatform()) {
    return 'benmi';
  }
  return '';
}

export function evictOtherTenantCaches(keepTenantId?: string, includeLight = false, evictAll = false): number {
  if (typeof localStorage === 'undefined') return 0;
  let removed = 0;
  try {
    const prefixes = includeLight
      ? HEAVY_TENANT_CACHE_PREFIXES.concat(LIGHT_TENANT_CACHE_PREFIXES)
      : HEAVY_TENANT_CACHE_PREFIXES;
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      for (let p = 0; p < prefixes.length; p += 1) {
        const prefix = prefixes[p];
        if (prefix && k.indexOf(prefix) === 0) {
          const owner = k.slice(prefix.length);
          if (evictAll || !keepTenantId || owner !== keepTenantId) {
            keysToDelete.push(k);
          }
          break;
        }
      }
    }
    for (let j = 0; j < keysToDelete.length; j += 1) {
      const delKey = keysToDelete[j];
      if (delKey) {
        localStorage.removeItem(delKey);
        removed += 1;
      }
    }
  } catch {
    // Ignore storage errors.
  }
  return removed;
}

export function safePosStorageSet(key: string, value: string, keepTenantId?: string, isCritical = false): boolean {
  if (typeof localStorage === 'undefined' || !key) return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    evictOtherTenantCaches(keepTenantId, false, false);
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      if (!isCritical) return false;
      evictOtherTenantCaches('', true, true);
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    }
  }
}

function getSessionTokensMap(): Record<string, string> {
  const win = getWindowObj();
  if (!win.__posSessionTokens || typeof win.__posSessionTokens !== 'object') {
    win.__posSessionTokens = {};
  }
  return win.__posSessionTokens as Record<string, string>;
}

function readSessionStorageToken(key: string): string | null {
  if (typeof sessionStorage === 'undefined' || !key) return null;
  try {
    const tok = sessionStorage.getItem(key);
    return tok && tok.trim() ? tok.trim() : null;
  } catch {
    return null;
  }
}

export function getPosSessionToken(tenantId?: string): string | null {
  const tid = String(tenantId || getTenantIdFromUrl() || '').trim();
  if (!tid) return null;
  const prefix = String(resolveSymbol<string>('POS_AUTH_STORAGE_PREFIX') || POS_AUTH_STORAGE_PREFIX);
  const key = prefix + tid;
  const memMap = getSessionTokensMap();
  if (typeof localStorage !== 'undefined') {
    try {
      const tok = localStorage.getItem(key);
      if (tok && tok.trim()) {
        const clean = tok.trim();
        memMap[tid] = clean;
        return clean;
      }
    } catch {
      // Ignore storage restrictions.
    }
  }
  const ssTok = readSessionStorageToken(key);
  if (ssTok) {
    memMap[tid] = ssTok;
    return ssTok;
  }
  const memTok = memMap[tid];
  return memTok && String(memTok).trim() ? String(memTok).trim() : null;
}

function notifyPosAuthChange(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
      window.dispatchEvent(new Event('pos-auth-change'));
    }
  } catch {
    // Ignore non-browser environments.
  }
}

export function setPosSessionToken(token?: string, tenantId?: string): void {
  const tid = String(tenantId || getTenantIdFromUrl() || '').trim();
  const clean = token ? String(token).trim() : '';
  if (!tid || !clean) return;
  const memMap = getSessionTokensMap();
  memMap[tid] = clean;
  const prefix = String(resolveSymbol<string>('POS_AUTH_STORAGE_PREFIX') || POS_AUTH_STORAGE_PREFIX);
  const key = prefix + tid;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(key, clean);
    } catch {
      // Ignore storage restrictions.
    }
  }
  safePosStorageSet(key, clean, tid, true);
  usePosSessionStore.getState().setAuthToken(clean);
  notifyPosAuthChange();
}

export function getPosAuthMode(tenantId?: string): PosAuthMode {
  const tid = String(tenantId || getTenantIdFromUrl() || '').trim();
  if (!tid) return null;
  const key = POS_AUTH_MODE_STORAGE_PREFIX + tid;
  if (typeof localStorage !== 'undefined') {
    try {
      const val = localStorage.getItem(key)?.trim();
      if (val === 'power_user' || val === 'store_pin') return val;
    } catch {
      // Ignore storage access errors.
    }
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      const val = sessionStorage.getItem(key)?.trim();
      if (val === 'power_user' || val === 'store_pin') return val;
    } catch {
      // Ignore storage access errors.
    }
  }
  const current = usePosSessionStore.getState().authMode;
  return current === 'power_user' || current === 'store_pin' ? current : null;
}

export function setPosAuthMode(mode: PosAuthMode, tenantId?: string): void {
  const tid = String(tenantId || getTenantIdFromUrl() || '').trim();
  if (!tid) return;
  const key = POS_AUTH_MODE_STORAGE_PREFIX + tid;
  const clean: PosAuthMode = mode === 'power_user' || mode === 'store_pin' ? mode : null;
  if (!clean) {
    clearPosAuthMode(tid);
    return;
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(key, clean);
    } catch {
      // Ignore storage errors.
    }
  }
  safePosStorageSet(key, clean, tid, true);
  usePosSessionStore.getState().setAuthMode(clean);
  notifyPosAuthChange();
}

export function clearPosAuthMode(tenantId?: string): void {
  const tid = String(tenantId || getTenantIdFromUrl() || '').trim();
  if (!tid) return;
  const key = POS_AUTH_MODE_STORAGE_PREFIX + tid;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  }
  usePosSessionStore.getState().setAuthMode(null);
}

export function clearPosSessionToken(tenantId?: string): void {
  const tid = String(tenantId || getTenantIdFromUrl() || '').trim();
  if (!tid) return;
  const memMap = getSessionTokensMap();
  delete memMap[tid];
  const prefix = String(resolveSymbol<string>('POS_AUTH_STORAGE_PREFIX') || POS_AUTH_STORAGE_PREFIX);
  const key = prefix + tid;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  }
  clearPosAuthMode(tid);
  usePosSessionStore.getState().setAuthToken('');
  notifyPosAuthChange();
}

export function getCachedTenantFeatures(tenantId?: string): string[] {
  const tid = tenantId || getTenantIdFromUrl();
  if (!tid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem('tenant_branding_' + tid) || localStorage.getItem('tenant_theme_' + tid);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { features?: unknown };
    return parsed && Array.isArray(parsed.features) ? (parsed.features as string[]) : [];
  } catch {
    return [];
  }
}

export function isPosWebLoginEnabled(tenantId?: string): boolean {
  const win = getWindowObj();
  if (win.__posFeaturesResolved === true && Array.isArray(win.currentTenantFeatures)) {
    return (win.currentTenantFeatures as string[]).indexOf('pos_web_login') !== -1;
  }
  return getCachedTenantFeatures(tenantId).indexOf('pos_web_login') !== -1;
}

export function isPosAuthLocked(): boolean {
  return Boolean(getWindowObj().__posAuthLocked);
}

export function setPosAuthLockedState(locked: boolean): void {
  const next = Boolean(locked);
  if (next !== isPosAuthLocked()) posSessionVersion += 1;
  writeSymbol('__posAuthLocked', next);
  if (next) {
    posHistoryReadyTenant = '';
    getPosHistoryController()?.syncContext?.();
  }
  if (typeof document !== 'undefined') {
    if (document.documentElement?.classList && typeof document.documentElement.classList.toggle === 'function') {
      document.documentElement.classList.toggle('pos-auth-locked', next);
    }
    if (document.body?.classList && typeof document.body.classList.toggle === 'function') {
      document.body.classList.toggle('pos-auth-locked', next);
    }
  }
}

export function mergePosRequestHeaders(
  existingHeaders: HeadersInit | undefined,
  isJson: boolean,
  token: string | null
): Record<string, string> {
  const merged: Record<string, string> = {};
  if (existingHeaders) {
    if (typeof Headers !== 'undefined' && existingHeaders instanceof Headers) {
      existingHeaders.forEach((value, key) => {
        merged[key] = value;
      });
    } else if (Array.isArray(existingHeaders)) {
      for (let i = 0; i < existingHeaders.length; i += 1) {
        const pair = existingHeaders[i];
        if (pair && pair.length >= 2 && pair[0] != null && pair[1] != null) {
          merged[String(pair[0])] = String(pair[1]);
        }
      }
    } else if (typeof existingHeaders === 'object') {
      for (const [k, v] of Object.entries(existingHeaders)) {
        if (v !== undefined) merged[k] = String(v);
      }
    }
  }
  if (isJson && !merged['Content-Type'] && !merged['content-type']) {
    merged['Content-Type'] = 'application/json';
  }
  if (token && !merged.Authorization && !merged.authorization) {
    merged.Authorization = 'Bearer ' + token;
  }
  return merged;
}

export function buildPosAuthHeaders(isJson = false, existingHeaders?: HeadersInit): Record<string, string> {
  return mergePosRequestHeaders(existingHeaders, Boolean(isJson), getPosSessionToken());
}

export function lockPosForLogin(tenantId?: string): void {
  const tid = tenantId || getTenantIdFromUrl();
  setPosAuthLockedState(true);
  const shiftModal = typeof document !== 'undefined' ? document.getElementById('startShiftModal') : null;
  if (shiftModal) shiftModal.style.display = 'none';
  try {
    callSymbol('stopContinuousAlarm');
  } catch {
    // Ignore.
  }
  callSymbol('showStoreActivationModal', true, { pinOnly: true, tenantId: tid });
  callSymbol('syncPOSSettingsView');
}

export function handlePosUnauthorizedResponse(tenantId?: string): void {
  const tid = tenantId || getTenantIdFromUrl();
  clearPosSessionToken(tid);
  const win = getWindowObj();
  if (Array.isArray(win.currentTenantFeatures) && !win.currentTenantFeatures.includes('pos_web_login')) {
    win.currentTenantFeatures.push('pos_web_login');
  }
  win.__posFeaturesResolved = true;
  const takeaway = win.TakeawayPOS as { refresh?: () => unknown } | undefined;
  void takeaway?.refresh?.();

  writeSymbol('latestOrders', []);
  writeSymbol('pendingNewOrders', []);
  writeSymbol('reviewingOrder', null);
  writeSymbol('currentOrderKey', null);
  writeSymbol('isFirstLoad', true);
  writeSymbol('lastOrdersETag', '');
  lockPosForLogin(tid);
  try {
    callSymbol('renderAll');
  } catch {
    // Ignore.
  }
}

export function posApiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const nextInit: RequestInit = init ? Object.assign({}, init) : {};
  const tenantId = getTenantIdFromUrl();
  const sessionVersion = posSessionVersion;
  const token = getPosSessionToken();
  if (token) {
    nextInit.headers = mergePosRequestHeaders(init?.headers, false, token);
  }
  const fetchFn = resolveSymbol<typeof fetch>('fetch') || fetch;
  return fetchFn(input, nextInit).then((response) => {
    if (response && response.status === 401 && typeof response.clone === 'function') {
      const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input?.url || '';
      if (reqUrl.indexOf('/api/pos/session') === -1 && reqUrl.indexOf('/api/payments/') === -1) {
        response
          .clone()
          .json()
          .then((data: { error?: string } | null) => {
            if (
              data &&
              data.error === 'POS_AUTH_REQUIRED' &&
              sessionVersion === posSessionVersion &&
              tenantId === getTenantIdFromUrl() &&
              token === getPosSessionToken()
            ) {
              handlePosUnauthorizedResponse(tenantId);
            }
          })
          .catch(() => {});
      }
    }
    return response;
  });
}

function refreshActivePosTabAfterLogin(): void {
  const tab = resolveSymbol<string>('activeTab');
  if (tab === 'history') {
    getPosHistoryController()?.open?.(true);
  } else if (tab === 'reports') {
    callSymbol('fetchReportData', undefined, true);
  } else if (tab === 'menu') {
    callSymbol('loadMenuData');
  } else if (tab === 'menu-schedule') {
    callSymbol('initMenuScheduleWorkspace');
  } else if (tab === 'settings') {
    callSymbol('loadRestaurantTablesSetting');
  } else if (tab === 'staff-order') {
    callSymbol('notifyStaffOrderTablesChanged');
  }
}

export function unlockPosAfterLogin(tenantId?: string): void {
  setPosAuthLockedState(false);
  posHistoryReadyTenant = tenantId || getTenantIdFromUrl();
  getPosHistoryController()?.syncContext?.();
  callSymbol('syncPOSSettingsView');
  callSymbol('fetchOrders');
  callSymbol('loadStoreStatus');
  refreshActivePosTabAfterLogin();
  if (!getWindowObj().__posShiftStarted) {
    callSymbol('checkInitialSessionModal');
  }
}

export async function verifyStoredPosSession(
  tenantId?: string
): Promise<{ authenticated: boolean; checked: boolean }> {
  const tid = tenantId || getTenantIdFromUrl();
  const token = getPosSessionToken(tid);
  if (!tid || !token) return { authenticated: false, checked: true };
  try {
    const fetchFn = resolveSymbol<typeof fetch>('fetch') || fetch;
    const res = await fetchFn(`${getWorkerBase()}/api/pos/session?tenant_id=${encodeURIComponent(tid)}&_t=${Date.now()}`, {
      cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token }
    });
    if (!res.ok) return { authenticated: false, checked: true };
    const data = (await res.json().catch(() => ({}))) as { authenticated?: boolean; auth_mode?: string | null };
    if (data && data.authenticated) {
      setPosAuthMode(data.auth_mode === 'power_user' ? 'power_user' : 'store_pin', tid);
    } else {
      clearPosAuthMode(tid);
    }
    return { authenticated: Boolean(data && data.authenticated), checked: true };
  } catch {
    return { authenticated: true, checked: false };
  }
}

export async function bootstrapPosApp(): Promise<void> {
  const tenantId = getTenantIdFromUrl();
  if (!tenantId) {
    if (isNativeAppPlatform()) {
      callSymbol('showStoreActivationModal');
    }
    return;
  }
  usePosSessionStore.getState().setTenantId(tenantId);

  if (isPosWebLoginEnabled(tenantId) && !getPosSessionToken(tenantId)) {
    lockPosForLogin(tenantId);
    return;
  }

  const win = getWindowObj();
  if (!isPosAuthLocked() && !win.__posShiftStarted) {
    callSymbol('checkInitialSessionModal');
  }

  if (win.__posBrandingPromise && typeof (win.__posBrandingPromise as Promise<unknown>).then === 'function') {
    try {
      await (win.__posBrandingPromise as Promise<unknown>);
    } catch {
      // Ignore branding fetch errors.
    }
  }

  if (isPosWebLoginEnabled(tenantId)) {
    const token = getPosSessionToken(tenantId);
    if (!token) {
      lockPosForLogin(tenantId);
      return;
    }
    setPosAuthLockedState(true);
    const sessionVersion = posSessionVersion;
    const sessionCheck = await verifyStoredPosSession(tenantId);
    if (tenantId !== getTenantIdFromUrl() || sessionVersion !== posSessionVersion) return;
    if (sessionCheck.checked && !sessionCheck.authenticated) {
      clearPosSessionToken(tenantId);
      lockPosForLogin(tenantId);
      return;
    }
    setPosAuthLockedState(false);
    callSymbol('syncPOSSettingsView');
  }

  if (getTenantIdFromUrl() !== tenantId || isPosAuthLocked()) return;
  posHistoryReadyTenant = tenantId;
  getPosHistoryController()?.syncContext?.();
  if (resolveSymbol<string>('activeTab') === 'history') {
    getPosHistoryController()?.open?.();
  }
  callSymbol('fetchOrders');
  callSymbol('loadStoreStatus');
  if (!isPosAuthLocked() && !win.__posShiftStarted) {
    callSymbol('checkInitialSessionModal');
  }
}

export const posHistoryHost = {
  connect(controller: PosHistoryControllerLike) {
    setPosHistoryController(controller);
  },
  getContext() {
    const tenantId = getTenantIdFromUrl();
    const isDineInFn = resolveSymbol<() => boolean>('isDineInSupported');
    return {
      tenantId: tenantId === posHistoryReadyTenant && !isPosAuthLocked() ? tenantId : '',
      sessionVersion: posSessionVersion,
      locale: resolveSymbol<string>('currentLang') === 'vi' ? 'vi' : 'zh-TW',
      dineInSupported: typeof isDineInFn === 'function' ? isDineInFn() : false
    };
  },
  get workerBase(): string {
    return getWorkerBase();
  },
  fetcher: posApiFetch,
  resolveOptionLabel: (id: string) => {
    const map = resolveSymbol<Map<string, string>>('posOptionIdMap');
    return map?.get(id);
  },
  openReview: (key: string) => callSymbol('openReview', key),
  openSupport: () => callSymbol('openBlabContactModal', 'history')
};

export function isTenantMultilingualEnabled(): boolean {
  const win = getWindowObj();
  if (win.currentTenantI18nEnabled === true) return true;
  const feats = Array.isArray(win.currentTenantFeatures) ? (win.currentTenantFeatures as string[]) : [];
  return feats.includes('multilingual') || feats.includes('i18n');
}

export function normalizeTenantSupportedLocales(rawLocales?: unknown, primaryLocale?: string): string[] {
  const primary = typeof primaryLocale === 'string' && primaryLocale.trim() ? primaryLocale.trim() : 'zh-TW';
  const list = Array.isArray(rawLocales)
    ? rawLocales.map((x) => String(x || '').trim()).filter(Boolean)
    : [primary];
  return [...new Set([primary, ...list])];
}

export function setTenantLocaleConfig(locale?: string, supportedLocales?: unknown, i18nEnabled?: boolean): void {
  const win = getWindowObj();
  const primary =
    typeof locale === 'string' && locale.trim()
      ? locale.trim()
      : String(win.currentTenantLocale || 'zh-TW');
  win.currentTenantLocale = primary;
  if (typeof i18nEnabled === 'boolean') {
    win.currentTenantI18nEnabled = i18nEnabled;
  } else if (win.currentTenantI18nEnabled === undefined) {
    const feats = Array.isArray(win.currentTenantFeatures) ? (win.currentTenantFeatures as string[]) : [];
    win.currentTenantI18nEnabled = feats.includes('multilingual') || feats.includes('i18n');
  }
  win.currentTenantSupportedLocales = isTenantMultilingualEnabled()
    ? normalizeTenantSupportedLocales(supportedLocales, primary)
    : [primary];
  callSymbol('renderCustomerSupportedLocalesSetting');
  callSymbol('updateMenuAiTranslateVisibility');
}

export function getTenantSupportedLocales(): string[] {
  const win = getWindowObj();
  const primary = String(win.currentTenantLocale || 'zh-TW');
  if (!isTenantMultilingualEnabled()) {
    return [primary];
  }
  if (Array.isArray(win.currentTenantSupportedLocales) && win.currentTenantSupportedLocales.length > 0) {
    return normalizeTenantSupportedLocales(win.currentTenantSupportedLocales, primary);
  }
  return [primary, 'en', 'vi'];
}

export function getTenantAiTargetLocales(): string[] {
  if (!isTenantMultilingualEnabled()) return [];
  const primary = String(getWindowObj().currentTenantLocale || 'zh-TW');
  return getTenantSupportedLocales().filter((loc) => loc !== primary);
}

export function canOpenMenuScheduleWorkspace(): boolean {
  const win = getWindowObj();
  if (typeof win.isMenuScheduleWorkspaceAvailable === 'function') {
    return Boolean((win.isMenuScheduleWorkspaceAvailable as () => unknown)());
  }
  const feats = Array.isArray(win.currentTenantFeatures) ? (win.currentTenantFeatures as string[]) : [];
  const caps = win.staffOrderingCapabilities as { tables_read?: boolean } | undefined;
  return (
    feats.includes('menu_schedule') ||
    feats.includes('dine_in') ||
    feats.includes('table_qr_ordering') ||
    Boolean(win.hasTableQrOrdering) ||
    Boolean(caps?.tables_read)
  );
}

export function applyTenantBranding(tenant?: TenantBrandingData | null): void {
  if (!tenant) return;
  const win = getWindowObj();
  win.posShellBranding = tenant;
  if (typeof tenant.liffId === 'string' && tenant.liffId.trim()) {
    win.currentTenantLiffId = tenant.liffId.trim();
  } else if (tenant.liffId === null && !win.__posConfigLiffResolved) {
    win.currentTenantLiffId = '';
  }
  const brandName = tenant.brandName || tenant.name || 'Blab POS';
  win.currentTenantBrandName = tenant.brandName || tenant.name || '';
  if (typeof document !== 'undefined') {
    const bTitle = document.getElementById('brand-title');
    const bLogo = document.getElementById('brand-logo') as HTMLImageElement | null;
    if (bTitle) bTitle.innerText = brandName;
    document.title = `${brandName} POS`;
    if (bLogo) {
      if (tenant.logoUrl) {
        bLogo.src = tenant.logoUrl;
        bLogo.style.display = 'block';
      } else {
        bLogo.style.display = 'none';
        bLogo.removeAttribute('src');
      }
    }
    document.documentElement?.style?.setProperty?.('--primary', '#00b900');
  }

  const features = Array.isArray(tenant.features) ? tenant.features : [];
  win.currentTenantFeatures = features;
  win.__posFeaturesResolved = true;
  usePosSessionStore.getState().setFeatures(features);

  const takeaway = win.TakeawayPOS as { refresh?: () => unknown } | undefined;
  void takeaway?.refresh?.();

  callSymbol('syncActivationModalBranding');
  if (isPosWebLoginEnabled() && !getPosSessionToken()) {
    lockPosForLogin(getTenantIdFromUrl());
  }
  callSymbol('syncPOSSettingsView');
  callSymbol('syncMenuScheduleEntryButtonVisibility');

  if (resolveSymbol<string>('activeTab') === 'menu-schedule') {
    if (!canOpenMenuScheduleWorkspace()) {
      callSymbol('switchTab', 'menu');
    } else {
      callSymbol('renderMenuScheduleWorkspace');
    }
  }

  setTenantLocaleConfig(
    tenant.locale || String(win.currentTenantLocale || 'zh-TW'),
    tenant.supportedLocales,
    typeof tenant.i18nEnabled === 'boolean'
      ? tenant.i18nEnabled
      : features.includes('multilingual') || features.includes('i18n')
  );
  getPosHistoryController()?.syncContext?.();
  callSymbol('initMobileBrandInfo');
}

export function updatePosCatalogPriceMap(catalog: unknown): void {
  if (!catalog) return;
  const priceMap: Record<string, number> = {};
  const categories = Array.isArray(catalog) ? catalog : Object.values(catalog as Record<string, unknown>);
  categories.forEach((cat) => {
    const items = (cat as { items?: Array<{ name?: string; price?: unknown }> } | null)?.items;
    if (Array.isArray(items)) {
      items.forEach((item) => {
        if (item && item.name && typeof item.price === 'number') {
          const rawName = String(item.name).trim();
          priceMap[rawName] = item.price;
          const clean = rawName.replace(/\s*\([^)]+\)/g, '').trim();
          if (clean && priceMap[clean] == null) {
            priceMap[clean] = item.price;
          }
        }
      });
    }
  });
  const win = getWindowObj();
  win.tenantItemPriceMap = Object.assign((win.tenantItemPriceMap as Record<string, number>) || {}, priceMap);
}

export function lookupItemPrice(name?: string | null): number | null {
  if (!name || typeof name !== 'string') return null;
  const trimmed = name.trim();
  const map = (getWindowObj().tenantItemPriceMap as Record<string, number> | undefined) || {};
  if (map[trimmed] != null) return map[trimmed] ?? null;
  const clean = trimmed.replace(/\s*\([^)]+\)/g, '').trim();
  if (map[clean] != null) return map[clean] ?? null;
  const currentMenuData = resolveSymbol<Array<{ items?: Array<{ name?: string; price?: unknown }> }>>('currentMenuData');
  if (Array.isArray(currentMenuData)) {
    for (let i = 0; i < currentMenuData.length; i += 1) {
      const cat = currentMenuData[i];
      if (cat && Array.isArray(cat.items)) {
        for (let j = 0; j < cat.items.length; j += 1) {
          const item = cat.items[j];
          if (item && (item.name === trimmed || item.name === clean) && typeof item.price === 'number') {
            return item.price;
          }
        }
      }
    }
  }
  return null;
}

export function updatePosOptionIdMap(data: unknown): void {
  if (!data || typeof data !== 'object') return;
  const win = getWindowObj();
  const map = (win.posOptionIdMap as Map<string, string> | undefined) || new Map<string, string>();
  win.posOptionIdMap = map;
  const d = data as {
    optionDisplayNames?: Record<string, unknown>;
    modifiers?: Array<{ options?: Array<{ id?: unknown; name?: string }> }>;
    catalog?: Array<{
      items?: Array<{
        id?: unknown;
        name?: string;
        modifierGroups?: Array<{ options?: Array<{ id?: unknown; name?: string }> }>;
      }>;
    }>;
    customizations?: Array<{ options?: Array<{ id?: unknown; name?: string }> }>;
  };

  for (const [id, name] of Object.entries(d.optionDisplayNames || {})) {
    if (typeof name === 'string' && name) map.set(id, name);
  }
  if (Array.isArray(d.modifiers)) {
    d.modifiers.forEach((m) =>
      (m.options || []).forEach((o) => {
        if (o.id && o.name) map.set(String(o.id), o.name);
      })
    );
  }
  if (Array.isArray(d.catalog)) {
    d.catalog.forEach((c) =>
      (c.items || []).forEach((it) => {
        if (it.id && it.name) map.set(String(it.id), it.name);
        if (Array.isArray(it.modifierGroups)) {
          it.modifierGroups.forEach((mg) =>
            (mg.options || []).forEach((o) => {
              if (o.id && o.name) map.set(String(o.id), o.name);
            })
          );
        }
      })
    );
  }
  if (Array.isArray(d.customizations)) {
    d.customizations.forEach((g) =>
      (g.options || []).forEach((o) => {
        if (o.id && o.name) map.set(String(o.id), o.name);
      })
    );
  }
  getPosHistoryController()?.syncContext?.();
}

export async function initTenantBranding(): Promise<void> {
  const tenantId = getTenantIdFromUrl();
  const win = getWindowObj();
  if (win.__posLiffTenantId && win.__posLiffTenantId !== tenantId) {
    win.currentTenantLiffId = '';
    win.__posConfigLiffResolved = false;
  }
  win.__posLiffTenantId = tenantId;
  if (!tenantId) {
    if (isNativeAppPlatform()) {
      callSymbol('showStoreActivationModal');
    }
    return;
  }

  try {
    const cached = localStorage.getItem('tenant_branding_' + tenantId) || localStorage.getItem('tenant_theme_' + tenantId);
    if (cached) applyTenantBranding(JSON.parse(cached) as TenantBrandingData);
    const cachedCust = localStorage.getItem('tenant_customizations_' + tenantId);
    if (cachedCust) writeSymbol('tenantCustomizations', JSON.parse(cachedCust));
    const cachedCat = localStorage.getItem('tenant_catalog_' + tenantId);
    if (cachedCat) updatePosCatalogPriceMap(JSON.parse(cachedCat));
    const cachedBootstrap = localStorage.getItem('tenant_bootstrap_' + tenantId);
    if (cachedBootstrap) updatePosOptionIdMap(JSON.parse(cachedBootstrap));
  } catch {
    // Ignore corrupt cache.
  }

  try {
    const fetchFn = resolveSymbol<typeof fetch>('fetch') || fetch;
    const res = await fetchFn(`${getWorkerBase()}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = (await res.json()) as {
        tenant?: TenantBrandingData;
        customizations?: unknown[];
        catalog?: unknown;
      };
      if (getTenantIdFromUrl() !== tenantId) return;
      evictOtherTenantCaches(tenantId, false, false);
      safePosStorageSet('tenant_bootstrap_' + tenantId, JSON.stringify(data), tenantId, false);
      updatePosOptionIdMap(data);
      if (data.tenant) {
        const serializedTenant = JSON.stringify(data.tenant);
        safePosStorageSet('tenant_branding_' + tenantId, serializedTenant, tenantId, false);
        safePosStorageSet('tenant_theme_' + tenantId, serializedTenant, tenantId, false);
        applyTenantBranding(data.tenant);
      }
      if (Array.isArray(data.customizations) && data.customizations.length > 0) {
        writeSymbol('tenantCustomizations', data.customizations);
        safePosStorageSet('tenant_customizations_' + tenantId, JSON.stringify(data.customizations), tenantId, false);
      } else {
        writeSymbol('tenantCustomizations', []);
        try {
          localStorage.removeItem('tenant_customizations_' + tenantId);
        } catch {
          // Ignore.
        }
      }
      if (data.catalog) {
        safePosStorageSet('tenant_catalog_' + tenantId, JSON.stringify(data.catalog), tenantId, false);
        updatePosCatalogPriceMap(data.catalog);
        callSymbol('renderAll');
      }
      callSymbol('refreshOrderDetail');
      if (!isPosAuthLocked()) {
        callSymbol('checkStaffOrderingCapability');
      }
    }
  } catch {
    // Ignore network failures during bootstrap.
  }
}

export async function ensureTenantCustomizations(): Promise<unknown[]> {
  const existing = resolveSymbol<unknown[]>('tenantCustomizations');
  if (Array.isArray(existing) && existing.length > 0) return existing;
  const tenantId = getTenantIdFromUrl();
  try {
    const cached = localStorage.getItem('tenant_customizations_' + tenantId);
    if (cached) {
      const parsed = JSON.parse(cached) as unknown[];
      writeSymbol('tenantCustomizations', parsed);
      if (parsed.length > 0) return parsed;
    }
    const fetchFn = resolveSymbol<typeof fetch>('fetch') || fetch;
    const res = await fetchFn(`${getWorkerBase()}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = (await res.json()) as { customizations?: unknown[] };
      if (Array.isArray(data.customizations) && data.customizations.length > 0) {
        writeSymbol('tenantCustomizations', data.customizations);
        safePosStorageSet('tenant_customizations_' + tenantId, JSON.stringify(data.customizations), tenantId, false);
        return data.customizations;
      }
      writeSymbol('tenantCustomizations', []);
      try {
        localStorage.removeItem('tenant_customizations_' + tenantId);
      } catch {
        // Ignore.
      }
      return [];
    }
  } catch {
    // Ignore.
  }
  return resolveSymbol<unknown[]>('tenantCustomizations') || [];
}
