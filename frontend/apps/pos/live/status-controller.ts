import { finishReviewFlow, getRemainingNewOrderKey, updateNewAlert } from './alerts-and-flow';
import {
  fetchCancellationRequests,
  getPendingCancellation,
  openCancellationRequests,
} from '../cancellations/cancellations-store';
import { posLiveStore } from './store';
import {
  getPrinter,
  resolveSymbol,
  tr,
  writeSymbol,
  type LiveOrderLike,
} from './types';

export async function autoAcceptPendingOrders(): Promise<void> {
  const state = posLiveStore.getState();
  const printer = getPrinter();
  if (state.autoAcceptingOrders || !printer || !printer.canAutoAcceptOrders()) return;

  const pendingNewOrders = resolveSymbol<LiveOrderLike[]>('pendingNewOrders') || [];
  const takeawayPos = resolveSymbol<{ requiresPairing?: () => boolean }>('TakeawayPOS');
  const candidates = pendingNewOrders.filter(
    (order) =>
      order.source !== 'staff' &&
      !getPendingCancellation(order.key) &&
      (!order.takeawayAddOnManaged || !takeawayPos?.requiresPairing?.()) &&
      !(order.is_modified || order.isModified) &&
      (order.takeawayAddOnManaged || (Number(order.round_count || order.roundCount) || 1) === 1)
  );

  let attempted = false;
  posLiveStore.setState({ autoAcceptingOrders: true });
  try {
    const processingKeys = resolveSymbol<Set<string>>('processingKeys') || new Set<string>();
    const localOverrides =
      resolveSymbol<Record<string, unknown>>('localOverrides') || ({} as Record<string, unknown>);
    const attemptedKeys = posLiveStore.getState().attemptedAutoAcceptKeys;

    for (const { key, updatedAt, takeawayAddOnManaged, revision } of candidates) {
      if (!printer.canAutoAcceptOrders()) break;
      const attemptKey = takeawayAddOnManaged ? JSON.stringify([key, revision]) : key;
      if (attemptedKeys.has(attemptKey) || processingKeys.has(key) || localOverrides[key]) continue;
      attemptedKeys.add(attemptKey);
      attempted = true;
      await updateStatus(key, 'ACCEPTED', { expectedUpdatedAt: updatedAt ?? null }, null, true);
    }
  } finally {
    posLiveStore.setState({ autoAcceptingOrders: false });
    if (attempted) {
      writeSymbol('lastOrdersETag', '');
      const fetchOrdersFn = resolveSymbol<() => Promise<unknown>>('fetchOrders');
      if (typeof fetchOrdersFn === 'function') {
        void fetchOrdersFn().catch(console.error);
      }
    }
  }
}

