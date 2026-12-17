import { callSymbol, getWindowObj, resolveSymbol, writeSymbol } from './runtime-helpers';
import {
  canOpenMenuScheduleWorkspace,
  getPosHistoryController,
  getPosSessionVersion,
  getTenantIdFromUrl,
  getWorkerBase,
  handlePosUnauthorizedResponse,
  isNativeAppPlatform,
  isPosAuthLocked,
  posApiFetch
} from './env-and-auth';
import { sortByPickupTimeAsc, type OrderLike } from './order-formatters';
import { usePosSessionStore, type PosTabId } from '../stores/pos-session-store';
import { fetchCancellationRequests } from '../cancellations/cancellations-store';

export const VALID_POS_TABS: PosTabId[] = [
  'live',
  'history',
  'menu',
  'menu-schedule',
  'reports',
  'settings',
  'payments',
  'staff-order'
];

interface LiveOrderRecord extends OrderLike {
  key: string;
  orderId?: string;
  displayKey?: string;
  status?: string;
  source?: string;
  round_count?: number;
  roundCount?: number;
  takeawayAddOnManaged?: boolean;
  table_number?: string;
  tableNumber?: string;
  tableId?: string | null;
  table_id?: string | null;
  revision?: number;
  customer_name?: string;
  customer?: string;
  is_modified?: boolean;
  isModified?: boolean;
}

interface LocalOverrideEntry {
  status: string;
  time: number;
}

function isNativeAppNow(): boolean {
  const fn = resolveSymbol<() => boolean>('isNativeAppPlatform');
  if (typeof fn === 'function') return Boolean(fn());
  return isNativeAppPlatform();
}

