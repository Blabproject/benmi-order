const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, tenant: baseTenant } = require('./helpers/payments.cjs');
const { createOrder, getOrders, updateOrder, appendOrder } = require('../benmi-worker-official/src/modules/orders.ts');
const { handleCustomerOrders } = require('../benmi-worker-official/src/modules/customer-orders.ts');
const { handleTakeawayPos } = require('../benmi-worker-official/src/modules/takeaway-add-ons.ts');
const { handleAdminRoute } = require('../benmi-worker-official/src/modules/admin.ts');

const user = 'U' + 'a'.repeat(32);
const other = 'U' + 'b'.repeat(32);
const tenant = { ...baseTenant, liffId: '100-test', features: ['takeaway_add_ons'] };
const tenantDefault = { ...baseTenant, liffId: '100-test', features: [] };
const tenantOff = { ...tenant, features: [], roundPolicies: { takeaway: { allowAddOn: false } } };
const readResponse = async result => {
  const response = await result;
  return { http: response.status, ...await response.json() };
};
const request = (path, body, headers = {}, method = body ? 'POST' : 'GET') => new Request(`https://test.local${path}`, {
  body: body ? JSON.stringify(body) : undefined, method, headers: { 'Content-Type': 'application/json', ...headers },
});

async function setup(t) {
  const f = await fixture();
  t.after(() => f.db.close());
  f.db.exec(`ALTER TABLE order_items ADD COLUMN bundle_snapshot_json TEXT;
    CREATE TABLE tenant_config(tenant_id TEXT PRIMARY KEY, is_active INTEGER, locale TEXT);
    INSERT INTO tenant_config VALUES('a',1,'zh-TW'),('b',1,'vi');
    CREATE TABLE pending_actions (tenant_id TEXT, user_id TEXT, order_key TEXT);
    CREATE TABLE restaurant_tables (id TEXT, tenant_id TEXT, label TEXT, is_active INTEGER);`);
  f.db.exec(fs.readFileSync('benmi-worker-official/migrations/0105_takeaway_add_ons.sql', 'utf8'));
  f.db.exec(fs.readFileSync('benmi-worker-official/migrations/0106_unified_order_rounds.sql', 'utf8'));
  f.db.exec(fs.readFileSync('benmi-worker-official/migrations/0109_allow_dine_in_done_order_rounds.sql', 'utf8'));
  Object.assign(f.env, { ORDER_DETAIL_READS: 'true', ORDER_DETAIL_WRITES: 'true', ADMIN_API_KEY: 'fixture-admin-credential' });
  const line = mock.method(globalThis, 'fetch', async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, 'api.line.me');
    if (parsed.pathname.endsWith('/verify')) {
      const valid = ['owner-token','other-token'].includes(parsed.searchParams.get('access_token'));
      return Response.json({ client_id: valid ? '100' : 'wrong', expires_in: 3600 });
    }
    assert.equal(parsed.pathname, '/v2/profile');
    return Response.json({ userId: options.headers.Authorization === 'Bearer owner-token' ? user : other });
  });
  t.after(() => line.mock.restore());
  const admin = (path, body, method, key = f.env.ADMIN_API_KEY) => readResponse(handleAdminRoute(
    request(path, body, { 'X-Admin-Key': key }, method), f.env, path));
  const pos = (path, body, token, method, context = tenant) => readResponse(handleTakeawayPos(
    request(path, body, token ? { 'X-Takeaway-Device': token } : {}, method), f.env, context, path));
  async function pair() {
    const provisioned = await admin('/api/admin/tenants/a/takeaway-devices', { label: 'Counter' });
    assert.equal(provisioned.http, 201);
    const claim = { token: provisioned.pairingFragment.split('=')[1] };
    const device = await pos('/api/pos/takeaway-pair', claim);
    assert.equal(device.http, 200);
    assert.equal((await pos('/api/pos/takeaway-pair', claim)).http, 401);
    return { id: provisioned.id, token: device.token };
  }
  const device = await pair();
  const customer = (path, body, token = 'owner-token', context = tenant) => readResponse(handleCustomerOrders(
    request(path, body, { Authorization: 'Bearer ' + token }), f.env, context));
  const make = async (token = 'owner-token', options = {}) => {
    return readResponse(createOrder(request('/api/create?tenant_id=a', {
      ...f.payload, ...options, operationId: crypto.randomUUID(), userId: other,
    }, token ? { Authorization: 'Bearer ' + token } : {}), f.env, undefined, tenant));
  };
  const cart = (revision = 0, options = {}) => ({ operationId: crypto.randomUUID(), expectedRevision: revision,
    items: [{ itemId: 'a_main', quantity: 1 }], orderSelections: [], total: 100, ...options });
  const submit = (id, body, token, context) => customer(`/api/customer/orders/${id}/add-ons`, body, token, context);
  const detail = (id, context) => customer('/api/customer/orders/detail?id=' + id, undefined, undefined, context);
  const status = (key, next, revision, token = device.token) => readResponse(updateOrder(
    request('/api/update?tenant_id=a', { key, status: next, expectedRevision: revision }, { 'X-Takeaway-Device': token }), f.env, undefined, tenant));
  const decide = (id, addition, revision, state, token = device.token) => pos(`/api/pos/orders/${id}/add-ons/${addition}`,
    { state, expectedRevision: revision, ...(state === 'DECLINED' ? { reason: 'PICKUP_TOO_SOON' } : {}) }, token, 'PATCH');
  const order = key => f.db.prepare('SELECT * FROM orders WHERE key=?').get(key);
  return { ...f, admin, pos, pair, device, customer, make, cart, submit, detail, status, decide, order };
}

