import { describe, expect, it, vi } from 'vitest';
import { createHistoryStore } from './history-store';
import { DEFAULT_SANDBOX_ORDERS, SANDBOX_REFERENCE_NOW_MS } from './history-fixtures';

const workerBase = 'https://worker.test';
const firstOrder = DEFAULT_SANDBOX_ORDERS[0]!;
const secondOrder = DEFAULT_SANDBOX_ORDERS[1]!;

function historyResponse(orders = DEFAULT_SANDBOX_ORDERS) {
  return new Response(JSON.stringify(orders));
}

describe('createHistoryStore', () => {
  it('loads only for an active session, caches for 15s, and respects force refresh', async () => {
    let clock = SANDBOX_REFERENCE_NOW_MS;
    const fetcher = vi.fn(async () => historyResponse());
    const deps = { workerBase, fetcher, now: () => clock };
    const store = createHistoryStore({ nowMs: SANDBOX_REFERENCE_NOW_MS });

    await store.fetchHistoryOrders(deps);
    expect(fetcher).not.toHaveBeenCalled();

    store.setSession('demo', 1);
    await store.fetchHistoryOrders(deps);
    expect(store.getSnapshot().groups.map(g => g.date)).toEqual(['2026-11-11', '2026-11-10']);

    clock += 14_999;
    await store.fetchHistoryOrders(deps);
    expect(fetcher).toHaveBeenCalledTimes(1);

    clock += 1;
    await store.fetchHistoryOrders(deps);
    await store.fetchHistoryOrders(deps, true);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('shares in-flight requests and merges finished orders that arrive while loading', async () => {
    let respond!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { respond = resolve; }));
    const deps = { workerBase, fetcher };
    const store = createHistoryStore();
    store.setSession('demo', 1);

    const request = store.fetchHistoryOrders(deps);
    expect(store.fetchHistoryOrders(deps, true)).toBe(request);
    await Promise.resolve();

    store.receiveFinishedOrders([{ ...firstOrder, customer: 'Live copy' }, secondOrder]);
    respond(historyResponse([firstOrder]));
    await request;

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.findOrder(firstOrder.key)?.customer).toBe(firstOrder.customer);
    expect(store.findOrder(secondOrder.key)).toEqual(secondOrder);
    expect(store.getSnapshot().orders).toHaveLength(2);
  });

  it.each([200, 503])('uses finished polling orders for an empty history response (%i)', async status => {
    const fetcher = vi.fn(async () => new Response('[]', { status }));
    const store = createHistoryStore();
    store.setSession('demo', 1);
    await store.fetchHistoryOrders({ workerBase, fetcher });

    store.receiveFinishedOrders([firstOrder, { ...secondOrder, status: 'NEW' }]);
    expect(store.getSnapshot().loading).toBe(false);
    expect(store.getSnapshot().orders).toEqual([firstOrder]);
  });

  it.each(['demo', 'other'])('clears the old session and ignores its response after login as %s', async nextTenantId => {
    let respond!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }))
      .mockResolvedValueOnce(historyResponse([secondOrder]));
    const deps = { workerBase, fetcher };
    const store = createHistoryStore();
    store.setSession('demo', 1);
    const oldRequest = store.fetchHistoryOrders(deps);
    await Promise.resolve();
    store.receiveFinishedOrders([firstOrder]);
    store.setSearchQuery('old customer');

    store.setSession('', 2);
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(store.findOrder(firstOrder.key)).toBeUndefined();
    expect(store.getSnapshot().searchQuery).toBe('');

    store.setSession(nextTenantId, 3);
    await store.fetchHistoryOrders(deps);
    respond(historyResponse([firstOrder]));
    await oldRequest;

    expect(fetcher.mock.calls[1]?.[0]).toContain(`tenant_id=${nextTenantId}`);
    expect(store.getSnapshot().orders).toEqual([secondOrder]);
  });

  it('starts with the latest date expanded and resets the filter when dine-in is disabled', () => {
    const store = createHistoryStore({ expandMode: 'latest', nowMs: SANDBOX_REFERENCE_NOW_MS });
    store.setSession('demo', 1);
    store.receiveFinishedOrders(DEFAULT_SANDBOX_ORDERS);

    const firstSnap = store.getSnapshot();
    expect(firstSnap.expandedKeys.has('2026-11-11')).toBe(true);
    expect(firstSnap.expandedKeys.has('2026-11-10')).toBe(false);
    expect(firstSnap.isAllExpanded).toBe(false);

    store.toggleAllGroups();
    expect(store.getSnapshot().isAllExpanded).toBe(true);
    store.setFilterType('dine_in');
    expect(store.getSnapshot().filterType).toBe('dine_in');
    store.setFilterType('dine_in');
    expect(store.getSnapshot().filterType).toBe('all');

    store.setFilterType('dine_in');
    store.setContext('vi', false);
    expect(store.getSnapshot().dineInSupported).toBe(false);
    expect(store.getSnapshot().filterType).toBe('all');
  });
});