export function getInitialTab(): PosTabId {
  if (typeof window === 'undefined') return 'live';
  const loc = getWindowObj().location as { hash?: string; search?: string } | undefined;

  try {
    const rawHash = String(loc?.hash || '').replace(/^#/, '').trim().toLowerCase();
    if (rawHash && VALID_POS_TABS.includes(rawHash as PosTabId)) {
      if (rawHash === 'reports' && isNativeAppNow()) return 'live';
      return rawHash as PosTabId;
    }
  } catch {
    // Ignore.
  }

  try {
    const params = typeof URLSearchParams === 'function' ? new URLSearchParams(String(loc?.search || '')) : null;
    const queryTab = (params?.get('tab') || '').trim().toLowerCase();
    if (queryTab && VALID_POS_TABS.includes(queryTab as PosTabId)) {
      if (queryTab === 'reports' && isNativeAppNow()) return 'live';
      return queryTab as PosTabId;
    }
  } catch {
    // Ignore.
  }

  try {
    const saved = String(sessionStorage.getItem('pos_active_tab') || '').trim().toLowerCase();
    if (saved && VALID_POS_TABS.includes(saved as PosTabId)) {
      if (saved === 'reports' && isNativeAppNow()) return 'live';
      return saved as PosTabId;
    }
  } catch {
    // Ignore.
  }

  return 'live';
}

export function syncStoreStatusPlacement(tab: string): void {
  if (typeof document === 'undefined') return;
  const dd = document.getElementById('store-status-dropdown');
  const isMenu = tab === 'menu';
  document.body?.classList?.toggle?.('is-menu-active', isMenu);
  document.body?.classList?.toggle?.('is-staff-order-active', tab === 'staff-order');
  const mainTopbar = document.getElementById('main-topbar');
  if (mainTopbar) {
    mainTopbar.style.display = isMenu ? 'none' : '';
  }
  if (!dd) return;
  if (isMenu) {
    const target = document.getElementById('menu-workspace-store-slot');
    if (target && dd.parentElement !== target) {
      target.appendChild(dd);
    }
  } else {
    const target = document.getElementById('main-topbar-right-slot') || document.querySelector('.main-topbar-right');
    if (target && dd.parentElement !== target) {
      target.appendChild(dd);
    }
  }
}

export function updatePageMainTitle(tabName: string): void {
  if (typeof document === 'undefined') return;
  const titleEl = document.getElementById('page-main-title');
  if (!titleEl) return;
  const currentLangCode = resolveSymbol<string>('currentLang') || 'zh-TW';
  const tFn = resolveSymbol<(k: string) => string>('t');
  const titles: Record<string, string> = {
    live: currentLangCode === 'vi' ? 'Đơn hàng' : '訂單',
    history: currentLangCode === 'vi' ? 'Lịch sử đơn' : '歷史訂單',
    payments: typeof tFn === 'function' ? tFn('paymentWorkspace') : currentLangCode === 'vi' ? 'Thanh toán' : '付款管理',
    menu: currentLangCode === 'vi' ? 'Quản lý thực đơn' : '菜單管理',
    settings: currentLangCode === 'vi' ? 'Cài đặt hệ thống' : '系統設定',
    reports: currentLangCode === 'vi' ? 'Báo cáo doanh thu' : '營業報表',
    'staff-order': currentLangCode === 'vi' ? 'Nhận đơn tại bàn' : '桌邊點餐'
  };
  titleEl.textContent = titles[tabName] || (currentLangCode === 'vi' ? 'Đơn hàng' : '訂單');

  const brandBadge = document.getElementById('brand-badge-pill');
  if (brandBadge) {
    brandBadge.style.display = tabName === 'menu' ? 'none' : '';
  }
}

export function updateSidebarActive(tabName: string): void {
  if (typeof document !== 'undefined') {
    const navItems = document.querySelectorAll('.sidebar-nav-item');
    navItems.forEach((item) => {
      const itemTab = item.getAttribute('data-tab');
      item.classList.toggle('active', itemTab === tabName);
    });
  }
  updatePageMainTitle(tabName);
  callSymbol('showMainTopbar');
}

export function updateSidebarToggleIcon(isExpanded: boolean): void {
  if (typeof document === 'undefined') return;
  const button = document.getElementById('sidebar-toggle-btn');
  if (!button) return;
  const icon = button.querySelector('.sidebar-toggle-icon');
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 680;
  if (icon) {
    if (isMobile) {
      icon.innerHTML = isExpanded
        ? '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>'
        : '<line x1="4" x2="20" y1="12" y2="12"></line><line x1="4" x2="20" y1="6" y2="6"></line><line x1="4" x2="20" y1="18" y2="18"></line>';
    } else {
      icon.innerHTML = isExpanded
        ? '<polyline points="15 18 9 12 15 6"></polyline>'
        : '<line x1="4" x2="20" y1="12" y2="12"></line><line x1="4" x2="20" y1="6" y2="6"></line><line x1="4" x2="20" y1="18" y2="18"></line>';
    }
  }
  const isVietnamese = resolveSymbol<string>('currentLang') === 'vi';
  const label = isExpanded
    ? isVietnamese
      ? isMobile
        ? 'Đóng menu'
        : 'Thu gọn thanh bên'
      : isMobile
        ? '關閉選單'
        : '收合側邊欄'
    : isVietnamese
      ? 'Mở rộng thanh bên'
      : '展開側邊欄';
  button.setAttribute('aria-label', label);
  button.title = label;
}

export function toggleSidebar(forceState?: boolean): void {
  if (typeof document === 'undefined') return;
  const sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;
  const isExpanded = forceState !== undefined ? forceState : !sidebar.classList.contains('expanded');
  sidebar.classList.toggle('expanded', isExpanded);

  const backdrop = document.getElementById('sidebar-backdrop');
  if (backdrop) backdrop.classList.toggle('active', isExpanded);

  updateSidebarToggleIcon(isExpanded);

  if (typeof window !== 'undefined' && window.innerWidth > 680) {
    try {
      localStorage.setItem('pos_sidebar_expanded', isExpanded ? '1' : '0');
    } catch {
      // Ignore.
    }
  }
}

export function initMobileBrandInfo(): void {
  if (typeof document === 'undefined') return;
  const bTitle = document.getElementById('brand-title');
  const mTitle = document.getElementById('sidebar-mobile-title');
  const mLogo = document.getElementById('sidebar-mobile-logo');
  const bLogo = document.getElementById('brand-logo') as HTMLImageElement | null;

  const brandName = (bTitle && bTitle.innerText && bTitle.innerText.trim()) || 'Blab POS';
  if (mTitle) mTitle.innerText = brandName;
  if (mLogo) {
    if (bLogo && bLogo.src && bLogo.style.display !== 'none') {
      mLogo.innerHTML = `<img src="${bLogo.src}" alt="Logo" style="width:100%;height:100%;object-fit:cover;border-radius:10px;">`;
    } else {
      const initial = brandName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '').charAt(0) || 'B';
      mLogo.textContent = initial.toUpperCase();
    }
  }
}

export function initSidebarState(): void {
  if (typeof document === 'undefined') return;
  const sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;
  let isExpanded = false;
  if (typeof window !== 'undefined' && window.innerWidth > 680) {
    try {
      isExpanded = localStorage.getItem('pos_sidebar_expanded') === '1';
    } catch {
      isExpanded = false;
    }
  }
  sidebar.classList.toggle('expanded', isExpanded);
  const backdrop = document.getElementById('sidebar-backdrop');
  if (backdrop) backdrop.classList.remove('active');
  updateSidebarToggleIcon(isExpanded);
  initMobileBrandInfo();
}

