import {
  getMyOrdersWindow,
  type CustomerOrder,
  type OrderDetailResponse,
  type StatusInfo,
} from './types';

export const TERMINAL_STATUSES = new Set(['PICKED_UP', 'PAID', 'REJECTED', 'EXPIRED', 'FORCE_REJECT']);
export const PLACED_DURATION_SEC = 5;

export function tx(key: string, variables?: Record<string, unknown>): string {
  const w = getMyOrdersWindow();
  return typeof w.ct === 'function' ? w.ct('my_orders_' + key, variables) : key;
}

interface SvgSpec {
  tag?: string;
  [attr: string]: string | number | undefined;
}

function svgIcon(size: number, paths: SvgSpec[], strokeWidth = 2): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const spec of paths) {
    const shape = document.createElementNS(ns, spec.tag || 'path');
    for (const [attr, val] of Object.entries(spec)) {
      if (attr !== 'tag' && val !== undefined) shape.setAttribute(attr, String(val));
    }
    svg.append(shape);
  }
  return svg;
}

export const checkCircleIcon = () => svgIcon(30, [{ tag: 'polyline', points: '20 6 9 17 4 12' }], 2.5);
export const clockIcon = () =>
  svgIcon(16, [{ tag: 'circle', cx: 12, cy: 12, r: 10 }, { tag: 'polyline', points: '12 6 12 12 16 14' }]);
export const calendarIcon = () =>
  svgIcon(14, [
    { tag: 'rect', x: 3, y: 4, width: 18, height: 18, rx: 2, ry: 2 },
    { tag: 'line', x1: 16, y1: 2, x2: 16, y2: 6 },
    { tag: 'line', x1: 8, y1: 2, x2: 8, y2: 6 },
    { tag: 'line', x1: 3, y1: 10, x2: 21, y2: 10 },
  ]);
export const placedIcon = () =>
  svgIcon(14, [
    { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' },
    { tag: 'polyline', points: '14 2 14 8 20 8' },
    { tag: 'line', x1: 16, y1: 13, x2: 8, y2: 13 },
    { tag: 'line', x1: 16, y1: 17, x2: 8, y2: 17 },
  ]);
export const plusIcon = () => svgIcon(18, [{ d: 'M12 5v14' }, { d: 'M5 12h14' }], 2.4);

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  value?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (value !== undefined) el.textContent = value;
  return el;
}

export function action(label: string, handler: () => void, primary = false): HTMLButtonElement {
  const button = node('button', 'my-orders-action' + (primary ? ' my-orders-action--primary' : ''), tx(label));
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

export function status(order: CustomerOrder): StatusInfo {
  switch (order.status) {
    case 'NEW': return { key: 'pending', hint: 'pending_hint', tone: 'waiting', stage: -1 };
    case 'ACCEPTED': return { key: 'preparing', hint: 'preparing_hint', tone: 'preparing', stage: 1 };
    case 'WAITING_CUSTOMER_CHANGE': return { key: 'change', hint: 'check_line', tone: 'waiting', stage: -1 };
    case 'WAITING_CUSTOMER_REJECT': return { key: 'reject', hint: 'check_line', tone: 'waiting', stage: -1 };
    case 'DONE':
      return {
        key: 'ready',
        hint: order.diningOption === 'delivery'
          ? 'ready_delivery_hint'
          : order.diningOption === 'dine_in' ? 'ready_dinein_hint' : 'ready_hint',
        tone: 'ready',
        stage: 2,
      };
    case 'PICKED_UP':
    case 'PAID':
      return { key: 'completed', tone: 'done', stage: 3 };
    default:
      return { key: 'canceled', tone: 'canceled', stage: -1 };
  }
}

export const money = (value: number | string | null | undefined): string =>
  'NT$' + new Intl.NumberFormat(document.documentElement.lang).format(Number(value) || 0);

export const code = (order: Pick<CustomerOrder, 'displayKey'>): string => {
  if (!order.displayKey) return '';
  const w = getMyOrdersWindow();
  return w.OrderCode ? w.OrderCode.format(order.displayKey) : order.displayKey;
};

export function orderDate(raw: string | number | null | undefined): Date {
  if (typeof raw === 'number') return new Date(raw);
  const utc = raw?.replace(' ', 'T') || '';
  return new Date(/Z$|[+-]\d\d:\d\d$/.test(utc) ? utc : utc + 'Z');
}

export function formatOrderDate(value: Date): string {
  return new Intl.DateTimeFormat(document.documentElement.lang, {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(value);
}

export function date(raw: string | number | null | undefined): string {
  const value = orderDate(raw);
  return Number.isFinite(value.valueOf()) ? formatOrderDate(value) : '';
}

export function badge(order: CustomerOrder): HTMLSpanElement {
  const state = status(order);
  const pill = node('span', 'my-orders-pill', tx(state.key));
  pill.dataset.tone = state.tone;
  return pill;
}

export function heroRow(icon: SVGSVGElement, label: string, value: string, bold = false): HTMLDivElement {
  const row = node('div', 'my-orders-hero-time');
  row.append(icon, node('span', '', label + '：'));
  row.append(bold ? node('strong', '', value) : node('span', '', value));
  return row;
}

export function orderChanged(current: CustomerOrder | undefined, previous: CustomerOrder): boolean {
  return (
    !current ||
    current.status !== previous.status ||
    Number(current.total) !== Number(previous.total) ||
    current.revision !== previous.revision
  );
}

export function cancellationSummaryChanged(
  current: CustomerOrder | undefined,
  detail: OrderDetailResponse | null
): boolean {
  const cs = current?.cancellationSummary;
  const dc = detail?.cancellation;
  const csStatus = cs?.status || 'NONE';
  const dcStatus = dc?.status === 'PENDING' || dc?.status === 'DECLINED' ? dc.status : 'NONE';
  if (csStatus !== dcStatus) return true;
  if (csStatus === 'PENDING' && Boolean(cs?.customerWithdrew) !== Boolean(dc?.customerWithdrew)) return true;
  return false;
}
