import { generateUuidV4 } from './cart-engine';
import type { DetailedOrderWirePayload } from './types';

export type CheckoutPhase =
  | 'IDLE'
  | 'VALIDATING'
  | 'SUBMITTING'
  | 'PAYMENT_REDIRECTING'
  | 'RECONCILING'
  | 'SUCCEEDED'
  | 'RECOVERABLE_ERROR';

export interface CheckoutSnapshot {
  phase: CheckoutPhase;
  operationId: string;
  fingerprint: string;
  pendingOrderKey: string | null;
  displayKey: string | null;
  paymentSessionId: string | null;
  paymentUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  serverTotal: number | null;
  updatedAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SubmitOrderResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface CheckoutStateMachineDeps {
  tenantId: string;
  storage?: StorageLike | null;
  submitRequest: (payload: DetailedOrderWirePayload) => Promise<SubmitOrderResponse>;
  reconcilePayment?: (orderKey: string, paymentSessionId: string | null) => Promise<{ paid: boolean; error?: string }>;
  onChange?: (snapshot: CheckoutSnapshot) => void;
}

export interface SubmitTriggerInput {
  fingerprint: string;
  validate: () => { ok: true } | { ok: false; errorCode: string; errorMessage: string };
  buildPayload: (operationId: string) => DetailedOrderWirePayload;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function getCheckoutStorageKey(tenantId: string): string {
  return `client_order_v2_sm:${tenantId}`;
}

function createInitialSnapshot(operationId = generateUuidV4(), fingerprint = ''): CheckoutSnapshot {
  return {
    phase: 'IDLE',
    operationId,
    fingerprint,
    pendingOrderKey: null,
    displayKey: null,
    paymentSessionId: null,
    paymentUrl: null,
    errorCode: null,
    errorMessage: null,
    serverTotal: null,
    updatedAt: Date.now(),
  };
}

/**
 * Idempotent Checkout & Payment State Machine.
 * - Blocks concurrent double-submits while in flight.
 * - Reuses `operationId` across network/5xx retries when business fingerprint matches.
 * - Persists pending payment state across LINE LIFF WebView redirects.
 * - Surfaces `409 PRICE_MISMATCH` cleanly with authoritative `serverTotal`.
 */
export function createCheckoutStateMachine(deps: CheckoutStateMachineDeps) {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const storageKey = getCheckoutStorageKey(deps.tenantId);

  let snapshot: CheckoutSnapshot = loadPersisted() ?? createInitialSnapshot();

  function loadPersisted(): CheckoutSnapshot | null {
    if (!storage) return null;
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CheckoutSnapshot>;
      if (!parsed || typeof parsed.phase !== 'string' || typeof parsed.operationId !== 'string') {
        return null;
      }
      // Recover cleanly if WebView was killed mid-submit before response arrived
      const phase: CheckoutPhase =
        parsed.phase === 'SUBMITTING' || parsed.phase === 'VALIDATING'
          ? 'RECOVERABLE_ERROR'
          : (parsed.phase as CheckoutPhase);
      return {
        ...createInitialSnapshot(parsed.operationId, parsed.fingerprint ?? ''),
        ...parsed,
        phase,
      };
    } catch {
      return null;
    }
  }

  function persist(next: CheckoutSnapshot): void {
    snapshot = next;
    if (storage) {
      try {
        if (next.phase === 'SUCCEEDED') {
          storage.removeItem(storageKey);
        } else {
          storage.setItem(storageKey, JSON.stringify(next));
        }
      } catch {
        // Storage quota / private mode failures must never break checkout
      }
    }
    deps.onChange?.(snapshot);
  }

  function isLocked(): boolean {
    return (
      snapshot.phase === 'VALIDATING' ||
      snapshot.phase === 'SUBMITTING' ||
      snapshot.phase === 'PAYMENT_REDIRECTING' ||
      snapshot.phase === 'RECONCILING'
    );
  }

