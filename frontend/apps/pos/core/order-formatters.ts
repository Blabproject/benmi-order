import { callSymbol, resolveSymbol } from './runtime-helpers';
import { t as coreT } from './i18n';

export const POS_SVG: Record<string, string> = {
  takeaway: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px;"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"></path><path d="M3 6h18"></path><path d="M16 10a4 4 0 0 1-8 0"></path></svg>`,
  dineIn: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px;"><path d="M18 2v6a3 3 0 0 1-3 3 3 3 0 0 1-3-3V2"></path><path d="M15 2v10"></path><path d="M15 14v8"></path><path d="M6 2v20"></path><path d="M6 2a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3"></path></svg>`,
  clock: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px; opacity:0.65;"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`,
  receipt: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px; opacity:0.65;"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"></path><path d="M16 8h-8"></path><path d="M16 12h-8"></path><path d="M10 16h-4"></path></svg>`,
  printer: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px;"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>`,
  note: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px; opacity:0.75;"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`,
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  checkCircle: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="16 10 11 15 8 12"></polyline></svg>`,
  checkAll: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><polyline points="18 6 7 17 2 12"></polyline><path d="m22 10-7.5 7.5L13 16"></path></svg>`,
  eye: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
  inbox: `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path></svg>`,
  partyCheck: `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`,
  user: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>`,
  x: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>`,
  flame: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"></path></svg>`,
  sparkles: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"></path><path d="M5 3v4"></path><path d="M19 17v4"></path><path d="M3 5h4"></path><path d="M17 19h4"></path></svg>`,
  copy: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>`,
  fileText: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path><path d="M10 9H8"></path><path d="M16 13H8"></path><path d="M16 17H8"></path></svg>`,
  search: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg>`,
  calendar: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect><line x1="16" x2="16" y1="2" y2="6"></line><line x1="8" x2="8" y1="2" y2="6"></line><line x1="3" x2="21" y1="10" y2="10"></line></svg>`,
  folder: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"></path></svg>`,
  folderOpen: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"></path></svg>`,
  sliders: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><line x1="4" x2="20" y1="21" y2="21"></line><line x1="4" x2="20" y1="14" y2="14"></line><line x1="4" x2="20" y1="7" y2="7"></line><circle cx="8" cy="7" r="2"></circle><circle cx="16" cy="14" r="2"></circle><circle cx="12" cy="21" r="2"></circle></svg>`,
  edit: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`,
  trash: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path><line x1="10" x2="10" y1="11" y2="17"></line><line x1="14" x2="14" y1="11" y2="17"></line></svg>`,
  plus: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><line x1="12" x2="12" y1="5" y2="19"></line><line x1="5" x2="19" y1="12" y2="12"></line></svg>`,
  image: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect><circle cx="9" cy="9" r="2"></circle><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path></svg>`,
  grip: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px;"><circle cx="9" cy="5" r="1"></circle><circle cx="9" cy="12" r="1"></circle><circle cx="9" cy="19" r="1"></circle><circle cx="15" cy="5" r="1"></circle><circle cx="15" cy="12" r="1"></circle><circle cx="15" cy="19" r="1"></circle></svg>`,
  save: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>`,
  settings: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
  tag: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px;"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"></path><path d="M7 7h.01"></path></svg>`,
  bundle: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px;"><rect width="7" height="7" x="3" y="3" rx="1"></rect><rect width="7" height="7" x="14" y="3" rx="1"></rect><rect width="7" height="7" x="14" y="14" rx="1"></rect><rect width="7" height="7" x="3" y="14" rx="1"></rect></svg>`,
  modify: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px;"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"></path><path d="M16 16h5v5"></path></svg>`,
  layers: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-1px; margin-right:4px;"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.9a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>`
};

