import type { AISettings } from '../modules/ai-settings';

export interface QuickReply {
  triggers: string[];
  reply: string;
}

export type DineInTableMode = 'required' | 'none';

export function normalizeDineInTableMode(value: unknown): DineInTableMode {
  return value === 'none' ? 'none' : 'required';
}

export interface TenantContext {
  tenantId: string;
  // LINE Integration
  lineChannelToken: string;
  lineChannelSecret: string | null;
  lineRuntime?: { connectionId: string; environment: string; revision: number; botUserId: string };
  liffId: string;
  liffUrl: string;
  // AI Integration
  groqApiKey: string | null;
  groqModel: string;
  openrouterApiKey: string | null;
  openrouterModel: string;
  aiOrderRedirectEnabled: boolean;
  aiSettings?: AISettings;
  // Branding
  brandName: string;
  brandSubtitle?: string | null;
  brandColor: string;
  logoUrl?: string | null;
  storeAddress: string | null;
  googleMapsUrl?: string | null;
  announcement?: string | null;
  storeNotice?: StoreNotice | null;
  // Business Config
  operatingHours: string | null;
  deliveryPolicy: string | null;
  allowScheduledPickup?: boolean;
  allowDineIn?: boolean;
  dineInTableMode?: DineInTableMode;
  storeStatus?: 'open' | 'busy' | 'paused' | 'closed';
  rawStoreStatus?: string;
  autoOpenBeforeMinutes?: number | null;
  prepTimeMinutes?: number | null;
  paymentMethods?: string[];
  quickReplies: QuickReply[];
  defaultPassword: string;
  locale: string;
  supportedLocales?: string[];
  i18n?: Record<string, Record<string, string | Record<string, string> | undefined>>;
  // Google Sheets
  googleSheetsUrl: string | null;
  // Subscription & Packaging Features
  features: string[];
  analyticsChatDailyQuota?: number;
  analyticsChatDailyTokenLimit?: number;
  analyticsChatMonthlyTokenLimit?: number;
  analyticsChatVoiceDailyQuota?: number;
  aiAssistantWriteEnabled?: boolean;
  orderPrefix?: string | null;
  // Metadata & Marketplace Discovery
  latitude?: number | null;
  longitude?: number | null;
  cuisineType?: string | null;
  isMarketplaceVisible?: boolean;
}

/** Popup notice shown on the customer ordering page. `version` changes only when content changes. */
export interface StoreNotice {
  enabled: boolean;
  title: string;
  body: string;
  version: string;
}

export const STORE_NOTICE_TITLE_MAX = 80;
export const STORE_NOTICE_BODY_MAX = 2000;

export function parseStoreNotice(raw: unknown): StoreNotice | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    const title = typeof v.title === 'string' ? v.title : '';
    const body = typeof v.body === 'string' ? v.body : '';
    if (!title.trim() && !body.trim()) return null;
    return { enabled: v.enabled !== false, title, body, version: typeof v.version === 'string' ? v.version : '' };
  } catch {
    return null;
  }
}

export const ORDER_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateBase32Suffix(length: number = 4): string {
  let suffix = "";
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ORDER_ID_ALPHABET.length);
    suffix += ORDER_ID_ALPHABET[idx];
  }
  return suffix;
}

export function resolveTenantOrderPrefix(ctx: TenantContext | null | undefined, tenantId: string): string {
  if (ctx?.orderPrefix && ctx.orderPrefix.trim().length > 0) {
    return ctx.orderPrefix.trim().toUpperCase();
  }
  return tenantId.charAt(0).toUpperCase() || 'O';
}

