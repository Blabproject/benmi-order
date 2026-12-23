const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  cancellation, customerOrders, user, tenant,
  fixture, event, receive, process, submitUi, withdrawUi, request, resolve, customerReq
} = require('./fixtures/cancellation-fixture.cjs');

test('My Orders submit creates PENDING request, holds order, attaches recent LINE chat, sends no push, and enforces guards', async t => {
  const f = fixture(t); f.order('order-1', 'ACCEPTED');
  const chatEvent = event('mình bận đột xuất chắc không lấy được', 'chat-1');
  await process(f, chatEvent);
  assert.equal(f.row(), undefined);

  const unsentChat = event('取消訂單', 'chat-unsent');
  await receive(f, unsentChat);
  await cancellation.unsendCancellationMessage(f.env, 'shop-a', user, unsentChat.message.id);

  const res = await submitUi(f, 'order-1', { reasonCode: 'cannot_pickup', note: 'Họp gấp', locale: 'vi' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.cancellation.status, 'PENDING');
  assert.equal(body.cancellation.canCancel, false);
  assert.equal(body.cancellation.canWithdraw, true);
  assert.equal(f.row().source, 'regex');
  assert.equal(f.row().clarity, 'clear');
  assert.equal(JSON.parse(f.row().decision_json).source, 'customer_ui');
  assert.throws(() => f.db.exec("UPDATE orders SET status='DONE'"), /CANCELLATION_PENDING/);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM cancellation_notifications WHERE kind='received'").get().n, 0);

  const msgs = f.db.prepare('SELECT event_id, message_text FROM cancellation_request_messages ORDER BY event_at, event_id').all();
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].event_id, 'chat-1');
  assert.match(msgs[1].message_text, /Không kịp qua lấy/);
  assert.match(msgs[1].message_text, /Họp gấp/);

  assert.equal((await submitUi(f, 'order-1', { reasonCode: 'other' })).status, 409);

  const w1 = await withdrawUi(f, 'order-1', 'vi');
  assert.equal(w1.status, 200);
  const wb1 = await w1.json();
  assert.equal(wb1.cancellation.status, 'DISMISSED');
  assert.equal(wb1.cancellation.customerWithdrew, true);
  assert.equal(wb1.cancellation.canWithdraw, false);
  assert.equal(wb1.cancellation.canCancel, true);
  // Explicit UI withdraw immediately releases the POS order hold so staff can mark the order DONE.
  f.db.exec("UPDATE orders SET status='DONE' WHERE key='order-1'");
  assert.equal(f.db.prepare("SELECT status FROM orders WHERE key='order-1'").get().status, 'DONE');
  const w2 = await withdrawUi(f, 'order-1', 'vi');
  assert.equal(w2.status, 200);
  assert.equal((await w2.json()).alreadyWithdrew, true);

  const listRes = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders?tenant_id=shop-a&tab=current'), f.env, tenant);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.orders[0].cancellationSummary, undefined);

  const detailRes = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders/detail?tenant_id=shop-a&id=order-1'), f.env, tenant);
  assert.equal(detailRes.status, 200);
  const detailBody = await detailRes.json();
  assert.equal(detailBody.cancellation.status, 'DISMISSED');
  assert.equal(detailBody.cancellation.customerWithdrew, true);
  assert.equal(detailBody.cancellation.canCancel, true);

  // Customer can submit a fresh cancellation request later, and POS DECLINED blocks further attempts.
  f.db.exec("UPDATE orders SET status='ACCEPTED' WHERE key='order-1'");
  const resubmit = await submitUi(f, 'order-1', { reasonCode: 'other', note: 'Vẫn cần hủy', locale: 'vi' });
  assert.equal(resubmit.status, 200);
  const latestPending = f.db.prepare("SELECT id, version FROM order_cancellation_requests WHERE order_key='order-1' AND status='PENDING'").get();
  const dec = await cancellation.resolveCancellationRequest(
    request({ decision: 'DECLINED', expected_version: latestPending.version, reason: 'Đã làm xong món' }),
    f.env,
    tenant,
    latestPending.id
  );
  assert.equal(dec.status, 200);
  const afterDecDetail = await (await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders/detail?tenant_id=shop-a&id=order-1'), f.env, tenant)).json();
  assert.equal(afterDecDetail.cancellation.status, 'DECLINED');
  assert.equal(afterDecDetail.cancellation.canCancel, false);
  assert.equal(afterDecDetail.cancellation.resolutionReason, 'Đã làm xong món');
  assert.equal((await submitUi(f, 'order-1', { reasonCode: 'other' })).status, 409);

  f.db.exec("UPDATE tenant_config SET cancellation_detection_enabled=0 WHERE tenant_id='shop-a'");
  f.order('order-2', 'NEW');
  assert.equal((await submitUi(f, 'order-2', { reasonCode: 'other' })).status, 403);
});

