const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('../benmi-worker-official/node_modules/typescript');

if (!require.extensions['.ts']) {
  require.extensions['.ts'] = (module, file) =>
    module._compile(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
      }).outputText,
      file
    );
}

const { fixture: menuFixture } = require('./helpers/option-groups.cjs');
const { CHECKOUT_V2_KILL_SWITCH_KEY, resolveCheckoutV2Mode } = require('../benmi-worker-official/src/modules/checkout-flags.ts');
const { BOOTSTRAP_VERSION, getTenantBootstrap } = require('../benmi-worker-official/src/modules/bootstrap.ts');
const { writeDetailedOrder } = require('../benmi-worker-official/src/modules/order-detail-write.ts');
const { recordCheckoutTelemetryEvent } = require('../benmi-worker-official/src/modules/checkout-telemetry.ts');

function createKvMock(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, val) {
      store.set(key, val);
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function orderFixture() {
  const f = menuFixture();
  f.db.exec(`ALTER TABLE menu_categories ADD COLUMN pricing_rules TEXT;
    ALTER TABLE menu_items ADD COLUMN max_per_order INTEGER;
    CREATE TABLE orders(key TEXT PRIMARY KEY,order_id TEXT,display_key TEXT,business_date TEXT,uuid TEXT,
    tenant_id TEXT,user_id TEXT,customer_name TEXT,pickup_time TEXT,status TEXT,total_amount REAL,order_content TEXT,
    reason TEXT,note TEXT,dining_option TEXT,table_number TEXT,table_id TEXT,round_count INTEGER DEFAULT 1,last_appended_at TEXT,
    created_at TEXT,updated_at TEXT,is_modified INTEGER DEFAULT 0);
    CREATE TABLE restaurant_tables(id TEXT PRIMARY KEY,tenant_id TEXT,label TEXT,is_active INTEGER DEFAULT 1);
    CREATE UNIQUE INDEX order_uuid ON orders(tenant_id,uuid);
    CREATE TABLE tenant_lifecycle(tenant_id TEXT PRIMARY KEY,state TEXT);
    INSERT INTO tenant_lifecycle VALUES('a','active'),('b','active');
    CREATE TABLE daily_order_counters(tenant_id TEXT,order_date TEXT,dining_option TEXT,last_seq INTEGER,PRIMARY KEY(tenant_id,order_date,dining_option));
    CREATE TABLE pending_actions(tenant_id TEXT,order_key TEXT);
  `);
  for (const name of ['0032_create_order_items.sql', '0065_line_order_receipts.sql', '0069_order_detail_snapshots.sql', '0099_order_delivery_details.sql']) {
    f.db.exec(fs.readFileSync('benmi-worker-official/migrations/' + name, 'utf8'));
  }
  Object.assign(f.env, { ORDER_DETAIL_READS: 'true', ORDER_DETAIL_WRITES: 'true' });
  return f;
}

function orderInput(change = {}) {
  return {
    detailVersion: 1,
    operationId: crypto.randomUUID(),
    total: 100,
    items: [{ itemId: 'a_main', quantity: 1, portionNotes: ['Test'] }],
    orderSelections: [],
    ...change,
  };
}

test('resolveCheckoutV2Mode enforces tenant flags, global KV kill-switch, and fail-safe', async () => {
  const kv = createKvMock();
  const env = { ORDER_STATE: kv };

  assert.equal(await resolveCheckoutV2Mode(env, []), 'off');
  assert.equal(await resolveCheckoutV2Mode(env, null), 'off');
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2_shadow']), 'shadow');
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2']), 'active');
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2_shadow', 'checkout_v2']), 'active');

  await kv.put(CHECKOUT_V2_KILL_SWITCH_KEY, '1');
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2_shadow']), 'off');
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2']), 'off');

  await kv.put(CHECKOUT_V2_KILL_SWITCH_KEY, ' true ');
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2']), 'off');

  await kv.delete(CHECKOUT_V2_KILL_SWITCH_KEY);
  assert.equal(await resolveCheckoutV2Mode(env, ['checkout_v2']), 'active');

  const brokenEnv = {
    ORDER_STATE: {
      async get() {
        throw new Error('kv timeout');
      },
    },
  };
  assert.equal(await resolveCheckoutV2Mode(brokenEnv, ['checkout_v2']), 'off');
});

test('getTenantBootstrap evaluates checkoutV2Mode live even on KV cache HIT', async t => {
  const f = orderFixture();
  t.after(() => f.db.close());

  const cachedBlob = {
    bootstrapVersion: BOOTSTRAP_VERSION,
    menuComplete: true,
    unifiedMenu: true,
    orderDetailVersion: 1,
    checkoutV2Mode: 'active',
    tenant: {
      id: 'a',
      rawStoreStatus: 'open',
      storeStatus: 'open',
      features: ['checkout_v2'],
      operatingHours: null,
      parsedHours: {},
    },
    catalog: [],
  };

  const kv = createKvMock({
    'tenant:a:bootstrap:v2': JSON.stringify(cachedBlob),
  });
  const env = { ...f.env, ORDER_STATE: kv, UNIFIED_MENU_ENABLED: 'true' };

  const req1 = new Request('https://example.test/api/bootstrap?tenant_id=a');
  const res1 = await getTenantBootstrap(req1, env);
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('X-Cache'), 'HIT');
  assert.equal((await res1.json()).checkoutV2Mode, 'active');

  // Enable global kill-switch WITHOUT invalidating tenant bootstrap cache
  await kv.put(CHECKOUT_V2_KILL_SWITCH_KEY, '1');
  const req2 = new Request('https://example.test/api/bootstrap?tenant_id=a');
  const res2 = await getTenantBootstrap(req2, env);
  assert.equal(res2.status, 200);
  assert.equal(res2.headers.get('X-Cache'), 'HIT');
  assert.equal((await res2.json()).checkoutV2Mode, 'off');
});

