import OrderCode from '../../../js/order-code.js';
import type { Env } from '../types/env';
import { resolveTenantOrderPrefix, type TenantContext } from '../types/tenant';
import { json, corsHeaders } from '../utils/http';
import { cancellationRegex, regexDecision, CLASSIFIER_VERSION, classifyCancellation, type CancellationDecision } from './cancellation-intent';
import { resolveTenantContext } from './tenant';
import { getLineToken, handleLineEvents, normalizeLineText } from './line';
import { buildCancellationPromptFlexMessage, type CancellationPromptFlexPayload } from './line/templates/order-cancellation';

export interface CancellationJob { kind: 'classify' | 'notify'; tenantId: string; id: string }
interface CancellationConfig { enabled: boolean; review: number; clear: number }
interface EventRow {
  tenant_id: string; event_id: string; message_id: string; user_id: string; order_key: string;
  message_text: string; reply_token: string | null; event_at: number; selected_latest: number;
  attempts: number; claim_id: string; decision_json: string | null;
}
interface RequestRow {
  id: string; tenant_id: string; order_key: string; user_id: string; clarity: string;
  status: string; version: number; created_at: number; updated_at: number; latest_event_at: number;
  selected_latest: number; resolution_reason: string;
}
const ACTIVE = "('NEW','ACCEPTED','DONE','WAITING_CUSTOMER_CHANGE','WAITING_CUSTOMER_REJECT')";
const ACTIVE_STATUSES = new Set(['NEW', 'ACCEPTED', 'DONE', 'WAITING_CUSTOMER_CHANGE', 'WAITING_CUSTOMER_REJECT']);
const RETRY_WINDOW = 23 * 3600000;
const PROMPT_PUSH_WINDOW_MS = 15 * 60 * 1000;
const PROMPT_PUSH_COOLDOWN_SEC = 180;
const CHAT_CONTEXT_WINDOW_MS = 30 * 60 * 1000;
const ALLOWED_REASON_CODES = new Set(['wrong_item', 'duplicate_order', 'cannot_pickup', 'other', '']);
const errorCode = (error: unknown) => error instanceof Error ? error.message.startsWith('CANCELLATION_') ? error.message : 'PROCESSING_ERROR' : 'PROCESSING_ERROR';

export type CustomerCancellationStatus = 'NONE' | 'PENDING' | 'DECLINED' | 'APPROVED' | 'DISMISSED' | 'SUPERSEDED';
export interface CustomerCancellationSummary {
  status: 'PENDING' | 'DECLINED';
  customerWithdrew: boolean;
  resolutionReason: string;
}
export interface CustomerOrderCancellationState {
  enabled: boolean;
  canCancel: boolean;
  canWithdraw: boolean;
  status: CustomerCancellationStatus;
  customerWithdrew: boolean;
  resolutionReason: string;
  requestedAt: number | null;
  resolvedAt: number | null;
}

const privateJson = (data: unknown, status = 200) => json(data, status, { 'Cache-Control': 'private, no-store' });

function formatReasonLabel(reasonCode: string, locale: string | undefined): string {
  if (locale === 'vi') {
    switch (reasonCode) {
      case 'wrong_item': return 'Đặt nhầm món';
      case 'duplicate_order': return 'Đặt trùng đơn';
      case 'cannot_pickup': return 'Không kịp qua lấy';
      case 'other': return 'Lý do khác';
      default: return '';
    }
  }
  if (locale === 'en') {
    switch (reasonCode) {
      case 'wrong_item': return 'Wrong items';
      case 'duplicate_order': return 'Duplicate order';
      case 'cannot_pickup': return 'Cannot pick up';
      case 'other': return 'Other';
      default: return '';
    }
  }
  switch (reasonCode) {
    case 'wrong_item': return '點錯品項';
    case 'duplicate_order': return '重複下單';
    case 'cannot_pickup': return '臨時無法取餐';
    case 'other': return '其他原因';
    default: return '';
  }
}

function formatCustomerCancelMessage(reasonCode: string, note: string, locale: string | undefined): string {
  const reasonLabel = formatReasonLabel(reasonCode, locale);
  if (locale === 'vi') {
    const parts: string[] = [];
    if (reasonLabel) parts.push(`Lý do: ${reasonLabel}`);
    if (note) parts.push(`Ghi chú: ${note}`);
    return parts.length ? `Khách yêu cầu hủy trên trang Đơn của tôi (${parts.join(' · ')})` : 'Khách gửi yêu cầu hủy từ trang Đơn của tôi.';
  }
  if (locale === 'en') {
    const parts: string[] = [];
    if (reasonLabel) parts.push(`Reason: ${reasonLabel}`);
    if (note) parts.push(`Note: ${note}`);
    return parts.length ? `Customer requested cancellation on My Orders (${parts.join(' · ')})` : 'Customer requested cancellation on My Orders.';
  }
  const parts: string[] = [];
  if (reasonLabel) parts.push(`原因：${reasonLabel}`);
  if (note) parts.push(`備註：${note}`);
  return parts.length ? `顧客於訂單頁面申請取消（${parts.join(' · ')}）` : '顧客透過訂單頁面申請取消。';
}

function formatCustomerWithdrawMessage(locale: string | undefined): string {
  if (locale === 'vi') return 'Khách đã chọn giữ lại đơn trên trang Đơn của tôi (chờ quán xác nhận).';
  if (locale === 'en') return 'Customer chose to keep this order on My Orders (awaiting store confirmation).';
  return '顧客已於訂單頁面選擇保留訂單，請店家確認後繼續製作。';
}