test('follow-up LINE chat on already-PENDING order attaches to POS thread and replies via free reply only', async t => {
  const f = fixture(t); f.order();
  await submitUi(f, 'order-1', { reasonCode: 'wrong_item' });
  const v0 = f.row().version;
  const old = event('取消訂單', 'event-old'); old.timestamp = Date.now() - 10000;
  await receive(f, old);
  assert.equal(f.sends.length, 1);
  assert(f.sends[0].url.endsWith('/reply'));
  assert.equal(f.sends[0].body.messages[0].type, 'flex');

  const withdrawEv = event('đừng hủy đơn', 'event-withdraw');
  withdrawEv.timestamp = Date.now() + 1000;
  await receive(f, withdrawEv);
  assert.equal(f.row().customer_withdrew, 1);
  assert(f.row().version > v0);
  assert.throws(() => f.db.exec("UPDATE orders SET status='ACCEPTED'"), /CANCELLATION_PENDING/);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cancellation_request_messages').get().n, 3);
});

test('approval commits order and notification together, competing POS cannot overwrite', async t => {
  const f = fixture(t); f.order(); await submitUi(f); const version = f.row().version, id = f.row().id;
  assert.equal((await resolve(f, 'APPROVED', version)).status, 200);
  assert.equal(f.db.prepare('SELECT status FROM orders').get().status, 'REJECTED');
  assert.equal((await resolve(f, 'DECLINED', version, 'already preparing')).status, 409);
  assert.equal(f.db.prepare('SELECT status FROM order_cancellation_requests').get().status, 'APPROVED');
  await cancellation.deliverCancellationNotification(f.env, 'shop-a', id + ':resolved');
  await cancellation.deliverCancellationNotification(f.env, 'shop-a', id + ':resolved');
  assert.equal(f.sends.length, 1);
  assert(f.sends[0].headers['X-Line-Retry-Key']);
  assert.match(f.sends[0].body.messages[0].text, /xác nhận hủy/);
});

test('dismissal sends no decision notification and frees the order', async t => {
  const f = fixture(t); f.order(); await submitUi(f);
  const notifications = f.db.prepare('SELECT COUNT(*) n FROM cancellation_notifications').get().n;
  assert.equal((await cancellation.resolveCancellationRequest(request({ decision: 'DISMISSED', expected_version: f.row().version }), f.env, tenant, f.row().id)).status, 200);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cancellation_notifications').get().n, notifications);
  f.db.exec("UPDATE orders SET status='ACCEPTED'");
  assert.equal(f.db.prepare('SELECT status FROM orders').get().status, 'ACCEPTED');
});

test('feed has an independent revision, unsend removes text and optimistic decisions stay isolated', async t => {
  const f = fixture(t); f.order();
  await process(f, event('取消訂單', 'chat-unsend'));
  await submitUi(f, 'order-1', { reasonCode: 'other' });
  const feed = await cancellation.getCancellationRequests(request(), f.env, tenant);
  const etag = feed.headers.get('ETag');
  const cached = request(); cached.headers.set('If-None-Match', etag);
  assert.equal((await cancellation.getCancellationRequests(cached, f.env, tenant)).status, 304);
  await cancellation.unsendCancellationMessage(f.env, 'shop-a', user, 'msg-chat-unsend');
  assert.equal(f.db.prepare("SELECT message_text FROM cancellation_request_messages WHERE event_id='chat-unsend'").get().message_text, '');
  assert.equal((await cancellation.getCancellationRequests(cached, f.env, tenant)).status, 200);
  assert.equal((await cancellation.resolveCancellationRequest(request({ decision: 'APPROVED', expected_version: 1 }), f.env, { ...tenant, tenantId: 'shop-b' }, f.row().id)).status, 404);
});

