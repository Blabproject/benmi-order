import type { Env } from '../types/env';

export const ORDER_EXPIRY_CRON = '0 */6 * * *';

const ACTIVE_ROLLOVER_STATUSES = "('NEW','ACCEPTED','DONE','WAITING_CUSTOMER_CHANGE','WAITING_CUSTOMER_REJECT')";
const TAIPEI_OFFSET_MS = 8 * 3600 * 1000;
const LATE_NIGHT_GRACE_MS = 4 * 3600 * 1000;
const BATCH_LIMIT = 200;

export interface ExpirePastDayOrdersResult {
  expiredCount: number;
  skippedFuturePickup: number;
}

function formatUtcTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
}

export function formatBusinessDateUtc8(ms: number): string {
  const tw = new Date(ms + TAIPEI_OFFSET_MS);
  const y = tw.getUTCFullYear();
  const m = String(tw.getUTCMonth() + 1).padStart(2, '0');
  const d = String(tw.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns true when pickup_time explicitly references today or a future date (YYYY-MM-DD or YYYY/MM/DD),
 * protecting scheduled pre-orders from end-of-day expiry.
 */
export function hasFutureOrTodayPickupDate(pickupTime: string | null | undefined, todayBusinessDate: string): boolean {
  if (!pickupTime) return false;
  const match = String(pickupTime).match(/(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (!match) return false;
  const pickupDate = `${match[1]}-${match[2]}-${match[3]}`;
  return pickupDate >= todayBusinessDate;
}

/**
 * Automatically moves stale active orders from previous business days (UTC+8) to EXPIRED
 * so they appear in History instead of cluttering My Orders Active and cancellation matching.
 *
 * Safety guards:
 * - Only touches active statuses: NEW, ACCEPTED, DONE, WAITING_CUSTOMER_CHANGE, WAITING_CUSTOMER_REJECT.
 * - Requires business_date (or created_at in UTC+8) < today.
 * - Enforces a 4-hour grace period from created_at so late-night orders placed before midnight stay active past 00:00.
 * - Skips scheduled pre-orders whose pickup_time explicitly falls on today or a future date.
 * - D1 trigger cancel_close_terminal_order automatically supersedes any lingering PENDING cancellation request.
 */
export async function expirePastDayOrders(env: Env, nowMs = Date.now()): Promise<ExpirePastDayOrdersResult> {
  if (!env.DB) return { expiredCount: 0, skippedFuturePickup: 0 };

  const todayTwStr = formatBusinessDateUtc8(nowMs);
  const graceCutoffUtc = formatUtcTimestamp(nowMs - LATE_NIGHT_GRACE_MS);

  const candidates = await env.DB.prepare(
    `SELECT tenant_id, key, pickup_time
     FROM orders
     WHERE status IN ${ACTIVE_ROLLOVER_STATUSES}
       AND COALESCE(NULLIF(business_date, ''), date(created_at, '+8 hours')) < ?
       AND created_at <= ?
     ORDER BY created_at ASC
     LIMIT ?`
  )
    .bind(todayTwStr, graceCutoffUtc, BATCH_LIMIT)
    .all<{ tenant_id: string; key: string; pickup_time: string | null }>();

  const rows = candidates.results || [];
  if (!rows.length) return { expiredCount: 0, skippedFuturePickup: 0 };

  let skippedFuturePickup = 0;
  const eligible: Array<{ tenant_id: string; key: string }> = [];
  for (const row of rows) {
    if (hasFutureOrTodayPickupDate(row.pickup_time, todayTwStr)) {
      skippedFuturePickup += 1;
      continue;
    }
    eligible.push({ tenant_id: row.tenant_id, key: row.key });
  }

  if (!eligible.length) return { expiredCount: 0, skippedFuturePickup };

  const statements = eligible.flatMap((row) => [
    env.DB.prepare(
      `UPDATE orders
       SET status = 'EXPIRED', updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
       WHERE tenant_id = ? AND key = ? AND status IN ${ACTIVE_ROLLOVER_STATUSES}`
    ).bind(row.tenant_id, row.key),
    env.DB.prepare(
      `DELETE FROM pending_actions WHERE tenant_id = ? AND order_key = ?`
    ).bind(row.tenant_id, row.key),
  ]);

  const results = await env.DB.batch(statements);
  let expiredCount = 0;
  for (let i = 0; i < results.length; i += 2) {
    expiredCount += results[i]?.meta?.changes || 0;
  }

  if (expiredCount > 0) {
    console.log(
      JSON.stringify({
        event: 'orders_past_day_expired',
        todayBusinessDate: todayTwStr,
        expiredCount,
        skippedFuturePickup,
      })
    );
  }

  return { expiredCount, skippedFuturePickup };
}
