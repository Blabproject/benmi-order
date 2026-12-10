import OrderCode from '../../../js/order-code.js';
import type { Env } from '../types/env';
import type { DetailRound, OrderDetailSnapshot } from '../types/order-detail';
import type { TenantContext } from '../types/tenant';
import { json } from '../utils/http';
import { verifyLineCustomer } from './line-customer-identity';
import { hasDbColumn, hasDbTable } from './operating-shifts';
import { buildDetailRound, DetailError, DetailView, detailStatement, readDetail, insertDetailItems } from './order-detail';
import { loadOptionCatalog } from './option-groups';
import { prepareOrderReceipt, pushOrderReceiptInBackground } from './line-order-receipts';
import { resolveOrderAddOnActionButton } from './line/templates/order-receipt';
import { sha256Hex } from './staff';
import {
  addOnOwnerColumnReady,
  decideOrderRoundStatement,
  insertOrderRoundStatement,
  orderItemsRoundIdReady,
  orderRoundsReady,
  resolveTenantRoundPolicy,
  tenantSupportsAnyAddOn,
} from './order-rounds';

export const takeawayAddOnFeature = 'takeaway_add_ons';
// Temporarily skip POS device pairing/locking for takeaway add-ons until counter onboarding is enforced.
export const requireTakeawayDeviceLock = false;
const noCache = { 'Cache-Control': 'private, no-store' };
const reply = (value: unknown, status = 200) => json(value, status, noCache);
const reasons: Record<string, [string, string, string]> = {
  PICKUP_TOO_SOON: ['來不及在原取餐時間完成', 'Thời gian chuẩn bị không kịp giờ nhận', 'Cannot prepare by your pickup time'],
  UNAVAILABLE: ['加點品項目前無法供應', 'Món gọi thêm hiện không còn phục vụ', 'An added item is unavailable'],
  ORDER_CHANGED: ['原訂單狀態已變更', 'Trạng thái đơn gốc đã thay đổi', 'The original order status changed'],
};

interface ManagedOrder {
  key: string;
  order_id: string;
  display_key: string;
  dining_option: string;
  table_number: string | null;
  status: string;
  pickup_time: string;
  total_amount: number;
  revision: number;
  detail_revision: number;
  round_count: number;
  takeaway_add_on_owner: string | null;
  add_on_owner: string | null;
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
  has_round_row?: boolean;
  has_legacy_row?: boolean;
}

type AddOnDetail = Pick<AddOn, 'id' | 'state' | 'reason' | 'round_number' | 'round_json' | 'decision_revision' | 'created_at'>;
type CustomerOrderDetail = Pick<ManagedOrder, 'status' | 'revision' | 'total_amount' | 'pickup_time' | 'dining_option' | 'payment'> & { snapshot_json: string };

function project(addOn: AddOnDetail) {
  const round = JSON.parse(addOn.round_json) as DetailRound;
  return {
    id: addOn.id,
    state: addOn.state,
    reason: addOn.reason,
    roundNumber: addOn.round_number,
    roundTotal: round.total,
    round,
    submittedAt: addOn.created_at,
    mergedIntoOrder: addOn.state === 'ACCEPTED' && addOn.decision_revision === null,
  };
}

function buildAddOnDecisionBubble(message: string, order: ManagedOrder, tenant: TenantContext) {
  const button = resolveOrderAddOnActionButton({
    key: order.key,
    orderId: order.order_id,
    displayKey: order.display_key,
    customer: '',
    time: order.pickup_time,
    content: '',
    status: order.status as any,
    createdAt: Date.now(),
    total: order.total_amount,
    diningOption: (order.dining_option as any) || 'takeaway',
    tableNumber: order.table_number,
    takeawayAddOnManaged: true,
    payment: order.payment
      ? { id: '', method: 'line_pay', status: 'PAID', amount: order.total_amount, currency: 'TWD', paidAt: null, refundedAmount: 0 }
      : undefined,
  }, tenant);

  return {
    type: 'bubble',
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '16px',
      contents: [{ type: 'text', text: message, wrap: true, size: 'sm', color: '#1E293B' }],
    },
    ...(button ? {
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '12px',
        contents: [button],
      },
    } : {}),
  };
}

const mapApprovalState = (approval: string): 'PENDING' | 'ACCEPTED' | 'DECLINED' =>
  approval === 'AUTO_ACCEPTED' || approval === 'ACCEPTED' ? 'ACCEPTED'
    : approval === 'DECLINED' || approval === 'CANCELLED' ? 'DECLINED'
      : 'PENDING';

