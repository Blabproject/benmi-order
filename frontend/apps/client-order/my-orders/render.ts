import {
  TERMINAL_STATUSES,
  action,
  badge,
  calendarIcon,
  clockIcon,
  code,
  date,
  formatOrderDate,
  heroRow,
  money,
  node,
  orderDate,
  placedIcon,
  plusIcon,
  status,
  tx,
} from './dom';
import {
  getMyOrdersWindow,
  type AddOnRequest,
  type CustomerOrder,
  type LoadDetailOptions,
  type OrderDetailResponse,
  type OrderRound,
  type OrdersTab,
} from './types';

function legacyOptions(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((value) => {
          if (typeof value === 'string') return value;
          const v = value as Record<string, string> | null;
          return [v?.group || v?.label, v?.choice || v?.value || v?.name].filter(Boolean).join(' · ');
        })
        .filter(Boolean)
        .join('\n');
    }
  } catch {
    // Keep raw string when not JSON.
  }
  return raw;
}

function renderRound(rows: HTMLElement, round: OrderRound): void {
  const view = getMyOrdersWindow().OrderDetailView;
  if (round.legacyContent) rows.append(node('p', 'my-orders-muted', round.legacyContent));
  if (view) {
    for (const line of view.lines({ schemaVersion: 1, rounds: [round] })) {
      const item = node('div', 'my-orders-round-item');
      const header = node('div', 'my-orders-row');
      header.append(node('strong', '', line.quantity + ' × ' + line.name), node('span', '', money(line.subtotal)));
      item.append(header);
      for (const option of line.options) item.append(node('p', 'my-orders-round-option', option.choice));
      if (line.note) item.append(node('p', 'my-orders-round-option', line.note));
      rows.append(item);
    }
    for (const choice of view.choices(round.groups)) {
      rows.append(node('p', 'my-orders-muted', choice.label + ' · ' + choice.value));
    }
  }
  if (round.note) rows.append(node('p', 'my-orders-muted', round.note));
}

function detailItems(detail: OrderDetailResponse): HTMLDivElement {
  const rows = node('div');
  for (const round of detail.snapshot?.rounds || []) renderRound(rows, round);
  for (const item of detail.items || []) {
    rows.append(node('p', '', item.quantity + ' × ' + item.name + ' · ' + money(item.subtotal)));
    if (item.options) {
      const options = legacyOptions(item.options);
      if (options) rows.append(node('p', 'my-orders-muted', options));
    }
    if (item.note) rows.append(node('p', 'my-orders-muted', item.note));
  }
  if (detail.legacyContent) rows.append(node('p', 'my-orders-muted', detail.legacyContent));
  return rows;
}

function addOnSection(
  title: string,
  time: Date,
  round: OrderRound,
  req?: AddOnRequest
): HTMLElement {
  const section = node('section', 'my-orders-order-section');
  const header = node('header', 'my-orders-section-heading');
  const line = node('div', 'my-orders-row');
  const titleWrap = node('div', 'my-orders-section-title');
  titleWrap.append(node('h3', '', title));
  if (req) {
    const state = req.mergedIntoOrder ? 'merged' : req.state.toLowerCase();
    const pill = node('span', 'my-orders-pill', tx('addon_' + state));
    pill.dataset.tone = { PENDING: 'waiting', ACCEPTED: 'done', DECLINED: 'declined' }[req.state];
    titleWrap.append(pill);
  }
  line.append(titleWrap, node('strong', '', money(round.total ?? req?.roundTotal)));
  header.append(line);

  if (Number.isFinite(time.valueOf())) {
    const meta = node('div', 'my-orders-section-meta');
    const timestamp = node('time', '', formatOrderDate(time));
    timestamp.dateTime = time.toISOString();
    meta.append(timestamp);
    header.append(meta);
  }
  section.append(header);
  renderRound(section, round);
  if (req?.reason) section.append(node('p', 'my-orders-addon-reason', tx('addon_reason_' + req.reason)));
  return section;
}

