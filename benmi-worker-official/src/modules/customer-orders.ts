import type { Env } from '../types/env';
import type { TenantContext } from '../types/tenant';
import type { DetailLine } from '../types/order-detail';
import { json } from '../utils/http';
import { buildDetailRound, DetailError, readDetail, DetailView } from './order-detail';
import { loadOptionCatalog } from './option-groups';
import { hasDbTable } from './operating-shifts';
import { orderRoundsReady } from './order-rounds';
import { customerAddOnDetail, submitTakeawayAddOn } from './takeaway-add-ons';
import { verifyLineCustomer } from './line-customer-identity';
import {
  getCustomerCancellationSummaryMap,
  getCustomerOrderCancellationState,
  submitCustomerCancellationRequest,
  withdrawCustomerCancellationRequest,
  type CustomerCancellationSummary,
} from './order-cancellations';

const active = "('NEW','ACCEPTED','WAITING_CUSTOMER_CHANGE','WAITING_CUSTOMER_REJECT','DONE')";
const history = "('PICKED_UP','PAID','REJECTED','EXPIRED','FORCE_REJECT')";
const pageSize = 15;
const privateJson = (data: unknown, status = 200) => json(data, status, { 'Cache-Control': 'private, no-store' });

interface CustomerOrderRow {
  key: string;
  order_id: string | null;
  display_key: string | null;
  status: string;
  dining_option: string | null;
  table_number: string | null;
  pickup_time: string | null;
  created_at: string;
  total_amount: number;
  revision: number;
}

interface ItemSummary {
  order_key: string;
  item_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  selected_options: string | null;
  notes: string | null;
}

const orderColumns = 'key,order_id,display_key,status,dining_option,table_number,pickup_time,created_at,total_amount,revision';
const owned = "tenant_id=? AND user_id=? AND (source IS NULL OR source<>'staff')";
const projectOrder = (row: CustomerOrderRow) => ({
  id: row.order_id || row.key,
  displayKey: row.display_key,
  status: row.status,
  diningOption: row.dining_option || 'takeaway',
  tableNumber: row.dining_option === 'dine_in' ? row.table_number : null,
  pickupTime: row.pickup_time,
  createdAt: row.created_at,
  total: row.total_amount,
  revision: row.revision,
});

