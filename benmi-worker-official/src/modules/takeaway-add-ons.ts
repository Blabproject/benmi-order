import OrderCode from '../../../js/order-code.js';
import type { Env } from '../types/env';
import type { DetailRound, OrderDetailSnapshot } from '../types/order-detail';
import { tenantHasFeature, type TenantContext } from '../types/tenant';
import { json } from '../utils/http';
import { verifyLineCustomer } from './line-customer-identity';
import { hasDbColumn } from './operating-shifts';
import { buildDetailRound, DetailError, DetailView, detailStatement, readDetail, insertDetailItems } from './order-detail';
import { loadOptionCatalog } from './option-groups';
import { prepareOrderReceipt, pushOrderReceiptInBackground } from './line-order-receipts';
import { sha256Hex } from './staff';

export const takeawayAddOnFeature = 'takeaway_add_ons';
// Temporarily skip POS device pairing/locking for takeaway add-ons until counter onboarding is enforced.
export const requireTakeawayDeviceLock = false;
const noCache = { 'Cache-Control': 'private, no-store' };
const reply = (value: unknown, status = 200) => json(value, status, noCache);
const available = ['NEW', 'ACCEPTED'];
const reasons: Record<string, [string, string, string]> = {
  PICKUP_TOO_SOON: ['來不及在原取餐時間完成', 'Thời gian chuẩn bị không kịp giờ nhận', 'Cannot prepare by your pickup time'],
  UNAVAILABLE: ['加點品項目前無法供應', 'Món gọi thêm hiện không còn phục vụ', 'An added item is unavailable'],
  ORDER_CHANGED: ['原訂單狀態已變更', 'Trạng thái đơn gốc đã thay đổi', 'The original order status changed'],
};

interface ManagedOrder {
  key: string;
  order_id: string;
  display_key: string;
  status: string;
  pickup_time: string;
  total_amount: number;
  revision: number;
  detail_revision: number;
  round_count: number;
  takeaway_add_on_owner: string;
  payment: number;
}

interface AddOn {
  id: string;
  order_key: string;
  round_number: number | null;
  state: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  reason: string | null;
  input_json: string;
  round_json: string;
  request_hash: string;
  decision_revision: number | null;
  created_at: number;
}

type AddOnDetail = Pick<AddOn, 'id' | 'state' | 'reason' | 'round_number' | 'round_json' | 'decision_revision' | 'created_at'>;
type CustomerOrderDetail = Pick<ManagedOrder, 'status' | 'revision' | 'total_amount' | 'pickup_time' | 'payment'> & { snapshot_json: string };

function project(addOn: AddOnDetail) {
  const round = JSON.parse(addOn.round_json) as DetailRound;
  return { id: addOn.id, state: addOn.state, reason: addOn.reason, roundNumber: addOn.round_number,
    roundTotal: round.total, round, submittedAt: addOn.created_at, mergedIntoOrder: addOn.state === 'ACCEPTED' && addOn.decision_revision === null };
}

async function getOrder(env: Env, tenant: string, id: string, owner?: string) {
  return env.DB.prepare(`SELECT o.*, EXISTS(SELECT 1 FROM payments p WHERE p.tenant_id=o.tenant_id AND p.order_key=o.key) AS payment
    FROM orders o WHERE o.tenant_id=? AND o.order_id=? AND o.takeaway_add_on_owner IS NOT NULL
      AND o.dining_option='takeaway' AND COALESCE(o.source,'')<>'staff'${owner ? ' AND o.takeaway_add_on_owner=?' : ''}`)
    .bind(tenant, id, ...(owner ? [owner] : [])).first<ManagedOrder>();
}

const storeOpen = (tenant: TenantContext) => !['closed', 'paused'].includes(tenant.storeStatus || '');
const schemaReady = (env: Env) => hasDbColumn(env.DB, 'orders', 'takeaway_add_on_owner');
const hasPairedDevice = (env: Env, tenant: string) => env.DB.prepare(`SELECT 1 FROM takeaway_pos_devices
  WHERE tenant_id=? AND token_hash IS NOT NULL AND revoked_at IS NULL AND expires_at>? LIMIT 1`).bind(tenant, Date.now()).first();


