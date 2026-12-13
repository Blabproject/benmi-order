import { buildCartStateFromLegacySnapshot } from './legacy-shadow-bridge';
import type { PricingBridge } from './pricing-bridge';
import type { CanonicalCatalog } from './types';

export interface ActiveBridgeWindowLike {
  cart?: Record<string, number>;
  customizeData?: Record<string, unknown[]>;
  isAppendMode?: boolean;
  isEditOrderMode?: boolean;
  DetailCheckout?: {
    items?: () => unknown[];
    selections?: () => unknown[];
    prepare?: ((payload: Record<string, unknown>) => Promise<Record<string, unknown>>) & {
      __v2ActiveWrapped?: boolean;
    };
  };
  LinePayCheckout?: {
    blocked?: () => boolean;
    manage?: () => void;
  };
  doSubmitOrderExecution?: ((...args: unknown[]) => Promise<unknown>) & {
    __v2ActiveWrapped?: boolean;
  };
  document?: Document;
}

export interface ActiveCheckoutBridgeDeps {
  win: ActiveBridgeWindowLike;
  tenantId: string;
  workerBase: string;
  catalog: CanonicalCatalog;
  pricingBridge: PricingBridge;
  onTrip: (reason: string, stage: string) => void;
  onPriceDiff?: (info: { stage: string; clientTotal: number; serverTotal: number; priceDiff: number }) => void;
}

export interface AddOnQuoteInput {
  items: unknown[];
  orderSelections?: unknown[];
  legacyTotal: number;
  stage?: string;
}

export interface AddOnQuoteResult {
  total: number;
}

export interface ActiveCheckoutBridgeHandle {
  readonly isSubmitting: boolean;
  readonly isInstalled: boolean;
  quoteAddOnRound(input: AddOnQuoteInput): AddOnQuoteResult | null;
  restoreLegacy(): void;
}

/**
 * Strangler Fig Active Checkout Bridge for Money Path V2:
 * 1. Enriches `DetailCheckout.prepare` with authoritative Rust WASM `expectedRoundTotal`
 *    (covering both cash `/api/create` and `LinePayCheckout.start`).
 * 2. Protects `doSubmitOrderExecution` with an idempotent double-submit lock and
 *    LINE Pay pending-session guard.
 * 3. Automatically trips the Circuit Breaker, restores legacy handlers, and delegates
 *    to legacy on any unexpected V2 bridge exception (zero customer checkout loss).
 */
