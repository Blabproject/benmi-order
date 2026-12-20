import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { DetailRound, HistoryOrderDto } from '@shared/contracts/api';
import { printerService, type PrinterService, type PrinterSettings, type PrinterStationKey } from '../printer';
import type { AddOnRequest, DeclineReason, TakeawayReviewData } from '../TakeawayAddOnPrintHeader';

export interface TakeawayAddOnRow extends AddOnRequest {
  orderKey: string;
  orderId: string;
  displayKey?: string;
  customer?: string;
  pickupTime?: string;
  tableNumber?: string | null;
  revision: number;
}

interface TakeawayHostWindow extends Window {
  WORKER_BASE?: string;
  lastOrdersETag?: string;
  PrinterService?: PrinterService;
  OrderDetailView?: {
    text: (snapshot: unknown) => string;
    notes: (snapshot: unknown) => string;
  };
  getTenantIdFromUrl?: () => string;
  t?: (key: string, params?: Record<string, string | number>) => string;
  showToast?: (message: string, kind?: string) => void;
  fetchOrders?: () => Promise<unknown>;
  renderAll?: () => void;
  updateNewAlert?: () => void;
}

export interface TakeawayStoreState {
  requests: Map<string, TakeawayAddOnRow>;
  pairDialogOpen: boolean;
  pairDialogError: string;
  pairSubmitting: boolean;
  confirmDialogOpen: boolean;
}

export interface TakeawayPosApi {
  refresh: () => Promise<void>;
  reviewData: (order: HistoryOrderDto) => TakeawayReviewData;
  decide: (row: TakeawayAddOnRow | AddOnRequest, state: 'ACCEPTED' | 'DECLINED', reason?: DeclineReason) => Promise<void>;
  decideAll: (order: HistoryOrderDto, rows: Array<TakeawayAddOnRow | AddOnRequest>) => Promise<void>;
  print: (row: TakeawayAddOnRow | AddOnRequest, reprint?: boolean) => Promise<void>;
  pending: (orderKey: string) => TakeawayAddOnRow | undefined;
  pendingRequests: () => TakeawayAddOnRow[];
  token: () => string | null;
  requiresPairing: () => boolean;
  tryPair: () => void;
  confirmReprint: () => Promise<boolean>;
}

function getHost(): TakeawayHostWindow {
  return window as unknown as TakeawayHostWindow;
}

function tr(key: string, params?: Record<string, string | number>): string {
  const fn = getHost().t;
  return typeof fn === 'function' ? fn(key, params) : key;
}

export function takeawayMessage(key: string, params?: Record<string, string | number>): string {
  return tr(`takeawayAddOn${key}`, params);
}

function getTenantId(): string {
  const fn = getHost().getTenantIdFromUrl;
  if (typeof fn === 'function') return fn() || '';
  const params = new URLSearchParams(window.location.search);
  return params.get('tenant') || params.get('tenant_id') || '';
}

function getWorkerBase(): string {
  return getHost().WORKER_BASE || '';
}

function getPrinter(): PrinterService {
  return getHost().PrinterService || printerService;
}

export function createPosTakeawayStore() {
  return createStore<TakeawayStoreState>(() => ({
    requests: new Map(),
    pairDialogOpen: false,
    pairDialogError: '',
    pairSubmitting: false,
    confirmDialogOpen: false,
  }));
}

export const posTakeawayStore = createPosTakeawayStore();

export function usePosTakeawayStore<T>(selector: (state: TakeawayStoreState) => T): T {
  return useStore(posTakeawayStore, selector);
}

const pairingEnabled = false;
let activeRefresh: Promise<void> | null = null;
let queuedRefresh = false;
const printing = new Set<string>();
const attemptedAutoAcceptIds = new Set<string>();
let currentSignature = '';
let currentTenant: string | undefined;
let confirmResolver: ((confirmed: boolean) => void) | null = null;
let lifecycleInitialized = false;