test('verified checkout, approval, immutable history and one recoverable kitchen claim', async t => {
  const f = await setup(t);
  const original = await f.make();
  assert.equal(original.http, 200, JSON.stringify(original));
  assert.equal(f.order(original.key).user_id, user);
  const current = await f.detail(original.orderId);
  assert.equal(current.addOn.canAppend, true);

  assert.equal((await f.status(original.key, 'ACCEPTED', 0)).http, 200);
  const body = f.cart(1);
  const created = await f.submit(original.orderId, body);
  assert.equal(created.http, 201, JSON.stringify(created));
  const id = created.request.id;
  assert.equal(created.request.roundNumber, null);
  assert.equal(f.order(original.key).total_amount, 100);
  assert.equal(f.order(original.key).status, 'ACCEPTED');
  assert.equal((await f.submit(original.orderId, body)).idempotent, true);
  assert.equal((await f.submit(original.orderId, { ...body, note: 'different draft' })).code, 'OPERATION_ID_REUSED');
  assert.equal((await f.submit(original.orderId, body, 'other-token')).http, 404);
  assert.equal((await f.detail(original.orderId)).addOn.canAppend, true);
  assert.equal((await f.detail(original.orderId)).addOn.pendingCount, 1);
  const listedPending = await f.customer('/api/customer/orders?tab=current');
  assert.deepEqual(listedPending.orders[0].addOnSummary, { state: 'PENDING', roundTotal: 100 });
  assert.equal((await f.status(original.key, 'DONE', 2)).code, 'ADD_ON_PENDING');
  f.db.prepare("UPDATE menu_items SET price=150 WHERE id='a_main'").run();
  const decisions = await Promise.all([
    f.decide(original.orderId, id, 2, 'ACCEPTED'),
    f.decide(original.orderId, id, 2, 'ACCEPTED'),
  ]);
  assert.ok(decisions.some(result => result.http === 200), JSON.stringify(decisions));
  const stored = f.order(original.key);
  const listedAccepted = await f.customer('/api/customer/orders?tab=current');
  assert.equal(listedAccepted.orders[0].addOnSummary, undefined);
  assert.equal(stored.status, 'ACCEPTED');
  assert.equal(stored.total_amount, 200);
  assert.equal(stored.pickup_time, f.payload.time);
  assert.equal(stored.round_count, 2);
  assert.equal(stored.revision, 3);
  assert.equal(f.order(original.key).takeaway_add_on_owner, user);
  assert.equal(f.order(original.key).add_on_owner, user);
  const rounds = f.db.prepare('SELECT round_type, approval_state, round_number, print_state FROM order_rounds WHERE order_key=? ORDER BY created_at, rowid').all(original.key);
  assert.equal(rounds[0].round_type, 'INITIAL');
  assert.equal(rounds[0].approval_state, 'AUTO_ACCEPTED');
  assert.equal(rounds[0].round_number, 1);
  assert.equal(rounds[1].round_type, 'ADD_ON');
  assert.equal(rounds[1].approval_state, 'ACCEPTED');
  assert.equal(rounds[1].round_number, 2);
  assert.equal(rounds[1].print_state, 'QUEUED');
  assert.deepEqual(f.db.prepare('SELECT round_number FROM order_items WHERE order_key=? ORDER BY id').all(original.key).map(row => row.round_number), [1,2]);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM order_items WHERE order_key=? AND round_id IS NOT NULL').get(original.key).count, 2);
  assert.equal(f.db.prepare("SELECT count(*) AS count FROM line_order_receipts WHERE flow='append'").get().count, 1);

  const firstDevice = f.device, secondDevice = await f.pair();
  const path = '/api/pos/takeaway-add-ons/' + id + '/print';
  const list = await f.pos('/api/pos/takeaway-add-ons', undefined, firstDevice.token);
  assert.equal(list.requests[0].round.items.length, 1);
  assert.equal(list.requests[0].roundNumber, 2);
  const claims = await Promise.all([firstDevice, secondDevice].map(device => f.pos(path, { action: 'claim' }, device.token)));
  assert.deepEqual(claims.map(result => result.http).sort(), [200,409]);
  const winner = claims.findIndex(result => result.http === 200);
  const device = [firstDevice, secondDevice][winner];
  assert.equal((await f.pos(path, { action: 'uncertain', claim: claims[winner].claim }, device.token)).http, 200);
  assert.equal((await f.pos(path, { action: 'claim' }, device.token)).http, 409);
  const reprint = await f.pos(path, { action: 'reprint' }, device.token);
  assert.equal(reprint.http, 200);
  assert.equal((await f.pos(path, { action: 'sent', claim: claims[winner].claim }, device.token)).http, 409);
  assert.equal((await f.pos(path, { action: 'sent', claim: reprint.claim }, device.token)).http, 200);
  assert.equal((await f.status(original.key, 'DONE', 3)).http, 200);
  assert.equal((await f.submit(original.orderId, f.cart(4))).code, 'ORDER_LOCKED');
  assert.equal((await f.submit(original.orderId, body)).request.state, 'ACCEPTED');
  assert.equal((await f.status(original.key, 'PICKED_UP', 4)).http, 200);
});