export function initSmartHeaderScroll(): void {
  if (typeof document === 'undefined') return;
  const mainTopbar = document.getElementById('main-topbar');
  if (mainTopbar) mainTopbar.classList.remove('topbar-hidden');
}

export function switchTab(tabInput: string): void {
  let tab = tabInput;
  const currentTab = String(resolveSymbol<string>('activeTab') || 'live');
  const win = getWindowObj();
  const isScheduleSaving = typeof win.isMenuScheduleSaving === 'function' ? Boolean((win.isMenuScheduleSaving as () => unknown)()) : false;
  const hasUnsavedSched = Boolean(callSymbol('hasUnsavedMenuScheduleChanges'));

  if (currentTab === 'menu-schedule' && tab !== 'menu-schedule' && (isScheduleSaving || hasUnsavedSched)) {
    const tFn = resolveSymbol<(k: string) => string>('t');
    const leaveMsg = (typeof tFn === 'function' && tFn('menuScheduleUnsavedLeave')) || 'Leave without saving schedule changes?';
    const confirmFn = resolveSymbol<(m: string) => boolean>('confirm') || (typeof confirm === 'function' ? confirm : () => true);
    if (isScheduleSaving || !confirmFn(leaveMsg)) {
      try {
        if (typeof window !== 'undefined' && window.location && (window.location.hash || '') !== '#menu-schedule') {
          const revertUrl = new URL(window.location.href);
          revertUrl.hash = 'menu-schedule';
          window.history.replaceState(null, '', revertUrl.toString());
        }
      } catch {
        // Ignore.
      }
      return;
    }
  }

  if (tab === 'menu-schedule' && win.__posFeaturesResolved && !canOpenMenuScheduleWorkspace()) {
    tab = 'menu';
  }

  const confirmLeaveMenuFn = resolveSymbol<() => boolean>('confirmLeaveMenu');
  if (currentTab === 'menu' && tab !== 'menu' && tab !== 'menu-schedule' && typeof confirmLeaveMenuFn === 'function' && !confirmLeaveMenuFn()) {
    try {
      if (typeof window !== 'undefined' && window.location && (window.location.hash || '') !== '#menu') {
        const revertUrl = new URL(window.location.href);
        revertUrl.hash = 'menu';
        window.history.replaceState(null, '', revertUrl.toString());
      }
    } catch {
      // Ignore.
    }
    return;
  }

  if (tab === 'reports' && isNativeAppNow()) {
    tab = 'live';
  }
  if (typeof window !== 'undefined' && window.innerWidth <= 680) {
    toggleSidebar(false);
  }
  if (currentTab === 'settings' && tab !== 'settings') {
    callSymbol('resetStorePinChangeForm');
  }
  if (currentTab === 'menu-schedule' && tab !== 'menu-schedule') {
    callSymbol('discardMenuScheduleChanges');
  }

  writeSymbol('activeTab', tab);
  if (VALID_POS_TABS.includes(tab as PosTabId)) {
    usePosSessionStore.getState().setActiveTab(tab as PosTabId);
  }

  try {
    sessionStorage.setItem('pos_active_tab', tab);
    if (typeof window !== 'undefined' && window.location) {
      const currentHash = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
      const targetHash = tab === 'live' ? '' : tab;
      if (currentHash !== targetHash) {
        const newUrl = new URL(window.location.href);
        newUrl.hash = targetHash;
        window.history.replaceState(null, '', newUrl.toString());
      }
    }
  } catch {
    // Ignore.
  }

  if (typeof document !== 'undefined') {
    const tabMap: Array<[string, boolean]> = [
      ['tab-live', tab === 'live'],
      ['tab-history', tab === 'history'],
      ['tab-reports', tab === 'reports'],
      ['tab-menu', tab === 'menu' || tab === 'menu-schedule'],
      ['tab-settings', tab === 'settings'],
      ['tab-staff-order', tab === 'staff-order']
    ];
    for (const [id, isActive] of tabMap) {
      document.getElementById(id)?.classList.toggle('active', isActive);
    }
    document.querySelectorAll('.mini-btn').forEach((el) => el.classList.remove('active'));

    updateSidebarActive(tab === 'menu-schedule' ? 'menu' : tab);

    const viewMap: Array<[string, string]> = [
      ['view-live', tab === 'live' ? 'flex' : 'none'],
      ['view-history', tab === 'history' ? 'block' : 'none'],
      ['view-reports', tab === 'reports' ? 'block' : 'none'],
      ['view-settings', tab === 'settings' ? 'block' : 'none'],
      ['view-menu', tab === 'menu' ? 'block' : 'none'],
      ['view-menu-schedule', tab === 'menu-schedule' ? 'flex' : 'none'],
      ['view-staff-order', tab === 'staff-order' ? 'block' : 'none'],
      ['view-payments', tab === 'payments' ? 'block' : 'none']
    ];
    for (const [id, display] of viewMap) {
      const el = document.getElementById(id);
      if (el) el.style.display = display;
    }
    document.body?.classList?.toggle?.('is-menu-schedule-active', tab === 'menu-schedule');
  }

  const paymentPos = win.PaymentPOS as { onTabChange?: (t: string) => void } | undefined;
  paymentPos?.onTabChange?.(tab);

  syncStoreStatusPlacement(tab);
  callSymbol('syncLiveMobileView');

  if (tab === 'live') {
    renderAll();
  } else if (tab === 'history') {
    getPosHistoryController()?.open?.();
  } else if (tab === 'reports') {
    const range = resolveSymbol<string>('currentReportRange') || 'today';
    callSymbol('fetchReportData', range);
  } else if (tab === 'menu') {
    callSymbol('openMenuSettings');
  } else if (tab === 'menu-schedule') {
    callSymbol('initMenuScheduleWorkspace');
  } else if (tab === 'settings') {
    callSymbol('openSettings');
  } else if (tab === 'staff-order') {
    callSymbol('initStaffOrderFrame');
  }
}

