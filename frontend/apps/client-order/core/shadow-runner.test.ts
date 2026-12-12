import { describe, expect, it, vi } from 'vitest';
import { addCartItem, createEmptyCartState } from './cart-engine';
import { normalizeBootstrapCatalog } from './catalog-normalizer';
import { createPricingBridge } from './pricing-bridge';
import { compareLegacyAndV2, createShadowRunner } from './shadow-runner';

describe('shadow-runner', () => {
  const catalog = normalizeBootstrapCatalog({
    catalog: [{ id: 'cat_1', slug: 'c1', name: 'C1', items: [{ id: 'item_a', name: 'Item A', price: 100 }] }],
  });

  it('stays completely silent when legacy and V2 totals match', () => {
    const bridge = createPricingBridge(catalog, {
      is_wasm_ready: () => true,
      calculate_round_total: () => ({
        total: 200,
        discount: 0,
        items: [{ lineId: 'l1', itemId: 'item_a', unitPrice: 100, subtotal: 200 }],
        groups: [],
      }),
    });

    const fetchImpl = vi.fn();
    const runner = createShadowRunner({
      tenantId: 'benmi',
      workerBase: 'https://worker.test',
      pricingBridge: bridge,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      scheduleAsync: (fn) => fn(),
    });

    const cart = addCartItem(createEmptyCartState(), 'item_a', { lineId: 'l1', quantity: 2 });
    runner.observe({
      stage: 'cart_update',
      legacyTotal: 200,
      legacyLineTotals: { l1: 200 },
      cart,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(runner.getReportedCount()).toBe(0);
  });

  it('reports deduplicated telemetry when a mismatch is detected and isolates errors', () => {
    const bridge = createPricingBridge(catalog, {
      is_wasm_ready: () => true,
      calculate_round_total: () => ({
        total: 180,
        discount: 20,
        items: [{ lineId: 'l1', itemId: 'item_a', unitPrice: 100, subtotal: 200 }],
        groups: [],
      }),
    });

    const fetchImpl = vi.fn().mockRejectedValue(new Error('network down'));
    const runner = createShadowRunner({
      tenantId: 'benmi',
      workerBase: 'https://worker.test',
      pricingBridge: bridge,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      scheduleAsync: (fn) => fn(),
    });

    const cart = addCartItem(createEmptyCartState(), 'item_a', { lineId: 'l1', quantity: 2 });
    const report = compareLegacyAndV2({ stage: 'checkout', legacyTotal: 200, cart }, bridge);
    expect(report.hasDiff).toBe(true);
    expect(report.priceDiff).toBe(-20);

    // Must not throw even though fetch rejects, and deduplicates identical diffs
    runner.observe({ stage: 'checkout', legacyTotal: 200, cart });
    runner.observe({ stage: 'checkout', legacyTotal: 200, cart });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(runner.getReportedCount()).toBe(1);
  });
});