function orderSections(detail: OrderDetailResponse): HTMLDivElement {
  const info = detail.addOn;
  const [original, ...additions] = detail.snapshot?.rounds || [];
  const requests = info?.requests ?? (info?.request ? [info.request] : []);
  if (!info || !original || (!additions.length && !requests.length)) return detailItems(detail);

  const rounds = new Map(additions.map((round) => [round.roundNumber, round]));
  const events: Array<{ round: OrderRound; req?: AddOnRequest; time: Date }> = [];
  for (const req of requests) {
    const confirmed = req.state === 'ACCEPTED' ? rounds.get(req.roundNumber) : undefined;
    if (confirmed) rounds.delete(req.roundNumber);
    const round = confirmed || req.round;
    if (round) events.push({ round, req, time: orderDate(req.submittedAt ?? round.createdAt) });
  }
  for (const round of rounds.values()) events.push({ round, time: orderDate(round.createdAt) });
  events.sort((a, b) => (a.time.valueOf() || 0) - (b.time.valueOf() || 0));

  const groups = node('div', 'my-orders-order-sections');
  groups.append(addOnSection(tx('original_order_section'), orderDate(detail.order.createdAt), original));
  events.forEach(({ round, req, time }, index) => {
    groups.append(addOnSection(tx('addon_section', { n: index + 1 }), time, round, req));
  });
  return groups;
}

export interface TrackingCardCallbacks {
  loadDetail: (id: string, options?: LoadDetailOptions) => void;
  openCancelDialog: (detail: OrderDetailResponse) => void;
  withdrawCancellation: (orderId: string, button: HTMLButtonElement, errNode: HTMLParagraphElement) => void;
}