// The tab bootstrap can replace the hash before DOMContentLoaded.
const pairingFragment =
  typeof window !== 'undefined' && window.location.hash?.startsWith('#takeaway-pair=')
    ? window.location.hash
    : '';

function tokenKey(): string {
  return `pos_takeaway_device:${getTenantId()}`;
}

export function token(): string | null {
  if (!pairingEnabled) return null;
  try {
    return localStorage.getItem(tokenKey());
  } catch {
    return null;
  }
}

export function requiresPairing(): boolean {
  return pairingEnabled && !token();
}

function active(): boolean {
  if (pairingEnabled) return Boolean(token());
  return true;
}

async function call<T = Record<string, unknown>>(
  path: string,
  method = 'GET',
  body?: Record<string, unknown>
): Promise<T> {
  const tenant = getTenantId();
  const credential = token();
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(10000)
      : undefined;

  const response = await fetch(
    `${getWorkerBase()}${path}?tenant_id=${encodeURIComponent(tenant)}`,
    {
      method,
      cache: 'no-store',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(credential ? { 'X-Takeaway-Device': credential } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    }
  );
  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (tenant !== getTenantId()) throw new Error('TENANT_CHANGED');
  if (!response.ok) {
    if (response.status === 401 && credential && token() === credential) {
      localStorage.removeItem(tokenKey());
    }
    throw new Error(String(result.code || 'TAKEAWAY_UNAVAILABLE'));
  }
  return result as T;
}

export function pending(orderKey: string): TakeawayAddOnRow | undefined {
  return [...posTakeawayStore.getState().requests.values()].find(
    (row) => row.orderKey === orderKey && row.state === 'PENDING'
  );
}

export function pendingRequests(): TakeawayAddOnRow[] {
  return [...posTakeawayStore.getState().requests.values()].filter(
    (row) => row.state === 'PENDING'
  );
}

function notify(key: string): void {
  getHost().showToast?.(takeawayMessage(key), 'warning');
}

function refreshOrders(): void {
  getHost().lastOrdersETag = '';
  const fetchOrdersFn = getHost().fetchOrders;
  if (typeof fetchOrdersFn === 'function') {
    void fetchOrdersFn().catch(console.error);
  }
}

export async function pair(
  value: string,
  { silentError = false }: { silentError?: boolean } = {}
): Promise<boolean> {
  const pairing = /^(?:[^\s]*#)?(?:takeaway-pair=)?([a-f0-9]{64})$/.exec(value);
  if (!pairing) {
    if (!silentError) notify('PairFailed');
    return false;
  }
  try {
    const result = await call<{ token: string }>('/api/pos/takeaway-pair', 'POST', {
      token: pairing[1],
    });
    localStorage.setItem(tokenKey(), result.token);
    getHost().showToast?.(takeawayMessage('Paired'), 'success');
    await refresh();
    refreshOrders();
    return true;
  } catch {
    if (!silentError) notify('PairFailed');
    return false;
  }
}

export function tryPair(): void {
  const dialog = document.getElementById('takeaway-pair-dialog') as HTMLDialogElement | null;
  if (!dialog || typeof dialog.showModal !== 'function') {
    const entered = window.prompt(takeawayMessage('PairPrompt'));
    if (entered) void pair(entered.trim());
    return;
  }
  posTakeawayStore.setState({
    pairDialogOpen: true,
    pairDialogError: '',
    pairSubmitting: false,
  });
}

export function closePairDialog(): void {
  posTakeawayStore.setState({
    pairDialogOpen: false,
    pairDialogError: '',
    pairSubmitting: false,
  });
}

export async function submitPairDialog(rawValue: string): Promise<boolean> {
  const raw = rawValue.trim();
  if (!raw) {
    posTakeawayStore.setState({ pairDialogError: takeawayMessage('PairFailed') });
    return false;
  }
  posTakeawayStore.setState({ pairSubmitting: true, pairDialogError: '' });
  const ok = await pair(raw, { silentError: true });
  if (ok) {
    posTakeawayStore.setState({ pairSubmitting: false, pairDialogOpen: false, pairDialogError: '' });
    return true;
  }
  posTakeawayStore.setState({
    pairSubmitting: false,
    pairDialogError: takeawayMessage('PairFailed'),
  });
  return false;
}

export function confirmReprint(): Promise<boolean> {
  const dialog = document.getElementById('takeaway-confirm-dialog') as HTMLDialogElement | null;
  if (!dialog || typeof dialog.showModal !== 'function') {
    return Promise.resolve(window.confirm(takeawayMessage('ReprintConfirm')));
  }
  if (confirmResolver) {
    confirmResolver(false);
    confirmResolver = null;
  }
  return new Promise<boolean>((resolve) => {
    confirmResolver = resolve;
    posTakeawayStore.setState({ confirmDialogOpen: true });
  });
}

export function resolveConfirmDialog(confirmed: boolean): void {
  posTakeawayStore.setState({ confirmDialogOpen: false });
  const resolve = confirmResolver;
  confirmResolver = null;
  if (resolve) resolve(confirmed);
}

export async function decide(
  row: TakeawayAddOnRow | AddOnRequest,
  state: 'ACCEPTED' | 'DECLINED',
  reason?: DeclineReason
): Promise<void> {
  try {
    await call(
      `/api/pos/orders/${encodeURIComponent(String(row.orderId || ''))}/add-ons/${encodeURIComponent(row.id)}`,
      'PATCH',
      {
        expectedRevision: row.revision,
        state,
        ...(reason ? { reason } : {}),
      }
    );
    await refresh();
    refreshOrders();
  } catch (error) {
    const msg = (error as Error)?.message || '';
    const optionError = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_|ITEM_)/.test(msg);
    notify(optionError ? 'Unavailable' : msg === 'ACCEPT_ORDER_FIRST' ? 'AcceptBaseFirst' : 'Refresh');
    await refresh();
    refreshOrders();
  }
}

export async function decideAll(
  order: HistoryOrderDto,
  rows: Array<TakeawayAddOnRow | AddOnRequest>
): Promise<void> {
  const orderId = (order as { orderId?: string })?.orderId || rows?.[0]?.orderId;
  const expectedRevision = rows?.[0]?.revision ?? (order as { revision?: number })?.revision;
  if (!orderId || !Number.isInteger(expectedRevision)) return;
  try {
    await call(`/api/pos/orders/${encodeURIComponent(orderId)}/add-ons/accept-all`, 'POST', {
      expectedRevision,
    });
    await refresh();
    refreshOrders();
  } catch (error) {
    const msg = (error as Error)?.message || '';
    const optionError = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_|ITEM_)/.test(msg);
    notify(optionError ? 'Unavailable' : msg === 'ACCEPT_ORDER_FIRST' ? 'AcceptBaseFirst' : 'Refresh');
    await refresh();
    refreshOrders();
  }
}

