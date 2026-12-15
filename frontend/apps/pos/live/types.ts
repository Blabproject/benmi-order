import type { HistoryOrderDto } from '@shared/contracts/api';
import { printerService, type PrinterService } from '../printer';

export type LiveDiningFilter = 'all' | 'takeaway' | 'dine_in';
export type LiveMobileStation = 'pending' | 'ready';

export interface PosReturnContext {
  tab: string;
  orderKey: string | null;
  settingsSubTab: string | null;
}

export interface AlertAppendEntry {
  key: string;
  tableNumber: string;
  displayKey: string;
  isDineIn: boolean;
}

export interface ExtractedCustomization {
  label: string;
  value: string;
}

export interface BundleTextGroupItem {
  name: string;
  quantity: number;
  surcharge: number;
}

export interface BundleTextGroup {
  portionLabel: string;
  groupName: string;
  items: BundleTextGroupItem[];
}

export interface StructuredBundlePortion {
  portionIndex?: number;
  groups?: Array<{
    groupName?: string;
    group_name?: string;
    items?: Array<{
      name?: string;
      item_name?: string;
      quantity?: number | string;
      surcharge?: number | string;
      modifiers?: Array<{ name?: string; price?: number | string }>;
    }>;
  }>;
}

export interface ExtractedBundleInfo {
  isStructured: boolean;
  portions?: StructuredBundlePortion[];
  textGroups?: BundleTextGroup[];
  remainingOptionsStr?: string;
}

export interface LegacyOrderReviewData {
  raw: string;
  messageOnly: boolean;
  orderKey: string;
  items: Array<Record<string, unknown>>;
  customerChanges: string[];
  flavorData: {
    flavors: Array<{ label?: string; value: string }>;
    extraIngredients: Array<string | { label?: string; value: string }>;
  } | null;
  noteText: string;
}

export interface LiveOrderLike extends HistoryOrderDto {
  dining_option?: string;
  table_number?: string;
  updatedAt?: string | null;
  revision?: number;
  detailRevision?: number;
  takeawayAddOnManaged?: boolean;
  reason?: string;
  customizations?: Array<{
    label?: string;
    title?: string;
    group_title?: string;
    value?: string;
    name?: string;
  }>;
  [key: string]: unknown;
}

type RuntimeRecord = Record<string, unknown>;

export function getGlobalObject(): RuntimeRecord {
  return (typeof globalThis !== 'undefined' ? globalThis : {}) as RuntimeRecord;
}

export function getWindowObject(): Window & RuntimeRecord {
  const root = getGlobalObject();
  if (root.window && typeof root.window === 'object') {
    return root.window as Window & RuntimeRecord;
  }
  return (typeof window !== 'undefined' ? window : root) as Window & RuntimeRecord;
}

export function resolveSymbol<T>(name: string): T | undefined {
  const root = getGlobalObject();
  if (root[name] !== undefined) return root[name] as T;
  const win = getWindowObject();
  if (win && win[name] !== undefined) return win[name] as T;
  return undefined;
}

export function writeSymbol(name: string, value: unknown): void {
  const root = getGlobalObject();
  const win = getWindowObject();
  if (root) root[name] = value;
  if (win && win !== root) win[name] = value;
}

export function tr(key: string, params?: Record<string, string | number>): string {
  const fn = resolveSymbol<(k: string, p?: Record<string, string | number>) => string>('t');
  return typeof fn === 'function' ? fn(key, params) : key;
}

export function escapeHtmlSafe(value: unknown): string {
  const fn = resolveSymbol<(v: unknown) => string>('escapeHtml');
  if (typeof fn === 'function') return fn(value);
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getPrinter(): PrinterService | undefined {
  return resolveSymbol<PrinterService>('PrinterService') ?? printerService;
}