export function trackingCard(
  order: CustomerOrder,
  callbacks: TrackingCardCallbacks,
  detail?: OrderDetailResponse
): HTMLElement {
  const card = node('article', 'my-orders-card');
  card.dataset.orderId = order.id;
  const state = status(order);

  const hero = node('div', 'my-orders-hero');
  const main = node('div', 'my-orders-hero-main');
  const orderCode = order.diningOption !== 'delivery' ? code(order) : '';
  if (orderCode) {
    main.append(node('span', 'my-orders-hero-label', tx(order.diningOption === 'dine_in' ? 'table' : 'pickup_code')));
  }
  const head = node('div', 'my-orders-hero-head');
  if (orderCode) {
    const displayCode = order.diningOption === 'dine_in' && order.tableNumber ? `${orderCode} · ${order.tableNumber}` : orderCode;
    head.append(node('strong', 'my-orders-code', displayCode));
  } else if (TERMINAL_STATUSES.has(order.status)) {
    head.append(node('strong', 'my-orders-code', document.getElementById('store-name')?.textContent || tx('title')));
  }
  const statusHeading = node('h2', 'my-orders-state-badge', tx(state.key));
  statusHeading.dataset.tone = state.tone;
  head.append(statusHeading);
  main.append(head);

  const times = node('div', 'my-orders-hero-times');
  if (order.diningOption !== 'dine_in' && order.pickupTime) {
    times.append(
      heroRow(calendarIcon(), tx(order.diningOption === 'delivery' ? 'delivery_time' : 'pickup_time'), order.pickupTime, true)
    );
  }
  const placedText = date(order.createdAt);
  if (placedText) times.append(heroRow(placedIcon(), tx('placed'), placedText));
  hero.append(main, times);
  card.append(hero);

  if (!TERMINAL_STATUSES.has(order.status)) {
    const steps = node('ol', 'my-orders-steps');
    const ready = order.diningOption === 'takeaway' ? 'pickup_stage' : 'finish_stage';
    ['accepted', 'preparing', ready, 'completed'].forEach((key, index) => {
      const step = node('li', '', tx(key));
      step.dataset.reached = String(index <= state.stage);
      step.dataset.finished = String(index < state.stage);
      if (index === state.stage) step.setAttribute('aria-current', 'step');
      steps.append(step);
    });
    card.append(steps);

    const detailPending = (detail?.addOn?.requests || []).filter((r) => r.state === 'PENDING');
    const detailPendingTotal = Number.isFinite(detail?.addOn?.pendingTotal)
      ? Number(detail!.addOn!.pendingTotal)
      : detailPending.reduce((sum, r) => sum + (Number(r.roundTotal) || 0), 0);
    const summary = order.addOnSummary || (detailPending.length
      ? { state: 'PENDING' as const, roundTotal: detailPendingTotal, count: detailPending.length }
      : detail?.addOn?.request?.state === 'DECLINED'
        ? { state: 'DECLINED' as const, roundTotal: Number(detail.addOn.request.roundTotal) || 0 }
        : null);
    if (summary && (summary.state === 'DECLINED' || (!detail && summary.state === 'PENDING'))) {
      const statusRow = node('div', 'my-orders-addon-status-row');
      const banner = node('div', 'my-orders-addon-banner');
      banner.dataset.tone = summary.state === 'PENDING' ? 'waiting' : 'declined';
      const pendingText = Number(summary.count) > 1
        ? tx('addon_list_pending_multi', { n: summary.count, amount: money(summary.roundTotal) })
        : tx('addon_list_pending', { amount: money(summary.roundTotal) });
      banner.append(clockIcon(), node('span', '', summary.state === 'PENDING' ? pendingText : tx('addon_list_declined')));
      statusRow.append(banner);
      card.append(statusRow);
    }

    if (!detail && order.cancellationSummary) {
      const cs = order.cancellationSummary;
      const cancelRow = node('div', 'my-orders-cancel-list-row');
      const banner = node('div', 'my-orders-addon-banner');
      banner.dataset.tone = cs.status === 'DECLINED' ? 'declined' : 'waiting';
      const labelKey = cs.status === 'DECLINED'
        ? 'cancel_list_declined'
        : cs.customerWithdrew ? 'cancel_list_withdrew' : 'cancel_list_pending';
      banner.append(clockIcon(), node('span', '', tx(labelKey)));
      cancelRow.append(banner);
      card.append(cancelRow);
    }
  }

  if (detail) {
    const cancelState = detail.cancellation;
    if (cancelState && (cancelState.status === 'PENDING' || cancelState.status === 'DECLINED')) {
      const banner = node('div', 'my-orders-cancel-banner');
      banner.dataset.tone = cancelState.status === 'DECLINED'
        ? 'declined'
        : cancelState.customerWithdrew ? 'withdrew' : 'waiting';
      const headRow = node('div', 'my-orders-cancel-banner-head');
      const headKey = cancelState.status === 'DECLINED'
        ? 'cancel_declined_banner'
        : cancelState.customerWithdrew ? 'cancel_withdrew_banner' : 'cancel_pending_banner';
      headRow.append(clockIcon(), node('span', '', tx(headKey)));
      banner.append(headRow);
      if (cancelState.status === 'DECLINED' && cancelState.resolutionReason) {
        banner.append(
          node('p', 'my-orders-cancel-banner-reason', tx('cancel_declined_reason', { reason: cancelState.resolutionReason }))
        );
      }
      if (cancelState.canWithdraw) {
        const withdrawErr = node('p', 'my-orders-cancel-banner-err');
        withdrawErr.hidden = true;
        const withdrawBtn = node('button', 'my-orders-cancel-withdraw-btn', tx('cancel_withdraw_btn'));
        withdrawBtn.type = 'button';
        withdrawBtn.id = 'my-orders-cancel-withdraw';
        withdrawBtn.addEventListener('click', () => {
          callbacks.withdrawCancellation(detail.order.id, withdrawBtn, withdrawErr);
        });
        const actionsWrap = node('div', 'my-orders-cancel-banner-actions');
        actionsWrap.append(withdrawBtn);
        banner.append(actionsWrap, withdrawErr);
      }
      card.append(banner);
    }
    card.append(orderSections(detail));
    if (cancelState?.canCancel) {
      const cancelSection = node('div', 'my-orders-cancel-section');
      const cancelBtn = node('button', 'my-orders-cancel-card-action', tx('cancel_btn'));
      cancelBtn.type = 'button';
      cancelBtn.id = 'my-orders-cancel-trigger';
      cancelBtn.addEventListener('click', () => callbacks.openCancelDialog(detail));
      cancelSection.append(cancelBtn);
      card.append(cancelSection);
    }
    return card;
  }

  const meta = node('dl', 'my-orders-meta');
  const totalRow = node('div', 'my-orders-row');
  totalRow.append(node('dt', '', tx('total')), node('dd', 'my-orders-total', money(order.total)));
  meta.append(totalRow);
  card.append(meta);

  const actions = node('div', 'my-orders-actions');
  actions.append(action('details', () => callbacks.loadDetail(order.id, { fromList: true }), false));
  card.append(actions);
  return card;
}