function getConfiguredPrintStations(): {
  printer: PrinterService;
  settings: PrinterSettings;
  stations: PrinterStationKey[];
} | null {
  const printer = getPrinter();
  const settings = printer?.getSettings();
  if (!printer || !settings) return null;
  const stations = (['cashier', 'kitchen'] as PrinterStationKey[]).filter((station) =>
    printer.isStationConfigured(station, settings[station])
  );
  return stations.length ? { printer, settings, stations } : null;
}

function canActOnAddOn(row: TakeawayAddOnRow): boolean {
  return row.orderStatus === 'ACCEPTED' || (row.orderStatus === 'DONE' && row.diningOption === 'dine_in');
}

function canAutoAcceptAddOns(
  printerConfig: ReturnType<typeof getConfiguredPrintStations>
): boolean {
  if (!printerConfig) return false;
  const { printer, settings } = printerConfig;
  if (typeof printer.canAutoAcceptOrders === 'function') {
    return printer.canAutoAcceptOrders();
  }
  return Boolean(settings.autoPrintNewOrders && settings.autoAcceptNewOrders);
}

function isPrintOutcomeSent(result: unknown): boolean {
  const outcomes = Array.isArray(result) ? result : [result];
  return (
    outcomes.length > 0 &&
    outcomes.every(
      (outcome) =>
        outcome &&
        typeof outcome === 'object' &&
        !(outcome as { simulated?: boolean }).simulated &&
        (outcome as { success?: boolean }).success !== false
    )
  );
}

