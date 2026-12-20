import { useSyncExternalStore } from 'react';
import type {
  CancellationFeedResponseDto,
  CancellationRequestDto,
  CancellationTechnicalAlertDto,
} from '@shared/contracts/api';
import { translatePos } from '@shared/i18n/pos-dictionary';
import {
  getTenantIdFromUrl,
  getWorkerBase,
  isPosAuthLocked,
  posApiFetch,
} from '../core/env-and-auth';
import { flushSyncSafe } from '../core/flush-sync';
import { callSymbol, getWindowObj, resolveSymbol, writeSymbol } from '../core/runtime-helpers';
import { usePosSessionStore } from '../stores/pos-session-store';

export type CancellationDecision = 'APPROVED' | 'DECLINED' | 'DISMISSED';
export type CancellationTone = 'clear' | 'review' | 'withdrew';

export function resolveCancellationTone(
  req: Pick<CancellationRequestDto, 'customer_withdrew' | 'clarity'>
): CancellationTone {
  if (req.customer_withdrew) return 'withdrew';
  if (req.clarity === 'clear') return 'clear';
  return 'review';
}

export interface CancellationState {
  requests: CancellationRequestDto[];
  technicalAlerts: CancellationTechnicalAlertDto[];
  etag: string;
  tenantId: string;
  loaded: boolean;
  offline: boolean;
  fetching: boolean;
  modalOpen: boolean;
  selectedId: string | null;
  changedNotice: boolean;
  busy: boolean;
  error: string | null;
}

const initialState = (): CancellationState => ({
  requests: [],
  technicalAlerts: [],
  etag: '',
  tenantId: '',
  loaded: false,
  offline: false,
  fetching: false,
  modalOpen: false,
  selectedId: null,
  changedNotice: false,
  busy: false,
  error: null,
});

let state: CancellationState = initialState();
const knownIds = new Set<string>();
const listeners = new Set<() => void>();