export function flushPendingStaffAppendOrder(): boolean {
  if (typeof document === 'undefined') return false;
  const frame = document.getElementById('staff-order-iframe') as HTMLIFrameElement | null;
  const win = getWindowObj();
  const pending = win.__pendingStaffAppendOrder;
  if (!pending || !frame || !frame.contentWindow || !win.__staffOrderFrameReady) return false;
  try {
    frame.contentWindow.postMessage({ type: 'STAFF_APPEND_ORDER', order: pending }, window.location.origin);
    win.__pendingStaffAppendOrder = null;
    return true;
  } catch {
    return false;
  }
}

export function openStaffAddRoundForOrder(order?: LiveOrderRecord | null): void {
  if (!order || !order.key) return;
  const dismissFn = resolveSymbol<() => void>('dismissReviewModal');
  if (typeof dismissFn === 'function') {
    dismissFn();
  } else {
    const detail = getWindowObj().PosOrderDetail as { clear?: () => void } | undefined;
    detail?.clear?.();
  }
  getWindowObj().__pendingStaffAppendOrder = {
    key: order.key,
    orderId: order.orderId || order.key,
    displayKey: order.displayKey || order.key,
    diningOption: order.diningOption || 'takeaway',
    tableId: order.tableId || order.table_id || null,
    tableNumber: order.tableNumber || '',
    revision: Number(order.revision || 0),
    customer: order.customer || ''
  };
  switchTab('staff-order');
  flushPendingStaffAppendOrder();
}

export function notifyStaffOrderTablesChanged(): void {
  if (typeof document === 'undefined') return;
  const frame = document.getElementById('staff-order-iframe') as HTMLIFrameElement | null;
  const src = frame ? frame.getAttribute('src') || '' : '';
  if (!frame || !src || src === 'about:blank' || !frame.contentWindow) return;
  try {
    frame.contentWindow.postMessage({ type: 'STAFF_TABLES_REFRESH' }, window.location.origin);
  } catch {
    // Ignore.
  }
}

export function initStaffOrderFrame(): void {
  if (typeof document === 'undefined') return;
  const frame = document.getElementById('staff-order-iframe') as HTMLIFrameElement | null;
  if (!frame) return;
  const tenantId = getTenantIdFromUrl();
  if (!tenantId) return;

  const currentSrc = typeof frame.getAttribute === 'function' ? frame.getAttribute('src') || '' : frame.src || '';
  if (!currentSrc || currentSrc === 'about:blank') {
    getWindowObj().__staffOrderFrameReady = false;
    const wb = getWorkerBase();
    const environment = wb.includes('-staging.') ? 'staging' : wb.includes('-dev.') ? 'dev' : 'prod';
    frame.src = `staff-order.html?tenant_id=${encodeURIComponent(tenantId)}&env=${environment}&embedded=1`;
  } else {
    notifyStaffOrderTablesChanged();
    flushPendingStaffAppendOrder();
  }
}

let isFetchingOrders = false;