async function autoAcceptAddOn(row: TakeawayAddOnRow): Promise<boolean> {
  try {
    await call(
      `/api/pos/orders/${encodeURIComponent(String(row.orderId || ''))}/add-ons/${encodeURIComponent(row.id)}`,
      'PATCH',
      {
        expectedRevision: row.revision,
        state: 'ACCEPTED',
      }
    );
    return true;
  } catch (error) {
    console.warn('[TakeawayAddOn] Auto-accept skipped:', {
      id: row.id,
      orderId: row.orderId,
      code: (error as Error)?.message || String(error),
    });
    return false;
  }
}

export async function printAddOn(
  rawRow: TakeawayAddOnRow | AddOnRequest,
  reprint = false
): Promise<void> {
  const row = rawRow as TakeawayAddOnRow;
  if (printing.has(row.id)) return;
  const printerConfig = getConfiguredPrintStations();
  if (!printerConfig) {
    notify('PrinterRequired');
    return;
  }
  const { printer, settings, stations } = printerConfig;
  printing.add(row.id);
  const path = `/api/pos/takeaway-add-ons/${encodeURIComponent(row.id)}/print`;
  let claim: string | undefined;
  try {
    const claimed = await call<{ claim?: string }>(path, 'POST', {
      action: reprint ? 'reprint' : 'claim',
    });
    claim = claimed.claim;
    const detailSnapshot = {
      schemaVersion: 1,
      rounds: [row.round as DetailRound],
      total: row.roundTotal,
    };
    const detailView = getHost().OrderDetailView;
    const ticket = {
      key: row.orderKey,
      displayKey: row.displayKey,
      customer: row.customer,
      time: row.pickupTime,
      diningOption: row.diningOption || 'takeaway',
      tableNumber: row.tableNumber || undefined,
      total: row.roundTotal,
      detailSnapshot: detailSnapshot as unknown as import('../printer').PrinterOrderSnapshot,
      content: detailView ? detailView.text(detailSnapshot) : '',
      note: detailView ? detailView.notes(detailSnapshot) : '',
      takeawayAddOnRound: row.roundNumber ?? undefined,
    };
    let allSent = true;
    for (const station of stations) {
      try {
        const result =
          station === 'cashier'
            ? await printer.printCashierReceipt(ticket, settings.cashier)
            : await printer.printKitchenTicket(ticket, settings.kitchen);
        if (!isPrintOutcomeSent(result)) allSent = false;
      } catch (stationError) {
        allSent = false;
        console.error('[TakeawayAddOn] Station print failed:', {
          id: row.id,
          station,
          error: stationError,
        });
      }
    }
    await call(path, 'POST', { action: allSent ? 'sent' : 'uncertain', claim });
    if (!allSent) notify('PrintUnknown');
  } catch (error) {
    if (claim) {
      await call(path, 'POST', { action: 'uncertain', claim }).catch(() => {});
    }
    if (claim || (reprint && (error as Error)?.message !== 'PRINT_CONFLICT')) {
      notify('PrintUnknown');
    }
  } finally {
    printing.delete(row.id);
    void refresh();
  }
}

