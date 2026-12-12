import { describe, expect, it, vi } from 'vitest';
import { createCheckoutStateMachine, getCheckoutStorageKey, type StorageLike } from './checkout-state-machine';
import type { DetailedOrderWirePayload } from './types';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makePayload(operationId: string): DetailedOrderWirePayload {
  return {
    tenant_id: 't1',
    detailVersion: 1,
    operationId,
    uuid: operationId,
    expectedRoundTotal: 100,
    total: 100,
    items: [],
    orderSelections: [],
    dining_option: 'takeaway',
    table_number: null,
    time: '12:30',
    customer: 'Test',
    note: '',
  };
}

describe('checkout-state-machine', () => {
  it('blocks double-submit, preserves operationId across network retries, and clears storage on SUCCEEDED', async () => {
    const storage = createMemoryStorage();
    let resolveSubmit!: (val: { status: number; body: Record<string, unknown> }) => void;
    const submitRequest = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSubmit = resolve;
          })
      )
      .mockResolvedValueOnce({ status: 500, body: { error: 'Temporary error' } })
      .mockResolvedValueOnce({ status: 200, body: { success: true, key: 'ORD-1', displayKey: '0101-T001' } });

    const sm = createCheckoutStateMachine({
      tenantId: 't1',
      storage,
      submitRequest,
    });

    const p1 = sm.submit({
      fingerprint: 'fp_1',
      validate: () => ({ ok: true }),
      buildPayload: makePayload,
    });
    // Concurrent double-submit while SUBMITTING is ignored
    const p2 = sm.submit({
      fingerprint: 'fp_1',
      validate: () => ({ ok: true }),
      buildPayload: makePayload,
    });
    expect(submitRequest).toHaveBeenCalledTimes(1);
    resolveSubmit({ status: 503, body: { error: 'Service unavailable' } });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.phase).toBe('RECOVERABLE_ERROR');
    expect(r2.phase).toBe('SUBMITTING');
    expect(sm.getSnapshot().phase).toBe('RECOVERABLE_ERROR');
    const opId = r1.operationId;

    // Retry with same fingerprint reuses the exact same operationId
    const retryRes = await sm.submit({
      fingerprint: 'fp_1',
      validate: () => ({ ok: true }),
      buildPayload: makePayload,
    });
    expect(retryRes.phase).toBe('RECOVERABLE_ERROR');
    expect(retryRes.operationId).toBe(opId);

    const successRes = await sm.submit({
      fingerprint: 'fp_1',
      validate: () => ({ ok: true }),
      buildPayload: makePayload,
    });
    expect(successRes.phase).toBe('SUCCEEDED');
    expect(successRes.pendingOrderKey).toBe('ORD-1');
    expect(storage.getItem(getCheckoutStorageKey('t1'))).toBeNull();
  });

  it('surfaces 409 PRICE_MISMATCH as recoverable error with authoritative serverTotal', async () => {
    const storage = createMemoryStorage();
    const sm = createCheckoutStateMachine({
      tenantId: 't1',
      storage,
      submitRequest: async () => ({
        status: 409,
        body: { code: 'PRICE_MISMATCH', expectedTotal: 100, serverTotal: 120 },
      }),
    });

    const res = await sm.submit({
      fingerprint: 'fp_price',
      validate: () => ({ ok: true }),
      buildPayload: makePayload,
    });

    expect(res.phase).toBe('RECOVERABLE_ERROR');
    expect(res.errorCode).toBe('PRICE_MISMATCH');
    expect(res.serverTotal).toBe(120);
  });

  it('recovers PAYMENT_REDIRECTING across WebView reloads and reconciles payment', async () => {
    const storage = createMemoryStorage();
    const sm1 = createCheckoutStateMachine({
      tenantId: 't1',
      storage,
      submitRequest: async () => ({
        status: 200,
        body: { key: 'ORD-PAY', displayKey: '0101-T002', paymentUrl: 'https://line.pay/tx', paymentSessionId: 'ps_1' },
      }),
    });

    const redirectSnap = await sm1.submit({
      fingerprint: 'fp_pay',
      validate: () => ({ ok: true }),
      buildPayload: makePayload,
    });
    expect(redirectSnap.phase).toBe('PAYMENT_REDIRECTING');

    // Simulate LIFF WebView reload restoring from sessionStorage
    const sm2 = createCheckoutStateMachine({
      tenantId: 't1',
      storage,
      submitRequest: async () => ({ status: 200, body: {} }),
      reconcilePayment: async (orderKey, sessionId) => {
        expect(orderKey).toBe('ORD-PAY');
        expect(sessionId).toBe('ps_1');
        return { paid: true };
      },
    });
    expect(sm2.getSnapshot().phase).toBe('PAYMENT_REDIRECTING');
    const finalSnap = await sm2.reconcileReturnedPayment();
    expect(finalSnap.phase).toBe('SUCCEEDED');
    expect(storage.getItem(getCheckoutStorageKey('t1'))).toBeNull();
  });
});
