import type { Env } from '../../types/env';
import type { TenantContext } from '../../types/tenant';
import { corsHeaders, json } from '../../utils/http';
import { dispatchJob } from './delivery';
import { ACTIVE, customerText, type RequestRow } from './types';

export async function getCancellationRequests(request: Request, env: Env, tenant: TenantContext | null): Promise<Response> {
  if (!tenant) return json({ error: 'Unknown tenant' }, 404);
  const revision = await env.DB.prepare('SELECT revision FROM cancellation_feed_versions WHERE tenant_id=?').bind(tenant.tenantId).first<{ revision: number }>();
  const etag = `"cancellation-${revision?.revision || 0}"`;
  // Cloudflare compression can weaken an ETag. If-None-Match uses weak comparison.
  const matches = request.headers.get('if-none-match')?.split(',').some(tag => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag);
  if (matches) return new Response(null, { status: 304, headers: { ...corsHeaders(), ETag: etag, 'Cache-Control': 'no-store' } });
  const rows = await env.DB.prepare(`SELECT r.*,o.display_key,o.customer_name,o.pickup_time,o.status order_status,o.total_amount,o.order_content,o.dining_option,o.table_number,
    (SELECT status FROM cancellation_notifications WHERE request_id=r.id AND kind='resolved') notification_status
    FROM order_cancellation_requests r JOIN orders o ON o.key=r.order_key AND o.tenant_id=r.tenant_id
    WHERE r.tenant_id=? AND (r.status='PENDING' OR r.updated_at>?) ORDER BY (r.status='PENDING') DESC,r.created_at LIMIT 300`)
    .bind(tenant.tenantId, Date.now() - 86400000).all<RequestRow>();
  const messages = await env.DB.prepare(`SELECT m.request_id,m.message_id,m.message_text,m.event_at,m.unsent,m.decision_json FROM cancellation_request_messages m
    JOIN order_cancellation_requests r ON r.id=m.request_id WHERE r.tenant_id=? AND (r.status='PENDING' OR r.updated_at>?) ORDER BY m.event_at,m.event_id`)
    .bind(tenant.tenantId, Date.now() - 86400000).all<{ request_id: string; message_text: string; event_at: number; unsent: number }>();
  const alerts = await env.DB.prepare(`SELECT a.id,a.order_key,a.error_code,a.created_at,o.display_key
    FROM cancellation_technical_alerts a JOIN orders o ON o.key=a.order_key AND o.tenant_id=a.tenant_id
    WHERE a.tenant_id=? AND a.acknowledged_at IS NULL ORDER BY a.created_at DESC LIMIT 300`).bind(tenant.tenantId).all();
  return json({
    technicalAlerts: alerts.results,
    revision: revision?.revision || 0,
    requests: rows.results.map(row => ({ ...row, messages: messages.results.filter(m => m.request_id === row.id) })),
  }, 200, { ETag: etag, 'Cache-Control': 'no-store' });
}

export async function acknowledgeCancellationAlert(_request: Request, env: Env, tenant: TenantContext | null, id: string): Promise<Response> {
  if (!tenant) return json({ error: 'Unknown tenant' }, 404);
  const alert = await env.DB.prepare('SELECT id FROM cancellation_technical_alerts WHERE tenant_id=? AND id=?').bind(tenant.tenantId, id).first();
  if (!alert) return json({ error: 'Alert not found' }, 404);
  await env.DB.prepare('UPDATE cancellation_technical_alerts SET acknowledged_at=? WHERE tenant_id=? AND id=? AND acknowledged_at IS NULL')
    .bind(Date.now(), tenant.tenantId, id).run();
  return json({ success: true }, 200, { 'Cache-Control': 'no-store' });
}

export async function resolveCancellationRequest(request: Request, env: Env, tenant: TenantContext | null, id: string): Promise<Response> {
  if (!tenant) return json({ error: 'Unknown tenant' }, 404);
  const input = await request.json().catch(() => null) as { decision?: string; expected_version?: number; reason?: string } | null;
  if (!input || !['APPROVED', 'DECLINED', 'DISMISSED'].includes(input.decision || '') || !Number.isInteger(input.expected_version) || Number(input.expected_version) < 1) {
    return json({ error: 'Invalid decision' }, 400);
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length > 500 || (input.decision === 'DECLINED' && !reason)) {
    return json({ error: 'Reason required (maximum 500 characters)' }, 400);
  }
  const row = await env.DB.prepare(`SELECT r.*,o.display_key FROM order_cancellation_requests r JOIN orders o ON o.key=r.order_key AND o.tenant_id=r.tenant_id
    WHERE r.id=? AND r.tenant_id=?`).bind(id, tenant.tenantId).first<RequestRow & { display_key: string }>();
  if (!row) return json({ error: 'Request not found' }, 404);
  const token = crypto.randomUUID(), now = Date.now();
  const statements = [env.DB.prepare(`UPDATE order_cancellation_requests SET status=?,resolution_reason=?,resolution_token=?,resolved_at=?,updated_at=?,version=version+1
    WHERE id=? AND tenant_id=? AND status='PENDING' AND version=? AND EXISTS(SELECT 1 FROM orders WHERE key=order_key AND tenant_id=? AND status IN ${ACTIVE})`)
    .bind(input.decision, reason, token, now, now, id, tenant.tenantId, input.expected_version, tenant.tenantId)];
  if (input.decision === 'APPROVED') {
    statements.push(env.DB.prepare(`UPDATE orders SET status='REJECTED',reason=?,revision=CASE WHEN source='staff' THEN revision+1 ELSE revision END,updated_at=strftime('%Y-%m-%d %H:%M:%f','now')
      WHERE tenant_id=? AND key=? AND EXISTS(SELECT 1 FROM order_cancellation_requests WHERE id=? AND resolution_token=?)`)
      .bind(tenant.locale === 'vi' ? 'Khách yêu cầu hủy' : '顧客申請取消', tenant.tenantId, row.order_key, id, token));
    statements.push(env.DB.prepare(`DELETE FROM pending_actions WHERE tenant_id=? AND order_key=? AND EXISTS(SELECT 1 FROM order_cancellation_requests WHERE id=? AND resolution_token=?)`)
      .bind(tenant.tenantId, row.order_key, id, token));
  }
  if (input.decision !== 'DISMISSED') {
    statements.push(env.DB.prepare(`INSERT OR IGNORE INTO cancellation_notifications(id,tenant_id,request_id,user_id,kind,message_text,retry_key,created_at)
      SELECT id||':resolved',tenant_id,id,user_id,'resolved',?,?,? FROM order_cancellation_requests WHERE id=? AND resolution_token=?`)
      .bind(customerText(tenant, input.decision!, row.display_key, reason), crypto.randomUUID(), now, id, token));
  }
  const results = await env.DB.batch(statements);
  if (!results[0].meta.changes) return json({ error: 'Request changed or already resolved', code: 'CANCELLATION_CONFLICT' }, 409);
  if (input.decision !== 'DISMISSED') await dispatchJob(env, { kind: 'notify', tenantId: tenant.tenantId, id: id + ':resolved' });
  return json({ success: true, status: input.decision }, 200, { 'Cache-Control': 'no-store' });
}