async function ownerPredicate(env: Env, alias: string, owner?: string) {
  const [hasAddOnOwner, hasTakeawayOwner] = await Promise.all([
    addOnOwnerColumnReady(env),
    hasDbColumn(env.DB, 'orders', 'takeaway_add_on_owner'),
  ]);
  const expr = hasAddOnOwner && hasTakeawayOwner
    ? `COALESCE(${alias}.add_on_owner, ${alias}.takeaway_add_on_owner)`
    : hasAddOnOwner
      ? `${alias}.add_on_owner`
      : `${alias}.takeaway_add_on_owner`;
  return {
    hasAddOnOwner,
    hasTakeawayOwner,
    sql: owner ? `${expr} = ?` : `${expr} IS NOT NULL`,
    selectCols: `${hasAddOnOwner ? `${alias}.add_on_owner` : 'NULL AS add_on_owner'}, ${hasTakeawayOwner ? `${alias}.takeaway_add_on_owner` : 'NULL AS takeaway_add_on_owner'}`,
  };
}

async function getOrder(env: Env, tenant: string, id: string, owner?: string) {
  const pred = await ownerPredicate(env, 'o', owner);
  if (!pred.hasAddOnOwner && !pred.hasTakeawayOwner) return null;
  return env.DB.prepare(`SELECT o.key, o.order_id, o.display_key, o.dining_option, o.table_number, o.status,
      o.pickup_time, o.total_amount, o.revision, o.detail_revision, o.round_count, ${pred.selectCols},
      EXISTS(SELECT 1 FROM payments p WHERE p.tenant_id=o.tenant_id AND p.order_key=o.key) AS payment
    FROM orders o
    WHERE o.tenant_id=? AND o.order_id=? AND ${pred.sql}
      AND COALESCE(o.source,'')<>'staff'`)
    .bind(tenant, id, ...(owner ? [owner] : [])).first<ManagedOrder>();
}

const storeOpen = (tenant: TenantContext) => !['closed', 'paused'].includes(tenant.storeStatus || '');
const schemaReady = async (env: Env) =>
  await addOnOwnerColumnReady(env) || await hasDbColumn(env.DB, 'orders', 'takeaway_add_on_owner');
const hasPairedDevice = (env: Env, tenant: string) => env.DB.prepare(`SELECT 1 FROM takeaway_pos_devices
  WHERE tenant_id=? AND token_hash IS NOT NULL AND revoked_at IS NULL AND expires_at>? LIMIT 1`).bind(tenant, Date.now()).first();

export async function verifiedTakeawayOwner(request: Request, env: Env, tenant?: TenantContext | null) {
  return verifiedCustomerAddOnOwner(request, env, tenant, 'takeaway');
}

export async function verifiedCustomerAddOnOwner(
  request: Request,
  env: Env,
  tenant?: TenantContext | null,
  diningOption?: string
) {
  if (!tenant) return undefined;
  const enabled = diningOption
    ? resolveTenantRoundPolicy(tenant, diningOption).allowAddOn
    : tenantSupportsAnyAddOn(tenant);
  if (!enabled) return undefined;
  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || (!await schemaReady(env) && !await orderRoundsReady(env))) return undefined;
  if (requireTakeawayDeviceLock && !await hasPairedDevice(env, tenant.tenantId)) return undefined;
  return await verifyLineCustomer(token, tenant.liffId).catch(() => null) || undefined;
}

async function loadOrderAddOnRows(env: Env, tenantId: string, orderKey: string): Promise<AddOn[]> {
  const [hasRounds, hasLegacy] = await Promise.all([
    orderRoundsReady(env),
    hasDbTable(env.DB, 'takeaway_add_ons'),
  ]);
  const merged = new Map<string, AddOn>();
  if (hasRounds) {
    const { results } = await env.DB.prepare(`SELECT id, order_key, round_number, approval_state, reason,
        input_json, round_json, request_hash, decision_revision, created_at
      FROM order_rounds
      WHERE tenant_id=? AND order_key=? AND round_type='ADD_ON'
      ORDER BY created_at ASC, rowid ASC`).bind(tenantId, orderKey).all<any>();
    for (const r of results) {
      merged.set(r.id, {
        id: r.id,
        order_key: r.order_key,
        round_number: r.round_number,
        state: mapApprovalState(r.approval_state),
        reason: r.reason,
        input_json: r.input_json,
        round_json: r.round_json,
        request_hash: r.request_hash,
        decision_revision: r.decision_revision,
        created_at: r.created_at,
        has_round_row: true,
        has_legacy_row: false,
      });
    }
  }
  if (hasLegacy) {
    const { results } = await env.DB.prepare(`SELECT id, order_key, round_number, state, reason,
        input_json, round_json, request_hash, decision_revision, created_at
      FROM takeaway_add_ons
      WHERE tenant_id=? AND order_key=?
      ORDER BY created_at ASC, rowid ASC`).bind(tenantId, orderKey).all<AddOn>();
    for (const r of results) {
      const existing = merged.get(r.id);
      if (existing) {
        existing.has_legacy_row = true;
      } else {
        merged.set(r.id, { ...r, has_round_row: false, has_legacy_row: true });
      }
    }
  }
  return [...merged.values()].sort((a, b) => a.created_at - b.created_at);
}