function emit(next: Partial<CancellationState>): void {
  state = { ...state, ...next };
  flushSyncSafe(() => {
    for (const listener of listeners) listener();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CancellationState {
  return state;
}

function getFetcher(): typeof fetch {
  return resolveSymbol<typeof fetch>('posApiFetch') || posApiFetch;
}

function trPos(key: Parameters<typeof translatePos>[1], params?: Record<string, string | number>): string {
  const locale = usePosSessionStore.getState().locale;
  return translatePos(locale, key, params);
}

export function getPendingCancellations(requests: CancellationRequestDto[] = state.requests): CancellationRequestDto[] {
  return requests.filter((r) => r.status === 'PENDING');
}

export function getPendingCancellation(orderKey?: string | null): CancellationRequestDto | null {
  if (!orderKey) return null;
  return state.requests.find((r) => r.status === 'PENDING' && r.order_key === orderKey) || null;
}

export function useCancellationSnapshot(): CancellationState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function usePendingCancellation(orderKey?: string | null): CancellationRequestDto | null {
  const snap = useCancellationSnapshot();
  if (!orderKey) return null;
  return snap.requests.find((r) => r.status === 'PENDING' && r.order_key === orderKey) || null;
}

export function openCancellationRequests(id: string | null = null): void {
  emit({
    modalOpen: true,
    selectedId: id,
    changedNotice: false,
    error: null,
  });
}

export function selectCancellationRequest(id: string | null): void {
  emit({
    selectedId: id,
    changedNotice: false,
    error: null,
  });
}

export function closeCancellationRequests(): void {
  if (state.busy) return;
  emit({
    modalOpen: false,
    selectedId: null,
    changedNotice: false,
    error: null,
  });
}

export function resetCancellationState(): void {
  knownIds.clear();
  state = initialState();
  emit({});
}

export async function fetchCancellationRequests(
  force = false,
  options: { suppressChangedNotice?: boolean } = {}
): Promise<void> {
  if (isPosAuthLocked()) return;
  if (state.fetching) return;

  const nextTenant = getTenantIdFromUrl();
  if (!nextTenant) return;

  if (state.tenantId !== nextTenant) {
    knownIds.clear();
    emit({
      tenantId: nextTenant,
      requests: [],
      technicalAlerts: [],
      etag: '',
      loaded: false,
      offline: false,
      selectedId: null,
      changedNotice: false,
      error: null,
    });
  }

  const currentTenant = state.tenantId;
  emit({ fetching: true });

  try {
    const headers: Record<string, string> = { 'X-Tenant-ID': currentTenant };
    if (state.etag && !force) {
      headers['If-None-Match'] = state.etag;
    }

    const response = await getFetcher()(
      `${getWorkerBase()}/api/order-cancellation-requests?tenant_id=${encodeURIComponent(currentTenant)}`,
      { headers }
    );

    if (currentTenant !== getTenantIdFromUrl()) return;
    if (response.status === 401) return;
    if (response.status === 404) {
      emit({ offline: false });
      return;
    }
    if (response.status === 304) {
      emit({ offline: false });
      return;
    }
    if (!response.ok) throw new Error('CANCELLATION_SYNC_FAILED');

    const data = (await response.json()) as Partial<CancellationFeedResponseDto>;
    if (currentTenant !== getTenantIdFromUrl()) return;
    if (!Array.isArray(data.requests)) throw new Error('CANCELLATION_BAD_FEED');

    const previousVersions = new Map(state.requests.map((r) => [r.id, r.version]));
    const nextRequests = data.requests;
    const nextAlerts = Array.isArray(data.technicalAlerts) ? data.technicalAlerts : [];
    const nextEtag = response.headers?.get?.('ETag') || '';

    let arrival = false;
    for (const r of nextRequests) {
      if (r.status === 'PENDING') {
        if (!knownIds.has(r.id) && state.loaded) arrival = true;
        knownIds.add(r.id);
      }
    }
    if (arrival) {
      callSymbol('playTone', 660, 220, 'sine', 0.16);
    }

    const selectedId = state.selectedId;
    const selectedExists = selectedId ? nextRequests.some((r) => r.id === selectedId) : true;
    const versionChanged =
      !options.suppressChangedNotice &&
      Boolean(selectedId && state.modalOpen) &&
      previousVersions.get(selectedId!) !== nextRequests.find((r) => r.id === selectedId)?.version;

    emit({
      requests: nextRequests,
      technicalAlerts: nextAlerts,
      etag: nextEtag,
      loaded: true,
      offline: false,
      selectedId: selectedExists ? selectedId : null,
      changedNotice: options.suppressChangedNotice
        ? false
        : versionChanged
          ? true
          : state.changedNotice,
    });

    callSymbol('renderAll');
  } catch {
    emit({ offline: true });
  } finally {
    emit({ fetching: false });
  }
}

export async function resolveCancellation(
  id: string,
  decision: CancellationDecision,
  rawReason: string,
  options: { skipConfirm?: boolean } = {}
): Promise<boolean> {
  if (state.busy) return false;
  const req = state.requests.find((item) => item.id === id);
  if (!req || req.status !== 'PENDING') return false;

  const reason = rawReason.trim();
  if (decision === 'DECLINED' && !reason) {
    emit({ error: trPos('cancelReasonRequired') });
    return false;
  }

  const orderCode = resolveSymbol<{ format?: (k: string) => string }>('OrderCode');
  const displayLabel = orderCode?.format ? orderCode.format(req.display_key || req.order_key).replace(/^#/, '') : req.display_key;

  if (decision === 'APPROVED' && !options.skipConfirm) {
    const confirmFn = resolveSymbol<(m: string) => boolean>('confirm') || (typeof confirm === 'function' ? confirm : () => true);
    if (!confirmFn(trPos('cancelConfirm', { order: displayLabel }))) {
      return false;
    }
  }

  const tenant = state.tenantId || getTenantIdFromUrl();
  emit({ busy: true, error: null });

  try {
    const response = await getFetcher()(
      `${getWorkerBase()}/api/order-cancellation-requests/${encodeURIComponent(req.id)}/resolve?tenant_id=${encodeURIComponent(tenant)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Tenant-ID': tenant },
        body: JSON.stringify({
          decision,
          expected_version: req.version,
          reason,
        }),
      }
    );

    if (response.status === 409) {
      await fetchCancellationRequests(true);
      emit({ error: trPos('cancelConflict') });
      return false;
    }
    if (!response.ok) throw new Error(`Resolve failed: ${response.status}`);

    const localOverrides = resolveSymbol<Record<string, unknown>>('localOverrides');
    if (localOverrides && req.order_key in localOverrides) {
      delete localOverrides[req.order_key];
    }
    writeSymbol('lastOrdersETag', '');

    const fetchOrdersFn = resolveSymbol<() => Promise<unknown>>('fetchOrders');
    await Promise.all([
      fetchCancellationRequests(true, { suppressChangedNotice: true }),
      typeof fetchOrdersFn === 'function' ? fetchOrdersFn() : Promise.resolve(),
    ]);
    return true;
  } catch {
    emit({ error: trPos('cancelFailed') });
    return false;
  } finally {
    emit({ busy: false });
  }
}

export async function retryCancellationNotification(id: string): Promise<boolean> {
  if (state.busy) return false;
  const tenant = state.tenantId || getTenantIdFromUrl();
  emit({ busy: true, error: null });

  try {
    const response = await getFetcher()(
      `${getWorkerBase()}/api/order-cancellation-requests/${encodeURIComponent(id)}/retry-notification?tenant_id=${encodeURIComponent(tenant)}`,
      {
        method: 'POST',
        headers: { 'X-Tenant-ID': tenant },
      }
    );
    if (!response.ok) throw new Error(`Retry failed: ${response.status}`);
    await fetchCancellationRequests(true, { suppressChangedNotice: true });
    return true;
  } catch {
    emit({ error: trPos('cancelFailed') });
    return false;
  } finally {
    emit({ busy: false });
  }
}

export async function acknowledgeTechnicalAlert(id: string): Promise<boolean> {
  const tenant = state.tenantId || getTenantIdFromUrl();
  try {
    const response = await getFetcher()(
      `${getWorkerBase()}/api/order-cancellation-alerts/${encodeURIComponent(id)}/acknowledge?tenant_id=${encodeURIComponent(tenant)}`,
      {
        method: 'POST',
        headers: { 'X-Tenant-ID': tenant },
      }
    );
    if (!response.ok) throw new Error(`Ack failed: ${response.status}`);
    await fetchCancellationRequests(true, { suppressChangedNotice: true });
    return true;
  } catch {
    emit({ error: trPos('cancelFailed') });
    return false;
  }
}

export function installPosCancellationsApi(): void {
  if (typeof window === 'undefined') return;
  const win = getWindowObj();
  Object.assign(win, {
    getPendingCancellation,
    openCancellationRequests,
    closeCancellationRequests,
    fetchCancellationRequests,
  });
}