async function deterministicRetryKey(tenantId: string, eventId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cancel-prompt:${tenantId}:${eventId}`)));
  const hex = Array.from(digest.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function getCancellationConfig(env: Env, tenantId: string): Promise<CancellationConfig> {
  if (env.CANCELLATION_ENGINE_ENABLED !== 'true') return { enabled: false, review: .6, clear: .9 };
  const row = await env.DB.prepare(`SELECT cancellation_detection_enabled enabled,cancellation_review_threshold review,
    cancellation_clear_threshold clear FROM tenant_config WHERE tenant_id=? AND is_active=1`).bind(tenantId).first<{enabled:number;review:number;clear:number}>();
  return { enabled: row?.enabled === 1, review: row?.review ?? .6, clear: row?.clear ?? .9 };
}

export function cancellationReference(text: string): string | null {
  return text.match(/#([\p{L}\p{N}][\p{L}\p{N}_-]{2,80})/iu)?.[1]
    || text.match(/\b(?:[0-9a-f]{8}-[0-9a-f-]{27}|[A-Z0-9]{0,6}\d{4}-[DT]\d{3,4})\b/i)?.[0] || null;
}

function customerText(tenant: TenantContext, kind: string, displayKey: string, reason = ''): string {
  const vi = tenant.locale === 'vi';
  const code = displayKey ? OrderCode.format(displayKey) : '';
  if (kind === 'invalid') return vi ? 'Không tìm thấy đơn đang hoạt động khớp mã bạn gửi. Vui lòng kiểm tra lại mã đơn.' : '找不到與您提供編號相符的進行中訂單，請確認訂單編號。';
  if (kind === 'clear') return vi ? `Đã chuyển yêu cầu hủy đơn #${code} tới quán. Đơn chưa được hủy; vui lòng chờ quán xác nhận.` : `已將訂單 #${code} 的取消申請轉交店家。訂單尚未取消，請等候店家確認。`;
  if (kind === 'review') return vi ? `Đã chuyển tin nhắn của bạn tới quán để kiểm tra đơn #${code}.` : `已將您的訊息轉交店家，確認訂單 #${code} 的需求。`;
  if (kind === 'APPROVED') return vi ? `Quán đã xác nhận hủy đơn #${code}.` : `店家已確認取消訂單 #${code}。`;
  return vi ? `Quán chưa thể hủy đơn #${code} vì ${reason}.` : `店家無法取消訂單 #${code}，原因：${reason}。`;
}

async function dispatchJob(env: Env, job: CancellationJob, delaySeconds?: number): Promise<void> {
  // Failed enqueue is recovered from the committed D1 inbox/outbox by cron.
  try {
    if (delaySeconds && delaySeconds > 0) await env.CANCELLATION_QUEUE?.send(job, { delaySeconds });
    else await env.CANCELLATION_QUEUE?.send(job);
  }
  catch { console.error(JSON.stringify({ event: 'cancellation_enqueue_failed', tenantId: job.tenantId, kind: job.kind })); }
}

