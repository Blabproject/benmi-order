import type { Env } from '../../types/env';
import type { TenantContext } from '../../types/tenant';
import {
  ACTIVE,
  ACTIVE_STATUSES,
  ALLOWED_REASON_CODES,
  CHAT_CONTEXT_WINDOW_MS,
  formatCustomerCancelMessage,
  formatCustomerWithdrawMessage,
  getCancellationConfig,
  privateJson,
  type CustomerCancellationStatus,
  type CustomerCancellationSummary,
  type CustomerOrderCancellationState,
} from './types';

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
  const row = await env.DB.prepare(`SELECT id,status,customer_withdrew FROM order_cancellation_requests
    WHERE tenant_id=? AND order_key=? AND user_id=?
    ORDER BY (status='PENDING') DESC,updated_at DESC,rowid DESC LIMIT 1`)
    .bind(tenant.tenantId, orderRow.key, userId)
    .first<{ id: string; status: string; customer_withdrew: number }>();
  if (!row) {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ code: 'CANCELLATION_NOT_PENDING', cancellation }, 409);
  }
  if (row.status === 'DISMISSED' && row.customer_withdrew === 1) {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ ok: true, alreadyWithdrew: true, cancellation });
  }
  if (row.status !== 'PENDING') {
    const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
    return privateJson({ code: 'CANCELLATION_NOT_PENDING', cancellation }, 409);
  }

  const normLocale = String(rawLocale || '').toLowerCase();
  const msgLocale = normLocale.startsWith('vi') ? 'vi' : normLocale.startsWith('en') ? 'en' : normLocale.startsWith('zh') ? 'zh-TW' : (tenant.locale || 'zh-TW');
  const now = Date.now();
  const eventId = `ui-withdraw:${crypto.randomUUID()}`;
  const decisionPayload = JSON.stringify({
    source: 'customer_ui',
    intent: 'withdraw_cancel',
    clarity: 'clear',
    classifierVersion: 'customer-my-orders-v1',
  });
  const text = formatCustomerWithdrawMessage(msgLocale);

  // Explicit authenticated UI withdraw deterministically closes the request as DISMISSED,
  // releasing the POS order hold immediately so staff can proceed with the order.
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO cancellation_request_messages(tenant_id,event_id,request_id,message_id,message_text,event_at,decision_json)
      SELECT ?,?,id,?,?,?,? FROM order_cancellation_requests WHERE id=? AND tenant_id=? AND status='PENDING'`)
      .bind(tenant.tenantId, eventId, eventId, text, now, decisionPayload, row.id, tenant.tenantId),
    env.DB.prepare(`UPDATE order_cancellation_requests
      SET status='DISMISSED',customer_withdrew=1,resolved_at=?,version=version+1,updated_at=?,latest_event_at=MAX(latest_event_at,?),latest_event_id=?,decision_json=?
      WHERE id=? AND tenant_id=? AND status='PENDING'`)
      .bind(now, now, now, eventId, decisionPayload, row.id, tenant.tenantId),
  ]);

  const cancellation = await getCustomerOrderCancellationState(env, tenant.tenantId, orderRow.key, orderRow.status);
  return privateJson({ ok: true, cancellation });
}