test('writeDetailedOrder enforces idempotency and opt-in PRICE_MISMATCH guard', async t => {
  const f = orderFixture();
  t.after(() => f.db.close());

  // 1. Price mismatch rejects BEFORE creating any order rows
  const mismatchReq = orderInput({ expectedRoundTotal: 999 });
  const mismatchRes = await writeDetailedOrder(f.env, 'a', mismatchReq, 'create');
  assert.equal(mismatchRes.status, 409);
  const mismatchBody = await mismatchRes.json();
  assert.equal(mismatchBody.code, 'PRICE_MISMATCH');
  assert.equal(mismatchBody.expectedTotal, 999);
  assert.equal(mismatchBody.serverTotal, 100);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS c FROM orders WHERE tenant_id=?').get('a').c, 0);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS c FROM order_detail_snapshots WHERE tenant_id=?').get('a').c, 0);

  // 2. Exact expectedRoundTotal succeeds
  const exactReq = orderInput({ expectedRoundTotal: 100 });
  const res1 = await writeDetailedOrder(f.env, 'a', exactReq, 'create');
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.success, true);

  // 3. Replaying same operationId + payload returns idempotent: true and only 1 row exists
  const res2 = await writeDetailedOrder(f.env, 'a', exactReq, 'create');
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.idempotent, true);
  assert.equal(body2.key, body1.key);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS c FROM orders WHERE tenant_id=?').get('a').c, 1);

  // 4. Reusing operationId with altered payload returns 409 OPERATION_ID_REUSED
  const alteredReq = { ...exactReq, note: 'changed after submit' };
  const res3 = await writeDetailedOrder(f.env, 'a', alteredReq, 'create');
  assert.equal(res3.status, 409);
  assert.equal((await res3.json()).code, 'OPERATION_ID_REUSED');

  // 5. Legacy v1 payload without expectedRoundTotal continues to succeed
  const legacyReq = orderInput();
  const res4 = await writeDetailedOrder(f.env, 'a', legacyReq, 'create');
  assert.equal(res4.status, 200);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS c FROM orders WHERE tenant_id=?').get('a').c, 2);
});

test('recordCheckoutTelemetryEvent validates payload, caps size, and redacts tokens', async t => {
  const logged = [];
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = (...args) => logged.push(['warn', ...args]);
  console.error = (...args) => logged.push(['error', ...args]);
  t.after(() => {
    console.warn = origWarn;
    console.error = origError;
  });

  const tenantCtx = { tenantId: 'a' };

  const validRes = await recordCheckoutTelemetryEvent(
    new Request('https://example.test/api/telemetry/checkout-event', {
      method: 'POST',
      body: JSON.stringify({
        eventType: 'shadow_diff',
        checkoutVersion: 'shadow',
        stage: 'cart_total',
        clientTotal: 150,
        serverTotal: 160,
        priceDiff: 10,
        diffFields: ['total', 'lineTotals'],
        errorMessage: 'Auth Bearer super-secret-token failed access_token=abc123',
      }),
    }),
    tenantCtx
  );
  assert.equal(validRes.status, 202);
  assert.equal(validRes.headers.get('Cache-Control'), 'no-store');
  assert.equal(logged.length, 1);
  assert.equal(logged[0][0], 'warn');
  const entry = JSON.parse(logged[0][1]);
  assert.equal(entry.event, 'checkout_v2_telemetry');
  assert.equal(entry.tenantId, 'a');
  assert.doesNotMatch(entry.errorMessage, /super-secret-token/);
  assert.doesNotMatch(entry.errorMessage, /abc123/);
  assert.match(entry.errorMessage, /Bearer \[redacted\]/);
  assert.match(entry.errorMessage, /access_token=\[redacted\]/);

  const invalidTypeRes = await recordCheckoutTelemetryEvent(
    new Request('https://example.test/api/telemetry/checkout-event', {
      method: 'POST',
      body: JSON.stringify({ eventType: 'unknown_event', checkoutVersion: 'v2' }),
    }),
    tenantCtx
  );
  assert.equal(invalidTypeRes.status, 400);

  const oversizedRes = await recordCheckoutTelemetryEvent(
    new Request('https://example.test/api/telemetry/checkout-event', {
      method: 'POST',
      body: JSON.stringify({
        eventType: 'circuit_breaker_tripped',
        checkoutVersion: 'v2',
        errorMessage: 'x'.repeat(5000),
      }),
    }),
    tenantCtx
  );
  assert.equal(oversizedRes.status, 413);
});