export async function fetchOrders(): Promise<void> {
  if (isPosAuthLocked()) return;
  if (isFetchingOrders) return;
  isFetchingOrders = true;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;

  try {
    const takeaway = getWindowObj().TakeawayPOS as { refresh?: () => unknown } | undefined;
    void takeaway?.refresh?.();
    void fetchCancellationRequests();

    const tenantId = getTenantIdFromUrl();
    if (!tenantId) return;
    const sessionVersion = getPosSessionVersion();
    const isCurrentSession = () =>
      sessionVersion === getPosSessionVersion() && tenantId === getTenantIdFromUrl() && !isPosAuthLocked();

    const headers: Record<string, string> = { 'X-Tenant-ID': tenantId };
    const currentETag = String(resolveSymbol<string>('lastOrdersETag') || '');
    if (currentETag) {
      headers['If-None-Match'] = currentETag;
    }

    const fetchOptions: RequestInit = { headers };
    if (controller) fetchOptions.signal = controller.signal;

    const apiFetch = resolveSymbol<typeof posApiFetch>('posApiFetch') || posApiFetch;
    const response = await apiFetch(`${getWorkerBase()}/api/orders?tenant_id=${tenantId}`, fetchOptions);
    if (!isCurrentSession() || response.status === 401) return;
    if (response.status === 304) {
      callSymbol('updateNewAlert');
      const autoAccept = resolveSymbol<() => Promise<unknown>>('autoAcceptPendingOrders');
      if (typeof autoAccept === 'function') void autoAccept().catch(console.error);
      return;
    }
    if (!response.ok) throw new Error(`fetch failed: ${response.status}`);

    let orders = (await response.json()) as LiveOrderRecord[];
    if (!isCurrentSession()) return;

    const etag = response.headers?.get?.('ETag');
    if (etag) writeSymbol('lastOrdersETag', etag);
    if (!Array.isArray(orders)) orders = [];

    const uniqueMap = new Map<string, LiveOrderRecord>();
    orders.forEach((o) => {
      if (o?.key) uniqueMap.set(o.key, o);
    });
    const nextOrders = Array.from(uniqueMap.values());
    writeSymbol('latestOrders', nextOrders);

    const knownOrderKeys = (resolveSymbol<Set<string>>('knownOrderKeys') || new Set<string>());
    writeSymbol('knownOrderKeys', knownOrderKeys);
    const knownOrderRounds = (resolveSymbol<Map<string, number>>('knownOrderRounds') || new Map<string, number>());
    writeSymbol('knownOrderRounds', knownOrderRounds);
    const knownOrderModified = (resolveSymbol<Set<string>>('knownOrderModified') || new Set<string>());
    writeSymbol('knownOrderModified', knownOrderModified);
    const unacknowledgedAppends = (resolveSymbol<Map<string, unknown>>('unacknowledgedAppends') || new Map<string, unknown>());
    writeSymbol('unacknowledgedAppends', unacknowledgedAppends);
    const localOverrides = (resolveSymbol<Record<string, LocalOverrideEntry>>('localOverrides') || {});
    writeSymbol('localOverrides', localOverrides);
    const snoozedNewOrderKeys = (resolveSymbol<Set<string>>('snoozedNewOrderKeys') || new Set<string>());
    writeSymbol('snoozedNewOrderKeys', snoozedNewOrderKeys);
    const isFirstLoad = Boolean(resolveSymbol<boolean>('isFirstLoad'));

    const newArrivals = nextOrders.filter((o) => o && o.key && !knownOrderKeys.has(o.key));
    newArrivals.forEach((o) => {
      if (o?.key) knownOrderKeys.add(o.key);
    });

    let hasNewlyAppendedRound = false;
    const newlyAppendedOrders: Array<{ order: LiveOrderRecord; fromRound: number; toRound: number }> = [];
    nextOrders.forEach((o) => {
      if (o?.key) {
        const currentRound = Number(o.round_count || o.roundCount) || 1;
        if (!isFirstLoad && knownOrderRounds.has(o.key)) {
          const prevRound = knownOrderRounds.get(o.key) ?? 1;
          if (currentRound > prevRound) {
            newlyAppendedOrders.push({ order: o, fromRound: prevRound + 1, toRound: currentRound });
            if (localOverrides[o.key]) delete localOverrides[o.key];
            const shouldAlertAppend = o.source !== 'staff' && !o.takeawayAddOnManaged;
            if (shouldAlertAppend) {
              hasNewlyAppendedRound = true;
              snoozedNewOrderKeys.delete(o.key);
              writeSymbol('newAlertSnoozeUntilMs', 0);
              unacknowledgedAppends.set(o.key, {
                key: o.key,
                round: currentRound,
                tableNumber: o.table_number || o.tableNumber || '',
                customer: o.customer_name || o.customer || '',
                time: Date.now()
              });
            }
          }
        }
        knownOrderRounds.set(o.key, currentRound);
      }
    });

    let hasNewlyModifiedOrder = false;
    nextOrders.forEach((o) => {
      if (o?.key) {
        const isMod = Boolean(o.is_modified || o.isModified);
        if (!isFirstLoad && isMod && !knownOrderModified.has(o.key)) {
          hasNewlyModifiedOrder = true;
          if (localOverrides[o.key]) delete localOverrides[o.key];
          snoozedNewOrderKeys.delete(o.key);
          writeSymbol('newAlertSnoozeUntilMs', 0);
        }
        if (isMod) knownOrderModified.add(o.key);
      }
    });

    if (nextOrders.some((o) => o.source === 'staff')) {
      const checkCap = resolveSymbol<() => Promise<unknown>>('checkStaffOrderingCapability');
      if (typeof checkCap === 'function') {
        await checkCap();
        if (!isCurrentSession()) return;
      }
    }
    const newStaffArrivals = newArrivals.filter((o) => o && o.source === 'staff' && o.status === 'ACCEPTED');

    const pendingNewOrders = nextOrders.filter((o) => o && o.status === 'NEW').slice().sort(sortByPickupTimeAsc);
    writeSymbol('pendingNewOrders', pendingNewOrders);

    if (
      !isFirstLoad &&
      ((newArrivals.length > 0 && pendingNewOrders.length > 0) ||
        hasNewlyAppendedRound ||
        hasNewlyModifiedOrder ||
        unacknowledgedAppends.size > 0)
    ) {
      callSymbol('startContinuousAlarm');
    }

    const printerService = resolveSymbol<{
      handleIncomingOrders?: (orders: LiveOrderRecord[]) => void;
      handleAppendedRounds?: (entries: Array<{ order: LiveOrderRecord; fromRound: number; toRound: number }>) => void;
    }>('PrinterService');
    if (printerService) {
      if (newStaffArrivals.length > 0 && typeof printerService.handleIncomingOrders === 'function') {
        printerService.handleIncomingOrders(newStaffArrivals);
      }
      if (newlyAppendedOrders.length > 0 && typeof printerService.handleAppendedRounds === 'function') {
        printerService.handleAppendedRounds(newlyAppendedOrders);
      }
    }

    writeSymbol('isFirstLoad', false);
    callSymbol('updateNewAlert');

    callSymbol('renderAll');
    const autoAccept = resolveSymbol<() => Promise<unknown>>('autoAcceptPendingOrders');
    if (typeof autoAccept === 'function') void autoAccept().catch(console.error);
  } catch (e: unknown) {
    const err = e as { name?: string; message?: string };
    if (err?.name === 'AbortError') {
      console.warn('[Orders] fetchOrders timed out after 8s, releasing mutex for next cycle.');
      return;
    }
    console.error(e);
    const liveOrdersBridge = getWindowObj().PosLiveOrders as { error?: (msg: string) => void } | undefined;
    liveOrdersBridge?.error?.(String(err?.message || e));
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    isFetchingOrders = false;
  }
}

