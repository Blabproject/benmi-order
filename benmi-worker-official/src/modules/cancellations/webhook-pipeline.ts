import type { Env } from '../../types/env';
import { resolveTenantOrderPrefix, type TenantContext } from '../../types/tenant';
import { cancellationRegex, regexDecision, CLASSIFIER_VERSION, classifyCancellation, type CancellationDecision } from '../cancellation-intent';
import { handleLineEvents, normalizeLineText } from '../line';
import { buildCancellationPromptFlexMessage } from '../line/templates/order-cancellation';
import { resolveTenantContext } from '../tenant';
import { deliverCancellationNotification, deliverCancellationPromptFlex, dispatchJob } from './delivery';
import {
  ACTIVE,
  RETRY_WINDOW,
  cancellationReference,
  customerText,
  errorCode,
  getCancellationConfig,
  type CancellationJob,
  type EventRow,
} from './types';

async function resumeOrdinaryMessage(env: Env, event: EventRow, tenant: TenantContext) {
  // Consume each durable event once; never run both routers concurrently.
  const continuations: Promise<unknown>[] = [];
  await handleLineEvents({
    events: [{
      type: 'message', webhookEventId: event.event_id, timestamp: event.event_at,
      source: { type: 'user', userId: event.user_id }, replyToken: event.reply_token,
      message: { type: 'text', id: event.message_id, text: event.message_text },
    }],
  }, env, { waitUntil(p: Promise<unknown>) { continuations.push(p); } } as ExecutionContext, tenant, false, true);
  await Promise.all(continuations);
}

async function finishEvent(env: Env, event: EventRow, status: string) {
  await env.DB.prepare('UPDATE cancellation_events SET status=?,reply_token=NULL,claim_id=NULL,lease_until=0 WHERE tenant_id=? AND event_id=? AND claim_id=?')
    .bind(status, event.tenant_id, event.event_id, event.claim_id).run();
}