export async function customerAddOnDetail(env: Env, tenant: TenantContext, id: string, user: string) {
  if (!await schemaReady(env)) return undefined;
  const pred = await ownerPredicate(env, 'o', user);
  const order = await env.DB.prepare(`SELECT o.key, o.status, o.revision, o.total_amount, o.pickup_time, o.dining_option, s.snapshot_json,
      EXISTS(SELECT 1 FROM payments p WHERE p.tenant_id=o.tenant_id AND p.order_key=o.key) AS payment
    FROM orders o JOIN order_detail_snapshots s
      ON s.tenant_id=o.tenant_id AND s.order_key=o.key AND s.revision=o.detail_revision
    WHERE o.tenant_id=? AND o.order_id=? AND ${pred.sql} AND COALESCE(o.source,'')<>'staff'`)
    .bind(tenant.tenantId, id, user).first<CustomerOrderDetail & { key: string }>();
  if (!order) return undefined;

  const rawRows = await loadOrderAddOnRows(env, tenant.tenantId, order.key);
  const requests = rawRows.map(project);
  const pendingRequests = requests.filter(r => r.state === 'PENDING');
  const pendingCount = pendingRequests.length;
  const pendingTotal = Math.round(pendingRequests.reduce((sum, r) => sum + (Number(r.roundTotal) || 0), 0) * 100) / 100;
  const request = pendingRequests.at(-1) ?? requests.at(-1) ?? null;

  const policy = resolveTenantRoundPolicy(tenant, order.dining_option);
  const reason = !policy.allowedOrderStatuses.includes(order.status) || order.payment ? 'ORDER_LOCKED'
    : !policy.allowAddOn ? 'FEATURE_DISABLED'
      : !storeOpen(tenant) ? 'STORE_PAUSED'
        : (requireTakeawayDeviceLock && !await hasPairedDevice(env, tenant.tenantId)) ? 'DEVICE_REQUIRED'
          : pendingCount >= policy.maxPendingRounds ? 'ADD_ON_LIMIT_REACHED'
            : null;
  return {
    snapshot: JSON.parse(order.snapshot_json) as OrderDetailSnapshot,
    status: order.status,
    total: order.total_amount,
    pickupTime: order.pickup_time,
    revision: order.revision,
    addOn: {
      canAppend: reason === null,
      reason,
      revision: order.revision,
      pendingCount,
      pendingTotal,
      maxPendingRounds: policy.maxPendingRounds,
      request,
      // Confirmed rounds already live in the authoritative order snapshot.
      requests: requests.map(addOn => addOn.state === 'ACCEPTED' ? { ...addOn, round: undefined } : addOn),
    },
  };
}