export function reviewData(order: HistoryOrderDto): TakeawayReviewData {
  const rows = [...posTakeawayStore.getState().requests.values()].filter(
    (row) => row.orderKey === order.key
  );
  const managed = Boolean((order as { takeawayAddOnManaged?: boolean }).takeawayAddOnManaged);
  const needsPairing =
    requiresPairing() && managed && ['NEW', 'ACCEPTED', 'DONE'].includes(order.status);
  return { rows, needsPairing };
}

async function runRefreshPass(): Promise<void> {
  const tenant = getTenantId();
  if (currentTenant !== tenant) {
    currentTenant = tenant;
    posTakeawayStore.setState({ requests: new Map() });
    attemptedAutoAcceptIds.clear();
    currentSignature = '';
  }
  if (!active()) return;
  try {
    const result = await call<{ requests: TakeawayAddOnRow[] }>('/api/pos/takeaway-add-ons');
    const rows = Array.isArray(result.requests) ? result.requests : [];
    const signature = JSON.stringify(rows);
    const nextMap = new Map<string, TakeawayAddOnRow>(rows.map((row) => [row.id, row]));
    posTakeawayStore.setState({ requests: nextMap });
    if (signature !== currentSignature) {
      currentSignature = signature;
      getHost().renderAll?.();
      getHost().updateNewAlert?.();
    }
    const printerConfig = getConfiguredPrintStations();
    if (printerConfig?.settings.autoPrintNewOrders) {
      for (const row of nextMap.values()) {
        if (row.printState === 'QUEUED' && canActOnAddOn(row) && !printing.size) {
          void printAddOn(row);
        }
      }
    }
    if (canAutoAcceptAddOns(printerConfig)) {
      const seenOrders = new Set<string>();
      let acceptedAny = false;
      for (const row of nextMap.values()) {
        if (!canAutoAcceptAddOns(getConfiguredPrintStations())) break;
        if (row.state !== 'PENDING' || !canActOnAddOn(row)) continue;
        if (seenOrders.has(row.orderId)) continue;
        const attemptKey = JSON.stringify([row.id, row.revision]);
        if (attemptedAutoAcceptIds.has(attemptKey)) continue;
        seenOrders.add(row.orderId);
        attemptedAutoAcceptIds.add(attemptKey);
        const accepted = await autoAcceptAddOn(row);
        if (accepted) acceptedAny = true;
      }
      if (acceptedAny) {
        queuedRefresh = true;
        refreshOrders();
      }
    }
  } catch {
    if (!active()) {
      posTakeawayStore.setState({ requests: new Map() });
      currentSignature = '';
      getHost().renderAll?.();
      getHost().updateNewAlert?.();
    }
  }
}

export async function refresh(): Promise<void> {
  if (activeRefresh) {
    queuedRefresh = true;
    await activeRefresh;
    return activeRefresh || undefined;
  }
  do {
    queuedRefresh = false;
    activeRefresh = runRefreshPass();
    try {
      await activeRefresh;
    } finally {
      activeRefresh = null;
    }
  } while (queuedRefresh);
}

export function initTakeawayLifecycle(): void {
  if (lifecycleInitialized || typeof window === 'undefined') return;
  lifecycleInitialized = true;
  const boot = () => {
    if (pairingFragment) {
      if (window.location.hash === pairingFragment) {
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search
        );
      }
      if (pairingEnabled) void pair(pairingFragment);
    }
    window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
  };
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}

export function resetTakeawayStateForTest(): void {
  posTakeawayStore.setState({
    requests: new Map(),
    pairDialogOpen: false,
    pairDialogError: '',
    pairSubmitting: false,
    confirmDialogOpen: false,
  });
  activeRefresh = null;
  queuedRefresh = false;
  printing.clear();
  attemptedAutoAcceptIds.clear();
  currentSignature = '';
  currentTenant = undefined;
  confirmResolver = null;
}

export const takeawayPosApi: TakeawayPosApi = {
  refresh,
  reviewData,
  decide,
  decideAll,
  print: printAddOn,
  pending,
  pendingRequests,
  token,
  requiresPairing,
  tryPair,
  confirmReprint,
};