export function renderAll(): void {
  const latestOrders = resolveSymbol<LiveOrderRecord[]>('latestOrders');
  if (!Array.isArray(latestOrders)) return;

  const localOverrides = resolveSymbol<Record<string, LocalOverrideEntry>>('localOverrides') || {};
  const now = Date.now();
  const currentOrders = latestOrders.map((o) => {
    const override = o?.key ? localOverrides[o.key] : undefined;
    if (override && now - override.time < 15000) {
      return { ...o, status: override.status };
    }
    if (override && now - override.time >= 15000 && o?.key) {
      delete localOverrides[o.key];
    }
    return o;
  });

  const leftOrders = currentOrders
    .filter(
      (o) =>
        o &&
        (o.status === 'NEW' ||
          o.status === 'ACCEPTED' ||
          o.status === 'WAITING_CUSTOMER_CHANGE' ||
          o.status === 'WAITING_CUSTOMER_REJECT')
    )
    .slice()
    .sort(sortByPickupTimeAsc);

  const rightOrders = currentOrders
    .filter((o) => o && o.status === 'DONE')
    .slice()
    .sort(sortByPickupTimeAsc);

  if (typeof document !== 'undefined') {
    const cLeft = document.getElementById('count-left');
    if (cLeft) cLeft.innerText = String(leftOrders.length);
    const cRight = document.getElementById('count-right');
    if (cRight) cRight.innerText = String(rightOrders.length);
    const mobileLeft = document.getElementById('live-mobile-count-pending');
    if (mobileLeft) mobileLeft.innerText = String(leftOrders.length);
    const mobileRight = document.getElementById('live-mobile-count-ready');
    if (mobileRight) mobileRight.innerText = String(rightOrders.length);

    const sidebarLiveBadge = document.getElementById('sidebar-live-count');
    if (sidebarLiveBadge) {
      const totalLive = leftOrders.length + rightOrders.length;
      if (totalLive > 0) {
        sidebarLiveBadge.innerText = String(totalLive);
        sidebarLiveBadge.style.display = 'inline-flex';
      } else {
        sidebarLiveBadge.style.display = 'none';
      }
    }
  }

  callSymbol('updateDiningFilterStats', leftOrders.concat(rightOrders));

  const activeTab = String(resolveSymbol<string>('activeTab') || 'live');
  if (activeTab === 'live') {
    const isPortraitFn = resolveSymbol<() => boolean>('isLiveMobilePortrait');
    const preserveMobileScroll = typeof isPortraitFn === 'function' && isPortraitFn();
    if (preserveMobileScroll) callSymbol('captureLiveScrollPositions');
    callSymbol('renderLiveOrderLists', leftOrders, rightOrders);
    if (preserveMobileScroll) callSymbol('restoreLiveScrollPositions');
  }

  getPosHistoryController()?.receiveFinishedOrders?.(currentOrders, activeTab === 'history');
  callSymbol('refreshOrderDetail', false);
}