async function listOrders(env: Env, tenant: string, user: string, params: URLSearchParams) {
  const current = params.get('tab') !== 'history';
  const before = params.get('before');
  const beforeKey = params.get('beforeKey');
  if (Boolean(before) !== Boolean(beforeKey) || (before && (!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,6})?Z?$/.test(before) || beforeKey!.length > 160))) {
    return privateJson({ code: 'INVALID_CURSOR' }, 400);
  }
  const page = env.DB.prepare(`SELECT ${orderColumns} FROM orders WHERE ${owned} AND status IN ${current ? active : history}
    ${before ? 'AND (created_at,key) < (?,?)' : ''} ORDER BY created_at DESC,key DESC LIMIT ?`)
    .bind(tenant, user, ...(before ? [before, beforeKey] : []), pageSize + 1);
  const count = env.DB.prepare(`SELECT count(*) AS count FROM orders WHERE ${owned} AND status IN ${active}`).bind(tenant, user);
  const [rows, totals] = await env.DB.batch<CustomerOrderRow | { count: number }>([page, count]);
  const orders = (rows.results as CustomerOrderRow[]).slice(0, pageSize);
  const keys = orders.map(row => row.key);
  const summaries = new Map<string, { count: number; names: string[] }>();
  const addOnSummaries = new Map<string, { state: string; roundTotal: number; count?: number }>();
  let cancellationSummaries = new Map<string, CustomerCancellationSummary>();
  if (keys.length) {
    if (current) cancellationSummaries = await getCustomerCancellationSummaryMap(env, tenant, keys);
    const placeholders = keys.map(() => '?').join(',');
    const { results } = await env.DB.prepare(`SELECT order_key,SUM(quantity) AS count,MIN(item_name) AS first_name,
      MAX(item_name) AS last_name FROM order_items WHERE tenant_id=? AND order_key IN (${placeholders})
      GROUP BY order_key`).bind(tenant, ...keys).all<{ order_key: string; count: number; first_name: string; last_name: string }>();
    for (const row of results) summaries.set(row.order_key, { count: row.count, names: [...new Set([row.first_name, row.last_name])] });
    const [hasRounds, hasLegacy] = current
      ? await Promise.all([orderRoundsReady(env), hasDbTable(env.DB, 'takeaway_add_ons')])
      : [false, false];
    if (hasRounds || hasLegacy) {
      const byOrder = new Map<string, Map<string, { state: string; total: number; createdAt: number }>>();
      const pushRow = (orderKey: string, id: string, rawState: string, roundJson: string, createdAt: number) => {
        const state = rawState === 'AUTO_ACCEPTED' || rawState === 'ACCEPTED' ? 'ACCEPTED'
          : rawState === 'DECLINED' || rawState === 'CANCELLED' ? 'DECLINED'
            : 'PENDING';
        let total = 0;
        try { total = Number(JSON.parse(roundJson)?.total) || 0; } catch {}
        let orderMap = byOrder.get(orderKey);
        if (!orderMap) {
          orderMap = new Map();
          byOrder.set(orderKey, orderMap);
        }
        orderMap.set(id, { state, total, createdAt });
      };
      if (hasRounds) {
        const roundRows = await env.DB.prepare(`SELECT id, order_key, approval_state, round_json, created_at FROM order_rounds
          WHERE tenant_id=? AND round_type='ADD_ON' AND order_key IN (${placeholders}) ORDER BY created_at, rowid`)
          .bind(tenant, ...keys).all<{ id: string; order_key: string; approval_state: string; round_json: string; created_at: number }>();
        for (const row of roundRows.results) pushRow(row.order_key, row.id, row.approval_state, row.round_json, row.created_at);
      }
      if (hasLegacy) {
        const addOnRows = await env.DB.prepare(`SELECT id, order_key, state, round_json, created_at FROM takeaway_add_ons
          WHERE tenant_id=? AND order_key IN (${placeholders}) ORDER BY created_at, rowid`)
          .bind(tenant, ...keys).all<{ id: string; order_key: string; state: string; round_json: string; created_at: number }>();
        for (const row of addOnRows.results) {
          if (!byOrder.get(row.order_key)?.has(row.id)) pushRow(row.order_key, row.id, row.state, row.round_json, row.created_at);
        }
      }
      for (const [orderKey, orderMap] of byOrder.entries()) {
        const ordered = [...orderMap.values()].sort((a, b) => a.createdAt - b.createdAt);
        const pending = ordered.filter(item => item.state === 'PENDING');
        if (pending.length) {
          const roundTotal = Math.round(pending.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
          addOnSummaries.set(orderKey, pending.length > 1
            ? { state: 'PENDING', roundTotal, count: pending.length }
            : { state: 'PENDING', roundTotal });
        } else {
          const lastRow = ordered.at(-1);
          if (lastRow?.state === 'DECLINED') {
            addOnSummaries.set(orderKey, { state: 'DECLINED', roundTotal: lastRow.total });
          }
        }
      }
    }
  }
  const last = orders.at(-1);
  return privateJson({
    orders: orders.map(row => ({
      ...projectOrder(row),
      ...summaries.get(row.key),
      ...(addOnSummaries.has(row.key) ? { addOnSummary: addOnSummaries.get(row.key) } : {}),
      ...(cancellationSummaries.has(row.key) ? { cancellationSummary: cancellationSummaries.get(row.key) } : {}),
    })),
    activeCount: (totals.results[0] as { count: number }).count,
    nextCursor: rows.results.length > pageSize && last ? { before: last.created_at, beforeKey: last.key } : null,
  });
}

