import type { PricingBridge } from './pricing-bridge';
import type { CartState, ShadowDiffReport } from './types';

export interface LegacyCartComparisonInput {
  stage: string;
  legacyTotal: number;
  legacyLineTotals?: Record<string, number>;
  cart: CartState;
}

export interface ShadowRunnerDeps {
  tenantId: string;
  workerBase: string;
  pricingBridge: PricingBridge;
  fetchImpl?: typeof fetch;
  scheduleAsync?: (fn: () => void) => void;
}

/**
 * Pure comparison between legacy JS cart totals and Rust WASM V2 quote.
 */
export function compareLegacyAndV2(
  input: LegacyCartComparisonInput,
  pricingBridge: PricingBridge
): ShadowDiffReport {
  const quote = pricingBridge.calculateCart(input.cart);
  if (!quote.ok) {
    return {
      hasDiff: true,
      clientTotal: input.legacyTotal,
      v2Total: -1,
      priceDiff: -1,
      diffFields: [`wasm:${quote.reason}`],
      stage: input.stage,
      errorCode: quote.reason,
      errorMessage: quote.message,
    };
  }

  const diffFields: string[] = [];
  const priceDiff = Math.round((quote.total - input.legacyTotal) * 100) / 100;
  if (Math.abs(priceDiff) > 0.001) {
    diffFields.push('total');
  }

  if (input.legacyLineTotals) {
    for (const [lineId, legacyLineTotal] of Object.entries(input.legacyLineTotals)) {
      const v2Line = quote.lineTotals[lineId];
      if (typeof v2Line !== 'number' || Math.abs(v2Line - legacyLineTotal) > 0.001) {
        diffFields.push(`lineTotals:${lineId}`);
      }
    }
  }

  return {
    hasDiff: diffFields.length > 0,
    clientTotal: input.legacyTotal,
    v2Total: quote.total,
    priceDiff,
    diffFields,
    stage: input.stage,
  };
}

/**
 * Non-blocking silent Shadow Diff Runner. Never throws into the legacy UI and
 * deduplicates repeated identical mismatch reports within the session.
 */
export function createShadowRunner(deps: ShadowRunnerDeps) {
  const sentKeys = new Set<string>();
  const fetchFn = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const schedule =
    deps.scheduleAsync ??
    ((fn: () => void) => {
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(fn);
      } else {
        void Promise.resolve().then(fn);
      }
    });

  function sendTelemetry(report: ShadowDiffReport): void {
    if (!fetchFn) return;
    const dedupKey = `${report.stage}|${report.clientTotal}|${report.v2Total}|${report.diffFields.join(',')}`;
    if (sentKeys.has(dedupKey)) return;
    sentKeys.add(dedupKey);

    const url = `${deps.workerBase.replace(/\/$/, '')}/api/telemetry/checkout-event?tenant_id=${encodeURIComponent(deps.tenantId)}`;
    try {
      void Promise.resolve(
        fetchFn(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            eventType: 'shadow_diff',
            checkoutVersion: 'shadow',
            stage: report.stage,
            clientTotal: report.clientTotal,
            serverTotal: report.v2Total,
            priceDiff: report.priceDiff,
            diffFields: report.diffFields,
            ...(report.errorCode ? { errorCode: report.errorCode } : {}),
            ...(report.errorMessage ? { errorMessage: report.errorMessage } : {}),
          }),
        })
      ).catch(() => {
        // Silent telemetry failure must never affect customer checkout
      });
    } catch {
      // Ignore sync fetch throw
    }
  }

  function observe(input: LegacyCartComparisonInput): void {
    schedule(() => {
      try {
        const report = compareLegacyAndV2(input, deps.pricingBridge);
        if (report.hasDiff) {
          sendTelemetry(report);
        }
      } catch {
        // Strict isolation: shadow runner must never propagate errors
      }
    });
  }

  return {
    observe,
    getReportedCount: () => sentKeys.size,
  };
}