async function deliverCancellationPromptFlex(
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

/** Returns true when this event has been durably routed to the new flow. */
export async function receiveCancellationEvent(
  env: Env, tenant: TenantContext, event: { webhookEventId?: string; timestamp?: number; replyToken?: string; message: { id?: string; text: string }; source: { userId: string } },
  ctx: ExecutionContext
): Promise<boolean> {
  const config = await getCancellationConfig(env, tenant.tenantId);
  if (!config.enabled) return false;
  const normalizedText = normalizeLineText(event.message.text || '');
  if (!normalizedText.trim()) return false;
  if (await env.DB.prepare('SELECT message_id FROM cancellation_unsent_messages WHERE tenant_id=? AND user_id=? AND message_id=?')
    .bind(tenant.tenantId,event.source.userId,event.message.id || '').first()) return true;
  const hard = cancellationRegex(normalizedText);
  const eventId = event.webhookEventId || event.message.id;
  if (!eventId || !event.message.id) return false;
  const existing = await env.DB.prepare('SELECT status FROM cancellation_events WHERE tenant_id=? AND event_id=?')
    .bind(tenant.tenantId, eventId).first<{status:string}>();
  if (existing) return true;
  const at = Number.isFinite(event.timestamp) ? Number(event.timestamp) : Date.now();
  const reference = cancellationReference(normalizedText);
  const refDisplayKeys = reference
    ? Array.from(new Set([
        reference,
        ...(/^\d{4}-[DT]\d{3,}$/i.test(reference) ? [`${resolveTenantOrderPrefix(tenant, tenant.tenantId)}${reference}`] : [])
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
      ...(reference ? [reference, reference, ...refDisplayKeys] : [])).all<{key:string;display_key:string;status:string}>();
  if (!candidates.results.length || (reference && candidates.results.length !== 1)) {
    if (reference && hard !== 'not_cancel' && /(?:hủy|huy|取消|cancel)/iu.test(normalizedText)) {
      const { replyText } = await import('./line');
      await replyText(event.replyToken || '', customerText(tenant, 'invalid', ''), env, tenant);
      return true;
    }
    return false;
  }
  const candidate = candidates.results[0];
  const pending = await env.DB.prepare("SELECT id FROM order_cancellation_requests WHERE tenant_id=? AND order_key=? AND status='PENDING'")
    .bind(tenant.tenantId,candidate.key).first<{id:string}>();
  if ((hard === 'not_cancel' || hard === 'still_wanted') && !pending) return false;
  const decision: CancellationDecision | null = hard !== 'unknown' ? regexDecision(hard, !!pending) : null;
  await env.DB.prepare(`INSERT OR IGNORE INTO cancellation_events
    (tenant_id,event_id,message_id,user_id,order_key,selected_latest,message_text,event_at,reply_token,decision_json,next_attempt_at,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(tenant.tenantId,eventId,event.message.id,event.source.userId,candidate.key,
      !reference && candidates.results.length > 1 ? 1 : 0,normalizedText,at,event.replyToken || null,
      decision ? JSON.stringify(decision) : null,Date.now(),Date.now()).run();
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
    RETURNING *`).bind(claim,now+60000,tenantId,eventId,now).first<EventRow>();
  if (!event) return;
  try {
    const tenant = await resolveTenantContext(tenantId,env);
    const config = await getCancellationConfig(env,tenantId);
    const order = await env.DB.prepare(`SELECT key,order_id,status,display_key,pickup_time,order_content,total_amount FROM orders WHERE tenant_id=? AND key=? AND user_id=? AND status IN ${ACTIVE}`)
      .bind(tenantId,event.order_key,event.user_id).first<{key:string;order_id?:string|null;status:string;display_key:string;pickup_time?:string|null;order_content?:string;total_amount?:number}>();
    if (!tenant || !config.enabled || !order || !event.message_text) {
      await finishEvent(env,event,'ignored'); return;
    }
    const open = await env.DB.prepare("SELECT id FROM order_cancellation_requests WHERE tenant_id=? AND order_key=? AND status='PENDING'")
      .bind(tenantId,event.order_key).first<{id:string}>();
    const history = open ? await env.DB.prepare(`SELECT message_text,event_at FROM cancellation_request_messages
      WHERE tenant_id=? AND request_id=? AND unsent=0 AND message_text!=''
      AND (event_at<? OR (event_at=? AND event_id<?)) ORDER BY event_at DESC,event_id DESC LIMIT 3`)
      .bind(tenantId,open.id,event.event_at,event.event_at,eventId).all<{message_text:string;event_at:number}>() : {results:[]};
    let decision: CancellationDecision;
    try {
      decision = event.decision_json ? JSON.parse(event.decision_json) : await classifyCancellation(event.message_text,order.status,config,env,tenant,
        {
          pending: !!open,
          history: history.results.reverse(),
          orderDetails: {
            order_content: order.order_content,
            total_amount: order.total_amount,
            display_key: order.display_key
          }
        });
      // Compatibility for durable jobs written by the previous deployment.
      if (!decision.intent) decision.intent = decision.clarity==='unavailable' ? 'unavailable' : decision.clarity==='none'
        ? cancellationRegex(event.message_text)==='not_cancel' && open ? 'withdraw_cancel' : 'other'
        : decision.clarity==='clear' ? 'cancel' : 'possible_cancel';
    } catch (error) {
      if (event.attempts < 3) throw error;
      decision = {source:'unavailable',probability:null,clarity:'unavailable',intent:'unavailable',
        classifierVersion:CLASSIFIER_VERSION,reasonCode:'classifier_unavailable'};
    }
    await env.DB.prepare('UPDATE cancellation_events SET decision_json=? WHERE tenant_id=? AND event_id=? AND claim_id=?')
      .bind(JSON.stringify(decision),tenantId,eventId,claim).run();
    const stillOwned=await env.DB.prepare("SELECT event_id FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing'")
      .bind(tenantId,eventId,claim).first();
    if (!stillOwned) return; // A LINE unsend can invalidate a job while AI is running.
    console.log(JSON.stringify({event:'cancellation_classified',tenantId,intent:decision.intent,source:decision.source,scores:decision.scores,
      probability:decision.probability,classifierVersion:decision.classifierVersion,reasonCode:decision.reasonCode,
      processingMs:Date.now()-now,webhookToClassificationMs:Date.now()-event.event_at}));
    if (decision.intent === 'unavailable') {
      await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO cancellation_technical_alerts(id,tenant_id,event_id,order_key,error_code,created_at)
          SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(crypto.randomUUID(),tenantId,eventId,event.order_key,'CLASSIFIER_UNAVAILABLE',Date.now(),tenantId,eventId,claim),
        env.DB.prepare("UPDATE cancellation_events SET status='dead',reply_token=NULL,claim_id=NULL,lease_until=0 WHERE tenant_id=? AND event_id=? AND claim_id=?")
          .bind(tenantId,eventId,claim)
      ]);
      console.warn(JSON.stringify({event:'cancellation_technical_alert',tenantId,classifierVersion:CLASSIFIER_VERSION,reason:'CLASSIFIER_UNAVAILABLE'}));
      await resumeOrdinaryMessage(env,event,tenant);
      return;
    }
    if (decision.intent === 'other' || decision.intent === 'withdraw_cancel' && !open) {
      await finishEvent(env,event,'ignored');
      await resumeOrdinaryMessage(env,event,tenant);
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
          .bind(event.event_at,event.event_at,eventId,event.event_at,event.event_at,eventId,JSON.stringify(decision),
            event.event_at,event.event_at,eventId,eventId,event.event_at,now,tenantId,open.id,tenantId,eventId,claim),
        env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
          SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE tenant_id=? AND id=? AND status='PENDING'
          AND EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(tenantId,eventId,event.message_id,event.message_text,event.event_at,JSON.stringify(decision),tenantId,open.id,tenantId,eventId,claim),
        env.DB.prepare("UPDATE cancellation_events SET status='done',reply_token=NULL,claim_id=NULL,lease_until=0 WHERE tenant_id=? AND event_id=? AND claim_id=?")
          .bind(tenantId,eventId,claim)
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
            event.event_at,event.event_at,eventId,decision.source,
            event.event_at,event.event_at,eventId,decision.probability,
            event.event_at,event.event_at,eventId,clarity,
            event.event_at,event.event_at,eventId,
            event.event_at,event.event_at,eventId,JSON.stringify(decision),
            event.event_at,event.event_at,eventId,eventId,
            event.event_at,now,
            tenantId,open.id,tenantId,eventId,claim
          ),
        env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
          SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE tenant_id=? AND id=? AND status='PENDING'
          AND EXISTS(SELECT 1 FROM cancellation_events WHERE tenant_id=? AND event_id=? AND claim_id=? AND status='processing')`)
          .bind(tenantId,eventId,event.message_id,event.message_text,event.event_at,JSON.stringify(decision),tenantId,open.id,tenantId,eventId,claim),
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
      console.log(JSON.stringify({event:'cancellation_followup_attached',tenantId,source:decision.source,clarity,probability:decision.probability,intent:decision.intent,deliveryMethod:delivery.method,classifierVersion:decision.classifierVersion,latencyMs:Date.now()-now}));
      return;
    }

    // Two-step customer confirmation flow: do NOT hold the order or alert POS until the customer confirms in My Orders.
    const activeOrdersResult = await env.DB.prepare(`SELECT key,order_id,display_key,status,pickup_time,total_amount
      FROM orders WHERE tenant_id=? AND user_id=? AND status IN ${ACTIVE} AND (source IS NULL OR source<>'staff')
      ORDER BY unixepoch(created_at) DESC,rowid DESC LIMIT 20`)
      .bind(tenantId, event.user_id)
      .all<{key:string;order_id?:string|null;display_key:string;status:string;pickup_time?:string|null;total_amount?:number}>();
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
    console.log(JSON.stringify({event:'cancellation_prompt_sent',tenantId,mode:useSingle?'single':'multiple',activeCount:activeOrders.length,deliveryMethod:delivery.method,source:decision.source,clarity:decision.clarity,probability:decision.probability,scores:decision.scores,intent:decision.intent,classifierVersion:decision.classifierVersion,reasonCode:decision.reasonCode,latencyMs:Date.now()-now,webhookToPromptMs:Date.now()-event.event_at}));
  } catch (error) {
    await env.DB.prepare("UPDATE cancellation_events SET status='pending',claim_id=NULL,lease_until=0,next_attempt_at=? WHERE tenant_id=? AND event_id=? AND claim_id=?")
      .bind(Date.now()+30000,tenantId,eventId,claim).run();
    console.error(JSON.stringify({event:'cancellation_processing_failed',tenantId,reason:errorCode(error)}));
    throw error;
  }
}

async function resumeOrdinaryMessage(env:Env,event:EventRow,tenant:TenantContext) {
  // Consume each durable event once; never run both routers concurrently.
  const continuations: Promise<unknown>[] = [];
  await handleLineEvents({events:[{type:'message',webhookEventId:event.event_id,timestamp:event.event_at,
    source:{type:'user',userId:event.user_id},replyToken:event.reply_token,message:{type:'text',id:event.message_id,text:event.message_text}}]},
    env,{waitUntil(p:Promise<unknown>){ continuations.push(p); }} as ExecutionContext,tenant,false,true);
  await Promise.all(continuations);
}

async function finishEvent(env:Env,event:EventRow,status:string) {
  await env.DB.prepare('UPDATE cancellation_events SET status=?,reply_token=NULL,claim_id=NULL,lease_until=0 WHERE tenant_id=? AND event_id=? AND claim_id=?')
    .bind(status,event.tenant_id,event.event_id,event.claim_id).run();
}

export async function getCancellationRequests(request:Request,env:Env,tenant:TenantContext|null):Promise<Response> {
  if (!tenant) return json({error:'Unknown tenant'},404);
  const revision = await env.DB.prepare('SELECT revision FROM cancellation_feed_versions WHERE tenant_id=?').bind(tenant.tenantId).first<{revision:number}>();
  const etag = `"cancellation-${revision?.revision || 0}"`;
  // Cloudflare compression can weaken an ETag. If-None-Match uses weak comparison.
  const matches = request.headers.get('if-none-match')?.split(',').some(tag => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag);
  if (matches) return new Response(null,{status:304,headers:{...corsHeaders(),ETag:etag,'Cache-Control':'no-store'}});
  const rows = await env.DB.prepare(`SELECT r.*,o.display_key,o.customer_name,o.pickup_time,o.status order_status,o.total_amount,o.order_content,o.dining_option,o.table_number,
    (SELECT status FROM cancellation_notifications WHERE request_id=r.id AND kind='resolved') notification_status
    FROM order_cancellation_requests r JOIN orders o ON o.key=r.order_key AND o.tenant_id=r.tenant_id
    WHERE r.tenant_id=? AND (r.status='PENDING' OR r.updated_at>?) ORDER BY (r.status='PENDING') DESC,r.created_at LIMIT 300`)
    .bind(tenant.tenantId,Date.now()-86400000).all<RequestRow>();
  const messages = await env.DB.prepare(`SELECT m.request_id,m.message_id,m.message_text,m.event_at,m.unsent,m.decision_json FROM cancellation_request_messages m
    JOIN order_cancellation_requests r ON r.id=m.request_id WHERE r.tenant_id=? AND (r.status='PENDING' OR r.updated_at>?) ORDER BY m.event_at,m.event_id`)
    .bind(tenant.tenantId,Date.now()-86400000).all<{request_id:string;message_text:string;event_at:number;unsent:number}>();
  const alerts = await env.DB.prepare(`SELECT a.id,a.order_key,a.error_code,a.created_at,o.display_key
    FROM cancellation_technical_alerts a JOIN orders o ON o.key=a.order_key AND o.tenant_id=a.tenant_id
    WHERE a.tenant_id=? AND a.acknowledged_at IS NULL ORDER BY a.created_at DESC LIMIT 300`).bind(tenant.tenantId).all();
  return json({technicalAlerts:alerts.results,revision:revision?.revision || 0,requests:rows.results.map(row=>({...row,messages:messages.results.filter(m=>m.request_id===row.id)}))},200,{ETag:etag,'Cache-Control':'no-store'});
}

export async function acknowledgeCancellationAlert(_request:Request,env:Env,tenant:TenantContext|null,id:string):Promise<Response> {
  if (!tenant) return json({error:'Unknown tenant'},404);
  const alert=await env.DB.prepare('SELECT id FROM cancellation_technical_alerts WHERE tenant_id=? AND id=?').bind(tenant.tenantId,id).first();
  if (!alert) return json({error:'Alert not found'},404);
  await env.DB.prepare('UPDATE cancellation_technical_alerts SET acknowledged_at=? WHERE tenant_id=? AND id=? AND acknowledged_at IS NULL')
    .bind(Date.now(),tenant.tenantId,id).run();
  return json({success:true},200,{'Cache-Control':'no-store'});
}

export async function resolveCancellationRequest(request:Request,env:Env,tenant:TenantContext|null,id:string):Promise<Response> {
  if (!tenant) return json({error:'Unknown tenant'},404);
  const input = await request.json().catch(()=>null) as {decision?:string;expected_version?:number;reason?:string}|null;
  if (!input || !['APPROVED','DECLINED','DISMISSED'].includes(input.decision || '') || !Number.isInteger(input.expected_version) || Number(input.expected_version)<1) return json({error:'Invalid decision'},400);
  const reason = typeof input.reason==='string' ? input.reason.trim() : '';
  if (reason.length>500 || (input.decision==='DECLINED' && !reason)) return json({error:'Reason required (maximum 500 characters)'},400);
  const row = await env.DB.prepare(`SELECT r.*,o.display_key FROM order_cancellation_requests r JOIN orders o ON o.key=r.order_key AND o.tenant_id=r.tenant_id
    WHERE r.id=? AND r.tenant_id=?`).bind(id,tenant.tenantId).first<RequestRow & {display_key:string}>();
  if (!row) return json({error:'Request not found'},404);
  const token = crypto.randomUUID(), now=Date.now();
  const statements = [env.DB.prepare(`UPDATE order_cancellation_requests SET status=?,resolution_reason=?,resolution_token=?,resolved_at=?,updated_at=?,version=version+1
    WHERE id=? AND tenant_id=? AND status='PENDING' AND version=? AND EXISTS(SELECT 1 FROM orders WHERE key=order_key AND tenant_id=? AND status IN ${ACTIVE})`)
    .bind(input.decision,reason,token,now,now,id,tenant.tenantId,input.expected_version,tenant.tenantId)];
  if (input.decision==='APPROVED') {
    statements.push(env.DB.prepare(`UPDATE orders SET status='REJECTED',reason=?,revision=CASE WHEN source='staff' THEN revision+1 ELSE revision END,updated_at=strftime('%Y-%m-%d %H:%M:%f','now')
      WHERE tenant_id=? AND key=? AND EXISTS(SELECT 1 FROM order_cancellation_requests WHERE id=? AND resolution_token=?)`)
      .bind(tenant.locale==='vi'?'Khách yêu cầu hủy':'顧客申請取消',tenant.tenantId,row.order_key,id,token));
    statements.push(env.DB.prepare(`DELETE FROM pending_actions WHERE tenant_id=? AND order_key=? AND EXISTS(SELECT 1 FROM order_cancellation_requests WHERE id=? AND resolution_token=?)`)
      .bind(tenant.tenantId,row.order_key,id,token));
  }
  if (input.decision!=='DISMISSED') statements.push(env.DB.prepare(`INSERT OR IGNORE INTO cancellation_notifications(id,tenant_id,request_id,user_id,kind,message_text,retry_key,created_at)
    SELECT id||':resolved',tenant_id,id,user_id,'resolved',?,?,? FROM order_cancellation_requests WHERE id=? AND resolution_token=?`)
    .bind(customerText(tenant,input.decision!,row.display_key,reason),crypto.randomUUID(),now,id,token));
  const results=await env.DB.batch(statements);
  if (!results[0].meta.changes) return json({error:'Request changed or already resolved',code:'CANCELLATION_CONFLICT'},409);
  if (input.decision!=='DISMISSED') await dispatchJob(env,{kind:'notify',tenantId:tenant.tenantId,id:id+':resolved'});
  return json({success:true,status:input.decision},200,{'Cache-Control':'no-store'});
}

export async function unsendCancellationMessage(env:Env,tenantId:string,userId:string,messageId:string):Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO cancellation_unsent_messages(tenant_id,user_id,message_id,created_at) VALUES(?,?,?,?)').bind(tenantId,userId,messageId,Date.now()),
    env.DB.prepare("UPDATE cancellation_events SET message_text='',reply_token=NULL,status=CASE WHEN status IN ('pending','processing') THEN 'ignored' ELSE status END WHERE tenant_id=? AND user_id=? AND message_id=?").bind(tenantId,userId,messageId),
    env.DB.prepare(`UPDATE cancellation_request_messages SET message_text='',unsent=1 WHERE tenant_id=? AND message_id=?
      AND request_id IN (SELECT id FROM order_cancellation_requests WHERE tenant_id=? AND user_id=?)`).bind(tenantId,messageId,tenantId,userId),
    env.DB.prepare(`UPDATE order_cancellation_requests SET version=version+1,updated_at=? WHERE tenant_id=? AND user_id=? AND id IN
      (SELECT request_id FROM cancellation_request_messages WHERE tenant_id=? AND message_id=?)`).bind(Date.now(),tenantId,userId,tenantId,messageId)
  ]);
}

export async function deliverCancellationNotification(env:Env,tenantId:string,id:string):Promise<void> {
  const tenant=await resolveTenantContext(tenantId,env);
  if (!tenant) return;
  const claim=crypto.randomUUID(),now=Date.now();
  const row=await env.DB.prepare(`UPDATE cancellation_notifications SET status='sending',claim_id=?,lease_until=?,attempts=attempts+1
    WHERE tenant_id=? AND id=? AND created_at>? AND attempts<6 AND next_attempt_at<=?
    AND (status='pending' OR (status='sending' AND lease_until<?)) RETURNING *`)
    .bind(claim,now+60000,tenantId,id,now-RETRY_WINDOW,now,now).first<{request_id:string;user_id:string;message_text:string;retry_key:string;attempts:number;kind:string;reply_token:string|null}>();
  if (!row) return;
  if (row.kind==='resolved') {
    const acknowledgement=await env.DB.prepare("SELECT id FROM cancellation_notifications WHERE tenant_id=? AND request_id=? AND kind='received' AND status='sending' AND lease_until>?")
      .bind(tenantId,row.request_id,now).first();
    if (acknowledgement) {
      // Do not submit a final result ahead of an acknowledgement already in flight.
      await env.DB.prepare("UPDATE cancellation_notifications SET status='pending',attempts=attempts-1,claim_id=NULL,lease_until=0,next_attempt_at=? WHERE id=? AND tenant_id=? AND claim_id=?")
        .bind(now+5000,id,tenantId,claim).run();
      try {await env.CANCELLATION_QUEUE?.send({kind:'notify',tenantId,id},{delaySeconds:5});} catch { /* cron recovers the outbox */ }
      return;
    }
  }
  let accepted=false,retryable=true,permanentError=false;
  try {
    const token=await getLineToken(env,tenant);
    if (!token) { permanentError=true; throw new Error('LINE token unavailable'); }
    if (row.kind==='received') {
      const request=await env.DB.prepare('SELECT status FROM order_cancellation_requests WHERE id=? AND tenant_id=?').bind(row.request_id,tenantId).first<{status:string}>();
      if (request?.status!=='PENDING') {
        await env.DB.prepare("UPDATE cancellation_notifications SET status='failed',claim_id=NULL,lease_until=0,last_error='Request already closed' WHERE id=? AND tenant_id=? AND claim_id=?")
          .bind(id,tenantId,claim).run(); return;
      }
    }
    const messages=[{type:'text',text:row.message_text}];
    if (row.reply_token) {
      // Consume the token once; later recovery only retries the keyed push.
      await env.DB.prepare('UPDATE cancellation_notifications SET reply_token=NULL WHERE tenant_id=? AND id=? AND claim_id=?').bind(tenantId,id,claim).run();
      const response=await fetch('https://api.line.me/v2/bot/message/reply',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
        body:JSON.stringify({replyToken:row.reply_token,messages}),signal:AbortSignal.timeout(8000)});
      accepted=response.ok;
      await response.body?.cancel();
    }
    if (!accepted) {
    const response=await fetch('https://api.line.me/v2/bot/message/push',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`,'X-Line-Retry-Key':row.retry_key},
      body:JSON.stringify({to:row.user_id,messages}),signal:AbortSignal.timeout(8000)});
    accepted=response.ok || (response.status===409 && !!response.headers.get('x-line-accepted-request-id'));
    retryable=response.status===429 || response.status>=500;
    await response.body?.cancel();
    }
  } catch { retryable=!permanentError; }
  await env.DB.prepare(`UPDATE cancellation_notifications SET status=?,claim_id=NULL,lease_until=0,next_attempt_at=?,last_error=? WHERE id=? AND tenant_id=? AND claim_id=?`)
    .bind(accepted?'sent':(!retryable || row.attempts>=6?'failed':'pending'),Date.now()+Math.min(30000*2**row.attempts,1800000),accepted?null:'LINE notification not accepted',id,tenantId,claim).run();
}