export async function verifiedTakeawayOwner(request: Request, env: Env, tenant?: TenantContext | null) {
  if (!tenant || !tenantHasFeature(tenant, takeawayAddOnFeature)) return undefined;
  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || !await schemaReady(env)) return undefined;
  if (requireTakeawayDeviceLock && !await hasPairedDevice(env, tenant.tenantId)) return undefined;
  return await verifyLineCustomer(token, tenant.liffId).catch(() => null) || undefined;
}

export async function customerAddOnDetail(env: Env, tenant: TenantContext, id: string, user: string) {
  if (!await schemaReady(env)) return undefined;
  const owner = [tenant.tenantId, id, user];
  const [orderResult, requestsResult] = await env.DB.batch<CustomerOrderDetail | AddOnDetail>([
    env.DB.prepare(`SELECT o.status, o.revision, o.total_amount, o.pickup_time, s.snapshot_json,
      EXISTS(SELECT 1 FROM payments p WHERE p.tenant_id=o.tenant_id AND p.order_key=o.key) AS payment
      FROM orders o JOIN order_detail_snapshots s
        ON s.tenant_id=o.tenant_id AND s.order_key=o.key AND s.revision=o.detail_revision
      WHERE o.tenant_id=? AND o.order_id=? AND o.takeaway_add_on_owner=? AND o.dining_option='takeaway'`).bind(...owner),
    env.DB.prepare(`SELECT a.id, a.state, a.reason, a.round_number, a.round_json, a.decision_revision, a.created_at
      FROM orders o JOIN takeaway_add_ons a ON a.tenant_id=o.tenant_id AND a.order_key=o.key
      WHERE o.tenant_id=? AND o.order_id=? AND o.takeaway_add_on_owner=? AND o.dining_option='takeaway'
      ORDER BY a.created_at, a.rowid`).bind(...owner),
  ]);
  const order = orderResult.results[0] as CustomerOrderDetail | undefined;
  if (!order) return undefined;
  const requests = (requestsResult.results as AddOnDetail[]).map(project);
  const request = requests.at(-1) ?? null;
  const reason = request?.state === 'PENDING' ? 'ADD_ON_PENDING'
    : !available.includes(order.status) || order.payment ? 'ORDER_LOCKED'
      : !tenantHasFeature(tenant, takeawayAddOnFeature) ? 'FEATURE_DISABLED'
        : !storeOpen(tenant) ? 'STORE_PAUSED'
          : (requireTakeawayDeviceLock && !await hasPairedDevice(env, tenant.tenantId)) ? 'DEVICE_REQUIRED' : null;
  return {
    snapshot: JSON.parse(order.snapshot_json) as OrderDetailSnapshot,
    status: order.status, total: order.total_amount, pickupTime: order.pickup_time, revision: order.revision,
    addOn: { canAppend: reason === null, reason, revision: order.revision, request,
      // Confirmed rounds already live in the authoritative order snapshot.
      requests: requests.map(addOn => addOn.state === 'ACCEPTED' ? { ...addOn, round: undefined } : addOn) },
  };
}

async function loadRound(env: Env, tenant: TenantContext, order: ManagedOrder, input: any) {
  const catalog = await loadOptionCatalog(env, tenant.tenantId);
  const current = await readDetail(env, tenant.tenantId, order.key);
  if (!current || current.revision !== order.detail_revision) throw new DetailError('ORDER_CONFLICT', 409);
  const quantities = new Map<string, number>();
  for (const round of current.snapshot.rounds) {
    for (const item of round.items) quantities.set(item.itemId, (quantities.get(item.itemId) || 0) + item.quantity);
  }
  for (const item of input.items) {
    quantities.set(item.itemId, (quantities.get(item.itemId) || 0) + item.quantity);
    const limit = catalog.products.find(product => product.id === item.itemId)?.max_per_order;
    if (limit && quantities.get(item.itemId)! > limit) throw new DetailError('ITEM_LIMIT_EXCEEDED', 409);
  }
  const time = order.pickup_time;
  const round = await buildDetailRound(env, tenant.tenantId, { ...input, time }, order.round_count + 1,
    undefined, tenant.features, { quote: true, catalog });
  return { round, current };
}