test('unaccepted orders absorb additions atomically and the first POS acceptance sees the full order', async t => {
  const f = await setup(t);
  const original = await f.make();
  assert.equal(original.http, 200);
  const firstCart = f.cart(0, { note: 'No onions' });
  const extra = await f.submit(original.orderId, firstCart);
  assert.equal(extra.http, 201, JSON.stringify(extra));
  assert.equal(extra.request.state, 'ACCEPTED');
  assert.equal(extra.request.mergedIntoOrder, true);
  assert.equal(extra.request.roundNumber, 2);
  assert.equal(extra.request.round.note, 'No onions');
  assert.equal((await f.submit(original.orderId, firstCart)).idempotent, true);
  assert.equal((await f.status(original.key, 'ACCEPTED', 0)).code, 'ORDER_CONFLICT');
  assert.equal((await f.submit(original.orderId, f.cart(1))).request.roundNumber, 3);
  const stored = f.order(original.key);
  const listedAccepted = await f.customer('/api/customer/orders?tab=current');
  assert.equal(listedAccepted.orders[0].addOnSummary, undefined);
  assert.equal(stored.status, 'NEW');
  assert.equal(stored.total_amount, 300);
  assert.equal(stored.round_count, 3);
  assert.equal(stored.revision, 2);
  assert.equal(stored.pickup_time, f.payload.time);
  const detail = await f.detail(original.orderId);
  assert.equal(detail.order.total, 300);
  assert.equal(detail.order.revision, 2);
  assert.equal(detail.snapshot.rounds.length, 3);
  assert.equal(detail.addOn.canAppend, true);
  assert.deepEqual(detail.addOn.requests.map(request => request.roundNumber), [2, 3]);
  assert.ok(detail.addOn.requests.every(request => Number.isInteger(request.submittedAt) && request.round === undefined));
  assert.ok(detail.addOn.requests[0].submittedAt <= detail.addOn.requests[1].submittedAt);
  assert.deepEqual((await f.pos('/api/pos/takeaway-add-ons', undefined, f.device.token)).requests, []);
  const beforeAccept = (await (await getOrders(request('/api/orders?tenant_id=a'), f.env)).json())
    .find(order => order.key === original.key);
  assert.equal(beforeAccept.detailSnapshot.total, 300);
  assert.deepEqual(beforeAccept.detailSnapshot.rounds.map(round => round.items.length), [1, 1, 1]);
  const accepted = await readResponse(updateOrder(request('/api/orders/auto-accept?tenant_id=a', {
    key: original.key, status: 'ACCEPTED', expectedRevision: stored.revision, expectedUpdatedAt: stored.updated_at,
  }, { 'X-Takeaway-Device': f.device.token }), f.env, undefined, tenant, true));
  assert.equal(accepted.acceptedNow, true);
  assert.equal((await f.submit(original.orderId, f.cart(2))).code, 'ORDER_CONFLICT');
  const pending = await f.submit(original.orderId, f.cart(3));
  assert.equal(pending.request.state, 'PENDING');
  const withPending = await f.detail(original.orderId);
  assert.deepEqual(withPending.addOn.requests.map(request => request.state), ['ACCEPTED', 'ACCEPTED', 'PENDING']);
  assert.equal(withPending.addOn.requests[2].round.items.length, 1);
  assert.equal(withPending.addOn.request.id, pending.request.id);
  assert.equal(f.order(original.key).total_amount, 300);
});