export function generateStandardOrderId(diningOption: string = 'takeaway', dateObj: Date = new Date(), seqNumber?: number, prefix: string = ''): string {
  // Taiwan time UTC+8
  const nowTaiwan = new Date(dateObj.getTime() + 8 * 3600000);
  const mm = String(nowTaiwan.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(nowTaiwan.getUTCDate()).padStart(2, "0");
  const typePrefix = diningOption === 'dine_in' ? 'D' : 'T';
  const seqStr = seqNumber !== undefined ? String(seqNumber).padStart(3, "0") : generateBase32Suffix(3);
  return `${prefix}${mm}${dd}-${typePrefix}${seqStr}`;
}

export function tenantHasDineInPackage(ctx: TenantContext | null | undefined): boolean {
  if (!ctx) return false;
  if (Array.isArray(ctx.features)) {
    return ctx.features.includes('dine_in') || ctx.features.includes('table_qr_ordering');
  }
  return ctx.allowDineIn === true;
}

export function tenantHasFeature(ctx: TenantContext | null | undefined, featureKey: string): boolean {
  if (!ctx) return false;
  if (featureKey === 'dine_in') {
    if (ctx.allowDineIn === false) return false;
    if (Array.isArray(ctx.features) && (ctx.features.includes('dine_in') || ctx.features.includes('table_qr_ordering'))) return true;
    return ctx.allowDineIn === true || ctx.allowDineIn === undefined;
  }
  if (featureKey === 'table_qr_ordering') {
    return tenantHasDineInPackage(ctx);
  }
  if (!Array.isArray(ctx.features)) return false;
  return ctx.features.includes(featureKey);
}

export function getTaiwanDateStr(dateObj: Date = new Date()): string {
  const nowTaiwan = new Date(dateObj.getTime() + 8 * 3600000);
  const yyyy = nowTaiwan.getUTCFullYear();
  const mm = String(nowTaiwan.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(nowTaiwan.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseClockToHours(clock: unknown): number | null {
  if (typeof clock !== 'string') return null;
  const match = clock.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 24 || m < 0 || m > 59) return null;
  return h + m / 60;
}

export function parseOperatingHoursMap(
  operatingHours?: unknown
): Record<string | number, Array<{ start?: string; end?: string }>> {
  if (!operatingHours) return {};
  if (typeof operatingHours === 'string') {
    const trimmed = operatingHours.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const res: Record<number, Array<{ start?: string; end?: string }>> = {};
        for (let i = 0; i < 7; i++) res[i] = parsed;
        return res;
      }
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      const match = trimmed.match(/(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})/);
      if (!match) return {};
      const start = match[1].padStart(5, '0');
      const end = match[2].padStart(5, '0');
      const res: Record<number, Array<{ start?: string; end?: string }>> = {};
      for (let i = 0; i < 7; i++) res[i] = [{ start, end }];
      return res;
    }
  }
  if (typeof operatingHours === 'object') {
    return operatingHours as Record<string | number, Array<{ start?: string; end?: string }>>;
  }
  return {};
}

/**
 * Resolves the Taiwan business date (YYYY-MM-DD) for manual store closure.
 * If the store has an overnight shift carried over from yesterday (e.g. 16:00-01:15),
 * closing during the tail of that shift (or shortly after wrap-up, before today's shift starts)
 * attributes the closure to yesterday's business day so today's upcoming shift still auto-reopens.
 */
export function getStoreBusinessDateStr(dateObj: Date = new Date(), operatingHours?: unknown): string {
  const nowTaiwan = new Date(dateObj.getTime() + 8 * 3600000);
  const parsedHours = parseOperatingHoursMap(operatingHours);
  const todayDow = nowTaiwan.getUTCDay();
  const yesterdayDow = (todayDow + 6) % 7;
  const timeValue = nowTaiwan.getUTCHours() + nowTaiwan.getUTCMinutes() / 60;

  const yesterdayShifts = parsedHours[yesterdayDow] || parsedHours[String(yesterdayDow)];
  let maxOvernightEnd = 0;
  let endedAtMidnight = false;
  if (Array.isArray(yesterdayShifts)) {
    for (const shift of yesterdayShifts) {
      const startVal = parseClockToHours(shift?.start);
      const rawEndVal = parseClockToHours(shift?.end);
      if (startVal === null || rawEndVal === null) continue;
      const endVal = (shift?.end === '00:00' || shift?.end === '24:00' || rawEndVal === 0 || (startVal >= 12 && rawEndVal === 12))
        ? 24
        : rawEndVal;
      if (endVal === 24) {
        endedAtMidnight = true;
      } else if (endVal < startVal && endVal > maxOvernightEnd) {
        maxOvernightEnd = endVal;
      }
    }
  }

  if (maxOvernightEnd > 0 || endedAtMidnight) {
    const todayShifts = parsedHours[todayDow] || parsedHours[String(todayDow)];
    let todayFirstStart = 24;
    if (Array.isArray(todayShifts)) {
      for (const shift of todayShifts) {
        const startVal = parseClockToHours(shift?.start);
        if (startVal !== null && startVal < todayFirstStart) {
          todayFirstStart = startVal;
        }
      }
    }
    const overnightGraceCutoff = maxOvernightEnd > 0
      ? Math.min(Math.max(maxOvernightEnd + 4, 6), todayFirstStart)
      : Math.min(2, todayFirstStart);
    if (timeValue < overnightGraceCutoff) {
      return getTaiwanDateStr(new Date(dateObj.getTime() - 86400000));
    }
  }

  return getTaiwanDateStr(dateObj);
}

