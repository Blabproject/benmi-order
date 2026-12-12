import type { Env } from '../types/env';

export const CHECKOUT_V2_KILL_SWITCH_KEY = 'system:flags:checkout_v2_disabled';

export type CheckoutV2Mode = 'off' | 'shadow' | 'active';

function resolveTenantCandidateMode(features: unknown): CheckoutV2Mode {
  if (!Array.isArray(features)) return 'off';
  if (features.includes('checkout_v2')) return 'active';
  if (features.includes('checkout_v2_shadow')) return 'shadow';
  return 'off';
}

function isKillSwitchEnabled(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

/**
 * Resolves the live Checkout V2 rollout mode for a tenant while enforcing the
 * global KV kill-switch. Fails safe to `'off'` if KV cannot be read.
 */
export async function resolveCheckoutV2Mode(
  env: Pick<Env, 'ORDER_STATE'> | undefined,
  features: unknown
): Promise<CheckoutV2Mode> {
  const candidate = resolveTenantCandidateMode(features);
  if (candidate === 'off') return 'off';

  if (!env?.ORDER_STATE) {
    return candidate;
  }

  try {
    const flag = await env.ORDER_STATE.get(CHECKOUT_V2_KILL_SWITCH_KEY);
    if (isKillSwitchEnabled(flag)) {
      return 'off';
    }
    return candidate;
  } catch (err) {
    console.warn('[CheckoutFlags] Failed to read global kill-switch; defaulting to off:', err);
    return 'off';
  }
}