  async function submit(input: SubmitTriggerInput): Promise<CheckoutSnapshot> {
    if (isLocked()) {
      return snapshot;
    }

    const opId =
      snapshot.fingerprint === input.fingerprint && snapshot.operationId
        ? snapshot.operationId
        : generateUuidV4();

    persist({
      ...snapshot,
      phase: 'VALIDATING',
      operationId: opId,
      fingerprint: input.fingerprint,
      errorCode: null,
      errorMessage: null,
      serverTotal: null,
      updatedAt: Date.now(),
    });

    const validation = input.validate();
    if (!validation.ok) {
      persist({
        ...snapshot,
        phase: 'IDLE',
        errorCode: validation.errorCode,
        errorMessage: validation.errorMessage,
        updatedAt: Date.now(),
      });
      return snapshot;
    }

    persist({
      ...snapshot,
      phase: 'SUBMITTING',
      errorCode: null,
      errorMessage: null,
      serverTotal: null,
      updatedAt: Date.now(),
    });

    try {
      const payload = input.buildPayload(opId);
      const res = await deps.submitRequest(payload);
      const body = res.body || {};

      if (res.status === 409 && body.code === 'PRICE_MISMATCH') {
        const serverTotal = typeof body.serverTotal === 'number' ? body.serverTotal : null;
        persist({
          ...snapshot,
          phase: 'RECOVERABLE_ERROR',
          errorCode: 'PRICE_MISMATCH',
          errorMessage: 'Price updated by store',
          serverTotal,
          updatedAt: Date.now(),
        });
        return snapshot;
      }

      if (res.status < 200 || res.status >= 300 || body.error) {
        const code = typeof body.code === 'string' ? body.code : `HTTP_${res.status}`;
        const msg = typeof body.error === 'string' ? body.error : code;
        persist({
          ...snapshot,
          phase: 'RECOVERABLE_ERROR',
          errorCode: code,
          errorMessage: msg,
          updatedAt: Date.now(),
        });
        return snapshot;
      }

      const orderKey = typeof body.key === 'string' ? body.key : null;
      const displayKey = typeof body.displayKey === 'string' ? body.displayKey : null;
      const paymentUrl = typeof body.paymentUrl === 'string' ? body.paymentUrl : null;
      const paymentSessionId = typeof body.paymentSessionId === 'string' ? body.paymentSessionId : null;

      if (paymentUrl) {
        persist({
          ...snapshot,
          phase: 'PAYMENT_REDIRECTING',
          pendingOrderKey: orderKey,
          displayKey,
          paymentSessionId,
          paymentUrl,
          updatedAt: Date.now(),
        });
        return snapshot;
      }

      persist({
        ...snapshot,
        phase: 'SUCCEEDED',
        pendingOrderKey: orderKey,
        displayKey,
        paymentSessionId: null,
        paymentUrl: null,
        errorCode: null,
        errorMessage: null,
        serverTotal: null,
        updatedAt: Date.now(),
      });
      return snapshot;
    } catch (err) {
      persist({
        ...snapshot,
        phase: 'RECOVERABLE_ERROR',
        errorCode: 'NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : String(err),
        updatedAt: Date.now(),
      });
      return snapshot;
    }
  }

  async function reconcileReturnedPayment(): Promise<CheckoutSnapshot> {
    if (!snapshot.pendingOrderKey || !deps.reconcilePayment) {
      return snapshot;
    }
    if (snapshot.phase === 'RECONCILING') {
      return snapshot;
    }

    persist({
      ...snapshot,
      phase: 'RECONCILING',
      errorCode: null,
      errorMessage: null,
      updatedAt: Date.now(),
    });

    try {
      const result = await deps.reconcilePayment(snapshot.pendingOrderKey, snapshot.paymentSessionId);
      if (result.paid) {
        persist({
          ...snapshot,
          phase: 'SUCCEEDED',
          errorCode: null,
          errorMessage: null,
          updatedAt: Date.now(),
        });
      } else {
        persist({
          ...snapshot,
          phase: 'RECOVERABLE_ERROR',
          errorCode: 'PAYMENT_INCOMPLETE',
          errorMessage: result.error ?? 'Payment not completed',
          updatedAt: Date.now(),
        });
      }
    } catch (err) {
      persist({
        ...snapshot,
        phase: 'RECOVERABLE_ERROR',
        errorCode: 'PAYMENT_RECONCILE_ERROR',
        errorMessage: err instanceof Error ? err.message : String(err),
        updatedAt: Date.now(),
      });
    }
    return snapshot;
  }

  function reset(): void {
    if (storage) {
      try {
        storage.removeItem(storageKey);
      } catch {
        // ignore
      }
    }
    snapshot = createInitialSnapshot();
    deps.onChange?.(snapshot);
  }

  return {
    getSnapshot: (): CheckoutSnapshot => snapshot,
    isLocked,
    submit,
    reconcileReturnedPayment,
    reset,
  };
}