async function loadRound(
  env: Env,
  tenant: TenantContext,
  order: ManagedOrder,
  input: any,
  excludePendingIds: Set<string> = new Set(),
) {
  const catalog = await loadOptionCatalog(env, tenant.tenantId);
  const current = await readDetail(env, tenant.tenantId, order.key);
  if (!current || current.revision !== order.detail_revision) throw new DetailError('ORDER_CONFLICT', 409);
  const quantities = new Map<string, number>();
  for (const round of current.snapshot.rounds) {
    for (const item of round.items) quantities.set(item.itemId, (quantities.get(item.itemId) || 0) + item.quantity);
  }
  const existingRows = await loadOrderAddOnRows(env, tenant.tenantId, order.key);
  for (const pending of existingRows) {
    if (pending.state !== 'PENDING' || excludePendingIds.has(pending.id)) continue;
    try {
      const pendingRound = JSON.parse(pending.round_json) as DetailRound;
      for (const item of pendingRound.items || []) {
        quantities.set(item.itemId, (quantities.get(item.itemId) || 0) + item.quantity);
      }
    } catch {}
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

function appendRound(
  env: Env,
  tenantId: string,
  order: ManagedOrder,
  current: { snapshot: OrderDetailSnapshot; revision: number },
  round: DetailRound,
  id: string,
  hash: string,
  roundIdForItems?: string
) {
  const snapshot: OrderDetailSnapshot = {
    ...current.snapshot,
    rounds: [...current.snapshot.rounds, round],
    total: Math.round((current.snapshot.total + round.total) * 100) / 100,
  };
  return [
    detailStatement(env, tenantId, order.key, current.revision + 1, id, hash, snapshot, 'append'),
    env.DB.prepare(`UPDATE orders SET detail_revision=?, total_amount=?, order_content=?, note=?, round_count=?,
      last_appended_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE tenant_id=? AND key=?`)
      .bind(current.revision + 1, snapshot.total, DetailView.text(snapshot), DetailView.notes(snapshot), round.roundNumber, tenantId, order.key),
    ...insertDetailItems(env, tenantId, order.key, { schemaVersion: 1, rounds: [round], total: round.total }, roundIdForItems),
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

  const [hasOrderRounds, hasLegacyTable, hasItemRoundId] = await Promise.all([
    orderRoundsReady(env),
    hasDbTable(env.DB, 'takeaway_add_ons'),
    orderItemsRoundIdReady(env),
  ]);

  const replay = async () => {
    let existing: AddOn | null = null;
    if (hasOrderRounds) {
      const r = await env.DB.prepare(`SELECT id, order_key, round_number, approval_state, reason, input_json,
          round_json, request_hash, decision_revision, created_at
        FROM order_rounds WHERE tenant_id=? AND operation_id=?`).bind(tenantId, operationId).first<any>();
      if (r) {
        existing = {
          id: r.id, order_key: r.order_key, round_number: r.round_number,
          state: mapApprovalState(r.approval_state), reason: r.reason, input_json: r.input_json,
          round_json: r.round_json, request_hash: r.request_hash,
          decision_revision: r.decision_revision, created_at: r.created_at,
        };
      }
    }
    if (!existing && hasLegacyTable) {
      existing = await env.DB.prepare('SELECT * FROM takeaway_add_ons WHERE tenant_id=? AND operation_id=?')
        .bind(tenantId, operationId).first<AddOn>();
    }
    if (!existing) return null;
    if (existing.order_key !== order.key || existing.request_hash !== hash) return reply({ code: 'OPERATION_ID_REUSED' }, 409);
    return reply({ request: project(existing), idempotent: true });
  };
  const previous = await replay();
  if (previous) return previous;

  const policy = resolveTenantRoundPolicy(tenant, order.dining_option);
  if (!policy.allowAddOn || !storeOpen(tenant)
    || (requireTakeawayDeviceLock && !await hasPairedDevice(env, tenantId))) {
    return reply({ code: 'FEATURE_UNAVAILABLE' }, 409);
  }
  if (!policy.allowedOrderStatuses.includes(order.status) || order.payment) return reply({ code: 'ORDER_LOCKED' }, 409);
  if (order.revision !== expectedRevision) return reply({ code: 'ORDER_CONFLICT' }, 409);

  const existingRows = await loadOrderAddOnRows(env, tenantId, order.key);
  const pendingCount = existingRows.filter(row => row.state === 'PENDING').length;
  if (pendingCount >= policy.maxPendingRounds) {
    return reply({ code: 'ADD_ON_LIMIT_REACHED', maxPendingRounds: policy.maxPendingRounds }, 409);
  }

  let quoted: Awaited<ReturnType<typeof loadRound>>;
  try {
    quoted = await loadRound(env, tenant, order, input);
  } catch (error) {
    return domainError(error);
  }
  const { current, round } = quoted;
  if (Math.abs(round.total - total) > 0.001) return reply({ code: 'ORDER_PRICE_CHANGED', total: round.total }, 409);

  const mergeIntoOrder = order.status === 'NEW';
  const requestId = crypto.randomUUID();
  const now = Date.now();
  const roundPayload = mergeIntoOrder ? round : { ...round, roundNumber: 0 };
  const roundJson = JSON.stringify(roundPayload);
  const addition: AddOn = {
    id: requestId,
    order_key: order.key,
    request_hash: hash,
    input_json: inputJson,
    state: mergeIntoOrder ? 'ACCEPTED' : 'PENDING',
    reason: null,
    decision_revision: null,
    created_at: now,
    round_number: mergeIntoOrder ? round.roundNumber : null,
    round_json: roundJson,
  };

  const statements: D1PreparedStatement[] = [];
  const writeLegacy = hasLegacyTable && order.dining_option === 'takeaway' && Boolean(order.takeaway_add_on_owner);

  if (hasOrderRounds) {
    statements.push(insertOrderRoundStatement(env, {
      id: requestId,
      tenantId,
      orderKey: order.key,
      roundNumber: addition.round_number,
      roundType: 'ADD_ON',
      source: 'customer_liff',
      approvalState: mergeIntoOrder ? 'AUTO_ACCEPTED' : 'PENDING',
      kitchenState: mergeIntoOrder ? 'QUEUED' : 'WAITING_APPROVAL',
      // Merged rounds on NEW orders print with initial order acceptance; only ACCEPTED-order add-ons queue tickets on POS decision.
      printState: null,
      roundTotal: round.total,
      operationId,
      requestHash: hash,
      submittedRevision: expectedRevision,
      decisionRevision: null,
      inputJson,
      roundJson,
      createdBy: user,
      createdAt: now,
      decidedAt: mergeIntoOrder ? now : null,
    }));
  }

  if (writeLegacy) {
    statements.push(env.DB.prepare(`INSERT INTO takeaway_add_ons
      (id, tenant_id, order_key, operation_id, request_hash, submitted_revision, input_json, round_json, created_at,
        state, round_number, decided_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(requestId, tenantId, order.key, operationId, hash, expectedRevision, inputJson, roundJson,
        now, addition.state, addition.round_number, mergeIntoOrder ? now : null));
  }

  if (mergeIntoOrder) {
    statements.push(...appendRound(env, tenantId, order, current, round, requestId, hash, hasItemRoundId ? requestId : undefined));
  }

  try {
    await env.DB.batch(statements);
    console.info('[TakeawayAddOn]', {
      tenantId, order: id, requestId, diningOption: order.dining_option,
      event: mergeIntoOrder ? 'merged' : 'submitted',
    });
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
  if (!body || !Number.isInteger(body.expectedRevision) || !['ACCEPTED', 'DECLINED'].includes(body.state)
    || (body.state === 'DECLINED' && !['UNAVAILABLE', 'PICKUP_TOO_SOON'].includes(body.reason))) return reply({ code: 'INVALID_DECISION' }, 400);
  const order = await getOrder(env, tenantId, orderId);
  if (!order) return reply({ code: 'ORDER_NOT_FOUND' }, 404);

  const [hasOrderRounds, hasLegacyTable, hasItemRoundId] = await Promise.all([
    orderRoundsReady(env),
    hasDbTable(env.DB, 'takeaway_add_ons'),
    orderItemsRoundIdReady(env),
  ]);

  const roundRow = hasOrderRounds
    ? await env.DB.prepare('SELECT * FROM order_rounds WHERE tenant_id=? AND order_key=? AND id=?')
      .bind(tenantId, order.key, id).first<any>()
    : null;
  const legacyRow = hasLegacyTable
    ? await env.DB.prepare('SELECT * FROM takeaway_add_ons WHERE tenant_id=? AND order_key=? AND id=?')
      .bind(tenantId, order.key, id).first<AddOn>()
    : null;

  if (!roundRow && !legacyRow) return reply({ code: 'ADD_ON_NOT_FOUND' }, 404);

  const currentState = roundRow ? mapApprovalState(roundRow.approval_state) : legacyRow!.state;
  const addOn: AddOn = legacyRow ? { ...legacyRow } : {
    id: roundRow.id,
    order_key: roundRow.order_key,
    round_number: roundRow.round_number,
    state: currentState,
    reason: roundRow.reason,
    input_json: roundRow.input_json,
    round_json: roundRow.round_json,
    request_hash: roundRow.request_hash,
    decision_revision: roundRow.decision_revision,
    created_at: roundRow.created_at,
  };

  if (addOn.state !== 'PENDING') {
    if (addOn.state === body.state && (body.state === 'ACCEPTED' || body.reason === addOn.reason)) {
      return reply({ request: project(addOn), revision: order.revision, idempotent: true });
    }
    return reply({ code: 'ORDER_CONFLICT' }, 409);
  }
  const policy = resolveTenantRoundPolicy(tenant, order.dining_option);
  if (order.revision !== body.expectedRevision || order.payment || !policy.allowedOrderStatuses.includes(order.status)) {
    return reply({ code: 'ORDER_CONFLICT' }, 409);
  }

  const accepting = body.state === 'ACCEPTED';
  if (accepting && order.status !== 'ACCEPTED') return reply({ code: 'ACCEPT_ORDER_FIRST' }, 409);
  const round = JSON.parse(addOn.round_json) as DetailRound;
  const roundNumber = accepting ? order.round_count + 1 : null;
  if (roundNumber !== null) round.roundNumber = roundNumber;
  const decisionReason = accepting ? null : body.reason as string;
  const now = Date.now();
  const roundJson = JSON.stringify(round);
  const statements: D1PreparedStatement[] = [];

  if (roundRow) {
    statements.push(decideOrderRoundStatement(env, {
      tenantId,
      orderKey: order.key,
      id,
      approvalState: body.state,
      reason: decisionReason,
      decidedAt: now,
      decisionRevision: order.revision,
      roundNumber,
      roundJson,
    }));
  }
  if (legacyRow) {
    statements.push(env.DB.prepare(`UPDATE takeaway_add_ons SET state=?, reason=?, decided_at=?, decision_revision=?,
      round_number=?, round_json=?, print_state=? WHERE tenant_id=? AND order_key=? AND id=?`)
      .bind(body.state, decisionReason, now, order.revision, roundNumber, roundJson,
        accepting ? 'QUEUED' : null, tenantId, order.key, id));
  }

  if (accepting) {
    const { current } = await loadRound(env, tenant, order, JSON.parse(addOn.input_json), new Set([id]));
    statements.push(...appendRound(env, tenantId, order, current, round, id, addOn.request_hash, hasItemRoundId ? id : undefined));
  }

  const locale = tenant.locale === 'vi' ? 1 : tenant.locale === 'en' ? 2 : 0;
  const desc = decisionReason ? reasons[decisionReason] : null;
  const text = desc ? desc[locale] : [
    `已接受加點第 ${roundNumber} 輪`,
    `Quán đã nhận món thêm đợt ${roundNumber}`,
    `Add-on round ${roundNumber} accepted`,
  ][locale];
  const message = `${OrderCode.format(order.display_key)} · ${text}`;
  const owner = order.add_on_owner || order.takeaway_add_on_owner || '';
  const receipt = await prepareOrderReceipt(
    env,
    tenantId,
    order.key,
    owner,
    'append',
    message,
    buildAddOnDecisionBubble(message, order, tenant),
  );
  if (receipt) statements.push(receipt.statement);
  await env.DB.batch(statements);
  await pushOrderReceiptInBackground(env, receipt?.notification.id, ctx, tenant);
  console.info('[TakeawayAddOn]', { tenantId, order: orderId, requestId: id, event: body.state });
  return reply({
    request: project({
      ...addOn,
      state: body.state,
      reason: decisionReason,
      decision_revision: order.revision,
      round_number: roundNumber,
      round_json: roundJson,
    }),
    revision: order.revision + 1,
  });
}

async function decideAll(request: Request, env: Env, tenant: TenantContext, ctx: ExecutionContext | undefined, orderId: string) {
  const tenantId = tenant.tenantId;
  const body = await request.json().catch(() => null) as any;
  if (!body || !Number.isInteger(body.expectedRevision)) return reply({ code: 'INVALID_DECISION' }, 400);
  const order = await getOrder(env, tenantId, orderId);
  if (!order) return reply({ code: 'ORDER_NOT_FOUND' }, 404);
  if (order.status === 'NEW') return reply({ code: 'ACCEPT_ORDER_FIRST' }, 409);
  const policy = resolveTenantRoundPolicy(tenant, order.dining_option);
  if (order.revision !== body.expectedRevision || order.payment || !policy.allowedOrderStatuses.includes(order.status)) {
    return reply({ code: 'ORDER_CONFLICT' }, 409);
  }

  const allRows = await loadOrderAddOnRows(env, tenantId, order.key);
  const pendingRows = allRows.filter(row => row.state === 'PENDING');
  if (!pendingRows.length) return reply({ accepted: [], revision: order.revision, idempotent: true });

  const [catalog, current, hasItemRoundId] = await Promise.all([
    loadOptionCatalog(env, tenantId),
    readDetail(env, tenantId, order.key),
    orderItemsRoundIdReady(env),
  ]);
  if (!current || current.revision !== order.detail_revision) return reply({ code: 'ORDER_CONFLICT' }, 409);

  const quantities = new Map<string, number>();
  for (const round of current.snapshot.rounds) {
    for (const item of round.items) quantities.set(item.itemId, (quantities.get(item.itemId) || 0) + item.quantity);
  }
  for (const row of pendingRows) {
    const input = JSON.parse(row.input_json);
    for (const item of input.items || []) {
      quantities.set(item.itemId, (quantities.get(item.itemId) || 0) + item.quantity);
      const limit = catalog.products.find(product => product.id === item.itemId)?.max_per_order;
      if (limit && quantities.get(item.itemId)! > limit) throw new DetailError('ITEM_LIMIT_EXCEEDED', 409);
    }
  }

  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  let runningRevision = order.revision;
  let runningDetailRev = current.revision;
  let runningRoundNum = order.round_count;
  const runningSnapshot: OrderDetailSnapshot = structuredClone(current.snapshot);
  const accepted: ReturnType<typeof project>[] = [];

  for (const row of pendingRows) {
    const roundNumber = ++runningRoundNum;
    const round = JSON.parse(row.round_json) as DetailRound;
    round.roundNumber = roundNumber;
    const roundJson = JSON.stringify(round);

    if (row.has_round_row) {
      statements.push(decideOrderRoundStatement(env, {
        tenantId,
        orderKey: order.key,
        id: row.id,
        approvalState: 'ACCEPTED',
        reason: null,
        decidedAt: now,
        decisionRevision: runningRevision,
        roundNumber,
        roundJson,
      }));
    }
    if (row.has_legacy_row) {
      statements.push(env.DB.prepare(`UPDATE takeaway_add_ons SET state='ACCEPTED', reason=NULL, decided_at=?,
        decision_revision=?, round_number=?, round_json=?, print_state='QUEUED'
        WHERE tenant_id=? AND order_key=? AND id=?`)
        .bind(now, runningRevision, roundNumber, roundJson, tenantId, order.key, row.id));
    }

    runningSnapshot.rounds = [...runningSnapshot.rounds, round];
    runningSnapshot.total = Math.round((runningSnapshot.total + round.total) * 100) / 100;
    runningDetailRev += 1;

    statements.push(detailStatement(env, tenantId, order.key, runningDetailRev, row.id, row.request_hash, structuredClone(runningSnapshot), 'append'));
    statements.push(env.DB.prepare(`UPDATE orders SET detail_revision=?, total_amount=?, order_content=?, note=?, round_count=?,
      last_appended_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE tenant_id=? AND key=?`)
      .bind(runningDetailRev, runningSnapshot.total, DetailView.text(runningSnapshot), DetailView.notes(runningSnapshot), roundNumber, tenantId, order.key));
    statements.push(...insertDetailItems(
      env,
      tenantId,
      order.key,
      { schemaVersion: 1, rounds: [round], total: round.total },
      hasItemRoundId ? row.id : undefined,
    ));

    accepted.push(project({
      ...row,
      state: 'ACCEPTED',
      reason: null,
      decision_revision: runningRevision,
      round_number: roundNumber,
      round_json: roundJson,
    }));
    runningRevision += 1;
  }

  const locale = tenant.locale === 'vi' ? 1 : tenant.locale === 'en' ? 2 : 0;
  const firstNum = accepted[0].roundNumber!;
  const lastNum = accepted.at(-1)!.roundNumber!;
  const text = accepted.length === 1
    ? [`已接受加點第 ${firstNum} 輪`, `Quán đã nhận món thêm đợt ${firstNum}`, `Add-on round ${firstNum} accepted`][locale]
    : [
      `已接受 ${accepted.length} 筆加點（第 ${firstNum}–${lastNum} 輪）`,
      `Quán đã nhận ${accepted.length} đợt gọi thêm (đợt ${firstNum}–${lastNum})`,
      `${accepted.length} add-on rounds accepted (rounds ${firstNum}-${lastNum})`,
    ][locale];
  const message = `${OrderCode.format(order.display_key)} · ${text}`;
  const owner = order.add_on_owner || order.takeaway_add_on_owner || '';
  const receipt = await prepareOrderReceipt(
    env,
    tenantId,
    order.key,
    owner,
    'append',
    message,
    buildAddOnDecisionBubble(message, order, tenant),
  );
  if (receipt) statements.push(receipt.statement);

  await env.DB.batch(statements);
  await pushOrderReceiptInBackground(env, receipt?.notification.id, ctx, tenant);
  console.info('[TakeawayAddOn]', { tenantId, order: orderId, count: accepted.length, event: 'ACCEPT_ALL' });
  return reply({ accepted, revision: runningRevision });
}

async function loadPosRequests(env: Env, tenant: string) {
  const [hasRounds, hasLegacy] = await Promise.all([
    orderRoundsReady(env),
    hasDbTable(env.DB, 'takeaway_add_ons'),
  ]);
  const staleBefore = Date.now() - 60000;
  const map = new Map<string, any>();

  if (hasRounds) {
    const { results } = await env.DB.prepare(`SELECT r.id, r.order_key, r.round_number, r.approval_state, r.reason,
        r.input_json, r.round_json, r.request_hash, r.decision_revision, r.created_at,
        CASE WHEN r.print_state='CLAIMED' AND r.print_claimed_at<? THEN 'UNKNOWN' ELSE r.print_state END AS print_status,
        o.order_id, o.display_key, o.customer_name, o.pickup_time, o.dining_option, o.table_number,
        o.status AS order_status, o.revision
      FROM order_rounds r
      JOIN orders o ON o.tenant_id=r.tenant_id AND o.key=r.order_key
      WHERE r.tenant_id=? AND r.round_type='ADD_ON'
        AND (r.approval_state='PENDING' OR r.print_state IN ('QUEUED','CLAIMED','UNKNOWN'))
        AND o.status IN ('NEW','ACCEPTED','DONE')
      ORDER BY r.created_at ASC, r.rowid ASC LIMIT 500`).bind(staleBefore, tenant).all<any>();
    for (const row of results) {
      const mapped: AddOnDetail = {
        id: row.id,
        state: mapApprovalState(row.approval_state),
        reason: row.reason,
        round_number: row.round_number,
        round_json: row.round_json,
        decision_revision: row.decision_revision,
        created_at: row.created_at,
      };
      map.set(row.id, {
        ...project(mapped),
        orderKey: row.order_key,
        orderId: row.order_id,
        displayKey: row.display_key,
        customer: row.customer_name,
        pickupTime: row.pickup_time,
        diningOption: row.dining_option || 'takeaway',
        tableNumber: row.table_number || null,
        orderStatus: row.order_status,
        revision: row.revision,
        printState: row.print_status,
      });
    }
  }

  if (hasLegacy) {
    const { results } = await env.DB.prepare(`SELECT a.*, o.order_id, o.display_key, o.customer_name, o.pickup_time,
        o.dining_option, o.table_number,
        CASE WHEN a.print_state='CLAIMED' AND a.print_claimed_at<? THEN 'UNKNOWN' ELSE a.print_state END AS print_status,
        o.status AS order_status, o.revision
      FROM takeaway_add_ons a
      JOIN orders o ON o.tenant_id=a.tenant_id AND o.key=a.order_key
      WHERE a.tenant_id=? AND (a.state='PENDING' OR a.print_state IN ('QUEUED','CLAIMED','UNKNOWN'))
        AND o.status IN ('NEW','ACCEPTED','DONE')
      ORDER BY a.created_at ASC, a.rowid ASC LIMIT 500`).bind(staleBefore, tenant).all<any>();
    for (const row of results) {
      if (map.has(row.id)) continue;
      map.set(row.id, {
        ...project(row),
        orderKey: row.order_key,
        orderId: row.order_id,
        displayKey: row.display_key,
        customer: row.customer_name,
        pickupTime: row.pickup_time,
        diningOption: row.dining_option || 'takeaway',
        tableNumber: row.table_number || null,
        orderStatus: row.order_status,
        revision: row.revision,
        printState: row.print_status,
      });
    }
  }

  const requests = [...map.values()].sort((a, b) => a.submittedAt - b.submittedAt);
  return reply({ requests });
}

async function printAction(request: Request, env: Env, tenant: string, deviceId: string, id: string) {
  const body = await request.json().catch(() => null) as any;
  const [hasRounds, hasLegacy] = await Promise.all([
    orderRoundsReady(env),
    hasDbTable(env.DB, 'takeaway_add_ons'),
  ]);
  const inRounds = hasRounds
    ? Boolean(await env.DB.prepare('SELECT 1 FROM order_rounds WHERE tenant_id=? AND id=?').bind(tenant, id).first())
    : false;
  const inLegacy = hasLegacy
    ? Boolean(await env.DB.prepare('SELECT 1 FROM takeaway_add_ons WHERE tenant_id=? AND id=?').bind(tenant, id).first())
    : false;
  if (!inRounds && !inLegacy) return reply({ code: 'PRINT_CONFLICT' }, 409);

  if (body?.action === 'claim' || body?.action === 'reprint') {
    const claim = crypto.randomUUID();
    const now = Date.now();
    const stateCheck = body.action === 'claim' ? "print_state='QUEUED'"
      : "(print_state='UNKNOWN' OR (print_state='CLAIMED' AND print_claimed_at<?))";
    const extraBind = body.action === 'claim' ? [] : [now - 60000];
    const primaryTable = inRounds ? 'order_rounds' : 'takeaway_add_ons';
    const row = await env.DB.prepare(`UPDATE ${primaryTable} SET print_state='CLAIMED', print_claim=?, print_device=?, print_claimed_at=?
      WHERE tenant_id=? AND id=? AND ${stateCheck} AND EXISTS (
        SELECT 1 FROM orders o WHERE o.tenant_id=${primaryTable}.tenant_id AND o.key=${primaryTable}.order_key
          AND o.status IN ('ACCEPTED','DONE')
      ) RETURNING id`).bind(claim, deviceId, now, tenant, id, ...extraBind).first();
    if (!row) return reply({ code: 'PRINT_CONFLICT' }, 409);
    if (inRounds && inLegacy) {
      await env.DB.prepare(`UPDATE takeaway_add_ons SET print_state='CLAIMED', print_claim=?, print_device=?, print_claimed_at=?
        WHERE tenant_id=? AND id=?`).bind(claim, deviceId, now, tenant, id).run();
    }
    return reply({ claim });
  }

  if (!['sent', 'uncertain'].includes(body?.action) || typeof body.claim !== 'string') {
    return reply({ code: 'INVALID_PRINT_ACTION' }, 400);
  }
  const nextState = body.action === 'sent' ? 'SENT' : 'UNKNOWN';
  const primaryTable = inRounds ? 'order_rounds' : 'takeaway_add_ons';
  const result = await env.DB.prepare(`UPDATE ${primaryTable} SET print_state=?
    WHERE tenant_id=? AND id=? AND print_claim=? AND print_device=? AND print_state IN ('CLAIMED','UNKNOWN')`)
    .bind(nextState, tenant, id, body.claim, deviceId).run();
  if (!result.meta.changes) return reply({ code: 'PRINT_CONFLICT' }, 409);
  if (inRounds && inLegacy) {
    await env.DB.prepare('UPDATE takeaway_add_ons SET print_state=? WHERE tenant_id=? AND id=?')
      .bind(nextState, tenant, id).run();
  }
  return reply({ success: true });
}

export async function handleTakeawayPos(request: Request, env: Env, tenant: TenantContext | null, path: string, ctx?: ExecutionContext) {
  if (!tenant) return reply({ code: 'TENANT_NOT_FOUND' }, 404);
  try {
    if (path === '/api/pos/takeaway-pair' && request.method === 'POST') return await pairDevice(request, env, tenant.tenantId);
    if (!await schemaReady(env) && !await orderRoundsReady(env)) return reply({ code: 'FEATURE_DISABLED' }, 404);
    const device = requireTakeawayDeviceLock ? await verifyTakeawayDevice(request, env, tenant.tenantId) : null;
    if (requireTakeawayDeviceLock && !device) return reply({ code: 'DEVICE_REQUIRED' }, 401);
    const deviceId = device?.id || 'pos-unpaired';
    if ((path === '/api/pos/takeaway-add-ons' || path === '/api/pos/order-rounds') && request.method === 'GET') {
      return await loadPosRequests(env, tenant.tenantId);
    }
    const print = /^\/api\/pos\/(?:takeaway-add-ons|order-rounds)\/([\w-]+)\/print$/.exec(path);
    if (print && request.method === 'POST') return await printAction(request, env, tenant.tenantId, deviceId, print[1]);
    const acceptAll = /^\/api\/pos\/orders\/([\w-]+)\/(?:add-ons|rounds)\/accept-all$/.exec(path);
    if (acceptAll && request.method === 'POST') return await decideAll(request, env, tenant, ctx, acceptAll[1]);
    const decision = /^\/api\/pos\/orders\/([\w-]+)\/(?:add-ons|rounds)\/([\w-]+)$/.exec(path);
    if (decision && request.method === 'PATCH') return await decide(request, env, tenant, ctx, decision[1], decision[2]);
    return reply({ code: 'NOT_FOUND' }, 404);
  } catch (error) {
    return domainError(error);
  }
}
