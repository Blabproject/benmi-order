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

test('expirePastDayOrders satisfies orders_staff_revision_guard, skips soft-deleted tenants, and isolates poisoned rows', async t => {
  const f = fixture(t);

  // Install the exact production triggers that guard orders updates
  f.db.exec(`
    CREATE TRIGGER orders_staff_revision_guard
    BEFORE UPDATE OF revision,status,total_amount,order_content,note,round_count,detail_revision,source,table_id,table_number ON orders
    WHEN OLD.source='staff' OR NEW.source='staff'
    BEGIN
      SELECT CASE WHEN NEW.revision<0 OR NEW.revision<>OLD.revision+1
        THEN RAISE(ABORT,'STAFF_REVISION_CONFLICT') END;
      SELECT CASE WHEN OLD.status IN ('PAID','REJECTED','PICKED_UP','EXPIRED','FORCE_REJECT')
        THEN RAISE(ABORT,'ORDER_LOCKED') END;
    END;

    CREATE TRIGGER lifecycle_orders_update BEFORE UPDATE ON orders
    WHEN EXISTS(SELECT 1 FROM tenant_lifecycle WHERE tenant_id=NEW.tenant_id AND state<>'active')
      OR EXISTS(SELECT 1 FROM tenant_lifecycle WHERE tenant_id=OLD.tenant_id AND state<>'active')
    BEGIN SELECT RAISE(ABORT,'TENANT_DELETED'); END;
  `);

  const nowMs = Date.parse('2026-12-26T12:00:00Z');

  // 1. Stale staff order (source='staff', revision=2) -> MUST EXPIRE and bump revision to 3
  f.db.prepare(`INSERT INTO orders(key,tenant_id,user_id,customer_name,pickup_time,total_amount,order_content,status,display_key,order_id,business_date,created_at,source,revision)
    VALUES('ord-old-staff','shop-a',NULL,'Table 5','15:15',200,'Meal','DONE','ord-old-staff','ord-old-staff','2026-11-08','2026-11-08 07:15:56','staff',2)`).run();

  // 2. Stale customer order on active tenant -> MUST EXPIRE and bump revision
  f.order('ord-old-customer', 'NEW', user, 'shop-a');
  f.db.exec("UPDATE orders SET business_date='2026-12-24', created_at='2026-12-24 08:00:00', pickup_time='2026-12-24 17:00' WHERE key='ord-old-customer'");

  // 3. Stale order on a soft-deleted tenant (shop-b) -> MUST BE SKIPPED without rolling back shop-a
  f.order('ord-deleted-tenant', 'DONE', user, 'shop-b');
  f.db.exec("UPDATE orders SET business_date='2026-12-20', created_at='2026-12-20 06:00:00', pickup_time='2026-12-20 14:00' WHERE key='ord-deleted-tenant'");
  f.db.exec("UPDATE tenant_lifecycle SET state='deleted' WHERE tenant_id='shop-b'");

  const res = await orderExpiry.expirePastDayOrders(f.env, nowMs);
  assert.equal(res.expiredCount, 2);
  assert.equal(res.failedCount, 0);

  const staffRow = f.db.prepare("SELECT status, revision FROM orders WHERE key='ord-old-staff'").get();
  assert.equal(staffRow.status, 'EXPIRED');
  assert.equal(staffRow.revision, 3);

  const customerRow = f.db.prepare("SELECT status, revision FROM orders WHERE key='ord-old-customer'").get();
  assert.equal(customerRow.status, 'EXPIRED');
  assert.equal(customerRow.revision, 1);

  const deletedTenantRow = f.db.prepare("SELECT status FROM orders WHERE key='ord-deleted-tenant'").get();
  assert.equal(deletedTenantRow.status, 'DONE');

  // 4. Poison-pill isolation: if one order hits an unexpected DB trigger abort, other valid orders still expire
  f.order('ord-poison', 'NEW', user, 'shop-a');
  f.db.exec("UPDATE orders SET business_date='2026-12-21', created_at='2026-12-21 04:00:00', pickup_time='12:00' WHERE key='ord-poison'");
  f.order('ord-healthy', 'DONE', user, 'shop-a');
  f.db.exec("UPDATE orders SET business_date='2026-12-22', created_at='2026-12-22 04:00:00', pickup_time='12:00' WHERE key='ord-healthy'");
  f.db.exec(`
    CREATE TRIGGER test_poison_order BEFORE UPDATE ON orders
    WHEN OLD.key='ord-poison'
    BEGIN SELECT RAISE(ABORT,'UNEXPECTED_ROW_ERROR'); END;
  `);

  const res2 = await orderExpiry.expirePastDayOrders(f.env, nowMs);
  assert.equal(res2.expiredCount, 1);
  assert.equal(res2.failedCount, 1);
  assert.equal(f.db.prepare("SELECT status FROM orders WHERE key='ord-healthy'").get().status, 'EXPIRED');
  assert.equal(f.db.prepare("SELECT status FROM orders WHERE key='ord-poison'").get().status, 'NEW');
});

test('hasFutureOrTodayPickupDate handles ISO, slash dates, and short times', () => {
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('2026-12-23 12:00', '2026-12-23'), true);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('2026/12/24 18:00', '2026-12-23'), true);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('2026-12-22 18:00', '2026-12-23'), false);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('18:30', '2026-12-23'), false);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate('ASAP', '2026-12-23'), false);
  assert.equal(orderExpiry.hasFutureOrTodayPickupDate(null, '2026-12-23'), false);
});