export async function updateStatus(
  key: string,
  status: string,
  extra: Record<string, unknown> = {},
  btn: HTMLButtonElement | null = null,
  autoAccept = false
): Promise<boolean> {
  const processingKeys = resolveSymbol<Set<string>>('processingKeys') || new Set<string>();
  if (!key || processingKeys.has(key)) return false;
  processingKeys.add(key);

  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 10000);

  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.disabled = true;
    btn.innerText = tr('processing');
  }

  const latestOrders = resolveSymbol<LiveOrderLike[]>('latestOrders') || [];
  const localOverrides =
    resolveSymbol<Record<string, { status: string; time: number }>>('localOverrides') || {};
  const fetchOrdersFn = resolveSymbol<() => Promise<unknown>>('fetchOrders');
  const openReviewFn = resolveSymbol<(k: string) => void>('openReview');
  const showToastFn = resolveSymbol<(msg: string, type?: string) => void>('showToast');
  const alertFn = resolveSymbol<(msg: string) => void>('alert');
  const renderAllFn = resolveSymbol<() => void>('renderAll');
  const takeawayPos = resolveSymbol<{
    token?: () => string | null;
    requiresPairing?: () => boolean;
    tryPair?: () => void;
    pending?: (k: string) => unknown;
    refresh?: () => Promise<void>;
  }>('TakeawayPOS');

  try {
    const order = latestOrders.find((o) => o && o.key === key);
    if (
      autoAccept &&
      (order?.status !== 'NEW' || (order.updatedAt ?? null) !== extra.expectedUpdatedAt)
    ) {
      return false;
    }
    const managed = order?.takeawayAddOnManaged;
    const takeawayToken = managed ? takeawayPos?.token?.() : null;
    if (managed && takeawayPos?.requiresPairing?.()) {
      if (!autoAccept) takeawayPos?.tryPair?.();
      return false;
    }
    if (managed && status === 'DONE' && takeawayPos?.pending?.(key)) {
      openReviewFn?.(key);
      showToastFn?.(tr('takeawayAddOnResolveBeforeReady'), 'warning');
      return false;
    }
    if (['ACCEPTED', 'DONE', 'PICKED_UP', 'PAID'].includes(status)) {
      const pendingCancel = getPendingCancellation(key);
      if (pendingCancel) {
        if (!autoAccept) openCancellationRequests(pendingCancel.id);
        return false;
      }
    }

    const staff = order?.source === 'staff';
    const getTenantIdFn = resolveSymbol<() => string>('getTenantIdFromUrl');
    const tenantId = typeof getTenantIdFn === 'function' ? getTenantIdFn() : '';
    const savedToken =
      typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem(`staff_session_token_${tenantId}`)
        : null;
    const getPosSessionTokenFn = resolveSymbol<() => string | null>('getPosSessionToken');
    const posToken = typeof getPosSessionTokenFn === 'function' ? getPosSessionTokenFn() : null;
    const token = posToken || (staff ? null : savedToken);

    const endpoint = staff
      ? `/api/staff/orders/${encodeURIComponent(key)}/status`
      : autoAccept
        ? '/api/orders/auto-accept'
        : '/api/update';
    const workerBase = resolveSymbol<string>('WORKER_BASE') || '';
    const fetchFn = resolveSymbol<typeof fetch>('posApiFetch') || resolveSymbol<typeof fetch>('fetch') || fetch;

    const response = await fetchFn(`${workerBase}${endpoint}?tenant_id=${tenantId}`, {
      signal: controller.signal,
      method: staff ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(takeawayToken ? { 'X-Takeaway-Device': takeawayToken } : {}),
      },
      body: JSON.stringify({
        key,
        status,
        ...extra,
        ...(staff || managed ? { expectedRevision: order?.revision } : {}),
      }),
    });

    if (response.status === 409) {
      const conflictBody =
        typeof response.clone === 'function'
          ? ((await response.clone().json().catch(() => null)) as { code?: string } | null)
          : null;
      if (conflictBody?.code === 'CANCELLATION_PENDING') {
        delete localOverrides[key];
        await fetchCancellationRequests(true);
        const pendingCancel = getPendingCancellation(key);
        if (!autoAccept && pendingCancel) {
          openCancellationRequests(pendingCancel.id);
        }
        showToastFn?.(tr('cancelHold'), 'warning');
        return false;
      }
    }

    if (managed && !response.ok) {
      const result = (await response.json().catch(() => ({}))) as { code?: string };
      writeSymbol('lastOrdersETag', '');
      if (typeof fetchOrdersFn === 'function') void fetchOrdersFn().catch(console.error);
      void takeawayPos?.refresh?.();
      if (!autoAccept && result.code === 'ADD_ON_PENDING') {
        openReviewFn?.(key);
        showToastFn?.(tr('takeawayAddOnResolveBeforeReady'), 'warning');
      } else if (!autoAccept && result.code === 'DEVICE_REQUIRED' && takeawayPos?.requiresPairing?.()) {
        takeawayPos?.tryPair?.();
      } else if (!autoAccept) {
        showToastFn?.(tr('takeawayAddOnRefresh'), 'warning');
      }
      return false;
    }

    if (response.status === 409 && staff) {
      delete localOverrides[key];
      if (typeof fetchOrdersFn === 'function') void fetchOrdersFn().catch(console.error);
      alertFn?.(tr('staffStatusConflict'));
      return false;
    }
    if (response.status === 409 && autoAccept) return false;
    if (!response.ok) throw new Error(`update failed: ${response.status}`);

    const acceptingCustomerOrder = status === 'ACCEPTED' && !staff;
    const responseData =
      (acceptingCustomerOrder || staff) && typeof response.json === 'function'
        ? ((await response.json().catch(() => null)) as {
            acceptedNow?: boolean;
            revision?: number;
          } | null)
        : null;
    const acceptedNow = acceptingCustomerOrder ? responseData?.acceptedNow : false;
    if (autoAccept && acceptedNow !== true) throw new Error('Auto-accept was not confirmed');
    if (acceptingCustomerOrder && acceptedNow === false) {
      if (typeof fetchOrdersFn === 'function') void fetchOrdersFn().catch(console.error);
      return true;
    }

    // Apply local override (and advance staff revision) immediately so rapid consecutive transitions stay in sync
    if (staff && order && typeof responseData?.revision === 'number') {
      order.revision = responseData.revision;
      order.status = status;
    }
    localOverrides[key] = { status, time: Date.now() };

    const printer = getPrinter();
    if (acceptingCustomerOrder && order && printer) {
      try {
        // The server has committed acceptance. Printing has its own queue and must
        // never retain the status lock, even if an older native bridge hangs.
        void Promise.resolve(
          printer.handleAcceptedOrder(
            { ...(order as unknown as import('../printer').PrinterOrderContext), status },
            autoAccept
          )
        ).catch((printError) => {
          console.error('[Orders] Auto-print after acceptance failed:', printError);
        });
      } catch (printError) {
        // Acceptance has succeeded even when printing fails.
        console.error('[Orders] Auto-print after acceptance failed:', printError);
      }
    }

    // Keep in sync with server
    if (managed) void takeawayPos?.refresh?.();
    if (!autoAccept && typeof fetchOrdersFn === 'function') {
      void fetchOrdersFn().catch(console.error);
    }
    return true;
  } catch (e) {
    console.error(e);
    const errName = (e as Error)?.name;
    if (autoAccept) {
      showToastFn?.(tr(errName === 'AbortError' ? 'orderStatusUncertain' : 'autoAcceptFailed'), 'warning');
      return false;
    }
    if (errName === 'AbortError') {
      // A lost response does not prove the write failed. Refresh, never replay
      // the mutation or print automatically on the basis of a timeout.
      if (typeof fetchOrdersFn === 'function') void fetchOrdersFn().catch(console.error);
      alertFn?.(tr('orderStatusUncertain'));
    } else {
      alertFn?.(tr('processFail'));
    }
    return false;
  } finally {
    clearTimeout(deadline);
    processingKeys.delete(key);
    if (btn) {
      btn.disabled = false;
      btn.innerText = oldText;
    }
    renderAllFn?.();
  }
}

