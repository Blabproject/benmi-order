import type { CheckoutV2Mode } from './core/types';
import { isCircuitBreakerTripped, markCircuitBreakerTripped, reportCircuitBreakerTelemetry } from './components/CircuitBreaker';
import { initCustomerMyOrders } from './my-orders';

function hasWebAssemblySupport(): boolean {
  return typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
}

interface BootstrapTenantShape {
  id?: string;
}

interface BootstrapGlobalShape {
  checkoutV2Mode?: CheckoutV2Mode;
  tenant?: BootstrapTenantShape;
}

interface ClientOrderWindow extends Window {
  isStaffOrderMode?: boolean;
  __TENANT_RESOLUTION_FAILED?: boolean;
  WORKER_BASE?: string;
  bootstrapData?: BootstrapGlobalShape;
  cart?: Record<string, number>;
  customizeData?: Record<string, unknown[]>;
  isAppendMode?: boolean;
  isEditOrderMode?: boolean;
  updateTotal?: ((...args: unknown[]) => unknown) & { __shadowWrapped?: boolean };
  doSubmitOrderExecution?: ((...args: unknown[]) => Promise<unknown>) & { __v2ActiveWrapped?: boolean };
  LinePayCheckout?: {
    blocked?: () => boolean;
    manage?: () => void;
  };
  DetailCheckout?: {
    items?: () => unknown[];
    selections?: () => unknown[];
    prepare?: ((payload: Record<string, unknown>) => Promise<Record<string, unknown>>) & {
      __shadowWrapped?: boolean;
      __v2ActiveWrapped?: boolean;
    };
  };
  PricingWasm?: {
    isReady?: boolean;
    readyPromise?: Promise<boolean> | null;
  };
  __ClientOrderV2?: {
    mode: CheckoutV2Mode;
    active: boolean;
    tripped: boolean;
    observeShadowCart?: (input: {
      stage: string;
      legacyTotal: number;
      legacyLineTotals?: Record<string, number>;
      cart: unknown;
    }) => void;
    quoteAddOnRound?: (input: {
      items: unknown[];
      orderSelections?: unknown[];
      legacyTotal: number;
      stage?: string;
    }) => { total: number } | null;
    tripCircuitBreaker?: (reason?: string) => void;
  };
}

function getClientWindow(): ClientOrderWindow | null {
  return typeof window !== 'undefined' ? (window as ClientOrderWindow) : null;
}

function resolveWorkerBase(win: ClientOrderWindow): string {
  return typeof win.WORKER_BASE === 'string' && win.WORKER_BASE ? win.WORKER_BASE : '';
}

async function waitForPricingWasmReady(win: ClientOrderWindow, timeoutMs = 5000): Promise<boolean> {
  if (!hasWebAssemblySupport()) return false;
  if (win.PricingWasm?.isReady) return true;
  const readyPromise = win.PricingWasm?.readyPromise;
  if (!readyPromise) return false;
  try {
    const ok = await Promise.race([
      readyPromise,
      new Promise<boolean>((resolve) => win.setTimeout(() => resolve(false), timeoutMs)),
    ]);
    return Boolean(ok && win.PricingWasm?.isReady);
  } catch {
    return false;
  }
}