export function copyToClipboard(text: string, msgZh: string, msgVi: string): void {
  const alertFn = resolveSymbol<(m: string) => void>('alert') || (typeof alert === 'function' ? alert : () => {});
  const lang = resolveSymbol<string>('currentLang');
  navigator.clipboard
    .writeText(text)
    .then(() => {
      alertFn(lang === 'vi' ? msgVi : msgZh);
    })
    .catch(() => {
      alertFn(text);
    });
}

export function closeModal(): void {
  if (typeof document !== 'undefined') {
    document.querySelectorAll<HTMLElement>('.modal').forEach((m) => {
      if (m.id === 'startShiftModal') return;
      if (m.id === 'storeActivationModal' && isPosAuthLocked()) return;
      if (m.dataset?.reactManagedModal === 'true') return;
      m.style.display = 'none';
    });
  }
  callSymbol('closePosMenuModals');
  const detail = getWindowObj().PosOrderDetail as { clear?: () => void } | undefined;
  detail?.clear?.();
  writeSymbol('reviewingOrder', null);
  writeSymbol('currentOrderKey', null);
  callSymbol('updateNewAlert');
}

let posToastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(message?: string, type = 'info'): void {
  if (!message || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
  let toastEl = typeof document.getElementById === 'function' ? document.getElementById('pos-global-toast') : null;
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'pos-global-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    if (toastEl.style) {
      toastEl.style.cssText =
        'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:99999;max-width:min(92vw,520px);padding:12px 18px;border-radius:10px;background:#0f172a;color:#ffffff;font-size:15px;font-weight:700;line-height:1.4;box-shadow:0 10px 25px rgba(15,23,42,0.28);pointer-events:none;transition:opacity 0.2s ease;opacity:0;text-align:center;';
    }
    if (typeof document.body.appendChild === 'function') {
      document.body.appendChild(toastEl);
    }
  }
  const text = String(message);
  toastEl.textContent = text;
  if (toastEl.style) {
    if (type === 'error' || text.startsWith('❌')) {
      toastEl.style.background = '#dc2626';
    } else if (type === 'warning' || text.startsWith('⚠️')) {
      toastEl.style.background = '#d97706';
    } else if (type === 'success' || text.startsWith('✅')) {
      toastEl.style.background = '#059669';
    } else {
      toastEl.style.background = '#0f172a';
    }
    toastEl.style.display = 'block';
    toastEl.style.opacity = '1';
  }
  if (posToastTimer) clearTimeout(posToastTimer);
  posToastTimer = setTimeout(() => {
    if (toastEl && toastEl.style) {
      toastEl.style.opacity = '0';
      setTimeout(() => {
        if (toastEl && toastEl.style && toastEl.style.opacity === '0') {
          toastEl.style.display = 'none';
        }
      }, 220);
    }
  }, 3200);
}

let coreListenersStarted = false;