test('a racing POS acceptance cannot print a stale pre-merge revision', async t => {
  const f = await setup(t);
  const original = await f.make();
  const [addition, acceptance] = await Promise.all([
    f.submit(original.orderId, f.cart()), f.status(original.key, 'ACCEPTED', 0),
  ]);
  assert.deepEqual([addition.http, acceptance.http].sort(), addition.http === 201 ? [201, 409] : [200, 409]);
  const stored = f.order(original.key);
  const listedAccepted = await f.customer('/api/customer/orders?tab=current');
  assert.equal(listedAccepted.orders[0].addOnSummary, undefined);
  assert.equal(stored.revision, 1);
  assert.equal(stored.total_amount, addition.http === 201 ? 200 : 100);
  assert.equal(stored.status, acceptance.http === 200 ? 'ACCEPTED' : 'NEW');
});

test('isolate cross-tenant queues, allow unpaired POS & claim fence, deny legacy append, and drain decline after flag is off', async t => {
  const f = await setup(t);
  const original = await f.make();
  assert.equal(original.http, 200);
  const denied = await f.admin('/api/admin/tenants/a/takeaway-devices', { label: 'No header' }, 'POST', 'invalid');
  assert.equal(denied.http, 401);
  // Cross-tenant GET without pairing only sees tenant b's own empty queue, never tenant a's orders.
  assert.deepEqual((await f.pos('/api/pos/takeaway-add-ons', undefined, undefined, 'GET', { ...tenant, tenantId: 'b' })).requests, []);
  const legacy = await readResponse(appendOrder(request('/api/orders/append?tenant_id=a', {
    ...f.payload, parent_order_key: original.key, expectedDetailRevision: 1, operationId: crypto.randomUUID(),
  }), f.env, undefined, tenant));
  assert.equal(legacy.code, 'TAKEAWAY_USE_ADD_ON');

  const repriced = await f.submit(original.orderId, f.cart(0, { total: 25 }));
  assert.equal(repriced.code, 'ORDER_PRICE_CHANGED');
  assert.equal(repriced.total, 100);
  // An outstanding request from the previous release remains reviewable.
  const pendingId = crypto.randomUUID();
  const { snapshot } = await f.detail(original.orderId);
  f.db.prepare(`INSERT INTO takeaway_add_ons
    (id,tenant_id,order_key,operation_id,request_hash,submitted_revision,input_json,round_json,created_at)
    VALUES(?,'a',?,?,?,0,?,?,?)`).run(pendingId, original.key, crypto.randomUUID(), 'legacy',
      JSON.stringify(f.cart()), JSON.stringify({ ...snapshot.rounds[0], roundNumber: 0 }), Date.now());
  assert.equal((await f.detail(original.orderId, tenantOff)).addOn.request.state, 'PENDING');
  assert.equal((await f.decide(original.orderId, pendingId, 1, 'ACCEPTED', '')).code, 'ACCEPT_ORDER_FIRST');
  assert.equal((await f.decide(original.orderId, pendingId, 1, 'DECLINED', '')).http, 200);
  const listedDeclined = await f.customer('/api/customer/orders?tab=current');
  assert.deepEqual(listedDeclined.orders[0].addOnSummary, { state: 'DECLINED', roundTotal: 100 });
  assert.equal(f.order(original.key).status, 'NEW');
  assert.equal(f.order(original.key).total_amount, 100);
  assert.equal((await f.submit(original.orderId, f.cart(2), 'owner-token', tenantOff)).code, 'FEATURE_UNAVAILABLE');

  const list = await getOrders(request('/api/orders?tenant_id=a'), f.env);
  assert.ok((await list.json()).some(order => order.orderId === original.orderId && order.takeawayAddOnManaged));
  // Revoking all paired devices does not block customer add-ons or unpaired POS print/status while lock is bypassed.
  assert.equal((await f.admin('/api/admin/tenants/a/takeaway-devices/' + f.device.id, undefined, 'DELETE')).http, 200);
  assert.equal((await f.pos('/api/pos/takeaway-add-ons')).http, 200);
  assert.equal((await f.status(original.key, 'ACCEPTED', 2, '')).http, 200);
  const nextAddOn = await f.submit(original.orderId, f.cart(3));
  assert.equal(nextAddOn.http, 201);
  assert.equal((await f.decide(original.orderId, nextAddOn.request.id, 4, 'ACCEPTED', '')).http, 200);
  const printPath = '/api/pos/takeaway-add-ons/' + nextAddOn.request.id + '/print';
  const unpairedClaims = await Promise.all([f.pos(printPath, { action: 'claim' }), f.pos(printPath, { action: 'claim' })]);
  assert.deepEqual(unpairedClaims.map(result => result.http).sort(), [200, 409]);
  const wonClaim = unpairedClaims.find(result => result.http === 200).claim;
  assert.equal((await f.pos(printPath, { action: 'sent', claim: wonClaim })).http, 200);
  const unverified = await f.make('unverified');
  assert.equal(f.order(unverified.key).takeaway_add_on_owner, null);
});

