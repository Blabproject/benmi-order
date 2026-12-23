import { createAddOnController } from './add-on';
import { accessToken, getTenantId, request } from './api';
import { createCancellationController } from './cancellation';
import {
  PLACED_DURATION_SEC,
  TERMINAL_STATUSES,
  action,
  cancellationSummaryChanged,
  checkCircleIcon,
  code,
  node,
  orderChanged,
  status,
  tx,
} from './dom';
import { renderFooter, summaryCard, trackingCard } from './render';
import { createReorderController } from './reorder';
import {
  getMyOrdersWindow,
  type CustomerOrder,
  type LoadDetailOptions,
  type OrderDetailResponse,
  type OrdersListCursor,
  type OrdersListResponse,
  type OrdersTab,
} from './types';

let initialized = false;

export function initCustomerMyOrders(): void {
  if (initialized) return;
  const w = getMyOrdersWindow();
  const dialog = document.getElementById('my-orders') as HTMLDialogElement | null;
  const headerButton = document.getElementById('my-orders-header-button') as HTMLButtonElement | null;
  if (!dialog || !headerButton || w.isStaffOrderMode) return;
  initialized = true;

  const content = document.getElementById('my-orders-content') as HTMLElement;
  const footer = document.getElementById('my-orders-footer') as HTMLElement | null;
  const back = document.getElementById('my-orders-back') as HTMLButtonElement;
  const closeButton = document.getElementById('my-orders-close') as HTMLButtonElement | null;
  const backLabel = document.getElementById('my-orders-back-label') as HTMLElement;
  const announcement = document.getElementById('my-orders-announcement') as HTMLElement;
  const headerStatus = document.getElementById('my-orders-header-status') as HTMLElement;
  const tabs = [...dialog.querySelectorAll<HTMLButtonElement>('[data-orders-tab]')];
  const badges = [
    ...document.querySelectorAll<HTMLElement>('[data-my-orders-count]'),
    document.getElementById('my-orders-current-count'),
  ].filter((el): el is HTMLElement => Boolean(el));

  let tab: OrdersTab = 'current';
  let selected: string | null = null;
  let view = 0;
  let cursor: OrdersListCursor | null = null;
  let trigger: HTMLElement | null = null;
  let activeOrder: CustomerOrder | null = null;
  let lastDetail: OrderDetailResponse | null = null;
  let navigating = false;
  let fromList = false;
  let returnToMenuTop = false;
  let placedTimer: number | null = null;
  let account: string | null = null;
  let refreshing = false;
  const detailCache = new Map<string, OrderDetailResponse>();
  const openDetails = new Set<string>();

  function clearPlacedTimer(): void {
    if (placedTimer !== null) {
      window.clearInterval(placedTimer);
      placedTimer = null;
    }
  }

  function exitPlacedMode(): void {
    clearPlacedTimer();
    delete dialog!.dataset.mode;
  }

  function syncBackControl(): void {
    const canGoBack = Boolean(selected && fromList && dialog!.dataset.mode !== 'placed');
    if (closeButton) back.hidden = !canGoBack;
    backLabel.dataset.i18n = canGoBack ? 'my_orders_back' : 'my_orders_menu';
    backLabel.textContent = tx(canGoBack ? 'back' : 'menu');
  }

  function clearFooter(): void {
    if (!footer) return;
    footer.hidden = true;
    footer.replaceChildren();
  }

  function message(label: string, button?: string, handler?: () => void): void {
    clearFooter();
    const empty = node('section', 'my-orders-card my-orders-empty');
    empty.append(node('p', '', tx(label)));
    if (handler && button) empty.append(action(button, handler));
    content.replaceChildren(empty);
  }

  function setTab(next: OrdersTab): void {
    tab = next;
    tabs.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.ordersTab === tab)));
  }

  function syncActive(data: OrdersListResponse | null): void {
    const count = data?.activeCount || 0;
    badges.forEach((badgeEl) => {
      badgeEl.hidden = !count;
      badgeEl.textContent = count ? ' ' + (badgeEl.id ? '(' + count + ')' : String(count)) : '';
    });
    activeOrder = data?.orders.find((order) => order.status === 'DONE') || data?.orders[0] || null;
    const state = activeOrder ? status(activeOrder) : null;
    headerButton!.dataset.tone = state?.tone || '';
    headerStatus.textContent = state ? tx('active_count', { n: count }) + ' · ' + tx(state.key) : '';
  }

  function close(): void {
    if (dialog!.open) dialog!.close();
  }

  const cancellation = createCancellationController({
    loadDetail: (id, options) => { void loadDetail(id, options); },
    getFromList: () => fromList,
    refresh,
    showError,
  });

  const addOn = createAddOnController({
    dialog,
    headerButton,
    close,
    open,
    openDetailImmediate: (id, detail) => {
      trigger = null;
      dialog!.showModal();
      view++;
      selected = id;
      lastDetail = detail;
      fromList = false;
      setTab(TERMINAL_STATUSES.has(detail.order.status) ? 'history' : 'current');
      renderDetail(detail);
      content.scrollTop = 0;
      ((back.hidden && closeButton) ? closeButton : back).focus();
    },
  });

  const reorder = createReorderController({
    content,
    clearFooter,
    exitPlacedMode,
    syncBackControl,
    message,
    showError,
    loadDetail: (id, options) => { void loadDetail(id, options); },
    close,
    nextView: () => ++view,
    isCurrentView: (generation) => generation === view,
    setSelected: (id) => {
      selected = id;
      lastDetail = null;
    },
    setNavigating: (value) => { navigating = value; },
    getFromList: () => fromList,
  });

  function showError(error: Error, retry: () => void): void {
    if (error.message === 'LINE_LOGIN_REQUIRED') {
      message('login', !accessToken() ? 'login_button' : 'retry', () => {
        if (accessToken()) {
          retry();
          return;
        }
        const tenant = getTenantId();
        const addOnId = addOn.getPendingEntryId();
        const cancelId = cancellation.getPendingEntryId();
        try {
          if (addOnId) sessionStorage.setItem('my_orders_addon:' + tenant, addOnId);
          else if (cancelId) sessionStorage.setItem('my_orders_cancel:' + tenant, cancelId);
          else sessionStorage.setItem('my_orders_tab:' + tenant, tab);
        } catch {
          // Ignore storage failures.
        }
        close();
        void w.triggerDesktopLineLogin?.();
      });
    } else {
      message('error', 'retry', retry);
    }
  }

  function discardStaleDetails(orders: CustomerOrder[]): void {
    for (const order of orders) {
      const cached = detailCache.get(order.id);
      if (cached && orderChanged(order, cached.order)) detailCache.delete(order.id);
    }
  }

  function renderList(data: OrdersListResponse, append: boolean): void {
    clearFooter();
    if (!append) {
      content.replaceChildren();
      content.dataset.ordersSignature = JSON.stringify(data.orders);
    }
    content.querySelector('[data-orders-tail]')?.remove();
    if (!data.orders.length && !append) {
      message(tab === 'current' ? 'empty_current' : 'empty_history', 'menu', close);
      return;
    }
    const callbacks = {
      loadDetail: (id: string, options?: LoadDetailOptions) => { void loadDetail(id, options); },
      openCancelDialog: (detail: OrderDetailResponse) => cancellation.openDialog(detail),
      withdrawCancellation: (orderId: string, button: HTMLButtonElement, errNode: HTMLParagraphElement) => {
        void cancellation.withdraw(orderId, button, errNode);
      },
      previewReorder: (id: string) => { void reorder.preview(id); },
    };
    data.orders.forEach((order) => content.append(summaryCard(order, tab, callbacks)));
    const tail = node('div', 'my-orders-refresh');
    tail.dataset.ordersTail = '1';
    if (data.nextCursor) tail.append(action('more', () => { void loadList(tab, true); }));
    else if (tab === 'current') tail.textContent = tx('auto');
    content.append(tail);
  }

  async function loadList(next: OrdersTab, append = false): Promise<void> {
    exitPlacedMode();
    clearFooter();
    const generation = ++view;
    setTab(next);
    selected = null;
    lastDetail = null;
    addOn.clearPendingEntryId();
    cancellation.reset();
    fromList = false;
    syncBackControl();
    if (!append) {
      cursor = null;
      message('loading');
      content.scrollTop = 0;
    }
    navigating = true;
    try {
      const params: Record<string, string> = {
        tab,
        ...(append && cursor ? { before: cursor.before, beforeKey: cursor.beforeKey } : {}),
      };
      const data = await request<OrdersListResponse>('', params);
      if (generation !== view) return;
      cursor = data.nextCursor;
      if (tab === 'current' && !append) {
        discardStaleDetails(data.orders);
        syncActive(data);
        if (data.orders.length === 1 && !data.nextCursor && data.orders[0]) {
          navigating = false;
          await loadDetail(data.orders[0].id, { fromList: false });
          return;
        }
      }
      renderList(data, append);
    } catch (error) {
      if (generation === view) showError(error as Error, () => { void loadList(next); });
    } finally {
      if (generation === view) navigating = false;
    }
  }

  function renderDetail(detail: OrderDetailResponse): void {
    syncBackControl();
    content.replaceChildren(
      trackingCard(
        detail.order,
        {
          loadDetail: (id, options) => { void loadDetail(id, options); },
          openCancelDialog: (d) => cancellation.openDialog(d),
          withdrawCancellation: (orderId, button, errNode) => { void cancellation.withdraw(orderId, button, errNode); },
        },
        detail
      )
    );
    if (!TERMINAL_STATUSES.has(detail.order.status)) content.append(node('p', 'my-orders-refresh', tx('auto')));
    renderFooter(footer, detail, {
      clearFooter,
      beginAddOn: (d) => addOn.beginAddOn(d),
      previewReorder: (id) => { void reorder.preview(id); },
      close,
      returnToMenuTop,
    });
    if (cancellation.consumeHighlight()) {
      const target = content.querySelector<HTMLElement>('#my-orders-cancel-trigger')
        || content.querySelector<HTMLElement>('.my-orders-cancel-banner');
      if (target) {
        target.classList.add('is-highlighted');
        try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { target.scrollIntoView(); }
        if (typeof target.focus === 'function' && target.id === 'my-orders-cancel-trigger') {
          try { target.focus({ preventScroll: true }); } catch { /* ignore */ }
        }
      }
    }
  }

  async function loadDetail(id: string, options: LoadDetailOptions = {}): Promise<void> {
    exitPlacedMode();
    clearFooter();
    const generation = ++view;
    selected = id;
    lastDetail = null;
    fromList = Boolean(options.fromList);
    if (options.highlightCancel) cancellation.setHighlight(true);
    cancellation.setPendingEntryId(options.highlightCancel ? id : null);
    syncBackControl();
    message('loading');
    content.scrollTop = 0;
    navigating = true;
    try {
      const detail = await request<OrderDetailResponse>('/detail', { id });
      if (generation !== view) return;
      cancellation.setPendingEntryId(null);
      setTab(TERMINAL_STATUSES.has(detail.order.status) ? 'history' : 'current');
      lastDetail = detail;
      renderDetail(detail);
    } catch (error) {
      if (generation === view) showError(error as Error, () => { void loadDetail(id, options); });
    } finally {
      if (generation === view) navigating = false;
    }
  }

  function closed(): void {
    exitPlacedMode();
    clearFooter();
    view++;
    selected = null;
    lastDetail = null;
    addOn.clearPendingEntryId();
    cancellation.reset();
    fromList = false;
    navigating = false;
    detailCache.clear();
    openDetails.clear();
    syncBackControl();
    content.replaceChildren();
    if (trigger?.offsetWidth) trigger.focus({ preventScroll: true });
    trigger = null;
    if (returnToMenuTop) window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    returnToMenuTop = false;
    if (/^#my-orders(?:\/|$)/.test(location.hash)) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    void refresh();
  }

  function open(
    opener: HTMLElement | null = null,
    id: string | null = null,
    next: OrdersTab = 'current',
    options: LoadDetailOptions = {}
  ): boolean {
    if (!dialog!.open) {
      if (typeof dialog!.showModal !== 'function') return false;
      trigger = opener;
      dialog!.showModal();
      ((back.hidden && closeButton) ? closeButton : back).focus();
    }
    if (id) {
      void loadDetail(id, { fromList: false, highlightCancel: Boolean(options.highlightCancel) });
    } else if (accessToken()) {
      void loadList(next);
    } else {
      setTab(next);
      const generation = view;
      message('loading');
      (w.ensureLiffReady ? w.ensureLiffReady() : Promise.resolve())
        .catch(() => {})
        .then(() => {
          if (dialog!.open && generation === view) void loadList(next);
        });
    }
    return true;
  }

  async function refresh(): Promise<void> {
    const token = accessToken();
    if (!token || token !== account) {
      if (account && account !== token && dialog!.open) close();
      account = token;
      detailCache.clear();
      openDetails.clear();
      syncActive(null);
    }
    if (!token || document.hidden || navigating || refreshing || w.__ORDER_DOMAIN_HANDOFF) return;
    refreshing = true;
    const generation = view;
    try {
      const data = await request<OrdersListResponse>('', { tab: 'current' });
      if (token !== accessToken() || generation !== view) return;
      syncActive(data);
      if (!dialog!.open || tab !== 'current' || navigating) return;
      if (selected && lastDetail) {
        const current = data.orders.find((order) => order.id === selected);
        const hasPendingDetail = Boolean(
          lastDetail.addOn?.pendingCount ||
          lastDetail.addOn?.request?.state === 'PENDING' ||
          lastDetail.addOn?.requests?.some((r) => r.state === 'PENDING') ||
          lastDetail.cancellation?.status === 'PENDING'
        );
        if (hasPendingDetail || orderChanged(current, lastDetail.order) || cancellationSummaryChanged(current, lastDetail)) {
          const detail = await request<OrderDetailResponse>('/detail', { id: selected });
          if (generation !== view) return;
          const wasTerminal = TERMINAL_STATUSES.has(lastDetail.order.status);
          if (TERMINAL_STATUSES.has(detail.order.status)) {
            setTab('history');
            fromList = true;
          }
          if (!wasTerminal || detail.order.status !== lastDetail.order.status) {
            announcement.textContent = tx(status(detail.order).key);
          }
          lastDetail = detail;
          renderDetail(detail);
        }
      } else if (!selected && tab === 'current' && !cursor && !data.nextCursor && data.orders.length === 1 && data.orders[0]) {
        await loadDetail(data.orders[0].id, { fromList: false });
      } else if (!selected && content.querySelector('[data-orders-tail]') && !cursor && !data.nextCursor) {
        const cards = content.querySelectorAll('article');
        const signature = JSON.stringify(data.orders);
        if (signature !== content.dataset.ordersSignature && !Array.from(cards).some((card) => card.contains(document.activeElement))) {
          discardStaleDetails(data.orders);
          renderList(data, false);
        }
      } else if (!selected && !cursor && data.orders.length && content.querySelector('.my-orders-empty')) {
        if (data.orders.length === 1 && !data.nextCursor && data.orders[0]) await loadDetail(data.orders[0].id, { fromList: false });
        else renderList(data, false);
      }
    } catch (error) {
      if ((error as Error).message === 'LINE_LOGIN_REQUIRED' && generation === view) {
        syncActive(null);
        if (dialog!.open) showError(error as Error, () => { void loadList(tab); });
      }
    } finally {
      refreshing = false;
    }
  }

  function setBrowserMode(enabled = true): void {
    headerButton!.hidden = !enabled || typeof dialog!.showModal !== 'function';
  }
  setBrowserMode(true);

  function showPlaced(id: string, result: { displayKey?: string | null } | null | undefined): boolean {
    if (!dialog!.open) {
      if (typeof dialog!.showModal !== 'function') return false;
      trigger = null;
      dialog!.showModal();
    }
    returnToMenuTop = true;
    exitPlacedMode();
    clearFooter();
    const generation = ++view;
    selected = id;
    lastDetail = null;
    fromList = false;
    navigating = false;
    dialog!.dataset.mode = 'placed';
    syncBackControl();
    announcement.textContent = tx('placed_title');

    let prefetched: OrderDetailResponse | null = null;
    void request<OrderDetailResponse>('/detail', { id })
      .then((detail) => {
        if (generation === view) prefetched = detail;
      })
      .catch(() => {});
    void refresh();

    const card = node('section', 'my-orders-card my-orders-placed');
    const iconWrap = node('div', 'my-orders-placed-icon');
    iconWrap.append(checkCircleIcon());
    card.append(iconWrap, node('h2', '', tx('placed_title')), node('p', 'my-orders-muted my-orders-placed-sub', tx('placed_subtitle')));

    if (result?.displayKey) {
      const codeWrap = node('div', 'my-orders-placed-code');
      codeWrap.append(node('span', 'my-orders-muted', tx('pickup_code')), node('strong', '', code({ displayKey: result.displayKey })));
      card.append(codeWrap);
    }

    const timerBox = node('div', 'my-orders-placed-timer');
    const countdown = node('p', 'my-orders-placed-countdown');
    const trackBar = node('div', 'my-orders-placed-track');
    trackBar.setAttribute('aria-hidden', 'true');
    const fill = node('div', 'my-orders-placed-fill');
    trackBar.append(fill);
    timerBox.append(countdown, trackBar);
    card.append(timerBox);

    const transitionToDetail = () => {
      if (!dialog!.open || generation !== view) return;
      exitPlacedMode();
      if (prefetched) {
        view++;
        selected = id;
        lastDetail = prefetched;
        fromList = false;
        setTab(TERMINAL_STATUSES.has(prefetched.order.status) ? 'history' : 'current');
        renderDetail(prefetched);
        content.scrollTop = 0;
        return;
      }
      void loadDetail(id, { fromList: false });
    };

    const viewNowBtn = action('placed_view_now', transitionToDetail, true);
    const backToMenuBtn = action('menu', close, false);
    backToMenuBtn.classList.add('my-orders-action--secondary');
    const actions = node('div', 'my-orders-placed-actions');
    actions.append(viewNowBtn, backToMenuBtn);
    card.append(actions);

    content.replaceChildren(card);
    content.scrollTop = 0;
    viewNowBtn.focus();

    let secondsLeft = PLACED_DURATION_SEC;
    const updateCountdown = () => {
      countdown.textContent = tx('placed_countdown', { n: secondsLeft });
      const pct = Math.max(0, Math.min(100, (secondsLeft / PLACED_DURATION_SEC) * 100));
      fill.style.width = pct + '%';
    };
    updateCountdown();

    placedTimer = window.setInterval(() => {
      if (!dialog!.open || generation !== view) {
        clearPlacedTimer();
        return;
      }
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        transitionToDetail();
        return;
      }
      updateCountdown();
    }, 1000);
    return true;
  }

  headerButton.addEventListener('click', () => open(headerButton));
  back.addEventListener('click', () => {
    if (selected && fromList && dialog.dataset.mode !== 'placed') void loadList(tab);
    else close();
  });
  closeButton?.addEventListener('click', close);
  tabs.forEach((button) => button.addEventListener('click', () => { void loadList((button.dataset.ordersTab as OrdersTab) || 'current'); }));
  dialog.addEventListener('close', closed);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('pageshow', () => { void refresh(); });
  window.setInterval(() => { if (activeOrder || dialog.open) void refresh(); }, 30000);

  w.CustomerMyOrders = {
    setBrowserMode,
    addOnActive: () => addOn.isActive(),
    addOnDirect: () => addOn.isDirect(),
    addOnPickup: () => addOn.getPickup(),
    submitAddOn: () => addOn.submitAddOn(),
    track(result) {
      const id = result?.orderId || result?.key;
      if (!id || !accessToken()) return false;
      return showPlaced(id, result);
    },
  };

  function cleanDeepLinkParams(cleanOrderId: boolean): void {
    try {
      const cleanUrl = new URL(location.href);
      if (cleanOrderId) cleanUrl.searchParams.delete('order_id');
      if (['add_on', 'cancel', 'my_orders'].includes(cleanUrl.searchParams.get('mode') || '')) {
        cleanUrl.searchParams.delete('mode');
      }
      history.replaceState(history.state, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch {
      // Ignore history failures.
    }
  }

  function bootDeepLinks(): void {
    const urlParams = typeof w.getClientUrlParams === 'function'
      ? w.getClientUrlParams()
      : new URLSearchParams(location.search);
    const deepLink = location.hash.match(/^#my-orders(?:\/([a-zA-Z0-9_-]{1,160}))?$/);
    const paramOrderId = (urlParams.get('order_id') || '').trim();
    const rawMode = (urlParams.get('mode') || '').trim();
    const addOnEntryId = rawMode === 'add_on' && /^[a-zA-Z0-9_-]{1,160}$/.test(paramOrderId) ? paramOrderId : null;
    const cancelEntryId = rawMode === 'cancel' && /^[a-zA-Z0-9_-]{1,160}$/.test(paramOrderId) ? paramOrderId : null;
    const openMyOrdersFromLink = rawMode === 'my_orders';
    const isDirectOrdersEntry = Boolean(cancelEntryId || openMyOrdersFromLink);

    // Open My Orders immediately in a clean loading state for cancel/my_orders deep links
    // so customers do not see the menu page flash while LIFF initializes.
    let preOpenedDirect = false;
    if (isDirectOrdersEntry && !dialog!.open && !addOn.isActive() && typeof dialog!.showModal === 'function') {
      setTab('current');
      dialog!.showModal();
      syncBackControl();
      message('loading');
      preOpenedDirect = true;
    }

    // Only add_on mode needs the menu catalog before entering; cancel/my_orders only need LIFF auth.
    const readinessPromises: Promise<unknown>[] = [
      w.ensureLiffReady ? w.ensureLiffReady() : Promise.resolve(),
    ];
    if (!isDirectOrdersEntry) {
      readinessPromises.push(w.menuPromise || Promise.resolve());
    }

    Promise.allSettled(readinessPromises).then(async () => {
      await Promise.resolve();
      if (w.__ORDER_DOMAIN_HANDOFF) return;
      if (addOnEntryId || cancelEntryId || openMyOrdersFromLink) {
        cleanDeepLinkParams(Boolean(addOnEntryId || cancelEntryId));
      }
      const token = accessToken();
      const tenant = getTenantId();
      let savedTab: string | null = null;
      let savedAddOnId: string | null = null;
      let savedCancelId: string | null = null;
      if (token) {
        const tabKey = 'my_orders_tab:' + tenant;
        const addOnKey = 'my_orders_addon:' + tenant;
        const cancelKey = 'my_orders_cancel:' + tenant;
        try {
          savedTab = sessionStorage.getItem(tabKey);
          sessionStorage.removeItem(tabKey);
          savedAddOnId = sessionStorage.getItem(addOnKey);
          sessionStorage.removeItem(addOnKey);
          savedCancelId = sessionStorage.getItem(cancelKey);
          sessionStorage.removeItem(cancelKey);
        } catch {
          // Ignore storage failures.
        }
      }
      const targetAddOnId = addOnEntryId || savedAddOnId;
      const targetCancelId = cancelEntryId || savedCancelId;
      if ((preOpenedDirect ? dialog!.open : !dialog!.open) && !addOn.isActive()) {
        if (targetAddOnId) await addOn.enterFromDeepLink(targetAddOnId);
        else if (targetCancelId) {
          if (!token) cancellation.setPendingEntryId(targetCancelId);
          open(null, token ? targetCancelId : null, 'current', { highlightCancel: Boolean(token) });
        } else if (openMyOrdersFromLink) open(headerButton, null, 'current');
        else if (deepLink) open(null, token ? (deepLink[1] || null) : null);
        else if (savedTab === 'current' || savedTab === 'history') open(headerButton, null, savedTab);
      }
      void refresh();
    });
  }

  // ES modules may execute after DOMContentLoaded has already fired.
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bootDeepLinks, { once: true });
  } else {
    bootDeepLinks();
  }
}