async function activateMoneyPathMode(win: ClientOrderWindow, bootstrap: BootstrapGlobalShape): Promise<void> {
  const mode: CheckoutV2Mode = bootstrap.checkoutV2Mode ?? 'off';
  const tenantId = bootstrap.tenant?.id || 'benmi';
  const workerBase = resolveWorkerBase(win);

  if (mode === 'off') {
    win.__ClientOrderV2 = { mode: 'off', active: false, tripped: false };
    return;
  }

  if (isCircuitBreakerTripped(tenantId)) {
    win.__ClientOrderV2 = { mode, active: false, tripped: true };
    return;
  }

  if (mode === 'shadow') {
    const wasmOk = await waitForPricingWasmReady(win);
    if (!wasmOk) {
      win.__ClientOrderV2 = { mode: 'shadow', active: false, tripped: false };
      return;
    }
    const [
      { normalizeBootstrapCatalog },
      { createPricingBridge },
      { createShadowRunner },
      { buildCartStateFromLegacySnapshot },
    ] = await Promise.all([
      import('./core/catalog-normalizer'),
      import('./core/pricing-bridge'),
      import('./core/shadow-runner'),
      import('./core/legacy-shadow-bridge'),
    ]);
    const catalog = normalizeBootstrapCatalog(bootstrap);
    const pricingBridge = createPricingBridge(catalog);
    const runner = createShadowRunner({
      tenantId,
      workerBase,
      pricingBridge,
    });

    const observeLegacyDomSnapshot = (stage: string) => {
      try {
        const totalEl = win.document.getElementById('total-price');
        const rawTotal = totalEl ? Number(String(totalEl.textContent || '').replace(/[^0-9.-]/g, '')) : NaN;
        if (!Number.isFinite(rawTotal)) return;
        const snapshot = buildCartStateFromLegacySnapshot({
          catalog,
          detailItems: win.DetailCheckout?.items?.(),
          detailSelections: win.DetailCheckout?.selections?.(),
          cart: win.cart,
          customizeData: win.customizeData,
          legacyTotal: rawTotal,
        });
        if (snapshot) {
          runner.observe({
            stage,
            legacyTotal: snapshot.legacyTotal,
            cart: snapshot.cart,
          });
        }
      } catch {
        // Strict isolation: shadow snapshot capture must never interfere with legacy UX
      }
    };

    if (typeof win.updateTotal === 'function' && !win.updateTotal.__shadowWrapped) {
      const origUpdateTotal = win.updateTotal;
      const wrappedUpdateTotal = function (this: unknown, ...args: unknown[]) {
        const res = origUpdateTotal.apply(this, args);
        observeLegacyDomSnapshot('legacy_update_total');
        return res;
      } as typeof win.updateTotal;
      wrappedUpdateTotal.__shadowWrapped = true;
      win.updateTotal = wrappedUpdateTotal;
    }

    if (win.DetailCheckout && typeof win.DetailCheckout.prepare === 'function' && !win.DetailCheckout.prepare.__shadowWrapped) {
      const origPrepare = win.DetailCheckout.prepare;
      const wrappedPrepare = function (this: unknown, payload: Record<string, unknown>) {
        observeLegacyDomSnapshot('legacy_checkout_prepare');
        return origPrepare.call(this, payload);
      } as typeof win.DetailCheckout.prepare;
      wrappedPrepare.__shadowWrapped = true;
      win.DetailCheckout.prepare = wrappedPrepare;
    }

    win.__ClientOrderV2 = {
      mode: 'shadow',
      active: false,
      tripped: false,
      observeShadowCart(input) {
        runner.observe(input as Parameters<typeof runner.observe>[0]);
      },
      quoteAddOnRound(input) {
        try {
          const legacyTotal = Number(input.legacyTotal ?? NaN);
          if (!Number.isFinite(legacyTotal)) return null;
          const snapshot = buildCartStateFromLegacySnapshot({
            catalog,
            detailItems: Array.isArray(input.items) ? input.items : win.DetailCheckout?.items?.(),
            detailSelections: Array.isArray(input.orderSelections)
              ? input.orderSelections
              : win.DetailCheckout?.selections?.(),
            cart: win.cart,
            customizeData: win.customizeData,
            legacyTotal,
          });
          if (snapshot) {
            runner.observe({
              stage: input.stage || 'takeaway_addon_submit',
              legacyTotal: snapshot.legacyTotal,
              cart: snapshot.cart,
            });
          }
        } catch {
          // Strict isolation: shadow snapshot capture must never interfere with legacy UX
        }
        return null;
      },
    };
    return;
  }

  const wasmReady = await waitForPricingWasmReady(win);
  if (!wasmReady) {
    markCircuitBreakerTripped(tenantId);
    reportCircuitBreakerTelemetry({
      tenantId,
      workerBase,
      stage: 'boot_wasm_check',
      errorCode: hasWebAssemblySupport() ? 'WASM_INIT_FAILED' : 'WASM_UNSUPPORTED',
      errorMessage: 'WebAssembly pricing engine failed to initialize in browser/WebView',
    });
    win.__ClientOrderV2 = { mode: 'active', active: false, tripped: true };
    return;
  }

  const [{ normalizeBootstrapCatalog }, { createPricingBridge }, { installActiveCheckoutBridge }] = await Promise.all([
    import('./core/catalog-normalizer'),
    import('./core/pricing-bridge'),
    import('./core/active-checkout-bridge'),
  ]);

  const catalog = normalizeBootstrapCatalog(bootstrap);
  const pricingBridge = createPricingBridge(catalog);

  let bridgeHandle: ReturnType<typeof installActiveCheckoutBridge> | null = null;

  const trip = (reason = 'manual_circuit_breaker', stage = 'runtime_bridge') => {
    bridgeHandle?.restoreLegacy();
    markCircuitBreakerTripped(tenantId);
    reportCircuitBreakerTelemetry({
      tenantId,
      workerBase,
      stage,
      errorCode: 'CIRCUIT_BREAKER_TRIPPED',
      errorMessage: reason,
    });
    win.__ClientOrderV2 = {
      mode: 'active',
      active: false,
      tripped: true,
    };
  };

  bridgeHandle = installActiveCheckoutBridge({
    win,
    tenantId,
    workerBase,
    catalog,
    pricingBridge,
    onTrip: trip,
    onPriceDiff(info) {
      try {
        const base = workerBase.replace(/\/$/, '');
        void fetch(`${base}/api/telemetry/checkout-event?tenant_id=${encodeURIComponent(tenantId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            eventType: 'shadow_diff',
            checkoutVersion: 'v2',
            stage: info.stage,
            clientTotal: info.clientTotal,
            serverTotal: info.serverTotal,
            priceDiff: info.priceDiff,
            diffFields: ['total'],
          }),
        }).catch(() => {});
      } catch {
        // Ignore telemetry error
      }
    },
  });

  win.__ClientOrderV2 = {
    mode: 'active',
    active: true,
    tripped: false,
    quoteAddOnRound(input) {
      return bridgeHandle ? bridgeHandle.quoteAddOnRound(input) : null;
    },
    tripCircuitBreaker: trip,
  };
}

export function initClientOrderEntry(): void {
  const win = getClientWindow();
  if (!win) return;
  if (win.isStaffOrderMode || win.__TENANT_RESOLUTION_FAILED) return;

  if (win.bootstrapData && win.bootstrapData.tenant) {
    void activateMoneyPathMode(win, win.bootstrapData);
    return;
  }

  let attempts = 0;
  const maxAttempts = 100;
  const timer = win.setInterval(() => {
    attempts += 1;
    if (win.isStaffOrderMode || win.__TENANT_RESOLUTION_FAILED) {
      win.clearInterval(timer);
      return;
    }
    if (win.bootstrapData && win.bootstrapData.tenant) {
      win.clearInterval(timer);
      void activateMoneyPathMode(win, win.bootstrapData);
      return;
    }
    if (attempts >= maxAttempts) {
      win.clearInterval(timer);
    }
  }, 100);
}

initCustomerMyOrders();
initClientOrderEntry();