test('a rapid submit versus DONE is fenced and a status change closes pending requests with a receipt', async t => {
  const f = await setup(t);
  for (let index = 0; index < 6; index++) {
    const original = await f.make();
    assert.equal((await f.status(original.key, 'ACCEPTED', 0)).http, 200);
    const [pending, ready] = await Promise.all([
      f.submit(original.orderId, f.cart(1)), f.status(original.key, 'DONE', 1)
    ]);
    assert.ok(pending.http === 201 || ready.http === 200, JSON.stringify([pending, ready]));
    assert.ok(!(pending.http === 201 && ready.http === 200), JSON.stringify([pending, ready]));
    if (pending.http === 201) {
      // Another real status writer, such as a verified LINE workflow, uses the same database fence.
      f.db.prepare("UPDATE orders SET status='WAITING_CUSTOMER_CHANGE' WHERE key=?").run(original.key);
      const next = await f.detail(original.orderId);
      assert.equal(next.addOn.request.reason, 'ORDER_CHANGED');
      assert.equal(next.addOn.request.state, 'DECLINED');
      assert.equal(f.db.prepare("SELECT count(*) AS count FROM line_order_receipts WHERE order_key=? AND flow='append'").get(original.key).count, 1);
      assert.equal(f.order(original.key).total_amount, 100);
    }
  }
});