export function isStoreClosedExpired(
  closedDate: string,
  nowTime: Date = new Date(),
  operatingHours?: unknown,
  autoOpenBeforeMinutes: number = 60
): boolean {
  if (!closedDate) return true;
  const match = closedDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return true;
  const cYear = parseInt(match[1], 10);
  const cMonth = parseInt(match[2], 10);
  const cDay = parseInt(match[3], 10);

  const parsedHours = parseOperatingHoursMap(operatingHours);

  const leadMinutes = typeof autoOpenBeforeMinutes === 'number' && !isNaN(autoOpenBeforeMinutes) && autoOpenBeforeMinutes >= 0
    ? autoOpenBeforeMinutes
    : 60;

  // Search forward for the first operating day strictly after closedDate (1 to 7 days ahead)
  let foundShift: { candYear: number; candMonth: number; candDay: number; start: string } | null = null;
  for (let offset = 1; offset <= 7; offset++) {
    const candDateUtc = new Date(Date.UTC(cYear, cMonth - 1, cDay + offset));
    const dayOfWeek = candDateUtc.getUTCDay();
    const shifts = parsedHours[dayOfWeek] || parsedHours[String(dayOfWeek)];
    if (Array.isArray(shifts) && shifts.length > 0) {
      const validStarts = shifts
        .map(s => ({ start: s?.start, hours: parseClockToHours(s?.start) }))
        .filter((s): s is { start: string; hours: number } => typeof s.start === 'string' && s.hours !== null)
        .sort((a, b) => a.hours - b.hours);
      if (validStarts.length > 0) {
        foundShift = {
          candYear: candDateUtc.getUTCFullYear(),
          candMonth: candDateUtc.getUTCMonth() + 1,
          candDay: candDateUtc.getUTCDate(),
          start: validStarts[0].start
        };
        break;
      }
    }
  }

  const nowMs = nowTime.getTime();

  if (foundShift) {
    const [sH, sM] = foundShift.start.split(':').map(Number);
    const validH = isNaN(sH) ? 11 : sH;
    const validM = isNaN(sM) ? 0 : sM;
    // Taiwan is UTC+8, so UTC hour = validH - 8
    const shiftStartUtcMs = Date.UTC(foundShift.candYear, foundShift.candMonth - 1, foundShift.candDay, validH - 8, validM, 0);
    const reopenUtcMs = shiftStartUtcMs - (leadMinutes * 60 * 1000);
    return nowMs >= reopenUtcMs;
  }

  // If no configured shifts found, check default weekday (11:00) / weekend (09:00) on the day after closedDate
  const nextDayUtc = new Date(Date.UTC(cYear, cMonth - 1, cDay + 1));
  const nextDayOfWeek = nextDayUtc.getUTCDay();
  const defaultHour = (nextDayOfWeek === 0 || nextDayOfWeek === 6) ? 9 : 11;
  const defaultShiftUtcMs = Date.UTC(nextDayUtc.getUTCFullYear(), nextDayUtc.getUTCMonth(), nextDayUtc.getUTCDate(), defaultHour - 8, 0, 0);
  const defaultReopenUtcMs = defaultShiftUtcMs - (leadMinutes * 60 * 1000);

  if (nowMs >= defaultReopenUtcMs) {
    return true;
  }

  const todayTw = getTaiwanDateStr(nowTime);
  const daysDiff = (Date.UTC(parseInt(todayTw.slice(0, 4), 10), parseInt(todayTw.slice(5, 7), 10) - 1, parseInt(todayTw.slice(8, 10), 10)) -
    Date.UTC(cYear, cMonth - 1, cDay)) / 86400000;
  return daysDiff > 7;
}

export function normalizeStoreStatus(
  value: unknown,
  nowTime: Date = new Date(),
  operatingHours?: unknown,
  autoOpenBeforeMinutes: number = 60
): 'open' | 'busy' | 'paused' | 'closed' {
  if (typeof value !== 'string') return 'open';
  const trimmed = value.trim();
  if (trimmed === 'busy') return 'busy';
  if (trimmed === 'paused') return 'paused';
  if (trimmed === 'closed') return 'closed';
  if (trimmed.startsWith('closed:')) {
    const closedDate = trimmed.slice(7).trim();
    if (isStoreClosedExpired(closedDate, nowTime, operatingHours, autoOpenBeforeMinutes)) {
      return 'open';
    }
    return 'closed';
  }
  return 'open';
}