test('LINE failure keeps approved order committed and retries with identical push key', async t => {
  const f = fixture(t); f.order(); await submitUi(f); const id = f.row().id; await resolve(f);
  t.mock.method(global, 'fetch', async (url, options) => { f.sends.push({ url: String(url), body: JSON.parse(options.body), headers: options.headers }); return new Response('{}', { status: 500 }); });
  await cancellation.deliverCancellationNotification(f.env, 'shop-a', id + ':resolved');
  assert.equal(f.db.prepare('SELECT status FROM orders').get().status, 'REJECTED');
  f.db.exec('UPDATE cancellation_notifications SET next_attempt_at=0');
  await cancellation.deliverCancellationNotification(f.env, 'shop-a', id + ':resolved');
  assert.equal(f.sends[0].headers['X-Line-Retry-Key'], f.sends[1].headers['X-Line-Retry-Key']);
});

test('technical alert feed revision and acknowledgement are tenant scoped and never hold orders', async t => {
  const f = fixture(t); f.order(); f.env.AI.run = async () => { throw new Error('down'); };
  await receive(f, event('cảm ơn'));
  for (let i = 0; i < 2; i++) await assert.rejects(cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1'));
  await cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1');
  const response = await cancellation.getCancellationRequests(request(), f.env, tenant), body = await response.json();
  assert.equal(body.requests.length, 0); assert.equal(body.technicalAlerts.length, 1);
  const id = body.technicalAlerts[0].id;
  assert.equal((await cancellation.acknowledgeCancellationAlert(request({}), f.env, { ...tenant, tenantId: 'shop-b' }, id)).status, 404);
  assert.equal((await cancellation.acknowledgeCancellationAlert(request({}), f.env, tenant, id)).status, 200);
  const next = await cancellation.getCancellationRequests(request(), f.env, tenant);
  assert.notEqual(next.headers.get('ETag'), response.headers.get('ETag'));
  assert.equal((await next.json()).technicalAlerts.length, 0);
  f.db.exec("UPDATE orders SET status='ACCEPTED'");
});

test('approving cancellation on staff-source order increments revision cleanly', async t => {
  const f = fixture(t); f.order('staff-1', 'ACCEPTED');
  f.db.exec("UPDATE orders SET source='staff', revision=2 WHERE key='staff-1'");
  await submitUi(f, 'staff-1', { reasonCode: 'other' });
  const res = await resolve(f, 'APPROVED', f.row().version);
  assert.equal(res.status, 200);
  const ord = f.db.prepare("SELECT status, revision FROM orders WHERE key='staff-1'").get();
  assert.equal(ord.status, 'REJECTED');
  assert.equal(ord.revision, 3);
});

test('customer-orders route rejects unauthenticated cancel/withdraw and accepts valid LINE Bearer token', async t => {
  const f = fixture(t); f.order('ord-auth', 'NEW');
  const unauth = new Request('https://worker.test/api/customer/orders/ord-auth/cancellation?tenant_id=shop-a', { method: 'POST' });
  assert.equal((await customerOrders.handleCustomerOrders(unauth, f.env, tenant)).status, 401);

  const authSubmit = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders/ord-auth/cancellation?tenant_id=shop-a', 'POST', { reasonCode: 'duplicate_order' }), f.env, tenant);
  assert.equal(authSubmit.status, 200);
  const authWithdraw = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders/ord-auth/cancellation/withdraw?tenant_id=shop-a', 'POST', { locale: 'vi' }), f.env, tenant);
  assert.equal(authWithdraw.status, 200);
  assert.equal((await authWithdraw.json()).cancellation.customerWithdrew, true);
});
