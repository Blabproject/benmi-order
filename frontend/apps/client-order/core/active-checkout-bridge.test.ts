import { describe, expect, it, vi } from 'vitest';
import { installActiveCheckoutBridge, type ActiveBridgeWindowLike } from './active-checkout-bridge';
import { normalizeBootstrapCatalog } from './catalog-normalizer';
import { createPricingBridge } from './pricing-bridge';

describe('active-checkout-bridge', () => {
  const catalog = normalizeBootstrapCatalog({
    catalog: [
      {
        id: 'cat_1',
        slug: 'mains',
        name: 'Mains',
        items: [{ id: 'item_1', name: 'Banh Mi', price: 100 }],
      },
    ],
  });

  it('enriches DetailCheckout.prepare with Rust WASM expectedRoundTotal and prevents double-submit', async () => {
    const bridge = createPricingBridge(catalog, {
      is_wasm_ready: () => true,
      calculate_round_total: () => ({
        total: 200,
        discount: 0,
        items: [{ lineId: 'l1', itemId: 'item_1', unitPrice: 100, subtotal: 200 }],
        groups: [],
      }),
    });

    let resolveSubmit!: () => void;
    const origPrepare = vi.fn(async (payload: Record<string, unknown>) => ({
      ...payload,
      detailVersion: 1,
      operationId: 'op-1',
      items: [{ itemId: 'item_1', quantity: 2, portionNotes: ['', ''], bundleSelections: null }],
      orderSelections: [],
    }));
    const origSubmit = vi.fn(() => new Promise<void>((r) => { resolveSubmit = r; }));

    const win: ActiveBridgeWindowLike = {
      DetailCheckout: { prepare: origPrepare },
      doSubmitOrderExecution: origSubmit,
    };

    const onTrip = vi.fn();
    const onPriceDiff = vi.fn();
    const handle = installActiveCheckoutBridge({
      win,
      tenantId: 'bsc',
      workerBase: 'https://api.test',
      catalog,
      pricingBridge: bridge,
      onTrip,
      onPriceDiff,
    });

    const prepared = await win.DetailCheckout!.prepare!({ total: 180 });
    expect(prepared.expectedRoundTotal).toBe(200);
    expect(prepared.total).toBe(200);
    expect(onPriceDiff).toHaveBeenCalledWith({
      stage: 'active_prepare',
      clientTotal: 180,
      serverTotal: 200,
      priceDiff: 20,
    });
    expect(onTrip).not.toHaveBeenCalled();

    // Double-submit protection
    const p1 = win.doSubmitOrderExecution!();
    const p2 = win.doSubmitOrderExecution!();
    expect(origSubmit).toHaveBeenCalledTimes(1);
    resolveSubmit();
    await Promise.all([p1, p2]);

    handle.restoreLegacy();
    expect(win.DetailCheckout!.prepare).toBe(origPrepare);
    expect(win.doSubmitOrderExecution).toBe(origSubmit);
  });

  it('trips Circuit Breaker, restores legacy prepare, and returns legacy payload if WASM fails', async () => {
    const brokenBridge = createPricingBridge(catalog, {
      is_wasm_ready: () => true,
      calculate_round_total: () => {
        throw new Error('wasm panic');
      },
    });

    const origPrepare = vi.fn(async (payload: Record<string, unknown>) => ({
      ...payload,
      detailVersion: 1,
      items: [{ itemId: 'item_1', quantity: 1, portionNotes: [''], bundleSelections: null }],
      orderSelections: [],
    }));
    const win: ActiveBridgeWindowLike = {
      DetailCheckout: { prepare: origPrepare },
    };

    const onTrip = vi.fn();
    const handle = installActiveCheckoutBridge({
      win,
      tenantId: 'bsc',
      workerBase: 'https://api.test',
      catalog,
      pricingBridge: brokenBridge,
      onTrip,
    });

    const res = await win.DetailCheckout!.prepare!({ total: 100 });
    expect(res.total).toBe(100);
    expect(res.expectedRoundTotal).toBeUndefined();
    expect(onTrip).toHaveBeenCalledTimes(1);
    expect(handle.isInstalled).toBe(false);
    expect(win.DetailCheckout!.prepare).toBe(origPrepare);
  });

  it('quotes Takeaway Add-on rounds with Rust WASM and reports price diffs', () => {
    const bridge = createPricingBridge(catalog, {
      is_wasm_ready: () => true,
      calculate_round_total: () => ({
        total: 250,
        discount: 0,
        items: [{ lineId: 'l1', itemId: 'item_1', unitPrice: 125, subtotal: 250 }],
        groups: [],
      }),
    });

    const onTrip = vi.fn();
    const onPriceDiff = vi.fn();
    const handle = installActiveCheckoutBridge({
      win: {},
      tenantId: 'bsc',
      workerBase: 'https://api.test',
      catalog,
      pricingBridge: bridge,
      onTrip,
      onPriceDiff,
    });

    const quote = handle.quoteAddOnRound({
      items: [{ itemId: 'item_1', quantity: 2, portionNotes: ['', ''], bundleSelections: null }],
      orderSelections: [],
      legacyTotal: 200,
      stage: 'takeaway_addon_submit',
    });

    expect(quote).toEqual({ total: 250 });
    expect(onPriceDiff).toHaveBeenCalledWith({
      stage: 'takeaway_addon_submit',
      clientTotal: 200,
      serverTotal: 250,
      priceDiff: 50,
    });
    expect(onTrip).not.toHaveBeenCalled();

    handle.restoreLegacy();
    expect(
      handle.quoteAddOnRound({
        items: [{ itemId: 'item_1', quantity: 2, portionNotes: ['', ''], bundleSelections: null }],
        orderSelections: [],
        legacyTotal: 200,
      })
    ).toBeNull();
  });

  it('trips Circuit Breaker and falls back to null if WASM fails during Takeaway Add-on quote', () => {
    const brokenBridge = createPricingBridge(catalog, {
      is_wasm_ready: () => true,
      calculate_round_total: () => {
        throw new Error('addon wasm panic');
      },
    });

    const onTrip = vi.fn();
    const handle = installActiveCheckoutBridge({
      win: {},
      tenantId: 'bsc',
      workerBase: 'https://api.test',
      catalog,
      pricingBridge: brokenBridge,
      onTrip,
    });

    const quote = handle.quoteAddOnRound({
      items: [{ itemId: 'item_1', quantity: 1, portionNotes: [''], bundleSelections: null }],
      orderSelections: [],
      legacyTotal: 100,
    });

    expect(quote).toBeNull();
    expect(onTrip).toHaveBeenCalledWith('wasm_quote_failed:wasm_runtime_error', 'active_addon_wasm');
    expect(handle.isInstalled).toBe(false);
  });
});
