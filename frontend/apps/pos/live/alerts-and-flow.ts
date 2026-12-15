import { isLiveMobilePortrait, resetLiveScrollPositions } from './mobile-view';
import { isOrderDineIn } from './order-helpers';
import { posLiveStore } from './store';
import {
  resolveSymbol,
  tr,
  writeSymbol,
  type AlertAppendEntry,
  type LiveDiningFilter,
  type LiveOrderLike,
} from './types';

export function syncDiningFilterButtons(): void {
  if (typeof document === 'undefined') return;
  const current = posLiveStore.getState().currentDiningFilter;
  for (const filter of ['all', 'takeaway', 'dine_in'] as const) {
    const button = document.getElementById(`filter-btn-${filter.replace('_', '-')}`);
    if (!button) continue;
    const selected = current === filter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

export function setDiningFilter(filter: LiveDiningFilter): void {
  const prev = posLiveStore.getState().currentDiningFilter;
  if (filter !== prev && isLiveMobilePortrait()) resetLiveScrollPositions();
  posLiveStore.setState({ currentDiningFilter: filter });
  syncDiningFilterButtons();
  const renderAllFn = resolveSymbol<() => void>('renderAll');
  renderAllFn?.();
}

export function syncLiveDiningFilter(
  allowDineIn?: boolean,
  features: string[] = posLiveStore.getState().liveDiningFeatures
): void {
  posLiveStore.setState({ liveDiningFeatures: features });
  const isDineInSupportedFn = resolveSymbol<(f: string[], allow?: boolean) => boolean>(
    'isDineInSupported'
  );
  const enabled = typeof isDineInSupportedFn === 'function' ? isDineInSupportedFn(features, allowDineIn) : Boolean(allowDineIn);
  const diningFilterBar = typeof document !== 'undefined' ? document.getElementById('dining-filter-bar') : null;
  if (diningFilterBar) diningFilterBar.hidden = !enabled;
  if (!enabled && posLiveStore.getState().currentDiningFilter !== 'all') {
    setDiningFilter('all');
  }
}

export function updateDiningFilterStats(allLiveOrders: LiveOrderLike[]): void {
  if (typeof document === 'undefined') return;
  const dineInStatEl = document.getElementById('stat-pill-dinein');
  let takeawayCount = 0;
  let dineInCount = 0;

  (allLiveOrders || []).forEach((order) => {
    if (isOrderDineIn(order)) {
      dineInCount++;
    } else {
      takeawayCount++;
    }
  });

  const totalCount = (allLiveOrders || []).length;
  const countAllEl = document.getElementById('filter-count-all');
  if (countAllEl) countAllEl.innerText = String(totalCount);

  const countTakeawayEl = document.getElementById('filter-count-takeaway');
  if (countTakeawayEl) countTakeawayEl.innerText = String(takeawayCount);

  const countDineInEl = document.getElementById('filter-count-dinein');
  if (countDineInEl) countDineInEl.innerText = String(dineInCount);

  const posSvg = resolveSymbol<{ takeaway?: string; dineIn?: string }>('POS_SVG') || {};
  const takeawayStatEl = document.getElementById('stat-pill-takeaway');
  if (takeawayStatEl) {
    takeawayStatEl.innerHTML = `${posSvg.takeaway || ''} ${tr('badgeTakeaway')} ${takeawayCount}`;
  }
  if (dineInStatEl) {
    dineInStatEl.innerHTML = `${posSvg.dineIn || ''} ${tr('badgeDineIn')} ${dineInCount}`;
  }
}

export function renderLiveOrderLists(pending: LiveOrderLike[], ready: LiveOrderLike[]): void {
  const isFirstLoad = Boolean(resolveSymbol<boolean>('isFirstLoad'));
  if (
    isFirstLoad &&
    !pending.length &&
    !ready.length &&
    typeof document !== 'undefined' &&
    document.getElementById('list-left-loading')
  ) {
    return;
  }
  const posLiveOrders = resolveSymbol<{
    render?: (p: LiveOrderLike[], r: LiveOrderLike[], f: LiveDiningFilter) => void;
  }>('PosLiveOrders');
  posLiveOrders?.render?.(pending, ready, posLiveStore.getState().currentDiningFilter);
}

export function getAlertAppendState(): { entries: AlertAppendEntry[]; snoozeKeys: string[] } {
  const pendingNewOrders = resolveSymbol<LiveOrderLike[]>('pendingNewOrders') || [];
  const newKeys = new Set(
    Array.isArray(pendingNewOrders) ? pendingNewOrders.map((o) => o?.key).filter(Boolean) : []
  );
  const entries: AlertAppendEntry[] = [];
  const entryKeys = new Set<string>();
  const snoozeKeys: string[] = [];

  const unacknowledgedAppends = resolveSymbol<
    Map<string, { tableNumber?: string; displayKey?: string }>
  >('unacknowledgedAppends');
  if (unacknowledgedAppends) {
    for (const [key, item] of unacknowledgedAppends.entries()) {
      if (!key || entryKeys.has(key)) continue;
      entryKeys.add(key);
      entries.push({
        key,
        tableNumber: item?.tableNumber || '',
        displayKey: item?.displayKey || key,
        isDineIn: true,
      });
      snoozeKeys.push(key);
    }
  }

  const takeawayPos = resolveSymbol<{
    pendingRequests?: () => Array<{
      id?: string;
      orderKey?: string;
      diningOption?: string;
      tableNumber?: string;
      displayKey?: string;
    }>;
  }>('TakeawayPOS');
  const pendingAddOns = takeawayPos?.pendingRequests?.() || [];
  for (const row of pendingAddOns) {
    if (!row?.orderKey) continue;
    if (row.id) snoozeKeys.push(`takeaway-addon:${row.id}`);
    if (newKeys.has(row.orderKey) || entryKeys.has(row.orderKey)) continue;
    entryKeys.add(row.orderKey);
    const isDineIn = row.diningOption === 'dine_in';
    entries.push({
      key: row.orderKey,
      tableNumber: isDineIn ? row.tableNumber || '' : '',
      displayKey: row.displayKey || row.orderKey,
      isDineIn,
    });
  }

  return { entries, snoozeKeys };
}

export function formatAlertAppendOrderLabel(entry: AlertAppendEntry): string {
  if (entry.tableNumber) return tr('reviewTable', { table: entry.tableNumber });
  const raw = entry.displayKey || entry.key;
  const orderCode = resolveSymbol<{ format?: (value: string) => string }>('OrderCode');
  return orderCode && typeof orderCode.format === 'function' ? orderCode.format(raw) : raw;
}

export function updateNewAlert(): void {
  const startShift =
    typeof document !== 'undefined' ? document.getElementById('startShiftModal') : null;
  const isPosAuthLockedFn = resolveSymbol<() => boolean>('isPosAuthLocked');
  const posOrderAlert = resolveSymbol<{
    hide?: () => void;
    show?: (title: string, desc: string) => void;
    showStaff?: (count: number) => void;
  }>('PosOrderAlert');
  const stopContinuousAlarmFn = resolveSymbol<() => void>('stopContinuousAlarm');
  const startContinuousAlarmFn = resolveSymbol<() => void>('startContinuousAlarm');

  if (
    (typeof isPosAuthLockedFn === 'function' && isPosAuthLockedFn()) ||
    (startShift && startShift.style && startShift.style.display === 'flex')
  ) {
    posOrderAlert?.hide?.();
    stopContinuousAlarmFn?.();
    return;
  }

  const pendingNewOrders = resolveSymbol<LiveOrderLike[]>('pendingNewOrders') || [];
  const newCount = pendingNewOrders.length;
  const { entries: appendEntries, snoozeKeys } = getAlertAppendState();
  const appendCount = appendEntries.length;
  const totalCount = newCount + appendCount;

  if (totalCount <= 0) {
    posOrderAlert?.hide?.();
    writeSymbol('newAlertSnoozeUntilMs', 0);
    writeSymbol('snoozedNewOrderKeys', new Set<string>());
    const timerId = resolveSymbol<ReturnType<typeof setTimeout> | null>('newAlertSnoozeTimerId');
    if (timerId) {
      clearTimeout(timerId);
      writeSymbol('newAlertSnoozeTimerId', null);
    }
    stopContinuousAlarmFn?.();
    return;
  }

  const snoozeUntil = resolveSymbol<number>('newAlertSnoozeUntilMs') || 0;
  const snoozedKeys = resolveSymbol<Set<string>>('snoozedNewOrderKeys') || new Set<string>();
  if (Date.now() < snoozeUntil) {
    // If a brand-new order or append arrived that wasn't in the snoozed set, wake up immediately!
    const hasBrandNew = pendingNewOrders.some((o) => o?.key && !snoozedKeys.has(o.key));
    const hasBrandNewAppend = snoozeKeys.some((k) => !snoozedKeys.has(k));
    if (!hasBrandNew && !hasBrandNewAppend) {
      posOrderAlert?.hide?.();
      stopContinuousAlarmFn?.();
      return;
    }
  }

  const activeTab = resolveSymbol<string>('activeTab');
  if (activeTab === 'staff-order') {
    posOrderAlert?.showStaff?.(totalCount);
    return;
  }

  const dineInOnly =
    appendEntries.length > 0 && appendEntries.every((entry) => Boolean(entry.tableNumber));
  let title: string;
  let description = tr('alertSub');
  if (newCount > 0 && appendCount > 0) {
    title = tr(dineInOnly ? 'alertTitleCombined' : 'alertTitleTakeawayCombined', {
      newCount,
      appendCount,
    });
  } else if (appendCount > 0) {
    title = tr(dineInOnly ? 'alertTitleAppend' : 'alertTitleTakeawayAppend', {
      count: appendCount,
    });
    const listText = appendEntries.map(formatAlertAppendOrderLabel).join(', ');
    description = dineInOnly
      ? tr('alertSubAppend', { tables: listText || '—' })
      : tr('alertSubTakeawayAppend', { orders: listText || '—' });
  } else {
    title = tr('alertTitle', { count: newCount });
  }

  posOrderAlert?.show?.(title, description);
  startContinuousAlarmFn?.();
}

export function dismissNewAlert(): void {
  const pendingNewOrders = resolveSymbol<LiveOrderLike[]>('pendingNewOrders') || [];
  writeSymbol('newAlertSnoozeUntilMs', Date.now() + 30000);
  const { snoozeKeys } = getAlertAppendState();
  writeSymbol(
    'snoozedNewOrderKeys',
    new Set([...pendingNewOrders.map((o) => o?.key).filter(Boolean), ...snoozeKeys])
  );
  resolveSymbol<Map<string, unknown>>('unacknowledgedAppends')?.clear();
  resolveSymbol<{ hide?: () => void }>('PosOrderAlert')?.hide?.();
  resolveSymbol<() => void>('stopContinuousAlarm')?.();

  const existingTimer = resolveSymbol<ReturnType<typeof setTimeout> | null>('newAlertSnoozeTimerId');
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const timerId = setTimeout(() => {
    writeSymbol('newAlertSnoozeUntilMs', 0);
    updateNewAlert();
  }, 30000);
  writeSymbol('newAlertSnoozeTimerId', timerId);
}

export function captureReturnContext(): void {
  if (posLiveStore.getState().posReturnContext) return;
  const reviewingOrder = resolveSymbol<LiveOrderLike | null>('reviewingOrder');
  const currentOpenOrderKey =
    reviewingOrder && reviewingOrder.key && reviewingOrder.status !== 'NEW'
      ? reviewingOrder.key
      : null;

  const activeTab = resolveSymbol<string>('activeTab') || 'live';
  let currentSettingsSubTab: string | null = null;
  if (activeTab === 'settings') {
    const activeCard =
      typeof document !== 'undefined' ? document.querySelector('.settings-card.active') : null;
    currentSettingsSubTab = activeCard
      ? activeCard.id
      : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('last_settings_tab')) ||
        'setting-card-status';
  }

  posLiveStore.setState({
    posReturnContext: {
      tab: activeTab,
      orderKey: currentOpenOrderKey,
      settingsSubTab: currentSettingsSubTab,
    },
  });
}

export function getRemainingNewOrderKey(currentHandledKey: string): string | null {
  const pendingNewOrders = resolveSymbol<LiveOrderLike[]>('pendingNewOrders');
  if (Array.isArray(pendingNewOrders)) {
    const nextOrder = pendingNewOrders.find(
      (o) => o && o.key && o.key !== currentHandledKey
    );
    if (nextOrder) return nextOrder.key;
  }

  const { entries: appendEntries } = getAlertAppendState();
  const nextAppend = appendEntries.find((entry) => entry.key !== currentHandledKey);
  if (nextAppend) return nextAppend.key;

  return null;
}

export function finishReviewFlow(): void {
  resolveSymbol<() => void>('closeModal')?.();
  updateNewAlert();

  const ctx = posLiveStore.getState().posReturnContext;
  if (ctx) {
    posLiveStore.setState({ posReturnContext: null });

    const activeTab = resolveSymbol<string>('activeTab');
    const switchTabFn = resolveSymbol<(tab: string) => void>('switchTab');
    if (ctx.tab && ctx.tab !== activeTab && typeof switchTabFn === 'function') {
      switchTabFn(ctx.tab);
    }

    const switchSettingTabFn = resolveSymbol<(id: string) => void>('switchSettingTab');
    if (ctx.tab === 'settings' && ctx.settingsSubTab && typeof switchSettingTabFn === 'function') {
      switchSettingTabFn(ctx.settingsSubTab);
    }

    const openReviewFn = resolveSymbol<(key: string) => void>('openReview');
    if (ctx.orderKey && typeof openReviewFn === 'function') {
      const targetKey = ctx.orderKey;
      setTimeout(() => {
        openReviewFn(targetKey);
      }, 50);
    }
  }
}

export function dismissReviewModal(): void {
  if (posLiveStore.getState().posReturnContext) {
    finishReviewFlow();
  } else {
    resolveSymbol<() => void>('closeModal')?.();
  }
}

export function reviewNextNewOrder(): void {
  captureReturnContext();
  const reviewModal =
    typeof document !== 'undefined' ? document.getElementById('reviewModal') : null;
  const isReviewOpen = Boolean(reviewModal && reviewModal.style.display === 'flex');
  const reviewingOrder = resolveSymbol<LiveOrderLike | null>('reviewingOrder');
  const currentKey = isReviewOpen && reviewingOrder ? reviewingOrder.key : null;

  const pendingNewOrders = resolveSymbol<LiveOrderLike[]>('pendingNewOrders') || [];
  let targetOrder = pendingNewOrders.find((o) => o && o.key && o.key !== currentKey);
  if (!targetOrder && pendingNewOrders.length > 0) {
    targetOrder = pendingNewOrders[0];
  }

  const openReviewFn = resolveSymbol<(key: string) => void>('openReview');
  if (targetOrder) {
    dismissNewAlert();
    openReviewFn?.(targetOrder.key);
    return;
  }

  const { entries: appendEntries } = getAlertAppendState();
  if (appendEntries.length > 0) {
    const nextAppend = appendEntries.find((entry) => entry.key !== currentKey) || appendEntries[0];
    if (nextAppend) {
      resolveSymbol<Map<string, unknown>>('unacknowledgedAppends')?.delete(nextAppend.key);
      dismissNewAlert();
      openReviewFn?.(nextAppend.key);
      return;
    }
  }

  dismissNewAlert();
}