function tr(key: string, params?: Record<string, string | number>): string {
  const override = resolveSymbol<(k: string, p?: Record<string, string | number>) => string>('t');
  if (typeof override === 'function') return override(key, params);
  return coreT(key, params);
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function parsePickupTimeMs(timeStr?: string | null, createdAtMs?: number | string | null): number {
  if (!timeStr || typeof timeStr !== 'string') return Number(createdAtMs) || NaN;
  const m = timeStr.match(/(\d{4}-\d{2}-\d{2})[T\s]+(\d{1,2}):(\d{2})/);
  if (m && m[1] && m[2] && m[3]) {
    const hh = m[2].padStart(2, '0');
    const min = m[3].padStart(2, '0');
    const iso = `${m[1]}T${hh}:${min}:00`;
    const ms = new Date(iso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  const timeOnly = timeStr.match(/(\d{1,2}):(\d{2})/);
  if (timeOnly && timeOnly[1] && timeOnly[2]) {
    const base = createdAtMs ? new Date(createdAtMs) : new Date();
    const yyyy = base.getFullYear();
    const mm = String(base.getMonth() + 1).padStart(2, '0');
    const dd = String(base.getDate()).padStart(2, '0');
    const hh = String(parseInt(timeOnly[1], 10)).padStart(2, '0');
    const min = String(parseInt(timeOnly[2], 10)).padStart(2, '0');
    const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:00`;
    const ms = new Date(iso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return Number(createdAtMs) || NaN;
}

export interface OrderLike {
  key?: string;
  diningOption?: string;
  dining_option?: string;
  lastAppendedAt?: number | string;
  last_appended_at?: number | string;
  createdAt?: number | string;
  time?: string;
  content?: string;
  total?: number | string | null;
  items?: Array<{
    item_name?: string;
    name?: string;
    quantity?: number | string;
    selected_options?: unknown;
    options?: unknown;
    bundle_snapshot_json?: unknown;
    bundleSelections?: unknown;
  }>;
}

export function getOrderEffectiveDineInTimeMs(order?: OrderLike | null): number {
  if (!order) return Date.now();
  const appended = order.lastAppendedAt || order.last_appended_at;
  if (appended) {
    const ms =
      typeof appended === 'number'
        ? appended
        : new Date(String(appended).includes('Z') ? String(appended) : `${appended}Z`).getTime();
    if (!Number.isNaN(ms) && ms > 0) return ms;
  }
  if (order.createdAt && !Number.isNaN(Number(order.createdAt))) {
    return Number(order.createdAt);
  }
  if (order.time) {
    const ms = parsePickupTimeMs(order.time);
    if (!Number.isNaN(ms)) return ms;
  }
  return Date.now();
}

export function sortByPickupTimeAsc(a?: OrderLike | null, b?: OrderLike | null): number {
  const isOrderDineInFn = resolveSymbol<(o?: OrderLike | null) => boolean>('isOrderDineIn');
  const isADineIn = typeof isOrderDineInFn === 'function' ? isOrderDineInFn(a) : a?.diningOption === 'dine_in';
  const isBDineIn = typeof isOrderDineInFn === 'function' ? isOrderDineInFn(b) : b?.diningOption === 'dine_in';

  const at = isADineIn ? getOrderEffectiveDineInTimeMs(a) : parsePickupTimeMs(a?.time, a?.createdAt);
  const bt = isBDineIn ? getOrderEffectiveDineInTimeMs(b) : parsePickupTimeMs(b?.time, b?.createdAt);

  const aCreated = Number(a?.createdAt) || 0;
  const bCreated = Number(b?.createdAt) || 0;

  if (Number.isNaN(at) && Number.isNaN(bt)) return aCreated - bCreated;
  if (Number.isNaN(at)) return aCreated - bt;
  if (Number.isNaN(bt)) return at - bCreated;
  if (at === bt) return aCreated - bCreated;
  return at - bt;
}

export function formatEta(timeStr?: string | null): string {
  const target = parsePickupTimeMs(timeStr);
  if (Number.isNaN(target)) return '-';
  const diffMs = target - Date.now();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin <= 0) {
    const elapsed = Math.abs(diffMin);
    if (elapsed < 60) return tr('etaArrived', { min: elapsed });
    if (elapsed < 1440) {
      const h = Math.floor(elapsed / 60);
      const m = elapsed % 60;
      return m > 0 ? tr('etaArrivedHours', { h, m }) : tr('etaArrivedHoursOnly', { h });
    }
    if (elapsed < 10080) {
      const d = Math.floor(elapsed / 1440);
      const h = Math.floor((elapsed % 1440) / 60);
      return d < 2 && h > 0 ? tr('etaArrivedDaysHours', { d, h }) : tr('etaArrivedDays', { d });
    }
    const w = Math.floor(elapsed / 10080);
    return tr('etaArrivedWeeks', { w });
  }

  if (diffMin < 60) return tr('etaMinutes', { min: diffMin });
  if (diffMin < 1440) {
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return m > 0 ? tr('etaHours', { h, m }) : tr('etaHoursOnly', { h });
  }
  if (diffMin < 10080) {
    const d = Math.floor(diffMin / 1440);
    const h = Math.floor((diffMin % 1440) / 60);
    return d < 2 && h > 0 ? tr('etaDaysHours', { d, h }) : tr('etaDays', { d });
  }
  const w = Math.floor(diffMin / 10080);
  return tr('etaWeeks', { w });
}

export function isOrderElapsedMode(order?: OrderLike | null): boolean {
  if (!order) return false;
  const isOrderDineInFn = resolveSymbol<(o?: OrderLike | null) => boolean>('isOrderDineIn');
  return typeof isOrderDineInFn === 'function'
    ? isOrderDineInFn(order)
    : (order.diningOption || order.dining_option) === 'dine_in';
}

export function formatOrderSubmissionTime(order?: OrderLike | null): string {
  if (!order) return '-';
  let createdMs = 0;
  if (order.createdAt) {
    createdMs =
      typeof order.createdAt === 'number'
        ? order.createdAt
        : new Date(String(order.createdAt).includes('Z') ? String(order.createdAt) : `${order.createdAt}Z`).getTime();
  }
  if (!createdMs || Number.isNaN(createdMs)) {
    createdMs = parsePickupTimeMs(order.time);
  }
  if (!createdMs || Number.isNaN(createdMs)) return '-';

  const d = new Date(createdMs + 8 * 3600000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatSubmissionElapsedTime(order?: OrderLike | null): string {
  let createdMs = 0;
  if (order?.createdAt) {
    createdMs =
      typeof order.createdAt === 'number'
        ? order.createdAt
        : new Date(String(order.createdAt).includes('Z') ? String(order.createdAt) : `${order.createdAt}Z`).getTime();
  }
  if (!createdMs || Number.isNaN(createdMs)) {
    createdMs = parsePickupTimeMs(order?.time);
  }
  if (!createdMs || Number.isNaN(createdMs)) {
    return tr('dineInElapsedJustNow');
  }

  const diffMs = Date.now() - createdMs;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin <= 0) return tr('dineInElapsedJustNow');
  if (diffMin < 60) return tr('dineInElapsedMinutes', { min: diffMin });
  if (diffMin < 1440) {
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return m > 0 ? tr('dineInElapsedHours', { h, m }) : tr('dineInElapsedHoursOnly', { h });
  }
  if (diffMin < 10080) {
    const d = Math.floor(diffMin / 1440);
    const h = Math.floor((diffMin % 1440) / 60);
    return d < 2 && h > 0 ? tr('dineInElapsedDaysHours', { d, h }) : tr('dineInElapsedDays', { d });
  }
  const w = Math.floor(diffMin / 10080);
  return tr('dineInElapsedWeeks', { w });
}

export function formatDineInElapsedTime(order?: OrderLike | null): string {
  return formatSubmissionElapsedTime(order);
}

export function formatDineInTimeDisplay(order?: OrderLike | null): string {
  return formatOrderSubmissionTime(order);
}

export function shortItems(input?: string | OrderLike | null, maybeOrder?: OrderLike | null): string {
  if (!input && !maybeOrder) return '';

  const order: OrderLike | null =
    input && typeof input === 'object' ? input : maybeOrder && typeof maybeOrder === 'object' ? maybeOrder : null;
  const rawContent = typeof input === 'string' ? input : order ? String(order.content || '') : '';

  const optMap = resolveSymbol<Map<string, string>>('posOptionIdMap');
  const resolveVal = (val: unknown): string => {
    if (!val || typeof val !== 'string') return '';
    const clean = val.replace(/^[↳\-+•*]\s*/, '').trim();
    if (optMap && typeof optMap.has === 'function' && optMap.has(clean)) {
      return optMap.get(clean) || clean;
    }
    return clean;
  };

  if (order && Array.isArray(order.items) && order.items.length > 0) {
    const dishSummaries: string[] = [];
    order.items.forEach((it) => {
      const name = String(it.item_name || it.name || '')
        .replace(/\$[\d,.]+/g, '')
        .trim();
      if (!name) return;
      const qty = parseInt(String(it.quantity), 10) || 1;
      const optTexts: string[] = [];

      let opts: unknown = it.selected_options || it.options;
      if (typeof opts === 'string') {
        try {
          opts = JSON.parse(opts);
        } catch {
          // Keep as string.
        }
      }
      if (Array.isArray(opts)) {
        opts.forEach((o: unknown) => {
          const rawChoice = typeof o === 'string' ? o : (o as { choice?: string; name?: string })?.choice || (o as { name?: string })?.name || '';
          if (rawChoice) {
            const choice = resolveVal(rawChoice);
            if (choice && !optTexts.includes(choice)) optTexts.push(choice);
          }
        });
      } else if (typeof opts === 'string' && opts.trim()) {
        opts.split(/[、,\n]+/).forEach((s) => {
          const choice = resolveVal(s);
          if (choice && !optTexts.includes(choice)) optTexts.push(choice);
        });
      }

      if (it.bundle_snapshot_json || it.bundleSelections) {
        try {
          const bSnap =
            typeof it.bundle_snapshot_json === 'string'
              ? (JSON.parse(it.bundle_snapshot_json) as { portions?: Array<{ groups?: Array<{ items?: Array<{ name?: string; itemName?: string }> }> }> })
              : ((it.bundleSelections || null) as { portions?: Array<{ groups?: Array<{ items?: Array<{ name?: string; itemName?: string }> }> }> } | null);
          if (bSnap && Array.isArray(bSnap.portions)) {
            bSnap.portions.forEach((p) =>
              (p.groups || []).forEach((g) =>
                (g.items || []).forEach((bi) => {
                  const bName = resolveVal(bi.name || bi.itemName);
                  if (bName && !optTexts.includes(bName)) optTexts.push(bName);
                })
              )
            );
          }
        } catch {
          // Ignore malformed bundle snapshot.
        }
      }

      const optStr = optTexts.length > 0 ? ` (${optTexts.join('、')})` : '';
      dishSummaries.push(`${qty}份 x ${name}${optStr}`);
    });

    if (dishSummaries.length > 0) {
      return dishSummaries.join(' · ');
    }
  }

  if (!rawContent) return '';
  const lines = rawContent
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const dishes: Array<{ qty: number; name: string; options: string[] }> = [];
  let currentDish: { qty: number; name: string; options: string[] } | null = null;

  const isMetadataHeader = (line: string): boolean => {
    return (
      /^(?:訂單編號|取餐時間|點餐時間|用餐方式|桌號|聯絡電話|備註|付款方式|總金額|總計|📍|📞|👤|📝|💰|🧂|📦|----\s*|====\s*)/.test(line) ||
      /^(?:客製化設定|客製設定|口味設定)[：:]/.test(line)
    );
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || isMetadataHeader(line)) continue;

    const dishMatch = line.match(/^(\d+)\s*(?:份|x|X)\s*(?:x\s*)?(.+)$/) || line.match(/^(.+?)\s*[xX*]\s*(\d+)$/);
    const isSubOption =
      line.startsWith('↳') || line.startsWith('-') || line.startsWith('+') || line.startsWith('•') || line.startsWith('*');

    if (dishMatch && !isSubOption) {
      const qty = parseInt(dishMatch[1] || dishMatch[2] || '1', 10) || 1;
      const name = String(dishMatch[2] || dishMatch[1] || '')
        .replace(/\$[\d,.]+/g, '')
        .trim();
      currentDish = { qty, name, options: [] };
      dishes.push(currentDish);
      continue;
    }

    if (isSubOption && currentDish) {
      const optText = line.replace(/^[↳\-+•*]\s*/, '').trim();
      const portionMatch = optText.match(/^(?:第[\d一二三四五六七八九十]+份|[^:：]+)[：:]\s*(.+)$/);
      const choicesStr = (portionMatch && portionMatch[1]) ? portionMatch[1] : optText;

      const subTokens = choicesStr
        .split(/[、,，]+/)
        .map((tok) => {
          const cleanTok = tok
            .replace(/\s*\(\+?\$?\d+.*?\)/g, '')
            .replace(/\s*x\s*\d+$/g, '')
            .trim();
          return resolveVal(cleanTok);
        })
        .filter(Boolean);

      subTokens.forEach((tok) => {
        if (currentDish && !currentDish.options.includes(tok)) {
          currentDish.options.push(tok);
        }
      });
    }
  }

  if (dishes.length > 0) {
    return dishes
      .map((d) => `${d.qty}份 x ${d.name}${d.options.length > 0 ? ` (${d.options.join('、')})` : ''}`)
      .join(' · ');
  }

  const cleanLines = lines.filter((l) => !isMetadataHeader(l)).map((l) => resolveVal(l));
  return cleanLines.slice(0, 6).join(' · ');
}

export function countItemsFromContent(content?: string | null): number {
  if (!content) return 0;
  const lines = String(content)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  let total = 0;
  for (const line of lines) {
    const m = line.match(/^(\d+)\s*份\s*[xX×]\s*.+/);
    if (m && m[1]) total += parseInt(m[1], 10);
  }
  return total;
}

export function formatPickupTimeDisplay(
  timeStr?: string | null,
  fallbackCreatedAt?: number | string | null,
  orderContent?: string | null
): string {
  let clean = timeStr ? String(timeStr).replace(/\s*\([^)]*\)/g, '').trim() : '';

  if ((!clean || clean === 'Unknown' || clean === '-') && orderContent) {
    const match = String(orderContent).match(/(?:取餐時間|訂餐時間|點餐時間)[：:]\s*([^\n\r]+)/);
    if (match && match[1]) {
      clean = match[1].replace(/\s*\([^)]*\)/g, '').trim();
    }
  }

  if (!clean || clean === 'Unknown' || clean === '-') {
    if (fallbackCreatedAt) {
      const dt =
        typeof fallbackCreatedAt === 'number'
          ? fallbackCreatedAt
          : new Date(String(fallbackCreatedAt).endsWith('Z') ? String(fallbackCreatedAt) : `${fallbackCreatedAt}Z`).getTime();
      if (!Number.isNaN(dt) && dt > 0) {
        const d = new Date(dt + 8 * 3600000);
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(d.getUTCDate()).padStart(2, '0');
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const min = String(d.getUTCMinutes()).padStart(2, '0');

        const today = new Date();
        const twDate = new Date(today.getTime() + 8 * 3600000);
        const twY = twDate.getUTCFullYear();
        const twM = String(twDate.getUTCMonth() + 1).padStart(2, '0');
        const twD = String(twDate.getUTCDate()).padStart(2, '0');

        if (`${yyyy}-${mm}-${dd}` === `${twY}-${twM}-${twD}`) {
          return `${hh}:${min}`;
        }
        return `${mm}/${dd} ${hh}:${min}`;
      }
    }
    return '-';
  }

  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}:\d{2})$/);
  if (m && m[1] && m[2] && m[3] && m[4]) {
    const today = new Date();
    const twDate = new Date(today.getTime() + 8 * 3600000);
    const twY = twDate.getUTCFullYear();
    const twM = String(twDate.getUTCMonth() + 1).padStart(2, '0');
    const twD = String(twDate.getUTCDate()).padStart(2, '0');
    const datePart = `${m[1]}-${m[2]}-${m[3]}`;
    const todayPart = `${twY}-${twM}-${twD}`;

    if (datePart === todayPart) {
      return m[4];
    }
    return `${m[2]}/${m[3]} ${m[4]}`;
  }
  return clean;
}

export function formatOrderTotal(order?: OrderLike | null): string {
  if (order?.total !== undefined && order?.total !== null && !Number.isNaN(Number(order.total)) && Number(order.total) > 0) {
    return `$${Number(order.total).toLocaleString()}`;
  }
  if (order?.content) {
    const match =
      String(order.content).match(/💰\s*總金額[：:]\s*\$?(\d+)/) ||
      String(order.content).match(/Tổng\s*(?:tiền)?[：:]\s*(\d+)/i);
    if (match && match[1]) {
      return `$${Number(match[1]).toLocaleString()}`;
    }
  }
  return order?.total !== undefined && order?.total !== null && order?.total !== '' ? `$${order.total}` : '-';
}

export interface PortionCustomizationResult {
  commonChips: string[];
  portions: Array<{ label: string; chips: string[] }>;
}

export function parsePortionCustomizations(rawOpts?: unknown): PortionCustomizationResult | null {
  if (!rawOpts) return null;
  const str = String(rawOpts).trim();
  if (!/(?:第\s*[一二三四五六七八九十\d]+\s*份|Phần\s*\d+)/i.test(str)) {
    return null;
  }

  const regex = /(?:^|[、\n])\s*(第\s*[一二三四五六七八九十\d]+\s*份|Phần\s*\d+)[:：\s]?\s*/gi;
  const matches: Array<{ index: number; matchLength: number; label: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(str)) !== null) {
    if (m[1]) {
      matches.push({
        index: m.index,
        matchLength: m[0].length,
        label: m[1].replace(/\s+/g, '')
      });
    }
  }

  if (matches.length === 0) return null;

  const optMap = resolveSymbol<Map<string, string>>('posOptionIdMap');
  const resolveChip = (c: string): string => (optMap && typeof optMap.has === 'function' && optMap.has(c) ? optMap.get(c) || c : c);

  let commonChips: string[] = [];
  const firstMatch = matches[0];
  if (firstMatch && firstMatch.index > 0) {
    const preContent = str.substring(0, firstMatch.index).trim();
    if (preContent) {
      const raw = preContent
        .split(/[、,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      commonChips = [...new Set(raw.map(resolveChip))];
    }
  }

  const portions: Array<{ label: string; chips: string[] }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    if (!cur) continue;
    const contentStart = cur.index + cur.matchLength;
    const nextMatch = matches[i + 1];
    const nextIndex = nextMatch ? nextMatch.index : str.length;
    const rawContent = str.substring(contentStart, nextIndex).trim();
    const rawChips = rawContent
      .split(/[、,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const chips = [...new Set(rawChips.map(resolveChip))];
    portions.push({
      label: cur.label,
      chips
    });
  }

  return portions.length > 0 ? { commonChips, portions } : null;
}

export function isDineInSupported(
  features: unknown = resolveSymbol('currentTenantFeatures'),
  allowDineIn: unknown = resolveSymbol('allowDineIn')
): boolean {
  const feats = Array.isArray(features) ? features : [];
  const hasFeature = feats.includes('dine_in') || feats.includes('table_qr_ordering');
  return hasFeature && allowDineIn !== false;
}

export function callOrderFormatterHook(name: string, ...args: unknown[]): unknown {
  return callSymbol(name, ...args);
}