export async function retryCancellationNotification(request:Request,env:Env,tenant:TenantContext|null,id:string):Promise<Response> {
  if (!tenant) return json({error:'Unknown tenant'},404);
  const row=await env.DB.prepare(`UPDATE cancellation_notifications SET status='pending',attempts=0,next_attempt_at=0 WHERE tenant_id=? AND request_id=? AND kind='resolved' AND status='failed' AND created_at>? RETURNING id`)
    .bind(tenant.tenantId,id,Date.now()-RETRY_WINDOW).first<{id:string}>();
  if (!row) return json({error:'Notification cannot be retried'},409);
  await dispatchJob(env,{kind:'notify',tenantId:tenant.tenantId,id:row.id});
  return json({success:true},202);
}

export async function processCancellationQueue(batch:MessageBatch<CancellationJob>,env:Env):Promise<void> {
  for (const message of batch.messages) {
    try {
      const job=message.body;
      if (!job || typeof job.id!=='string' || typeof job.tenantId!=='string' || !['classify','notify'].includes(job.kind)) {message.ack();continue;}
      if (job.kind==='classify') await processCancellationEvent(env,job.tenantId,job.id);
      else await deliverCancellationNotification(env,job.tenantId,job.id);
      message.ack();
    } catch {message.retry({delaySeconds:30});}
  }
}