/** Returns true when this event has been durably routed to the new flow. */
export async function receiveCancellationEvent(
  env: Env,
  tenant: TenantContext,
  event: { webhookEventId?: string; timestamp?: number; replyToken?: string; message: { id?: string; text: string }; source: { userId: string } },
  ctx: ExecutionContext
): Promise<boolean> {
  const config = await getCancellationConfig(env, tenant.tenantId);
  if (!config.enabled) return false;
  const normalizedText = normalizeLineText(event.message.text || '');
  if (!normalizedText.trim()) return false;
  if (await env.DB.prepare('SELECT message_id FROM cancellation_unsent_messages WHERE tenant_id=? AND user_id=? AND message_id=?')
    .bind(tenant.tenantId, event.source.userId, event.message.id || '').first()) return true;
  const hard = cancellationRegex(normalizedText);
  const eventId = event.webhookEventId || event.message.id;
  if (!eventId || !event.message.id) return false;
  const existing = await env.DB.prepare('SELECT status FROM cancellation_events WHERE tenant_id=? AND event_id=?')
    .bind(tenant.tenantId, eventId).first<{ status: string }>();
  if (existing) return true;
  const at = Number.isFinite(event.timestamp) ? Number(event.timestamp) : Date.now();
  const reference = cancellationReference(normalizedText);
  const refDisplayKeys = reference
    ? Array.from(new Set([
      reference,
      ...(/^\d{4}-[DT]\d{3,}$/i.test(reference) ? [`${resolveTenantOrderPrefix(tenant, tenant.tenantId)}${reference}`] : []),
    ]))
    : [];
  const refFilter = reference
    ? `AND (key=? OR order_id=? OR UPPER(display_key) IN (${refDisplayKeys.map(() => 'UPPER(?)').join(',')}))`
    : '';
  // Capture the candidate at receipt time: delayed AI must never choose a newer order.
  const candidates = await env.DB.prepare(`SELECT key,display_key,status FROM orders WHERE tenant_id=? AND user_id=?
    AND status IN ${ACTIVE} AND unixepoch(created_at) <= CAST(? / 1000 AS INTEGER)
    ${refFilter}
    ORDER BY unixepoch(created_at) DESC,rowid DESC LIMIT 2`).bind(tenant.tenantId, event.source.userId, at,
    ...(reference ? [reference, reference, ...refDisplayKeys] : [])).all<{ key: string; display_key: string; status: string }>();
  if (!candidates.results.length || (reference && candidates.results.length !== 1)) {
    if (reference && hard !== 'not_cancel' && /(?:hủy|huy|取消|cancel)/iu.test(normalizedText)) {
      const { replyText } = await import('../line');
      await replyText(event.replyToken || '', customerText(tenant, 'invalid', ''), env, tenant);
      return true;
    }
    return false;
  }
  const candidate = candidates.results[0];
  const pending = await env.DB.prepare("SELECT id FROM order_cancellation_requests WHERE tenant_id=? AND order_key=? AND status='PENDING'")
    .bind(tenant.tenantId, candidate.key).first<{ id: string }>();
  if ((hard === 'not_cancel' || hard === 'still_wanted') && !pending) return false;
  const decision: CancellationDecision | null = hard !== 'unknown' ? regexDecision(hard, !!pending) : null;
  await env.DB.prepare(`INSERT OR IGNORE INTO cancellation_events
    (tenant_id,event_id,message_id,user_id,order_key,selected_latest,message_text,event_at,reply_token,decision_json,next_attempt_at,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(tenant.tenantId, eventId, event.message.id, event.source.userId, candidate.key,
    !reference && candidates.results.length > 1 ? 1 : 0, normalizedText, at, event.replyToken || null,
    decision ? JSON.stringify(decision) : null, Date.now(), Date.now()).run();
  if (decision) {
    ctx.waitUntil(processCancellationEvent(env, tenant.tenantId, eventId));
  } else if (env.CANCELLATION_INLINE_FAST_PATH !== 'false' && typeof ctx?.waitUntil === 'function') {
    // Run Clef 2 inline to answer within the free LINE replyToken window; delayed queue job recovers if interrupted.
    ctx.waitUntil(processCancellationEvent(env, tenant.tenantId, eventId));
    await dispatchJob(env, { kind: 'classify', tenantId: tenant.tenantId, id: eventId }, 10);
  } else {
    await dispatchJob(env, { kind: 'classify', tenantId: tenant.tenantId, id: eventId });
  }
  return true;
}

export async function processCancellationEvent(env: Env, tenantId: string, eventId: string): Promise<void> {
  const claim = crypto.randomUUID(), now = Date.now();
  const event = await env.DB.prepare(`UPDATE cancellation_events SET status='processing',claim_id=?,lease_until=?,attempts=attempts+1
    WHERE tenant_id=? AND event_id=? AND (status='pending' OR (status='processing' AND lease_until<?))
    RETURNING *`).bind(claim, now + 60000, tenantId, eventId, now).first<EventRow>();
  if (!event) return;
  try {
    const tenant = await resolveTenantContext(tenantId, env);
    const config = await getCancellationConfig(env, tenantId);
    const order = await env.DB.prepare(`SELECT key,order_id,status,display_key,pickup_time,order_content,total_amount FROM orders WHERE tenant_id=? AND key=? AND user_id=? AND status IN ${ACTIVE}`)
      .bind(tenantId, event.order_key, event.user_id)
      .first<{ key: string; order_id?: string | null; status: string; display_key: string; pickup_time?: string | null; order_content?: string; total_amount?: number }>();
    if (!tenant || !config.enabled || !order || !event.message_text) {
      await finishEvent(env, event, 'ignored');
      return;
    }
    const open = await env.DB.prepare("SELECT id FROM order_cancellation_requests WHERE tenant_id=? AND order_key=? AND status='PENDING'")
      .bind(tenantId, event.order_key).first<{ id: string }>();
    const history = open ? await env.DB.prepare(`SELECT message_text,event_at FROM cancellation_request_messages
      WHERE tenant_id=? AND request_id=? AND unsent=0 AND message_text!=''
      AND (event_at<? OR (event_at=? AND event_id<?)) ORDER BY event_at DESC,event_id DESC LIMIT 3`)
      .bind(tenantId, open.id, event.event_at, event.event_at, eventId).all<{ message_text: string; event_at: number }>() : { results: [] };
    let decision: CancellationDecision;
    try {
      decision = event.decision_json ? JSON.parse(event.decision_json) : await classifyCancellation(event.message_text, order.status, config, env, tenant, {
        pending: !!open,
        history: history.results.reverse(),
        orderDetails: {
          order_content: order.order_content,
          total_amount: order.total_amount,
          display_key: order.display_key,
        },
      });
      // Compatibility for durable jobs written by the previous deployment.
      if (!decision.intent) decision.intent = decision.clarity === 'unavailable' ? 'unavailable' : decision.clarity === 'none'
        ? cancellationRegex(event.message_text) === 'not_cancel' && open ? 'withdraw_cancel' : 'other'
        : decision.clarity === 'clear' ? 'cancel' : 'possible_cancel';
    } catch (error) {
      if (event.attempts < 3) throw error;
      decision = {
        source: 'unavailable', probability: null, clarity: 'unavailable', intent: 'unavailable',
        classifierVersion: CLASSIFIER_VERSION, reasonCode: 'classifier_unavailable',
      };
    }
    await env.DB.prepare('UPDATE cancellation_events SET decision_json=? WHERE tenant_id=? AND event_id=? AND claim_id=?')
      .bind(JSON.stringify(decision), tenantId, eventId, claim).run();
    const stillOwned = await env.DB.prepare("SELECT event_id FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing'")
      .bind(tenantId, eventId, claim).first();
    if (!stillOwned) return; // A LINE unsend can invalidate a job while AI is running.
    console.log(JSON.stringify({
      event: 'cancellation_classified', tenantId, intent: decision.intent, source: decision.source, scores: decision.scores,
      probability: decision.probability, classifierVersion: decision.classifierVersion, reasonCode: decision.reasonCode,
      processingMs: Date.now() - now, webhookToClassificationMs: Date.now() - event.event_at,
    }));
    if (decision.intent === 'unavailable') {
      await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO cancellation_technical_alerts(id,tenant_id,event_id,order_key,error_code,created_at)
          SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(crypto.randomUUID(), tenantId, eventId, event.order_key, 'CLASSIFIER_UNAVAILABLE', Date.now(), tenantId, eventId, claim),
        env.DB.prepare("UPDATE cancellation_events SET status='dead',reply_token=NULL,claim_id=NULL,lease_until=0 WHERE tenant_id=? AND event_id=? AND claim_id=?")
          .bind(tenantId, eventId, claim),
      ]);
      console.warn(JSON.stringify({ event: 'cancellation_technical_alert', tenantId, classifierVersion: CLASSIFIER_VERSION, reason: 'CLASSIFIER_UNAVAILABLE' }));
      await resumeOrdinaryMessage(env, event, tenant);
      return;
    }
    if (decision.intent === 'other' || decision.intent === 'withdraw_cancel' && !open) {
      await finishEvent(env, event, 'ignored');
      await resumeOrdinaryMessage(env, event, tenant);
      return;
    }
    if (decision.intent === 'withdraw_cancel' && open) {
      // Never release a hold automatically. A late event cannot overwrite a newer intent.
      await env.DB.batch([
        env.DB.prepare(`UPDATE order_cancellation_requests SET customer_withdrew=CASE WHEN ? > latest_event_at OR (?=latest_event_at AND ?>latest_event_id) THEN 1 ELSE customer_withdrew END,
          decision_json=CASE WHEN ? > latest_event_at OR (?=latest_event_at AND ?>latest_event_id) THEN ? ELSE decision_json END,
          latest_event_id=CASE WHEN ? > latest_event_at OR (?=latest_event_at AND ?>latest_event_id) THEN ? ELSE latest_event_id END,
          latest_event_at=MAX(latest_event_at,?),version=version+1,updated_at=?
          WHERE tenant_id=? AND id=? AND status='PENDING'
          AND EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(event.event_at, event.event_at, eventId, event.event_at, event.event_at, eventId, JSON.stringify(decision),
            event.event_at, event.event_at, eventId, eventId, event.event_at, now, tenantId, open.id, tenantId, eventId, claim),
        env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
          SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE tenant_id=? AND id=? AND status='PENDING'
          AND EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(tenantId, eventId, event.message_id, event.message_text, event.event_at, JSON.stringify(decision), tenantId, open.id, tenantId, eventId, claim),
        env.DB.prepare("UPDATE cancellation_events SET status='done',reply_token=NULL,claim_id=NULL,lease_until=0 WHERE tenant_id=? AND event_id=? AND claim_id=?")
          .bind(tenantId, eventId, claim),
      ]);
      return;
    }
    if (open) {
      // Follow-up cancellation chat on an already-PENDING order stays attached to the POS thread.
      const clarity = decision.clarity;
      await env.DB.batch([
        env.DB.prepare(`UPDATE order_cancellation_requests SET
            source=CASE WHEN (?>latest_event_at OR (?=latest_event_at AND ?>latest_event_id)) THEN ? ELSE source END,
            probability=CASE WHEN (?>latest_event_at OR (?=latest_event_at AND ?>latest_event_id)) THEN ? ELSE probability END,
            clarity=CASE WHEN (?>latest_event_at OR (?=latest_event_at AND ?>latest_event_id)) THEN ? ELSE clarity END,
            customer_withdrew=CASE WHEN (?>latest_event_at OR (?=latest_event_at AND ?>latest_event_id)) THEN 0 ELSE customer_withdrew END,
            decision_json=CASE WHEN (?>latest_event_at OR (?=latest_event_at AND ?>latest_event_id)) THEN ? ELSE decision_json END,
            latest_event_id=CASE WHEN (?>latest_event_at OR (?=latest_event_at AND ?>latest_event_id)) THEN ? ELSE latest_event_id END,
            latest_event_at=MAX(latest_event_at,?),updated_at=?,version=version+1
          WHERE tenant_id=? AND id=? AND status='PENDING'
          AND EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(
            event.event_at, event.event_at, eventId, decision.source,
            event.event_at, event.event_at, eventId, decision.probability,
            event.event_at, event.event_at, eventId, clarity,
            event.event_at, event.event_at, eventId,
            event.event_at, event.event_at, eventId, JSON.stringify(decision),
            event.event_at, event.event_at, eventId, eventId,
            event.event_at, now,
            tenantId, open.id, tenantId, eventId, claim
          ),
        env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
          SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE tenant_id=? AND id=? AND status='PENDING'
          AND EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(tenantId, eventId, event.message_id, event.message_text, event.event_at, JSON.stringify(decision), tenantId, open.id, tenantId, eventId, claim),
      ]);
      const pendingFlex = buildCancellationPromptFlexMessage({
        tenantCtx: tenant,
        mode: 'pending',
        order: {
          key: order.key,
          orderId: order.order_id || order.key,
          displayKey: order.display_key,
          pickupTime: order.pickup_time,
          total: order.total_amount,
          status: order.status,
        },
      });
      // Follow-up on an already-PENDING request only uses free reply; no paid push.
      const delivery = await deliverCancellationPromptFlex(env, tenant, event, claim, pendingFlex, false);
      await finishEvent(env, event, 'done');
      console.log(JSON.stringify({ event: 'cancellation_followup_attached', tenantId, source: decision.source, clarity, probability: decision.probability, intent: decision.intent, deliveryMethod: delivery.method, classifierVersion: decision.classifierVersion, latencyMs: Date.now() - now }));
      return;
    }

    // Two-step customer confirmation flow: do NOT hold the order or alert POS until the customer confirms in My Orders.
    const activeOrdersResult = await env.DB.prepare(`SELECT key,order_id,display_key,status,pickup_time,total_amount
      FROM orders WHERE tenant_id=? AND user_id=? AND status IN ${ACTIVE} AND (source IS NULL OR source<>'staff')
      ORDER BY unixepoch(created_at) DESC,rowid DESC LIMIT 20`)
      .bind(tenantId, event.user_id)
      .all<{ key: string; order_id?: string | null; display_key: string; status: string; pickup_time?: string | null; total_amount?: number }>();
    const activeOrders = activeOrdersResult.results.length
      ? activeOrdersResult.results
      : [{ key: order.key, order_id: order.order_id || order.key, display_key: order.display_key, status: order.status, pickup_time: order.pickup_time, total_amount: order.total_amount }];
    const matchedTarget = activeOrders.find(o => o.key === event.order_key);
    const useSingle = activeOrders.length === 1 || (!event.selected_latest && Boolean(matchedTarget));
    const targetOrder = matchedTarget || activeOrders[0];
    const promptFlex = buildCancellationPromptFlexMessage({
      tenantCtx: tenant,
      mode: useSingle ? 'single' : 'multiple',
      order: {
        key: targetOrder.key,
        orderId: targetOrder.order_id || targetOrder.key,
        displayKey: targetOrder.display_key,
        pickupTime: targetOrder.pickup_time,
        total: targetOrder.total_amount,
        status: targetOrder.status,
      },
      activeCount: activeOrders.length,
    });
    const delivery = await deliverCancellationPromptFlex(env, tenant, event, claim, promptFlex, true);
    await finishEvent(env, event, 'done');
    console.log(JSON.stringify({ event: 'cancellation_prompt_sent', tenantId, mode: useSingle ? 'single' : 'multiple', activeCount: activeOrders.length, deliveryMethod: delivery.method, source: decision.source, clarity: decision.clarity, probability: decision.probability, scores: decision.scores, intent: decision.intent, classifierVersion: decision.classifierVersion, reasonCode: decision.reasonCode, latencyMs: Date.now() - now, webhookToPromptMs: Date.now() - event.event_at }));
  } catch (error) {
    await env.DB.prepare("UPDATE cancellation_events SET status='pending',claim_id=NULL,lease_until=0,next_attempt_at=? WHERE tenant_id=? AND event_id=? AND claim_id=?")
      .bind(Date.now() + 30000, tenantId, eventId, claim).run();
    console.error(JSON.stringify({ event: 'cancellation_processing_failed', tenantId, reason: errorCode(error) }));
    throw error;
  }
}

export async function unsendCancellationMessage(env: Env, tenantId: string, userId: string, messageId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO cancellation_unsent_messages(tenant_id,user_id,message_id,created_at) VALUES(?,?,?,?)').bind(tenantId, userId, messageId, Date.now()),
    env.DB.prepare("UPDATE cancellation_events SET message_text='',reply_token=NULL,status=CASE WHEN status IN ('pending','processing') THEN 'ignored' ELSE status END WHERE tenant_id=? AND user_id=? AND message_id=?").bind(tenantId, userId, messageId),
    env.DB.prepare(`UPDATE cancellation_request_messages SET message_text='',unsent=1 WHERE tenant_id=? AND message_id=?
      AND request_id IN (SELECT id FROM order_cancellation_requests WHERE tenant_id=? AND user_id=?)`).bind(tenantId, messageId, tenantId, userId),
    env.DB.prepare(`UPDATE order_cancellation_requests SET version=version+1,updated_at=? WHERE tenant_id=? AND user_id=? AND id IN
      (SELECT request_id FROM cancellation_request_messages WHERE tenant_id=? AND message_id=?)`).bind(Date.now(), tenantId, userId, tenantId, messageId),
  ]);
}

export async function processCancellationQueue(batch: MessageBatch<CancellationJob>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      const job = message.body;
      if (!job || typeof job.id !== 'string' || typeof job.tenantId !== 'string' || !['classify', 'notify'].includes(job.kind)) { message.ack(); continue; }
      if (job.kind === 'classify') await processCancellationEvent(env, job.tenantId, job.id);
      else await deliverCancellationNotification(env, job.tenantId, job.id);
      message.ack();
    } catch { message.retry({ delaySeconds: 30 }); }
  }
}

export async function recoverCancellations(env: Env): Promise<void> {
  const now = Date.now();
  const events = await env.DB.prepare(`SELECT tenant_id,event_id FROM cancellation_events WHERE (status='pending' AND next_attempt_at<=?) OR (status='processing' AND lease_until<?) ORDER BY created_at LIMIT 30`)
    .bind(now, now).all<{ tenant_id: string; event_id: string }>();
  for (const row of events.results) {
    try { await processCancellationEvent(env, row.tenant_id, row.event_id); } catch { /* durable retry on next cron */ }
  }
  await env.DB.prepare("UPDATE cancellation_notifications SET status='failed',last_error='Retry window exhausted' WHERE status IN ('pending','sending') AND created_at<=?").bind(now - RETRY_WINDOW).run();
  const notifications = await env.DB.prepare(`SELECT id,tenant_id FROM cancellation_notifications WHERE (status='pending' AND next_attempt_at<=?) OR (status='sending' AND lease_until<?) ORDER BY created_at LIMIT 30`)
    .bind(now, now).all<{ id: string; tenant_id: string }>();
  for (const row of notifications.results) await deliverCancellationNotification(env, row.tenant_id, row.id);
  await env.DB.prepare(`UPDATE cancellation_request_messages SET message_text='' WHERE message_text!='' AND request_id IN
    (SELECT id FROM order_cancellation_requests WHERE status!='PENDING' AND resolved_at<?)`)
    .bind(now - 30 * 86400000).run();
  await env.DB.prepare("UPDATE cancellation_events SET message_text='',reply_token=NULL WHERE status IN ('done','ignored','dead') AND created_at<? AND message_text!=''").bind(now - 86400000).run();
  await env.DB.prepare('DELETE FROM cancellation_technical_alerts WHERE acknowledged_at IS NOT NULL AND acknowledged_at<?').bind(now - 30 * 86400000).run();
  await env.DB.prepare('DELETE FROM cancellation_unsent_messages WHERE created_at<?').bind(now - 30 * 86400000).run();
}