test('a payment linked to an otherwise open takeaway locks new requests', async t => {
  const f = await setup(t);
  const original = await f.make();
  const payment = f.seed({ status: 'PAID' });
  f.db.prepare('UPDATE payments SET order_key=? WHERE id=?').run(original.key, payment);
  assert.equal((await f.detail(original.orderId)).addOn.reason, 'ORDER_LOCKED');
  assert.equal((await f.submit(original.orderId, f.cart())).code, 'ORDER_LOCKED');
});

test('multi-pending add-ons allow up to 5 concurrent rounds, accept-all atomically, and support dine_in per tenant', async t => {
  const f = await setup(t);
  const original = await f.make();
  assert.equal((await f.status(original.key, 'ACCEPTED', 0)).http, 200);

  // Submit 5 consecutive PENDING add-ons while earlier ones await POS approval
  let rev = 1;
  for (let i = 0; i < 5; i++) {
    const res = await f.submit(original.orderId, f.cart(rev));
    assert.equal(res.http, 201, JSON.stringify(res));
    rev = res.revision;
  }
  const detail = await f.detail(original.orderId);
  assert.equal(detail.addOn.pendingCount, 5);
  assert.equal(detail.addOn.pendingTotal, 500);
  assert.equal(detail.addOn.canAppend, false);
  assert.equal(detail.addOn.reason, 'ADD_ON_LIMIT_REACHED');
  assert.equal((await f.submit(original.orderId, f.cart(rev))).code, 'ADD_ON_LIMIT_REACHED');

  const listed = await f.customer('/api/customer/orders?tab=current');
  assert.deepEqual(listed.orders[0].addOnSummary, { state: 'PENDING', roundTotal: 500, count: 5 });

  // POS batch accept-all merges all 5 rounds in chronological order
  const batch = await f.pos(`/api/pos/orders/${original.orderId}/rounds/accept-all`, { expectedRevision: rev }, f.device.token, 'POST');
  assert.equal(batch.http, 200, JSON.stringify(batch));
  assert.equal(batch.accepted.length, 5);
  assert.deepEqual(batch.accepted.map(r => r.roundNumber), [2, 3, 4, 5, 6]);
  const stored = f.order(original.key);
  assert.equal(stored.status, 'ACCEPTED');
  assert.equal(stored.total_amount, 600);
  assert.equal(stored.round_count, 6);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM order_items WHERE order_key=? AND round_id IS NOT NULL').get(original.key).count, 6);

  // Dine-in tenant with dine_in_add_ons enabled uses unified order_rounds without takeaway column
  const dineTenant = { ...tenant, features: ['dine_in', 'dine_in_add_ons'] };
  const dineOrder = await readResponse(createOrder(request('/api/create?tenant_id=a', {
    ...f.payload, dining_option: 'dine_in', table_number: 'A1', operationId: crypto.randomUUID(),
  }, { Authorization: 'Bearer owner-token' }), f.env, undefined, dineTenant));
  assert.equal(dineOrder.http, 200, JSON.stringify(dineOrder));
  const dineRow = f.order(dineOrder.key);
  assert.equal(dineRow.dining_option, 'dine_in');
  assert.equal(dineRow.takeaway_add_on_owner, null);
  assert.equal(dineRow.add_on_owner, user);
  assert.equal((await readResponse(updateOrder(request('/api/update?tenant_id=a', {
    key: dineOrder.key, status: 'ACCEPTED', expectedRevision: 0,
  }), f.env, undefined, dineTenant))).http, 200);

  const dineAdd = await f.customer(`/api/customer/orders/${dineOrder.orderId}/rounds`, f.cart(1), 'owner-token', dineTenant);
  assert.equal(dineAdd.http, 201, JSON.stringify(dineAdd));
  assert.equal(dineAdd.request.state, 'PENDING');
  const dineAccept = await readResponse(handleTakeawayPos(request(
    `/api/pos/orders/${dineOrder.orderId}/rounds/${dineAdd.request.id}`,
    { state: 'ACCEPTED', expectedRevision: 2 }, {}, 'PATCH'
  ), f.env, dineTenant, `/api/pos/orders/${dineOrder.orderId}/rounds/${dineAdd.request.id}`));
  assert.equal(dineAccept.http, 200, JSON.stringify(dineAccept));
  assert.equal(f.order(dineOrder.key).status, 'ACCEPTED');
  assert.equal(f.order(dineOrder.key).total_amount, 200);

  // Dine-in orders remain open for add-ons at DONE (served, not yet paid) and transition DONE -> PAID
  assert.equal((await readResponse(updateOrder(request('/api/update?tenant_id=a', {
    key: dineOrder.key, status: 'DONE', expectedRevision: 3,
  }), f.env, undefined, dineTenant))).http, 200);
  const afterDone = await f.customer('/api/customer/orders/detail?id=' + dineOrder.orderId, undefined, 'owner-token', dineTenant);
  assert.equal(afterDone.addOn.canAppend, true);
  assert.equal(afterDone.addOn.reason, null);

  // Customer can submit and POS can accept a new round while dine-in order is DONE
  const dineAddAtDone = await f.customer(`/api/customer/orders/${dineOrder.orderId}/rounds`, f.cart(4), 'owner-token', dineTenant);
  assert.equal(dineAddAtDone.http, 201, JSON.stringify(dineAddAtDone));
  assert.equal(dineAddAtDone.request.state, 'PENDING');
  // Cannot mark PAID while a customer add-on round is still PENDING
  const blockedPaid = await readResponse(updateOrder(request('/api/update?tenant_id=a', {
    key: dineOrder.key, status: 'PAID', expectedRevision: 5,
  }), f.env, undefined, dineTenant));
  assert.equal(blockedPaid.http, 409);
  assert.equal(blockedPaid.code, 'ADD_ON_PENDING');

  const dineAcceptAtDone = await readResponse(handleTakeawayPos(request(
    `/api/pos/orders/${dineOrder.orderId}/rounds/${dineAddAtDone.request.id}`,
    { state: 'ACCEPTED', expectedRevision: 5 }, {}, 'PATCH'
  ), f.env, dineTenant, `/api/pos/orders/${dineOrder.orderId}/rounds/${dineAddAtDone.request.id}`));
  assert.equal(dineAcceptAtDone.http, 200, JSON.stringify(dineAcceptAtDone));
  assert.equal(f.order(dineOrder.key).status, 'DONE');
  assert.equal(f.order(dineOrder.key).round_count, 3);
  assert.equal(f.order(dineOrder.key).total_amount, 300);

  // POS can settle dine-in order from DONE -> PAID (and idempotently repeat PAID)
  const paidRes = await readResponse(updateOrder(request('/api/update?tenant_id=a', {
    key: dineOrder.key, status: 'PAID', expectedRevision: 6,
  }), f.env, undefined, dineTenant));
  assert.equal(paidRes.http, 200, JSON.stringify(paidRes));
  assert.equal(f.order(dineOrder.key).status, 'PAID');
  const paidRepeat = await readResponse(updateOrder(request('/api/update?tenant_id=a', {
    key: dineOrder.key, status: 'PAID', expectedRevision: 7,
  }), f.env, undefined, dineTenant));
  assert.equal(paidRepeat.http, 200, JSON.stringify(paidRepeat));
  const afterPaid = await f.customer('/api/customer/orders/detail?id=' + dineOrder.orderId, undefined, 'owner-token', dineTenant);
  assert.equal(afterPaid.addOn.canAppend, false);
  assert.equal(afterPaid.addOn.reason, 'ORDER_LOCKED');

  // Takeaway orders still lock add-ons at DONE
  assert.equal((await readResponse(updateOrder(request('/api/update?tenant_id=a', {
    key: original.key, status: 'DONE', expectedRevision: f.order(original.key).revision,
  }), f.env, undefined, tenant))).http, 200);
  const takeawayAfterDone = await f.customer('/api/customer/orders/detail?id=' + original.orderId, undefined, 'owner-token', tenant);
  assert.equal(takeawayAfterDone.addOn.canAppend, false);
  assert.equal(takeawayAfterDone.addOn.reason, 'ORDER_LOCKED');

  // Verify stored Flex receipts for dine-in acceptance & takeaway accept-all include mode=add_on CTA pointing at orderId
  const dineReceiptRow = f.db.prepare(
    "SELECT contents_json FROM line_order_receipts WHERE order_key=? AND flow='append' ORDER BY created_at DESC LIMIT 1"
  ).get(dineOrder.key);
  const dineFlex = JSON.parse(dineReceiptRow.contents_json);
  assert.equal(dineFlex.footer.contents[0].action.type, 'uri');
  assert.match(dineFlex.footer.contents[0].action.uri, new RegExp(`order_id=${dineOrder.orderId}.*mode=add_on`));

  const batchReceiptRow = f.db.prepare(
    "SELECT contents_json FROM line_order_receipts WHERE order_key=? AND flow='append' ORDER BY created_at DESC LIMIT 1"
  ).get(original.key);
  const batchFlex = JSON.parse(batchReceiptRow.contents_json);
  assert.equal(batchFlex.footer.contents[0].action.label, '加點餐點');
  assert.match(batchFlex.footer.contents[0].action.uri, new RegExp(`order_id=${original.orderId}.*mode=add_on`));
});

