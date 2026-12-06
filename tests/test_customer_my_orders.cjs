const assert = require('node:assert/strict');
const fs = require('node:fs');
const { mock, test } = require('node:test');
const ts = require('../benmi-worker-official/node_modules/typescript');
const { fixture } = require('./helpers/option-groups.cjs');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText, file);
const { handleCustomerOrders } = require('../benmi-worker-official/src/modules/customer-orders.ts');

const customer = 'U' + 'a'.repeat(32);
const other = 'U' + 'b'.repeat(32);
const tenant = { tenantId: 'a', liffId: '12345678-liff', features: [] };

function setup(t) {
  const f = fixture();
  t.after(() => f.db.close());
  f.db.exec(`
    ALTER TABLE menu_categories ADD COLUMN pricing_rules TEXT;
    ALTER TABLE menu_items ADD COLUMN max_per_order INTEGER;
    ALTER TABLE menu_items ADD COLUMN is_out_of_stock INTEGER DEFAULT 0;
    CREATE TABLE tenant_lifecycle(tenant_id TEXT PRIMARY KEY,state TEXT);
    INSERT INTO tenant_lifecycle VALUES('a','active'),('b','active');
    CREATE TABLE orders(key TEXT PRIMARY KEY,order_id TEXT,display_key TEXT,tenant_id TEXT,user_id TEXT,status TEXT,
      source TEXT,dining_option TEXT,table_number TEXT,pickup_time TEXT,created_at TEXT,total_amount REAL,order_content TEXT,revision INTEGER DEFAULT 0);
  `);
  for (const migration of ['0032_create_order_items.sql', '0069_order_detail_snapshots.sql', '0079_customer_order_history_index.sql']) {
    f.db.exec(fs.readFileSync('benmi-worker-official/migrations/' + migration, 'utf8'));
  }
  const add = (id, status, owner = customer, store = 'a', source = 'liff') => {
    f.db.prepare("INSERT INTO orders VALUES(?,?,?,?,?,?,?,'takeaway',NULL,'2026-11-29 18:30','2026-11-29 10:00:00',100,'1份 x Meal',0,0)")
      .run('row-' + id, id, 'A' + id, store, owner, status, source);
  };
  const fetch = mock.method(globalThis, 'fetch', async (raw, options) => {
    const url = new URL(raw);
    if (url.pathname.includes('/verify')) {
      return Response.json({ client_id: url.searchParams.get('access_token') === 'wrong' ? '999' : '12345678', expires_in: 60 });
    }
    assert.equal(url.pathname, '/v2/profile');
    return Response.json({ userId: options.headers.Authorization === 'Bearer other' ? other : customer });
  });
  t.after(() => fetch.mock.restore());
  const request = (suffix, { token = 'valid', context = tenant, body } = {}) => {
    return handleCustomerOrders(new Request('https://worker.test/api/customer/orders' + suffix, {
      method: body ? 'POST' : 'GET',
      headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    }), f.env, context);
  };
  return { ...f, add, request, fetch };
}

test('customer lists and detail require the LINE account and tenant, and paginate tied orders', async t => {
  const f = setup(t);
  f.add('current', 'ACCEPTED');
  f.add('ready', 'DONE');
  f.add('other', 'NEW', other);
  f.add('cross', 'NEW', customer, 'b');
  f.add('staff', 'NEW', customer, 'a', 'staff');
  f.add('payment', 'PENDING_PAYMENT');
  for (let i = 0; i < 17; i++) f.add(String(i).padStart(2, '0'), i % 2 ? 'PICKED_UP' : 'REJECTED');

  assert.equal((await f.request('', { token: null })).status, 401);
  assert.equal((await f.request('', { token: 'wrong' })).status, 401);
  assert.equal(f.fetch.mock.calls.length, 1);
  const active = await f.request('?tab=current');
  assert.equal(active.headers.get('Cache-Control'), 'private, no-store');
  const list = await active.json();
  assert.deepEqual(list.orders.map(o => o.id), ['ready', 'current']);
  assert.equal(list.activeCount, 2);
  assert.equal('userId' in list.orders[0], false);
  for (const id of ['other', 'cross', 'staff', 'payment']) assert.equal((await f.request('/detail?id=' + id)).status, 404);
  assert.equal((await f.request('/detail?id=current', { token: 'other' })).status, 404);
  assert.equal((await (await f.request('/detail?id=current')).json()).legacyContent, '1份 x Meal');

  const page = await (await f.request('?tab=history')).json();
  assert.equal(page.orders.length, 15);
  const next = await (await f.request('?tab=history&' + new URLSearchParams(page.nextCursor))).json();
  assert.deepEqual(next.orders.map(o => o.id), ['01', '00']);
  assert.equal(next.nextCursor, null);
  f.db.prepare("UPDATE orders SET status='PICKED_UP' WHERE order_id='ready'").run();
  const updated = await (await f.request('?tab=current')).json();
  assert.deepEqual(updated.orders.map(o => o.id), ['current']);
});

test('reorder prices the current catalog, enforces limits and leaves the original order intact', async t => {
  const f = setup(t);
  f.add('completed', 'PICKED_UP');
  f.add('legacy', 'PICKED_UP');
  f.db.prepare(`INSERT INTO order_detail_snapshots(tenant_id,order_key,revision,operation_id,request_hash,snapshot_json,operation_kind)
    VALUES('a','row-completed',1,'original-operation','hash',?,'create')`).run(JSON.stringify({ schemaVersion: 1,
    total: 100, rounds: [{ items: [{ itemId: 'a_main', name: 'Meal', quantity: 1, subtotal: 100, note: '',
      portions: [{ portionIndex: 0, note: 'Less salt', groups: [] }] }], groups: [] }] }));
  f.db.prepare("UPDATE orders SET detail_revision=1 WHERE order_id='completed'").run();
  f.db.prepare("UPDATE menu_items SET price=135 WHERE id='a_main'").run();
  const body = { items: [], orderSelections: [] };
  assert.equal((await f.request('/reorder?id=legacy', { body })).status, 409);
  const response = await f.request('/reorder?id=completed', { body });
  assert.equal(response.status, 200);
  const quote = await response.json();
  assert.equal(quote.total, 135);
  assert.deepEqual(quote.previousSubtotals, [100]);
  assert.equal(quote.items[0].portions[0].note, 'Less salt');
  assert.equal(f.db.prepare("SELECT total_amount FROM orders WHERE order_id='completed'").get().total_amount, 100);

  f.db.prepare("UPDATE menu_items SET max_per_order=1 WHERE id='a_main'").run();
  const rejected = await f.request('/reorder?id=completed', { body: { ...body, items: [{ itemId: 'a_main', quantity: 1 }] } });
  assert.equal((await rejected.json()).code, 'ITEM_LIMIT_EXCEEDED');
  f.db.prepare("UPDATE menu_items SET is_out_of_stock=1 WHERE id='a_main'").run();
  assert.equal((await f.request('/reorder?id=completed', { body })).status, 400);
});