function appendRound(env: Env, tenantId: string, order: ManagedOrder, current: { snapshot: OrderDetailSnapshot; revision: number },
  round: DetailRound, id: string, hash: string) {
  const snapshot: OrderDetailSnapshot = { ...current.snapshot, rounds: [...current.snapshot.rounds, round],
    total: Math.round((current.snapshot.total + round.total) * 100) / 100 };
  return [
    detailStatement(env, tenantId, order.key, current.revision + 1, id, hash, snapshot, 'append'),
    env.DB.prepare(`UPDATE orders SET detail_revision=?, total_amount=?, order_content=?, note=?, round_count=?,
      last_appended_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE tenant_id=? AND key=?`)
      .bind(current.revision + 1, snapshot.total, DetailView.text(snapshot), DetailView.notes(snapshot), round.roundNumber, tenantId, order.key),
    ...insertDetailItems(env, tenantId, order.key, { schemaVersion: 1, rounds: [round], total: round.total }),
  ];
}

export async function submitTakeawayAddOn(request: Request, env: Env, tenant: TenantContext, user: string, id: string) {
  if (!await schemaReady(env)) return reply({ code: 'FEATURE_DISABLED' }, 404);
  const tenantId = tenant.tenantId;
  const order = await getOrder(env, tenantId, id, user);
  if (!order) return reply({ code: 'ORDER_NOT_FOUND' }, 404);
  const body = await request.json().catch(() => null) as any;
  const { operationId, expectedRevision, items, orderSelections, note, total } = body || {};
  if (typeof operationId !== 'string' || !/^[\w-]{16,128}$/.test(operationId) || !Number.isInteger(expectedRevision)
    || !Number.isFinite(total) || !Array.isArray(items) || !items.length || items.length > 100
    || items.some(item => typeof item?.itemId !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99)
    || items.reduce((sum, item) => sum + item.quantity, 0) > 200 || !Array.isArray(orderSelections)
    || (note !== undefined && typeof note !== 'string')) return reply({ code: 'INVALID_CART' }, 400);

  const input = { items, orderSelections, note };
  const inputJson = JSON.stringify(input);
  if (inputJson.length > 130000) return reply({ code: 'INVALID_CART' }, 400);
  const hash = await sha256Hex(JSON.stringify({ input, id, total }));
  const replay = async () => {
    const existing = await env.DB.prepare('SELECT * FROM takeaway_add_ons WHERE tenant_id=? AND operation_id=?')
      .bind(tenantId, operationId).first<AddOn>();
    if (!existing) return null;
    if (existing.order_key !== order.key || existing.request_hash !== hash) return reply({ code: 'OPERATION_ID_REUSED' }, 409);
    return reply({ request: project(existing), idempotent: true });
  };
  const previous = await replay();
  if (previous) return previous;
  if (!tenantHasFeature(tenant, takeawayAddOnFeature) || !storeOpen(tenant)
    || (requireTakeawayDeviceLock && !await hasPairedDevice(env, tenantId))) {
    return reply({ code: 'FEATURE_UNAVAILABLE' }, 409);
  }
  if (!available.includes(order.status) || order.payment) return reply({ code: 'ORDER_LOCKED' }, 409);
  if (order.revision !== expectedRevision) return reply({ code: 'ORDER_CONFLICT' }, 409);

  if (await env.DB.prepare("SELECT 1 FROM takeaway_add_ons WHERE tenant_id=? AND order_key=? AND state='PENDING'")
    .bind(tenantId, order.key).first()) return reply({ code: 'ADD_ON_PENDING' }, 409);

  let quoted: Awaited<ReturnType<typeof loadRound>>;
  try {
    quoted = await loadRound(env, tenant, order, input);
  } catch (error) {
    return domainError(error);
  }
  const { current } = quoted;
  const round = quoted.round;
  if (Math.abs(round.total - total) > 0.001) return reply({ code: 'ORDER_PRICE_CHANGED', total: round.total }, 409);

  const mergeIntoOrder = order.status === 'NEW';
  const requestId = crypto.randomUUID();
  const now = Date.now();
  const addition: AddOn = {
    id: requestId, order_key: order.key, request_hash: hash, input_json: inputJson,
    state: mergeIntoOrder ? 'ACCEPTED' : 'PENDING', reason: null, decision_revision: null, created_at: now,
    round_number: mergeIntoOrder ? round.roundNumber : null,
    round_json: JSON.stringify(mergeIntoOrder ? round : { ...round, roundNumber: 0 }),
  };
  const insert = env.DB.prepare(`INSERT INTO takeaway_add_ons
    (id, tenant_id, order_key, operation_id, request_hash, submitted_revision, input_json, round_json, created_at,
      state, round_number, decided_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(requestId, tenantId, order.key, operationId, hash, expectedRevision, inputJson, addition.round_json,
      now, addition.state, addition.round_number, mergeIntoOrder ? now : null);
  try {
    if (mergeIntoOrder) {
      // The insert fences the order revision before any detail writes. POS acceptance
      // advances the same revision, so a stale submit cannot merge into a received order.
      await env.DB.batch([insert, ...appendRound(env, tenantId, order, current, round, requestId, hash)]);
    } else {
      await insert.run();
    }
    console.info('[TakeawayAddOn]', { tenantId, order: id, requestId, event: mergeIntoOrder ? 'merged' : 'submitted' });
    return reply({ request: project(addition), revision: expectedRevision + 1 }, 201);
  } catch (error) {
    return await replay() || domainError(error);
  }
}

function domainError(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  if (/TAKEAWAY_PENDING|UNIQUE constraint failed: takeaway_add_ons\.tenant_id, takeaway_add_ons\.order_key$/.test(code)) {
    return reply({ code: 'ADD_ON_PENDING' }, 409);
  }
  if (/TAKEAWAY_CONFLICT|ORDER_DETAIL_CONFLICT|ORDER_LOCKED/.test(code)) return reply({ code: 'ORDER_CONFLICT' }, 409);
  if (error instanceof DetailError) return reply({ code, error: code }, error.status);
  if (/^(OPTION_|PRODUCT_|INVALID_|MIN_ORDER_|ITEM_LIMIT_|EMPTY_|ORDER_SELECTIONS_)/.test(code)) {
    return reply({ code }, 409);
  }
  console.error('[TakeawayAddOn] operation failed', { code });
  return reply({ code: 'ADD_ON_UNAVAILABLE' }, 503);
}

export async function verifyTakeawayDevice(request: Request, env: Env, tenant: string) {
  const token = request.headers.get('X-Takeaway-Device');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return env.DB.prepare(`SELECT id FROM takeaway_pos_devices WHERE tenant_id=? AND token_hash=?
    AND revoked_at IS NULL AND expires_at>?`).bind(tenant, await sha256Hex(token), Date.now()).first<{ id: string }>();
}

function newDeviceToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function manageTakeawayDevice(request: Request, env: Env, tenant: string, id?: string) {
  if (!await schemaReady(env)) return reply({ code: 'FEATURE_DISABLED' }, 404);
  if (request.method === 'DELETE' && id) {
    await env.DB.prepare(`UPDATE takeaway_pos_devices SET revoked_at=?, pairing_hash=NULL, token_hash=NULL
      WHERE tenant_id=? AND id=?`).bind(Date.now(), tenant, id).run();
    return reply({ success: true });
  }
  if (request.method !== 'POST' || id) return reply({ code: 'NOT_FOUND' }, 404);
  const body = await request.json().catch(() => null) as { label?: string } | null;
  const label = typeof body?.label === 'string' ? body.label.trim() : '';
  if (!label || label.length > 80) return reply({ code: 'INVALID_LABEL' }, 400);
  const pairingToken = newDeviceToken(), deviceId = crypto.randomUUID(), expiresAt = Date.now() + 10 * 60000;
  const result = await env.DB.prepare(`INSERT INTO takeaway_pos_devices (id, tenant_id, label, pairing_hash, pairing_expires_at)
    SELECT ?,tenant_id,?,?,? FROM tenant_config WHERE tenant_id=? AND is_active=1`)
    .bind(deviceId, label, await sha256Hex(pairingToken), expiresAt, tenant).run();
  if (!result.meta.changes) return reply({ code: 'TENANT_NOT_FOUND' }, 404);
  return reply({ id: deviceId, expiresAt, pairingFragment: '#takeaway-pair=' + pairingToken }, 201);
}

async function pairDevice(request: Request, env: Env, tenant: string) {
  if (!await schemaReady(env)) return reply({ code: 'FEATURE_DISABLED' }, 404);
  const body = await request.json().catch(() => null) as { token?: string } | null;
  if (typeof body?.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)) return reply({ code: 'INVALID_PAIRING' }, 400);
  const token = newDeviceToken(), expiresAt = Date.now() + 90 * 86400000;
  const paired = await env.DB.prepare(`UPDATE takeaway_pos_devices SET pairing_hash=NULL, token_hash=?, expires_at=?
    WHERE tenant_id=? AND pairing_hash=? AND pairing_expires_at>? AND revoked_at IS NULL RETURNING id`)
    .bind(await sha256Hex(token), expiresAt, tenant, await sha256Hex(body.token), Date.now()).first<{ id: string }>();
  return paired ? reply({ token, expiresAt }) : reply({ code: 'INVALID_PAIRING' }, 401);
}

async function decide(request: Request, env: Env, tenant: TenantContext, ctx: ExecutionContext | undefined, orderId: string, id: string) {
  const tenantId = tenant.tenantId;
  const body = await request.json().catch(() => null) as any;
  if (!body || !Number.isInteger(body.expectedRevision) || !['ACCEPTED','DECLINED'].includes(body.state)
    || (body.state === 'DECLINED' && !['UNAVAILABLE','PICKUP_TOO_SOON'].includes(body.reason))) return reply({ code: 'INVALID_DECISION' }, 400);
  const order = await getOrder(env, tenantId, orderId);
  if (!order) return reply({ code: 'ORDER_NOT_FOUND' }, 404);
  const addOn = await env.DB.prepare('SELECT * FROM takeaway_add_ons WHERE tenant_id=? AND order_key=? AND id=?')
    .bind(tenantId, order.key, id).first<AddOn>();
  if (!addOn) return reply({ code: 'ADD_ON_NOT_FOUND' }, 404);
  if (addOn.state !== 'PENDING') {
    if (addOn.state === body.state && (body.state === 'ACCEPTED' || body.reason === addOn.reason)) {
      return reply({ request: project(addOn), revision: order.revision, idempotent: true });
    }
    return reply({ code: 'ORDER_CONFLICT' }, 409);
  }
  if (order.revision !== body.expectedRevision || order.payment || !available.includes(order.status)) {
    return reply({ code: 'ORDER_CONFLICT' }, 409);
  }

  const accepting = body.state === 'ACCEPTED';
  if (accepting && order.status !== 'ACCEPTED') return reply({ code: 'ACCEPT_ORDER_FIRST' }, 409);
  const round = JSON.parse(addOn.round_json) as DetailRound;
  const roundNumber = accepting ? order.round_count + 1 : null;
  if (roundNumber !== null) round.roundNumber = roundNumber;
  const decisionReason = accepting ? null : body.reason as string;
  const now = Date.now();
  const statements = [env.DB.prepare(`UPDATE takeaway_add_ons SET state=?, reason=?, decided_at=?, decision_revision=?,
    round_number=?, round_json=?, print_state=? WHERE tenant_id=? AND order_key=? AND id=?`)
    .bind(body.state, decisionReason, now, order.revision, roundNumber, JSON.stringify(round),
      accepting ? 'QUEUED' : null, tenantId, order.key, id)];

  if (accepting) {
    const { current } = await loadRound(env, tenant, order, JSON.parse(addOn.input_json));
    statements.push(...appendRound(env, tenantId, order, current, round, id, addOn.request_hash));
  }

  const locale = tenant.locale === 'vi' ? 1 : tenant.locale === 'en' ? 2 : 0;
  const desc = decisionReason ? reasons[decisionReason] : null;
  const text = desc ? desc[locale] : [
    `已接受加點第 ${roundNumber} 輪`,
    `Quán đã nhận món thêm đợt ${roundNumber}`,
    `Add-on round ${roundNumber} accepted`,
  ][locale];
  const message = `${OrderCode.format(order.display_key)} · ${text}`;
  const receipt = await prepareOrderReceipt(env, tenantId, order.key, order.takeaway_add_on_owner, 'append', message, {
    type: 'bubble', body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text: message, wrap: true }] },
  });
  if (receipt) statements.push(receipt.statement);
  await env.DB.batch(statements);
  await pushOrderReceiptInBackground(env, receipt?.notification.id, ctx, tenant);
  console.info('[TakeawayAddOn]', { tenantId, order: orderId, requestId: id, event: body.state });
  return reply({ request: project({ ...addOn, state: body.state, reason: decisionReason, decision_revision: order.revision, round_number: roundNumber, round_json: JSON.stringify(round) }),
    revision: order.revision + 1 });
}

async function loadPosRequests(env: Env, tenant: string) {
  // A timed-out claim may have reached the device. Only a human can release it.
  const { results } = await env.DB.prepare(`SELECT a.*, o.order_id, o.display_key, o.customer_name, o.pickup_time,
    CASE WHEN a.print_state='CLAIMED' AND a.print_claimed_at<? THEN 'UNKNOWN' ELSE a.print_state END AS print_status,
    o.status AS order_status, o.revision FROM takeaway_add_ons a JOIN orders o ON o.tenant_id=a.tenant_id AND o.key=a.order_key
    WHERE a.tenant_id=? AND (a.state='PENDING' OR a.print_state IN ('QUEUED','CLAIMED','UNKNOWN'))
      AND o.status IN ('NEW','ACCEPTED','DONE') ORDER BY a.created_at LIMIT 500`).bind(Date.now() - 60000, tenant)
    .all<AddOn & { order_id: string; display_key: string; customer_name: string; pickup_time: string; order_status: string; revision: number; print_status: string }>();
  return reply({ requests: results.map(row => ({ ...project(row), orderKey: row.order_key, orderId: row.order_id,
    displayKey: row.display_key, customer: row.customer_name, pickupTime: row.pickup_time,
    orderStatus: row.order_status, revision: row.revision, printState: row.print_status })) });
}

async function printAction(request: Request, env: Env, tenant: string, deviceId: string, id: string) {
  const body = await request.json().catch(() => null) as any;
  if (body?.action === 'claim' || body?.action === 'reprint') {
    const claim = crypto.randomUUID();
    const stateCheck = body.action === 'claim' ? "print_state='QUEUED'"
      : "(print_state='UNKNOWN' OR (print_state='CLAIMED' AND print_claimed_at<?))";
    const row = await env.DB.prepare(`UPDATE takeaway_add_ons SET print_state='CLAIMED', print_claim=?, print_device=?, print_claimed_at=?
      WHERE tenant_id=? AND id=? AND ${stateCheck} AND EXISTS (
        SELECT 1 FROM orders o WHERE o.tenant_id=takeaway_add_ons.tenant_id AND o.key=takeaway_add_ons.order_key
          AND o.status IN ('ACCEPTED','DONE')
      ) RETURNING id`).bind(claim, deviceId, Date.now(), tenant, id, ...(body.action === 'claim' ? [] : [Date.now() - 60000])).first();
    return row ? reply({ claim }) : reply({ code: 'PRINT_CONFLICT' }, 409);
  }
  if (!['sent','uncertain'].includes(body?.action) || typeof body.claim !== 'string') return reply({ code: 'INVALID_PRINT_ACTION' }, 400);
  const result = await env.DB.prepare(`UPDATE takeaway_add_ons SET print_state=?
    WHERE tenant_id=? AND id=? AND print_claim=? AND print_device=? AND print_state IN ('CLAIMED','UNKNOWN')`)
    .bind(body.action === 'sent' ? 'SENT' : 'UNKNOWN', tenant, id, body.claim, deviceId).run();
  return result.meta.changes ? reply({ success: true }) : reply({ code: 'PRINT_CONFLICT' }, 409);
}

export async function handleTakeawayPos(request: Request, env: Env, tenant: TenantContext | null, path: string, ctx?: ExecutionContext) {
  if (!tenant) return reply({ code: 'TENANT_NOT_FOUND' }, 404);
  try {
    if (path === '/api/pos/takeaway-pair' && request.method === 'POST') return await pairDevice(request, env, tenant.tenantId);
    if (!await schemaReady(env)) return reply({ code: 'FEATURE_DISABLED' }, 404);
    const device = requireTakeawayDeviceLock ? await verifyTakeawayDevice(request, env, tenant.tenantId) : null;
    if (requireTakeawayDeviceLock && !device) return reply({ code: 'DEVICE_REQUIRED' }, 401);
    const deviceId = device?.id || 'pos-unpaired';
    if (path === '/api/pos/takeaway-add-ons' && request.method === 'GET') return await loadPosRequests(env, tenant.tenantId);
    const print = /^\/api\/pos\/takeaway-add-ons\/([\w-]+)\/print$/.exec(path);
    if (print && request.method === 'POST') return await printAction(request, env, tenant.tenantId, deviceId, print[1]);
    const decision = /^\/api\/pos\/orders\/([\w-]+)\/add-ons\/([\w-]+)$/.exec(path);
    if (decision && request.method === 'PATCH') return await decide(request, env, tenant, ctx, decision[1], decision[2]);
    return reply({ code: 'NOT_FOUND' }, 404);
  } catch (error) {
    return domainError(error);
  }
}