test('standard empty-feature tenant supports add-ons across takeaway, dine_in, and delivery', async t => {
  const f = await setup(t);
  f.db.exec('ALTER TABLE orders ADD COLUMN delivery_details_json TEXT;');
  const stdTenant = { ...tenantDefault, features: ['dine_in', 'delivery'] };
  for (const [channel, extra] of [
    ['takeaway', {}],
    ['dine_in', { table_number: 'B2' }],
    ['delivery', { delivery_details: { recipient: 'Minh', phone: '0912345678', address: '123 Street' } }],
  ]) {
    const order = await readResponse(createOrder(request('/api/create?tenant_id=a', {
      ...f.payload, dining_option: channel, ...extra, operationId: crypto.randomUUID(),
    }, { Authorization: 'Bearer owner-token' }), f.env, undefined, stdTenant));
    assert.equal(order.http, 200, JSON.stringify({ channel, order }));
    const row = f.order(order.key);
    assert.equal(row.add_on_owner, user);
    assert.equal((await readResponse(updateOrder(request('/api/update?tenant_id=a', {
      key: order.key, status: 'ACCEPTED', expectedRevision: 0,
    }), f.env, undefined, stdTenant))).http, 200);
    const added = await f.customer(`/api/customer/orders/${order.orderId}/rounds`, f.cart(1), 'owner-token', stdTenant);
    assert.equal(added.http, 201, JSON.stringify({ channel, added }));
    assert.equal(added.request.state, 'PENDING');
    const accepted = await readResponse(handleTakeawayPos(request(
      `/api/pos/orders/${order.orderId}/rounds/${added.request.id}`,
      { state: 'ACCEPTED', expectedRevision: 2 }, {}, 'PATCH'
    ), f.env, stdTenant, `/api/pos/orders/${order.orderId}/rounds/${added.request.id}`));
    assert.equal(accepted.http, 200, JSON.stringify({ channel, accepted }));
    assert.equal(f.order(order.key).round_count, 2);
  }
});
