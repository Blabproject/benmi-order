import type { Env } from '../../types/env';
import type { TenantContext } from '../../types/tenant';
import { json } from '../../utils/http';
import { getLineToken } from '../line';
import type { CancellationPromptFlexPayload } from '../line/templates/order-cancellation';
import { resolveTenantContext } from '../tenant';
import {
  PROMPT_PUSH_COOLDOWN_SEC,
  PROMPT_PUSH_WINDOW_MS,
  RETRY_WINDOW,
  type CancellationJob,
  type EventRow,
} from './types';

export async function deterministicRetryKey(tenantId: string, eventId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cancel-prompt:${tenantId}:${eventId}`)));
  const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function dispatchJob(env: Env, job: CancellationJob, delaySeconds?: number): Promise<void> {
  // Failed enqueue is recovered from the committed D1 inbox/outbox by cron.
  try {
    if (delaySeconds && delaySeconds > 0) await env.CANCELLATION_QUEUE?.send(job, { delaySeconds });
    else await env.CANCELLATION_QUEUE?.send(job);
  }
  catch { console.error(JSON.stringify({ event: 'cancellation_enqueue_failed', tenantId: job.tenantId, kind: job.kind })); }
}

export async function deliverCancellationPromptFlex(
  env: Env,
  tenant: TenantContext,
  event: EventRow,
  claim: string,
  flex: CancellationPromptFlexPayload,
  allowPushFallback: boolean
): Promise<{ delivered: boolean; method: 'reply' | 'push' | 'cooldown_skipped' | 'expired' | 'no_token' | 'failed' }> {
  const token = await getLineToken(env, tenant);
  if (!token) return { delivered: false, method: 'no_token' };
  const messages = [{ type: 'flex', altText: flex.altText, contents: flex.contents }];

  if (event.reply_token) {
    // Consume the reply token atomically so retries never reuse it.
    await env.DB.prepare('UPDATE cancellation_events SET reply_token=NULL WHERE tenant_id=? AND event_id=? AND claim_id=?')
      .bind(tenant.tenantId, event.event_id, claim).run();
    try {
      const response = await fetch('https://api.line.me/v2/bot/message/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ replyToken: event.reply_token, messages }),
        signal: AbortSignal.timeout(8000),
      });
      const ok = response.ok;
      await response.body?.cancel();
      if (ok) return { delivered: true, method: 'reply' };
    } catch {
      // Fall through to guarded push fallback below if allowed.
    }
  }

  if (!allowPushFallback) return { delivered: false, method: 'failed' };
  if (Date.now() - event.event_at > PROMPT_PUSH_WINDOW_MS) return { delivered: false, method: 'expired' };

  const cooldownKey = `cancel_prompt_push:${tenant.tenantId}:${event.user_id}`;
  try {
    if (await env.ORDER_STATE?.get(cooldownKey)) {
      return { delivered: false, method: 'cooldown_skipped' };
    }
  } catch {
    // If KV read fails, still attempt a single keyed push.
  }

  try {
    const retryKey = await deterministicRetryKey(tenant.tenantId, event.event_id);
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Line-Retry-Key': retryKey,
      },
      body: JSON.stringify({ to: event.user_id, messages }),
      signal: AbortSignal.timeout(8000),
    });
    const accepted = response.ok || (response.status === 409 && !!response.headers.get('x-line-accepted-request-id'));
    await response.body?.cancel();
    if (accepted) {
      try {
        await env.ORDER_STATE?.put(cooldownKey, '1', { expirationTtl: PROMPT_PUSH_COOLDOWN_SEC });
      } catch { /* non-fatal */ }
      return { delivered: true, method: 'push' };
    }
    return { delivered: false, method: 'failed' };
  } catch {
    return { delivered: false, method: 'failed' };
  }
}

export async function deliverCancellationNotification(env: Env, tenantId: string, id: string): Promise<void> {
  const tenant = await resolveTenantContext(tenantId, env);
  if (!tenant) return;
  const claim = crypto.randomUUID(), now = Date.now();
  const row = await env.DB.prepare(`UPDATE cancellation_notifications SET status='sending',claim_id=?,lease_until=?,attempts=attempts+1
    WHERE tenant_id=? AND id=? AND created_at>? AND attempts<6 AND next_attempt_at<=?
    AND (status='pending' OR (status='sending' AND lease_until<?)) RETURNING *`)
    .bind(claim, now + 60000, tenantId, id, now - RETRY_WINDOW, now, now)
    .first<{ request_id: string; user_id: string; message_text: string; retry_key: string; attempts: number; kind: string; reply_token: string | null }>();
  if (!row) return;
  if (row.kind === 'resolved') {
    const acknowledgement = await env.DB.prepare("SELECT id FROM cancellation_notifications WHERE tenant_id=? AND request_id=? AND kind='received' AND status='sending' AND lease_until>?")
      .bind(tenantId, row.request_id, now).first();
    if (acknowledgement) {
      // Do not submit a final result ahead of an acknowledgement already in flight.
      await env.DB.prepare("UPDATE cancellation_notifications SET status='pending',attempts=attempts-1,claim_id=NULL,lease_until=0,next_attempt_at=? WHERE id=? AND tenant_id=? AND claim_id=?")
        .bind(now + 5000, id, tenantId, claim).run();
      try { await env.CANCELLATION_QUEUE?.send({ kind: 'notify', tenantId, id }, { delaySeconds: 5 }); } catch { /* cron recovers the outbox */ }
      return;
    }
  }
  let accepted = false, retryable = true, permanentError = false;
  try {
    const token = await getLineToken(env, tenant);
    if (!token) { permanentError = true; throw new Error('LINE token unavailable'); }
    if (row.kind === 'received') {
      const request = await env.DB.prepare('SELECT status FROM order_cancellation_requests WHERE id=? AND tenant_id=?').bind(row.request_id, tenantId).first<{ status: string }>();
      if (request?.status !== 'PENDING') {
        await env.DB.prepare("UPDATE cancellation_notifications SET status='failed',claim_id=NULL,lease_until=0,last_error='Request already closed' WHERE id=? AND tenant_id=? AND claim_id=?")
          .bind(id, tenantId, claim).run();
        return;
      }
    }
    const messages = [{ type: 'text', text: row.message_text }];
    if (row.reply_token) {
      // Consume the token once; later recovery only retries the keyed push.
      await env.DB.prepare('UPDATE cancellation_notifications SET reply_token=NULL WHERE tenant_id=? AND id=? AND claim_id=?').bind(tenantId, id, claim).run();
      const response = await fetch('https://api.line.me/v2/bot/message/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ replyToken: row.reply_token, messages }),
        signal: AbortSignal.timeout(8000),
      });
      accepted = response.ok;
      await response.body?.cancel();
    }
    if (!accepted) {
      const response = await fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Line-Retry-Key': row.retry_key },
        body: JSON.stringify({ to: row.user_id, messages }),
        signal: AbortSignal.timeout(8000),
      });
      accepted = response.ok || (response.status === 409 && !!response.headers.get('x-line-accepted-request-id'));
      retryable = response.status === 429 || response.status >= 500;
      await response.body?.cancel();
    }
  } catch { retryable = !permanentError; }
  await env.DB.prepare(`UPDATE cancellation_notifications SET status=?,claim_id=NULL,lease_until=0,next_attempt_at=?,last_error=? WHERE id=? AND tenant_id=? AND claim_id=?`)
    .bind(accepted ? 'sent' : (!retryable || row.attempts >= 6 ? 'failed' : 'pending'), Date.now() + Math.min(30000 * 2 ** row.attempts, 1800000), accepted ? null : 'LINE notification not accepted', id, tenantId, claim).run();
}

export async function retryCancellationNotification(_request: Request, env: Env, tenant: TenantContext | null, id: string): Promise<Response> {
  if (!tenant) return json({ error: 'Unknown tenant' }, 404);
  const row = await env.DB.prepare(`UPDATE cancellation_notifications SET status='pending',attempts=0,next_attempt_at=0 WHERE tenant_id=? AND request_id=? AND kind='resolved' AND status='failed' AND created_at>? RETURNING id`)
    .bind(tenant.tenantId, id, Date.now() - RETRY_WINDOW).first<{ id: string }>();
  if (!row) return json({ error: 'Notification cannot be retried' }, 409);
  await dispatchJob(env, { kind: 'notify', tenantId: tenant.tenantId, id: row.id });
  return json({ success: true }, 202);
}