export async function recoverCancellations(env:Env):Promise<void> {
  const now=Date.now();
  const events=await env.DB.prepare(`SELECT tenant_id,event_id FROM cancellation_events WHERE (status='pending' AND next_attempt_at<=?) OR (status='processing' AND lease_until<?) ORDER BY created_at LIMIT 30`)
    .bind(now,now).all<{tenant_id:string;event_id:string}>();
  for (const row of events.results) {
    try {await processCancellationEvent(env,row.tenant_id,row.event_id);} catch { /* durable retry on next cron */ }
  }
  await env.DB.prepare("UPDATE cancellation_notifications SET status='failed',last_error='Retry window exhausted' WHERE status IN ('pending','sending') AND created_at<=?").bind(now-RETRY_WINDOW).run();
  const notifications=await env.DB.prepare(`SELECT id,tenant_id FROM cancellation_notifications WHERE (status='pending' AND next_attempt_at<=?) OR (status='sending' AND lease_until<?) ORDER BY created_at LIMIT 30`)
    .bind(now,now).all<{id:string;tenant_id:string}>();
  for (const row of notifications.results) await deliverCancellationNotification(env,row.tenant_id,row.id);
  await env.DB.prepare(`UPDATE cancellation_request_messages SET message_text='' WHERE message_text!='' AND request_id IN
    (SELECT id FROM order_cancellation_requests WHERE status!='PENDING' AND resolved_at<?)`)
    .bind(now-30*86400000).run();
  await env.DB.prepare("UPDATE cancellation_events SET message_text='',reply_token=NULL WHERE status IN ('done','ignored','dead') AND created_at<? AND message_text!=''").bind(now-86400000).run();
  await env.DB.prepare('DELETE FROM cancellation_technical_alerts WHERE acknowledged_at IS NOT NULL AND acknowledged_at<?').bind(now-30*86400000).run();
  await env.DB.prepare('DELETE FROM cancellation_unsent_messages WHERE created_at<?').bind(now-30*86400000).run();
}

