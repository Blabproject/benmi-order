import { buildEffectiveOrderSelections, buildEffectivePortionGroups } from './wire-serializer';
import type { CanonicalCatalog, CartState, PortionSelection, RustWasmOptionCatalog } from './types';
import { toWasmOptionCatalog } from './catalog-normalizer';

export interface RustRoundCalcOutput {
  total: number;
  discount: number;
  items: Array<{
    lineId?: string;
    itemId?: string;
    unitPrice?: number;
    subtotal: number;
  }>;
  groups: unknown[];
}

export interface WasmBindings {
  is_wasm_ready?: () => boolean;
  calculate_round_total: (catalog: RustWasmOptionCatalog, input: unknown) => RustRoundCalcOutput;
}

export interface CartPriceQuote {
  ok: true;
  total: number;
  subtotal: number;
  discount: number;
  orderExtra: number;
  lineTotals: Record<string, number>;
}

export interface PortionPriceQuote {
  ok: true;
  basePrice: number;
  extra: number;
  subtotal: number;
}

export interface PricingFailure {
  ok: false;
  reason: 'wasm_unsupported' | 'wasm_not_ready' | 'wasm_runtime_error';
  message: string;
}

export interface PricingBridge {
  readonly ready: boolean;
  readonly wasmCatalog: RustWasmOptionCatalog;
  calculateCart(cart: CartState): CartPriceQuote | PricingFailure;
  calculatePortion(itemId: string, portion: PortionSelection): PortionPriceQuote | PricingFailure;
}

export function isWasmSupported(): boolean {
  return typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
}

/**
 * Resolves the active WASM bindings from either an explicit injection (for Node
 * Golden Corpus tests) or the browser `window.PricingWasm` runtime loaded by
 * `js/client-pricing-wasm.js`.
 */
export function resolveWasmBindings(injected?: WasmBindings | null): WasmBindings | null {
  if (injected && typeof injected.calculate_round_total === 'function') {
    if (typeof injected.is_wasm_ready === 'function' && !injected.is_wasm_ready()) {
      return null;
    }
    return injected;
  }

  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      PricingWasm?: {
        isReady?: boolean;
        calculateRoundTotal?: (catalog: RustWasmOptionCatalog, input: unknown) => RustRoundCalcOutput;
      };
    };
    if (win.PricingWasm?.isReady && typeof win.PricingWasm.calculateRoundTotal === 'function') {
      return {
        is_wasm_ready: () => Boolean(win.PricingWasm?.isReady),
        calculate_round_total: win.PricingWasm.calculateRoundTotal,
      };
    }
  }
  return null;
}

/**
 * Single authoritative client-side pricing engine backed strictly by Rust WASM.
 * Never duplicates pricing math in JS: if WASM is missing or fails, returns
 * `PricingFailure` so the Circuit Breaker can fall back safely to legacy.
 */
export function createPricingBridge(catalog: CanonicalCatalog, injectedBindings?: WasmBindings | null): PricingBridge {
  const wasmCatalog = toWasmOptionCatalog(catalog);
  const bindings = resolveWasmBindings(injectedBindings);

  return {
    get ready(): boolean {
      return isWasmSupported() && resolveWasmBindings(bindings) !== null;
    },
    wasmCatalog,
    calculateCart(cart: CartState): CartPriceQuote | PricingFailure {
      if (!isWasmSupported()) {
        return { ok: false, reason: 'wasm_unsupported', message: 'WebAssembly unavailable' };
      }
      const active = resolveWasmBindings(bindings);
      if (!active) {
        return { ok: false, reason: 'wasm_not_ready', message: 'Pricing WASM not initialized' };
      }
      if (cart.lines.length === 0) {
        return { ok: true, total: 0, subtotal: 0, discount: 0, orderExtra: 0, lineTotals: {} };
      }

      try {
        const roundItems = cart.lines.map((line) => ({
          lineId: line.lineId,
          itemId: line.itemId,
          quantity: line.quantity,
          portionNotes: line.portions.map((p) => p.note),
          bundleSelections: {
            portions: line.portions.map((p) => ({
              groups: buildEffectivePortionGroups(catalog, line.itemId, p.groups, { padRequiredDefaults: true }),
            })),
          },
        }));
        const orderSelections = buildEffectiveOrderSelections(catalog, cart.orderSelections);
        const result = active.calculate_round_total(wasmCatalog, {
          items: roundItems,
          orderSelections,
        });

        const lineTotals: Record<string, number> = {};
        let itemsSubtotal = 0;
        roundItems.forEach((it, idx) => {
          const calcLine = result.items[idx];
          if (calcLine) {
            lineTotals[it.lineId] = calcLine.subtotal;
            itemsSubtotal += calcLine.subtotal;
          }
        });

        const discount = Number(result.discount || 0);
        const total = Number(result.total || 0);
        const orderExtra = Math.max(0, Math.round((total - (itemsSubtotal - discount)) * 100) / 100);

        return {
          ok: true,
          total,
          subtotal: Math.round(itemsSubtotal * 100) / 100,
          discount,
          orderExtra,
          lineTotals,
        };
      } catch (err) {
        return {
          ok: false,
          reason: 'wasm_runtime_error',
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },
    calculatePortion(itemId: string, portion: PortionSelection): PortionPriceQuote | PricingFailure {
      if (!isWasmSupported()) {
        return { ok: false, reason: 'wasm_unsupported', message: 'WebAssembly unavailable' };
      }
      const active = resolveWasmBindings(bindings);
      if (!active) {
        return { ok: false, reason: 'wasm_not_ready', message: 'Pricing WASM not initialized' };
      }

      try {
        const result = active.calculate_round_total(wasmCatalog, {
          items: [
            {
              lineId: 'portion_preview',
              itemId,
              quantity: 1,
              bundleSelections: {
                portions: [
                  {
                    groups: buildEffectivePortionGroups(catalog, itemId, portion.groups, {
                      padRequiredDefaults: true,
                    }),
                  },
                ],
              },
            },
          ],
          orderSelections: [],
        });
        const first = result.items[0];
        if (!first) {
          return { ok: false, reason: 'wasm_runtime_error', message: 'Empty WASM item response' };
        }
        const basePrice = Number(first.unitPrice ?? 0);
        const subtotal = Number(first.subtotal ?? 0);
        const extra = Math.max(0, Math.round((subtotal - basePrice) * 100) / 100);
        return { ok: true, basePrice, extra, subtotal };
      } catch (err) {
        return {
          ok: false,
          reason: 'wasm_runtime_error',
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}