async function getOwnedOrder(env: Env, tenant: string, user: string, id: string) {
  if (!id || id.length > 160) return null;
  return env.DB.prepare(`SELECT ${orderColumns} FROM orders WHERE ${owned}
    AND status IN (${active.slice(1, -1)},${history.slice(1, -1)})
    AND (order_id=? OR (order_id IS NULL AND key=?))`).bind(tenant, user, id, id).first<CustomerOrderRow>();
}

async function orderDetail(env: Env, context: TenantContext, row: CustomerOrderRow, user: string) {
  const tenant = context.tenantId;
  const managed = row.order_id ? await customerAddOnDetail(env, context, row.order_id, user) : undefined;
  if (managed) {
    const cancellation = await getCustomerOrderCancellationState(env, tenant, row.key, managed.status);
    return privateJson({
      order: { ...projectOrder(row), status: managed.status, total: managed.total, pickupTime: managed.pickupTime, revision: managed.revision },
      snapshot: managed.snapshot, addOn: managed.addOn, cancellation,
    });
  }
  const detail = await readDetail(env, tenant, row.key);
  if (detail) {
    const cancellation = await getCustomerOrderCancellationState(env, tenant, row.key, row.status);
    return privateJson({ order: projectOrder(row), snapshot: detail.snapshot, cancellation });
  }

  const { results } = await env.DB.prepare(`SELECT order_key,item_name,quantity,unit_price,subtotal,selected_options,notes
    FROM order_items WHERE tenant_id=? AND order_key=? ORDER BY round_number,rowid LIMIT 500`)
    .bind(tenant, row.key).all<ItemSummary>();
  const legacy = results.length ? null : await env.DB.prepare('SELECT order_content FROM orders WHERE tenant_id=? AND key=?')
    .bind(tenant, row.key).first<{ order_content: string }>();
  const cancellation = await getCustomerOrderCancellationState(env, tenant, row.key, row.status);
  return privateJson({ order: projectOrder(row), items: results.map(({ item_name, quantity, unit_price, subtotal, selected_options, notes }) =>
    ({ name: item_name, quantity, unitPrice: unit_price, subtotal, options: selected_options, note: notes })),
    legacyContent: (legacy?.order_content || '').split('\n').filter(line => !/^\s*(?:訂單參考|確認參考|Order reference|Mã tham chiếu)\s*[:：]/i.test(line)).join('\n'),
    cancellation });
}

async function quoteReorder(request: Request, env: Env, tenant: TenantContext, row: CustomerOrderRow) {
  if (tenant.storeStatus === 'paused' || tenant.storeStatus === 'closed') return privateJson({ code: 'STORE_PAUSED' }, 409);
  if (!['PICKED_UP', 'PAID', 'REJECTED', 'EXPIRED', 'FORCE_REJECT'].includes(row.status)) return privateJson({ code: 'ORDER_NOT_IN_HISTORY' }, 409);
  const detail = await readDetail(env, tenant.tenantId, row.key);
  if (!detail || !DetailView.isSnapshot(detail.snapshot) || detail.snapshot.rounds.some(round => round.legacyContent !== undefined)) {
    return privateJson({ code: 'REORDER_MANUAL' }, 409);
  }
  const historical = detail.snapshot.rounds.flatMap(round => round.items);
  if (!historical.length) return privateJson({ code: 'REORDER_MANUAL' }, 409);
  const input = await request.json().catch(() => null) as { items?: unknown[]; orderSelections?: unknown[]; time?: string } | null;
  if (!input || !Array.isArray(input.items) || !Array.isArray(input.orderSelections)) return privateJson({ code: 'INVALID_CART' }, 400);

  const restore = (line: DetailLine) => ({
    itemId: line.itemId,
    quantity: line.quantity,
    bundleSelections: { portions: line.portions },
    portionNotes: line.portions.map(portion => [line.note, portion.note].filter(Boolean).join('\n')),
  });
  const items = [...input.items, ...historical.map(restore)];
  const quantities = items.map(item => (item as { quantity?: number } | null)?.quantity ?? 0);
  if (items.length > 200 || quantities.some(n => !Number.isInteger(n) || n < 1 || n > 999) ||
      quantities.reduce((total, qty) => total + qty, 0) > 3000) return privateJson({ code: 'INVALID_CART' }, 400);

  const catalog = await loadOptionCatalog(env, tenant.tenantId);
  const quote = await buildDetailRound(env, tenant.tenantId, {
    items, orderSelections: input.orderSelections, time: input.time || new Date().toISOString(),
  }, 1, undefined, tenant.features, { quote: true, catalog });
  return privateJson({
    items: quote.items,
    catalogRevision: catalog.revision || 0,
    total: quote.total,
    existingLines: input.items.length,
    previousSubtotals: historical.map(line => line.subtotal),
  });
}