export async function getCustomerCancellationSummaryMap(
  env: Env,
  tenantId: string,
  orderKeys: string[]
): Promise<Map<string, CustomerCancellationSummary>> {
  const result = new Map<string, CustomerCancellationSummary>();
  if (!orderKeys.length) return result;
  try {
    const placeholders = orderKeys.map(() => '?').join(',');
    const rows = await env.DB.prepare(`SELECT order_key,status,customer_withdrew,resolution_reason,updated_at
      FROM order_cancellation_requests
      WHERE tenant_id=? AND order_key IN (${placeholders}) AND status IN ('PENDING','DECLINED')
      ORDER BY (status='PENDING') DESC,updated_at DESC`)
      .bind(tenantId, ...orderKeys)
      .all<{ order_key: string; status: 'PENDING' | 'DECLINED'; customer_withdrew: number; resolution_reason: string; updated_at: number }>();
    for (const row of rows.results) {
      if (!result.has(row.order_key)) {
        result.set(row.order_key, {
          status: row.status,
          customerWithdrew: row.customer_withdrew === 1,
          resolutionReason: row.resolution_reason || '',
        });
      }
    }
  } catch {
    // Graceful fallback if cancellation tables are not migrated in a local fixture.
  }
  return result;
}

export async function getCustomerOrderCancellationState(
  env: Env,
  tenantId: string,
  orderKey: string,
  orderStatus: string
): Promise<CustomerOrderCancellationState> {
  let enabled = false;
  try {
    enabled = (await getCancellationConfig(env, tenantId)).enabled;
  } catch {
    enabled = false;
  }
  const activeOrder = ACTIVE_STATUSES.has(orderStatus);
  try {
    const row = await env.DB.prepare(`SELECT status,customer_withdrew,resolution_reason,created_at,resolved_at
      FROM order_cancellation_requests
      WHERE tenant_id=? AND order_key=?
      ORDER BY (status='PENDING') DESC,updated_at DESC,rowid DESC LIMIT 1`)
      .bind(tenantId, orderKey)
      .first<{ status: Exclude<CustomerCancellationStatus, 'NONE'>; customer_withdrew: number; resolution_reason: string; created_at: number; resolved_at: number | null }>();
    const status: CustomerCancellationStatus = row?.status || 'NONE';
    const customerWithdrew = row?.customer_withdrew === 1;
    return {
      enabled,
      canCancel: enabled && activeOrder && status !== 'PENDING' && status !== 'DECLINED',
      canWithdraw: enabled && activeOrder && status === 'PENDING' && !customerWithdrew,
      status,
      customerWithdrew,
      resolutionReason: row?.resolution_reason || '',
      requestedAt: row?.created_at ?? null,
      resolvedAt: row?.resolved_at ?? null,
    };
  } catch {
    return {
      enabled,
      canCancel: enabled && activeOrder,
      canWithdraw: false,
      status: 'NONE',
      customerWithdrew: false,
      resolutionReason: '',
      requestedAt: null,
      resolvedAt: null,
    };
  }
}

