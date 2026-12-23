const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  customerOrders, tenant, user,
  fixture, submitUi, customerReq
} = require('./fixtures/cancellation-fixture.cjs');

const orderExpiry = require('../benmi-worker-official/src/modules/order-expiry.ts');

test('expirePastDayOrders moves past-day stale active orders to EXPIRED while protecting today, late-night grace, and future pre-orders', async t => {
  const f = fixture(t);

  // Reference time: 2026-12-23 02:30 Taiwan time (UTC+8) = 2026-12-22 18:30 UTC
  const nowMs = Date.parse('2026-12-22T18:30:00Z');

  // 1. Stale order from yesterday afternoon (2026-12-22 14:00 TW = 06:00 UTC) -> MUST EXPIRE
  f.order('ord-old-done', 'DONE');
  f.db.exec("UPDATE orders SET business_date='2026-12-22', created_at='2026-12-22 06:00:00', pickup_time='2026-12-22 14:30' WHERE key='ord-old-done'");

  // 2. Stale order from 2 days ago with a lingering PENDING cancellation & pending_actions -> MUST EXPIRE and SUPERSEDE cancellation
  f.order('ord-old-pending-cancel', 'ACCEPTED');
  f.db.exec("UPDATE orders SET business_date='2026-12-21', created_at='2026-12-21 04:00:00', pickup_time='12:30' WHERE key='ord-old-pending-cancel'");
  await submitUi(f, 'ord-old-pending-cancel', { reasonCode: 'cannot_pickup' });
  f.db.prepare("INSERT INTO pending_actions(tenant_id,user_id,order_key,action_type,created_at) VALUES('shop-a',?,'ord-old-pending-cancel','CHANGE','2026-12-21 04:05:00')").run(user);

  // 3. Late-night order from yesterday 23:30 TW (2026-12-22 15:30 UTC -> only 3h old < 4h grace) -> MUST STAY ACTIVE
  f.order('ord-late-night', 'ACCEPTED');
  f.db.exec("UPDATE orders SET business_date='2026-12-22', created_at='2026-12-22 15:30:00', pickup_time='23:50' WHERE key='ord-late-night'");

  // 4. Pre-order placed yesterday for pickup TODAY (2026-12-23 12:00) -> MUST STAY ACTIVE
  f.order('ord-preorder-today', 'ACCEPTED');
  f.db.exec("UPDATE orders SET business_date='2026-12-22', created_at='2026-12-22 05:00:00', pickup_time='2026-12-23 12:00' WHERE key='ord-preorder-today'");

  // 5. Today's active order (2026-12-23 01:00 TW = 2026-12-22 17:00 UTC) -> MUST STAY ACTIVE
  f.order('ord-today', 'NEW');
  f.db.exec("UPDATE orders SET business_date='2026-12-23', created_at='2026-12-22 17:00:00', pickup_time='01:30' WHERE key='ord-today'");

  const res = await orderExpiry.expirePastDayOrders(f.env, nowMs);
  assert.equal(res.expiredCount, 2);
  assert.equal(res.skippedFuturePickup, 1);

  const statuses = Object.fromEntries(
    f.db.prepare('SELECT key, status FROM orders').all().map(r => [r.key, r.status])
  );
  assert.equal(statuses['ord-old-done'], 'EXPIRED');
  assert.equal(statuses['ord-old-pending-cancel'], 'EXPIRED');
  assert.equal(statuses['ord-late-night'], 'ACCEPTED');
  assert.equal(statuses['ord-preorder-today'], 'ACCEPTED');
  assert.equal(statuses['ord-today'], 'NEW');

  // Pending cancellation on expired order was superseded automatically by D1 trigger
  const cancelRow = f.db.prepare("SELECT status FROM order_cancellation_requests WHERE order_key='ord-old-pending-cancel'").get();
  assert.equal(cancelRow.status, 'SUPERSEDED');
  // pending_actions cleaned up
  const pendingActionsCount = f.db.prepare("SELECT COUNT(*) n FROM pending_actions WHERE order_key='ord-old-pending-cancel'").get().n;
  assert.equal(pendingActionsCount, 0);

  // Customer My Orders: current tab has ONLY the 3 active orders, history tab has the 2 EXPIRED orders
  const currentRes = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders?tenant_id=shop-a&tab=current'), f.env, tenant);
  const currentBody = await currentRes.json();
  assert.equal(currentBody.activeCount, 3);
  assert.deepEqual(
    currentBody.orders.map(o => o.id).sort(),
    ['ord-late-night', 'ord-preorder-today', 'ord-today']
  );

  const historyRes = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders?tenant_id=shop-a&tab=history'), f.env, tenant);
  const historyBody = await historyRes.json();
  assert.deepEqual(
    historyBody.orders.map(o => o.id).sort(),
    ['ord-old-done', 'ord-old-pending-cancel']
  );

  // Running again at the same timestamp is idempotent
  const res2 = await orderExpiry.expirePastDayOrders(f.env, nowMs);
  assert.equal(res2.expiredCount, 0);
  assert.equal(res2.skippedFuturePickup, 1);
});

test('hasFutureOrTodayPickupDate handles ISO, slash dates, and short times', () => {
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('2026-12-23 12:00', '2026-12-23'), true);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('2026/12/24 18:00', '2026-12-23'), true);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('2026-12-22 18:00', '2026-12-23'), false);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('18:30', '2026-12-23'), false);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('ASAP', '2026-12-23'), false);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate(null, '2026-12-23'), false);
});