export function startPosCoreListenersAndTimers(): void {
  if (coreListenersStarted) return;
  coreListenersStarted = true;

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('hashchange', () => {
      try {
        const rawHash = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
        const targetTab = VALID_POS_TABS.includes(rawHash as PosTabId) ? rawHash : 'live';
        if (targetTab !== resolveSymbol<string>('activeTab')) {
          switchTab(targetTab);
        }
      } catch {
        // Ignore.
      }
    });

    const win = getWindowObj();
    if (!win.__staffOrderMessageListenerBound) {
      win.__staffOrderMessageListenerBound = true;
      window.addEventListener('message', (event: MessageEvent) => {
        if (!event || !event.data) return;
        const data = event.data as {
          type?: string;
          tab?: string;
          roundCount?: number;
          displayKey?: string;
          orderKey?: string;
          diningOption?: string;
        };
        if (data.type === 'STAFF_IFRAME_READY') {
          win.__staffOrderFrameReady = true;
          flushPendingStaffAppendOrder();
        } else if (data.type === 'POS_AUTH_REQUIRED') {
          handlePosUnauthorizedResponse(getTenantIdFromUrl());
        } else if (data.type === 'SWITCH_POS_TAB' && data.tab) {
          switchTab(data.tab);
        } else if (data.type === 'STAFF_ORDER_SUBMITTED') {
          void fetchOrders();
          const roundCount = Number(data.roundCount || 1);
          const orderCode = resolveSymbol<{ format: (k: string) => string }>('OrderCode');
          const rawKey = data.displayKey || data.orderKey || '';
          const formattedKey = orderCode && typeof orderCode.format === 'function' ? orderCode.format(rawKey) : rawKey;
          const tFn = resolveSymbol<(k: string, p?: Record<string, string | number>) => string>('t');
          if (roundCount > 1) {
            const msg =
              (typeof tFn === 'function' && tFn('staffAddRoundSubmittedToast', { key: formattedKey, round: roundCount })) ||
              `Đã thêm lượt ${roundCount} vào đơn ${formattedKey}!`;
            showToast(msg, 'success');
          } else {
            const isTakeaway = data.diningOption === 'takeaway';
            const toastKey = isTakeaway ? 'staffTakeawayOrderSubmittedToast' : 'staffOrderSubmittedToast';
            const fallback = isTakeaway
              ? `Đơn mang đi đã gửi thành công! ${formattedKey}`
              : `Bàn đã gửi đơn thành công! ${formattedKey}`;
            const msg = (typeof tFn === 'function' && tFn(toastKey, { key: formattedKey })) || fallback;
            showToast(msg, 'success');
          }
        }
      });
    }

    window.addEventListener('resize', () => {
      if (typeof document === 'undefined') return;
      if (window.innerWidth <= 680) {
        const backdrop = document.getElementById('sidebar-backdrop');
        const sidebar = document.getElementById('app-sidebar');
        if (sidebar && !backdrop?.classList.contains('active') && sidebar.classList.contains('expanded')) {
          sidebar.classList.remove('expanded');
          updateSidebarToggleIcon(false);
        }
      } else {
        const backdrop = document.getElementById('sidebar-backdrop');
        if (backdrop) backdrop.classList.remove('active');
        try {
          const isExpanded = localStorage.getItem('pos_sidebar_expanded') === '1';
          const sidebar = document.getElementById('app-sidebar');
          if (sidebar) sidebar.classList.toggle('expanded', isExpanded);
          updateSidebarToggleIcon(isExpanded);
        } catch {
          // Ignore.
        }
      }
    });
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape' && typeof window !== 'undefined' && window.innerWidth <= 680) {
        const sidebar = document.getElementById('app-sidebar');
        if (sidebar && sidebar.classList.contains('expanded')) {
          toggleSidebar(false);
        }
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const rawStatus = resolveSymbol<string>('rawStoreStatus');
      callSymbol('renderStoreStatusUI', typeof rawStatus === 'string' ? rawStatus : undefined);
      if (isPosAuthLocked()) return;
      callSymbol('loadStoreStatus', { background: true });
    });
  }

  const setIntervalFn =
    resolveSymbol<typeof setInterval>('setInterval') || (typeof setInterval === 'function' ? setInterval : null);
  if (typeof setIntervalFn !== 'function') return;
  setIntervalFn(() => {
    if (isPosAuthLocked()) return;
    void fetchOrders();
  }, 1500);

  setIntervalFn(() => {
    const tab = resolveSymbol<string>('activeTab');
    if (tab === 'live' || tab === 'history') renderAll();
  }, 10000);

  setIntervalFn(() => {
    callSymbol('updateNewAlert');
  }, 1000);

  setIntervalFn(() => {
    if (isPosAuthLocked()) return;
    callSymbol('loadStoreStatus', { background: true });
  }, 60000);
}
