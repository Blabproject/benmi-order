import type { Env } from '../types/env';
import { hasDbTable } from './operating-shifts';

export const ORDER_EXPIRY_CRON = '0 */6 * * *';

const ACTIVE_ROLLOVER_STATUSES = "('NEW','ACCEPTED','DONE','WAITING_CUSTOMER_CHANGE','WAITING_CUSTOMER_REJECT')";
const TAIPEI_OFFSET_MS = 8 * 3600 * 1000;
const LATE_NIGHT_GRACE_MS = 4 * 3600 * 1000;
const BATCH_LIMIT = 200;

export interface ExpirePastDayOrdersResult {
  expiredCount: number;
  skippedFuturePickup: number;
  failedCount: number;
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
  if (!env.DB) return { expiredCount: 0, skippedFuturePickup: 0, failedCount: 0 };

  const todayTwStr = formatBusinessDateUtc8(nowMs);
  const graceCutoffUtc = formatUtcTimestamp(nowMs - LATE_NIGHT_GRACE_MS);
  const hasLifecycleTable = await hasDbTable(env.DB, 'tenant_lifecycle');
  const activeTenantGuard = hasLifecycleTable
    ? `AND NOT EXISTS (SELECT 1 FROM tenant_lifecycle tl WHERE tl.tenant_id = o.tenant_id AND tl.state <> 'active')`
    : '';

  const candidates = await env.DB.prepare(
    `SELECT o.tenant_id, o.key, o.pickup_time
     FROM orders o
     WHERE o.status IN ${ACTIVE_ROLLOVER_STATUSES}
       AND COALESCE(NULLIF(o.business_date, ''), date(o.created_at, '+8 hours')) < ?
       AND o.created_at <= ?
       ${activeTenantGuard}
     ORDER BY o.created_at ASC
     LIMIT ?`
  )
    .bind(todayTwStr, graceCutoffUtc, BATCH_LIMIT)
    .all<{ tenant_id: string; key: string; pickup_time: string | null }>();

  const rows = candidates.results || [];
  if (!rows.length) return { expiredCount: 0, skippedFuturePickup: 0, failedCount: 0 };

  let skippedFuturePickup = 0;
  const eligible: Array<{ tenant_id: string; key: string }> = [];
  for (const row of rows) {
    if (hasFutureOrTodayPickupDate(row.pickup_time, todayTwStr)) {
      skippedFuturePickup += 1;
      continue;
    }
    eligible.push({ tenant_id: row.tenant_id, key: row.key });
  }

  if (!eligible.length) return { expiredCount: 0, skippedFuturePickup, failedCount: 0 };

  const buildOrderStatements = (row: { tenant_id: string; key: string }) => [
    env.DB.prepare(
      `UPDATE orders
       SET status = 'EXPIRED',
           revision = COALESCE(revision, 0) + 1,
           updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
       WHERE tenant_id = ? AND key = ? AND status IN ${ACTIVE_ROLLOVER_STATUSES}`
    ).bind(row.tenant_id, row.key),
    env.DB.prepare(
      `DELETE FROM pending_actions WHERE tenant_id = ? AND order_key = ?`
    ).bind(row.tenant_id, row.key),
  ];

  let expiredCount = 0;
  let failedCount = 0;
  try {
    const results = await env.DB.batch(eligible.flatMap(buildOrderStatements));
    for (let i = 0; i < results.length; i += 2) {
      expiredCount += results[i]?.meta?.changes || 0;
    }
  } catch (batchError) {
    console.warn(
      JSON.stringify({
        event: 'orders_past_day_expire_batch_fallback',
        todayBusinessDate: todayTwStr,
        eligibleCount: eligible.length,
        error: batchError instanceof Error ? batchError.message : String(batchError),
      })
    );
    for (const row of eligible) {
      try {
        const results = await env.DB.batch(buildOrderStatements(row));
        expiredCount += results[0]?.meta?.changes || 0;
      } catch (rowError) {
        failedCount += 1;
        console.error(
          JSON.stringify({
            event: 'orders_past_day_expire_row_failed',
            tenantId: row.tenant_id,
            orderKey: row.key,
            error: rowError instanceof Error ? rowError.message : String(rowError),
          })
        );
      }
    }
  }

  if (expiredCount > 0 || failedCount > 0) {
    console.log(
      JSON.stringify({
        event: 'orders_past_day_expired',
        todayBusinessDate: todayTwStr,
        expiredCount,
        skippedFuturePickup,
        failedCount,
      })
    );
  }

  return { expiredCount, skippedFuturePickup, failedCount };
}