export async function submitCustomerCancellationRequest(
  request: Request,
  env: Env,
  tenant: TenantContext,
  userId: string,
  orderRow: { key: string; status: string; display_key: string | null }
): Promise<Response> {
  const config = await getCancellationConfig(env, tenant.tenantId);
  if (!config.enabled) return privateJson({ code: 'CANCELLATION_DISABLED' }, 403);
  if (!ACTIVE_STATUSES.has(orderRow.status)) return privateJson({ code: 'ORDER_NOT_CANCELLABLE' }, 409);

  const existing = await env.DB.prepare(`SELECT id,status,resolution_reason FROM order_cancellation_requests
    WHERE tenant_id=? AND order_key=? ORDER BY (status='PENDING') DESC,updated_at DESC,rowid DESC LIMIT 1`)
    .bind(tenant.tenantId, orderRow.key)
    .first<{ id: string; status: string; resolution_reason: string }>();
  if (existing?.status === 'PENDING') {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ code: 'CANCELLATION_ALREADY_PENDING', cancellation }, 409);
  }
  if (existing?.status === 'DECLINED') {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ code: 'CANCELLATION_DECLINED', resolutionReason: existing.resolution_reason || '', cancellation }, 409);
  }

  const rawBody = await request.json().catch(() => ({})) as { reasonCode?: unknown; note?: unknown; locale?: unknown } | null;
  const reasonCode = typeof rawBody?.reasonCode === 'string' ? rawBody.reasonCode.trim() : '';
  if (!ALLOWED_REASON_CODES.has(reasonCode)) return privateJson({ code: 'INVALID_REASON' }, 400);
  const note = typeof rawBody?.note === 'string' ? rawBody.note.trim() : '';
  if (note.length > 300) return privateJson({ code: 'INVALID_NOTE' }, 400);
  const rawLocale = typeof rawBody?.locale === 'string' ? rawBody.locale.toLowerCase() : '';
  const msgLocale = rawLocale.startsWith('vi') ? 'vi' : rawLocale.startsWith('en') ? 'en' : rawLocale.startsWith('zh') ? 'zh-TW' : (tenant.locale || 'zh-TW');

  const now = Date.now();
  const requestId = crypto.randomUUID();
  const uiEventId = `ui:${requestId}`;
  const decisionPayload = JSON.stringify({
    source: 'customer_ui',
    reasonCode,
    note,
    intent: 'cancel',
    clarity: 'clear',
    classifierVersion: 'customer-my-orders-v1',
  });
  const submittedText = formatCustomerCancelMessage(reasonCode, note, msgLocale);

  // Gather up to 3 recent un-unsent LINE chat cancellation messages for staff context.
  const recentEvents = await env.DB.prepare(`SELECT e.event_id,e.message_id,e.message_text,e.event_at,e.decision_json
    FROM cancellation_events e
    WHERE e.tenant_id=? AND e.user_id=? AND e.status='done' AND e.message_text!='' AND e.event_at>=?
      AND NOT EXISTS(SELECT 1 FROM cancellation_unsent_messages u WHERE u.tenant_id=e.tenant_id AND u.user_id=e.user_id AND u.message_id=e.message_id)
    ORDER BY e.event_at DESC,e.event_id DESC LIMIT 10`)
    .bind(tenant.tenantId, userId, now - CHAT_CONTEXT_WINDOW_MS)
    .all<{ event_id: string; message_id: string; message_text: string; event_at: number; decision_json: string | null }>();
  const contextMessages = recentEvents.results
    .filter(ev => {
      try {
        const d = ev.decision_json ? JSON.parse(ev.decision_json) as { intent?: string } : null;
        return d?.intent === 'cancel' || d?.intent === 'possible_cancel';
      } catch {
        return false;
      }
    })
    .slice(0, 3)
    .reverse();

  // Keep source='regex' to satisfy D1 CHECK constraint; exact origin 'customer_ui' lives in decision_json.
  // Intentionally do NOT insert a kind='received' LINE push notification to avoid paid push costs.
  const statements = [
    env.DB.prepare(`INSERT INTO order_cancellation_requests
      (id,tenant_id,order_key,user_id,source,probability,clarity,selected_latest,created_at,updated_at,latest_event_at,latest_event_id,decision_json)
      SELECT ?,?,?,?,'regex',1,'clear',0,?,?,?,?,?
      WHERE EXISTS(SELECT 1 FROM orders WHERE tenant_id=? AND key=? AND user_id=? AND status IN ${ACTIVE})
        AND NOT EXISTS(SELECT 1 FROM order_cancellation_requests WHERE tenant_id=? AND order_key=? AND status='PENDING')`)
      .bind(requestId, tenant.tenantId, orderRow.key, userId, now, now, now, uiEventId, decisionPayload,
        tenant.tenantId, orderRow.key, userId, tenant.tenantId, orderRow.key),
    ...contextMessages.map(ev =>
      env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
        SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE tenant_id=? AND id=? AND status='PENDING'`)
        .bind(tenant.tenantId, ev.event_id, ev.message_id, ev.message_text, ev.event_at, ev.decision_json, tenant.tenantId, requestId)
    ),
    env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
      SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE tenant_id=? AND id=? AND status='PENDING'`)
      .bind(tenant.tenantId, uiEventId, uiEventId, submittedText, now, decisionPayload, tenant.tenantId, requestId),
  ];

  try {
    const batchResults = await env.DB.batch(statements);
    if (!batchResults[0].meta.changes) {
      const latestOrder = await env.DB.prepare('SELECT status FROM orders WHERE tenant_id=? AND key=? AND user_id=?')
        .bind(tenant.tenantId, orderRow.key, userId).first<{ status: string }>();
      if (!latestOrder || !ACTIVE_STATUSES.has(latestOrder.status)) {
        return privateJson({ code: 'ORDER_NOT_CANCELLABLE' }, 409);
      }
      const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, latestOrder.status);
      return privateJson({ code: 'CANCELLATION_ALREADY_PENDING', cancellation }, 409);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('UNIQUE') || msg.includes('idx_cancel_one_pending')) {
      const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
      return privateJson({ code: 'CANCELLATION_ALREADY_PENDING', cancellation }, 409);
    }
    throw error;
  }

  const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
  return privateJson({ ok: true, cancellation });
}