export async function reviewAccept(btn?: HTMLButtonElement | null): Promise<void> {
  const reviewingOrder = resolveSymbol<LiveOrderLike | null>('reviewingOrder');
  if (!reviewingOrder?.key) return;
  const handledKey = reviewingOrder.key;
  if (!(await updateStatus(handledKey, 'ACCEPTED', {}, btn ?? null))) return;
  updateNewAlert();

  const nextKey = getRemainingNewOrderKey(handledKey);
  const openReviewFn = resolveSymbol<(k: string) => void>('openReview');
  if (nextKey && typeof openReviewFn === 'function') {
    openReviewFn(nextKey);
  } else {
    finishReviewFlow();
  }
}

export async function markReadyFromReview(btn?: HTMLButtonElement | null): Promise<void> {
  const reviewingOrder = resolveSymbol<LiveOrderLike | null>('reviewingOrder');
  if (!reviewingOrder?.key) return;
  if (!(await updateStatus(reviewingOrder.key, 'DONE', {}, btn ?? null))) return;
  finishReviewFlow();
}

export async function reviewForceCancel(btn?: HTMLButtonElement | null): Promise<void> {
  const reviewingOrder = resolveSymbol<LiveOrderLike | null>('reviewingOrder');
  const confirmFn = resolveSymbol<(msg: string) => boolean>('confirm');
  if (!reviewingOrder?.key || (typeof confirmFn === 'function' && !confirmFn(tr('confirmForceCancel')))) {
    return;
  }
  const handledKey = reviewingOrder.key;
  if (!(await updateStatus(handledKey, 'FORCE_REJECT', {}, btn ?? null))) return;

  const nextKey = getRemainingNewOrderKey(handledKey);
  const openReviewFn = resolveSymbol<(k: string) => void>('openReview');
  if (nextKey && typeof openReviewFn === 'function') {
    openReviewFn(nextKey);
  } else {
    finishReviewFlow();
  }
}