export function summaryCard(
  order: CustomerOrder,
  tab: OrdersTab,
  callbacks: TrackingCardCallbacks & { previewReorder: (id: string) => void }
): HTMLElement {
  if (tab === 'current') return trackingCard(order, callbacks);
  const card = node('article', 'my-orders-card');
  const heading = node('div', 'my-orders-row my-orders-muted');
  heading.append(node('time', '', date(order.createdAt)), badge(order));
  const price = node('div', 'my-orders-row my-orders-title-row');
  price.append(node('strong', '', code(order) || tx('total')), node('strong', '', money(order.total)));
  card.append(heading, price);
  if (order.names?.length) {
    const summary = [...order.names, tx('order_count', { n: order.count })].join(' · ');
    card.append(node('p', 'my-orders-muted my-orders-summary', summary));
  }
  const actions = node('div', 'my-orders-actions');
  actions.append(
    action('details', () => callbacks.loadDetail(order.id, { fromList: true })),
    action('reorder', () => callbacks.previewReorder(order.id))
  );
  card.append(actions);
  return card;
}

export interface FooterCallbacks {
  clearFooter: () => void;
  beginAddOn: (detail: OrderDetailResponse) => void;
  previewReorder: (id: string) => void;
  close: () => void;
  returnToMenuTop: boolean;
}

export function renderFooter(
  footer: HTMLElement | null,
  detail: OrderDetailResponse | null,
  callbacks: FooterCallbacks
): void {
  if (!footer || !detail) {
    callbacks.clearFooter();
    return;
  }
  const order = detail.order;
  const pendingRounds = (detail.addOn?.requests || []).filter((r) => r.state === 'PENDING');
  if (!pendingRounds.length && detail.addOn?.request?.state === 'PENDING') {
    pendingRounds.push(detail.addOn.request);
  }
  if (pendingRounds.length) {
    const pendingTotal = Number.isFinite(detail.addOn?.pendingTotal)
      ? Number(detail.addOn!.pendingTotal)
      : pendingRounds.reduce((sum, r) => sum + (Number(r.roundTotal) || 0), 0);
    const split = node('div', 'my-orders-footer-split');
    const baseStat = node('div', 'my-orders-footer-stat');
    baseStat.append(node('span', '', tx('base_total')), node('strong', 'my-orders-total', money(order.total)));
    const pendingStat = node('div', 'my-orders-footer-stat');
    pendingStat.append(
      node('span', '', tx('pending_addon_amount')),
      node('strong', 'my-orders-pending-amt', '+' + money(pendingTotal))
    );
    const estimate = node('div', 'my-orders-footer-estimate');
    const estimatedTotal = (Number(order.total) || 0) + pendingTotal;
    estimate.append(
      node('span', '', tx('estimated_total')),
      node('strong', 'my-orders-estimate-total', money(estimatedTotal))
    );
    split.append(baseStat, pendingStat, estimate);
    if (detail.addOn?.canAppend) {
      const addBtn = action('addon_start', () => callbacks.beginAddOn(detail), true);
      addBtn.prepend(plusIcon());
      addBtn.classList.add('my-orders-footer-split-action');
      const wrap = node('div', 'my-orders-footer-pending-wrap');
      wrap.append(split, addBtn);
      footer.replaceChildren(wrap);
    } else {
      footer.replaceChildren(split);
    }
    footer.hidden = false;
    return;
  }

  const bar = node('div', 'my-orders-footer-bar');
  const summary = node('div', 'my-orders-footer-summary');
  summary.append(node('span', '', tx('total')), node('strong', 'my-orders-total', money(order.total)));
  const actions = node('div', 'my-orders-footer-actions');
  if (detail.addOn?.canAppend) {
    const addBtn = action('addon_start', () => callbacks.beginAddOn(detail), true);
    addBtn.prepend(plusIcon());
    actions.append(addBtn);
  } else if (TERMINAL_STATUSES.has(order.status)) {
    actions.append(action('reorder', () => callbacks.previewReorder(order.id), true));
  }
  if (callbacks.returnToMenuTop && !TERMINAL_STATUSES.has(order.status)) {
    const menuBtn = action('menu', callbacks.close, false);
    menuBtn.classList.add('my-orders-action--secondary');
    actions.append(menuBtn);
  }
  bar.append(summary);
  if (actions.childElementCount) bar.append(actions);
  footer.replaceChildren(bar);
  footer.hidden = false;
}