export async function withdrawCustomerCancellationRequest(
  env: Env,
  tenant: TenantContext,
  userId: string,
  orderRow: { key: string; status: string },
  rawLocale?: string
): Promise<Response> {
  const row = await env.DB.prepare(`SELECT id,customer_withdrew FROM order_cancellation_requests
    WHERE tenant_id=? AND order_key=? AND user_id=? AND status='PENDING' LIMIT 1`)
    .bind(tenant.tenantId, orderRow.key, userId)
    .first<{ id: string; customer_withdrew: number }>();
  if (!row) {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ code: 'CANCELLATION_NOT_PENDING', cancellation }, 409);
  }
  if (row.customer_withdrew === 1) {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ ok: true, alreadyWithdrew: true, cancellation });
  }

  const normLocale = String(rawLocale || '').toLowerCase();
  const msgLocale = normLocale.startsWith('vi') ? 'vi' : normLocale.startsWith('en') ? 'en' : normLocale.startsWith('zh') ? 'zh-TW' : (tenant.locale || 'zh-TW');
  const now = Date.now();
  const eventId = `ui-withdraw:${crypto.randomUUID()}`;
  const decisionPayload = JSON.stringify({
    source: 'customer_ui',
    intent: 'withdraw_cancel',
    clarity: 'review',
    classifierVersion: 'customer-my-orders-v1',
  });
  const text = formatCustomerWithdrawMessage(msgLocale);

  await env.DB.batch([
    env.DB.prepare(`UPDATE order_cancellation_requests
      SET customer_withdrew=1,version=version+1,updated_at=?,latest_event_at=MAX(latest_event_at,?),latest_event_id=?,decision_json=?
      WHERE id=? AND tenant_id=? AND status='PENDING'`)
      .bind(now, now, eventId, decisionPayload, row.id, tenant.tenantId),
    env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
      SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE id=? AND tenant_id=? AND status='PENDING'`)
      .bind(tenant.tenantId, eventId, eventId, text, now, decisionPayload, row.id, tenant.tenantId),
  ]);

  const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
  return privateJson({ ok: true, cancellation });
}

