import type { TenantContext } from '../types/tenant';
import { json } from '../utils/http';

const MAX_BODY_BYTES = 4096;
const EVENT_TYPES = new Set(['shadow_diff', 'circuit_breaker_tripped', 'checkout_funnel_error']);
const CHECKOUT_VERSIONS = new Set(['v1', 'v2', 'shadow']);

function safeText(value: unknown, limit: number): string | null {
  if (typeof value !== 'string') return null;
  return value
    .replace(/Bearer\s+[^\s"&]+/gi, 'Bearer [redacted]')
    .replace(/((?:access_token|id_token|refresh_token)=)[^\s&"]+/gi, '$1[redacted]')
    .slice(0, limit);
}

function safeFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function safeDiffFields(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (out.length >= 10) break;
    const text = safeText(item, 64);
    if (text) out.push(text);
  }
  return out;
}

/**
 * Records bounded, sanitized telemetry events from the Money Path V2 shadow
 * runner, client circuit breaker, and checkout funnel.
 */
export async function recordCheckoutTelemetryEvent(
  request: Request,
  tenantCtx?: Pick<TenantContext, 'tenantId'> | null
): Promise<Response> {
  if (!tenantCtx) return json({ error: 'Unknown or inactive tenant' }, 404);
  const reader = request.body?.getReader();
  if (!reader) return json({ error: 'Missing telemetry payload' }, 400);

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return json({ error: 'Telemetry payload too large' }, 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid payload');
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid telemetry payload' }, 400);
  }

  if (
    typeof payload.eventType !== 'string' ||
    !EVENT_TYPES.has(payload.eventType) ||
    typeof payload.checkoutVersion !== 'string' ||
    !CHECKOUT_VERSIONS.has(payload.checkoutVersion)
  ) {
    return json({ error: 'Invalid telemetry fields' }, 400);
  }

  const logEntry = {
    event: 'checkout_v2_telemetry',
    tenantId: tenantCtx.tenantId,
    eventType: payload.eventType,
    checkoutVersion: payload.checkoutVersion,
    stage: safeText(payload.stage, 64),
    correlationId: safeText(payload.correlationId, 96),
    clientTotal: safeFiniteNumber(payload.clientTotal),
    serverTotal: safeFiniteNumber(payload.serverTotal),
    priceDiff: safeFiniteNumber(payload.priceDiff),
    diffFields: safeDiffFields(payload.diffFields),
    errorCode: safeText(payload.errorCode, 64),
    errorMessage: safeText(payload.errorMessage, 500),
    receivedAt: new Date().toISOString(),
  };

  if (payload.eventType === 'shadow_diff') {
    console.warn(JSON.stringify(logEntry));
  } else {
    console.error(JSON.stringify(logEntry));
  }

  return json({ success: true }, 202, { 'Cache-Control': 'no-store' });
}