export async function handleCustomerOrders(request: Request, env: Env, tenant: TenantContext | null) {
  if (!tenant) return privateJson({ code: 'TENANT_NOT_FOUND' }, 404);
  const url = new URL(request.url);
  const path = url.pathname;
  const list = request.method === 'GET' && path === '/api/customer/orders';
  const detail = request.method === 'GET' && path === '/api/customer/orders/detail';
  const reorder = request.method === 'POST' && path === '/api/customer/orders/reorder';
  const append = request.method === 'POST' && /^\/api\/customer\/orders\/([\w-]+)\/(?:add-ons|rounds)$/.exec(path);
  const cancelSubmit = request.method === 'POST' && /^\/api\/customer\/orders\/([\w-]+)\/cancellation$/.exec(path);
  const cancelWithdraw = request.method === 'POST' && /^\/api\/customer\/orders\/([\w-]+)\/cancellation\/withdraw$/.exec(path);
  if (!list && !detail && !reorder && !append && !cancelSubmit && !cancelWithdraw) return privateJson({ code: 'NOT_FOUND' }, 404);
  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return privateJson({ code: 'LINE_LOGIN_REQUIRED' }, 401);

  let user: string | null;
  try {
    user = await verifyLineCustomer(token, tenant.liffId);
  } catch {
    return privateJson({ code: 'LINE_IDENTITY_UNAVAILABLE' }, 503);
  }
  if (!user) return privateJson({ code: 'LINE_LOGIN_REQUIRED' }, 401);
  try {
    if (append) return await submitTakeawayAddOn(request, env, tenant, user, append[1]);
    if (cancelSubmit) {
      const order = await getOwnedOrder(env, tenant.tenantId, user, cancelSubmit[1]);
      if (!order) return privateJson({ code: 'ORDER_NOT_FOUND' }, 404);
      return await submitCustomerCancellationRequest(request, env, tenant, user, order);
    }
    if (cancelWithdraw) {
      const order = await getOwnedOrder(env, tenant.tenantId, user, cancelWithdraw[1]);
      if (!order) return privateJson({ code: 'ORDER_NOT_FOUND' }, 404);
      const body = await request.json().catch(() => ({})) as { locale?: string } | null;
      return await withdrawCustomerCancellationRequest(env, tenant, user, order, body?.locale);
    }
    if (list) return await listOrders(env, tenant.tenantId, user, url.searchParams);
    const order = await getOwnedOrder(env, tenant.tenantId, user, url.searchParams.get('id') || '');
    if (!order) return privateJson({ code: 'ORDER_NOT_FOUND' }, 404);
    return detail ? await orderDetail(env, tenant, order, user) : await quoteReorder(request, env, tenant, order);
  } catch (error) {
    if (error instanceof DetailError) return privateJson({ code: error.code }, error.status);
    console.error('[Customer orders] Request failed', { route: path, tenant: tenant.tenantId });
    return privateJson({ code: 'ORDERS_UNAVAILABLE' }, 503);
  }
}