export function installActiveCheckoutBridge(deps: ActiveCheckoutBridgeDeps): ActiveCheckoutBridgeHandle {
  const { win, catalog, pricingBridge, onTrip, onPriceDiff } = deps;
  const origPrepare = win.DetailCheckout?.prepare;
  const origSubmit = win.doSubmitOrderExecution;

  let installed = true;
  let submitting = false;

  function restoreLegacy(): void {
    if (!installed) return;
    installed = false;
    submitting = false;
    if (win.DetailCheckout && origPrepare && win.DetailCheckout.prepare?.__v2ActiveWrapped) {
      win.DetailCheckout.prepare = origPrepare;
    }
    if (origSubmit && win.doSubmitOrderExecution?.__v2ActiveWrapped) {
      win.doSubmitOrderExecution = origSubmit;
    }
  }

  function tripAndRestore(reason: string, stage: string): void {
    restoreLegacy();
    onTrip(reason, stage);
  }

  if (win.DetailCheckout && typeof origPrepare === 'function' && !origPrepare.__v2ActiveWrapped) {
    const wrappedPrepare = async function (
      this: unknown,
      payload: Record<string, unknown>
    ): Promise<Record<string, unknown>> {
      const prepared = await origPrepare.call(this, payload);
      if (!installed || !prepared || prepared.detailVersion !== 1) {
        return prepared;
      }
      // Keep append & modify modes untouched (v1 contract)
      if (win.isAppendMode || win.isEditOrderMode || prepared.parent_order_key || prepared.order_key) {
        return prepared;
      }

      try {
        const legacyTotal = Number(prepared.total ?? NaN);
        const snapshot = buildCartStateFromLegacySnapshot({
          catalog,
          detailItems: Array.isArray(prepared.items) ? prepared.items : win.DetailCheckout?.items?.(),
          detailSelections: Array.isArray(prepared.orderSelections)
            ? prepared.orderSelections
            : win.DetailCheckout?.selections?.(),
          cart: win.cart,
          customizeData: win.customizeData,
          legacyTotal: Number.isFinite(legacyTotal) ? legacyTotal : 0,
        });

        if (!snapshot) {
          return prepared;
        }

        const quote = pricingBridge.calculateCart(snapshot.cart);
        if (!quote.ok) {
          tripAndRestore(`wasm_quote_failed:${quote.reason}`, 'active_prepare_wasm');
          return prepared;
        }

        if (Number.isFinite(legacyTotal) && Math.abs(quote.total - legacyTotal) > 0.001) {
          onPriceDiff?.({
            stage: 'active_prepare',
            clientTotal: legacyTotal,
            serverTotal: quote.total,
            priceDiff: Math.round((quote.total - legacyTotal) * 100) / 100,
          });
        }

        return {
          ...prepared,
          expectedRoundTotal: quote.total,
          total: quote.total,
        };
      } catch (err) {
        tripAndRestore(err instanceof Error ? err.message : String(err), 'active_prepare_exception');
        return prepared;
      }
    } as NonNullable<ActiveBridgeWindowLike['DetailCheckout']>['prepare'];

    if (wrappedPrepare) {
      wrappedPrepare.__v2ActiveWrapped = true;
      win.DetailCheckout.prepare = wrappedPrepare;
    }
  }

  if (typeof origSubmit === 'function' && !origSubmit.__v2ActiveWrapped) {
    const wrappedSubmit = async function (this: unknown, ...args: unknown[]): Promise<unknown> {
      if (!installed) {
        return origSubmit.apply(this, args);
      }
      if (win.LinePayCheckout?.blocked?.()) {
        win.LinePayCheckout.manage?.();
        return undefined;
      }
      if (submitting) {
        return undefined;
      }

      submitting = true;
      try {
        return await origSubmit.apply(this, args);
      } finally {
        submitting = false;
      }
    } as NonNullable<ActiveBridgeWindowLike['doSubmitOrderExecution']>;

    wrappedSubmit.__v2ActiveWrapped = true;
    win.doSubmitOrderExecution = wrappedSubmit;
  }

  function quoteAddOnRound(input: AddOnQuoteInput): AddOnQuoteResult | null {
    if (!installed) return null;
    try {
      const legacyTotal = Number(input.legacyTotal ?? NaN);
      const snapshot = buildCartStateFromLegacySnapshot({
        catalog,
        detailItems: Array.isArray(input.items) ? input.items : win.DetailCheckout?.items?.(),
        detailSelections: Array.isArray(input.orderSelections)
          ? input.orderSelections
          : win.DetailCheckout?.selections?.(),
        cart: win.cart,
        customizeData: win.customizeData,
        legacyTotal: Number.isFinite(legacyTotal) ? legacyTotal : 0,
      });

      if (!snapshot) {
        return null;
      }

      const quote = pricingBridge.calculateCart(snapshot.cart);
      if (!quote.ok) {
        tripAndRestore(`wasm_quote_failed:${quote.reason}`, 'active_addon_wasm');
        return null;
      }

      if (Number.isFinite(legacyTotal) && Math.abs(quote.total - legacyTotal) > 0.001) {
        onPriceDiff?.({
          stage: input.stage || 'active_addon_submit',
          clientTotal: legacyTotal,
          serverTotal: quote.total,
          priceDiff: Math.round((quote.total - legacyTotal) * 100) / 100,
        });
      }

      return { total: quote.total };
    } catch (err) {
      tripAndRestore(err instanceof Error ? err.message : String(err), 'active_addon_exception');
      return null;
    }
  }

  return {
    get isSubmitting(): boolean {
      return submitting;
    },
    get isInstalled(): boolean {
      return installed;
    },
    quoteAddOnRound,
    restoreLegacy,
  };
}
