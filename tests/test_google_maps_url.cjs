const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ts = require('../benmi-worker-official/node_modules/typescript');
if (!require.extensions['.ts']) {
  require.extensions['.ts'] = (m, file) =>
    m._compile(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
        },
      }).outputText,
      file
    );
}

const { fixture: menuFixture } = require('./helpers/option-groups.cjs');
const { extractAndNormalizeGoogleMapsUrl } = require('../benmi-worker-official/src/utils/google-maps.ts');
const { getConfig, updateConfig } = require('../benmi-worker-official/src/modules/config.ts');
const { getTenantBootstrap } = require('../benmi-worker-official/src/modules/bootstrap.ts');
const { getMarketplaceTenants } = require('../benmi-worker-official/src/modules/marketplace.ts');
const { handleQuickReply } = require('../benmi-worker-official/src/modules/line.ts');

function createWorkerFixture(tenantId = 't1') {
  const f = menuFixture();
  f.db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS tenant_lifecycle (
      tenant_id TEXT PRIMARY KEY,
      state TEXT,
      updated_at TEXT
    );
    INSERT OR IGNORE INTO tenants (id, name) VALUES ('${tenantId}', 'Maps Test Shop');
    INSERT OR IGNORE INTO tenant_lifecycle (tenant_id, state) VALUES ('${tenantId}', 'active');
    CREATE TABLE IF NOT EXISTS tenant_config (
      tenant_id TEXT PRIMARY KEY,
      line_channel_token TEXT,
      line_channel_secret TEXT,
      liff_id TEXT,
      liff_url TEXT,
      groq_api_key TEXT,
      groq_model TEXT DEFAULT 'openai/gpt-oss-120b',
      openrouter_api_key TEXT,
      openrouter_model TEXT DEFAULT 'google/gemini-2.5-flash:free',
      brand_name TEXT NOT NULL,
      brand_color TEXT DEFAULT '#00b900',
      store_address TEXT,
      google_maps_url TEXT,
      operating_hours TEXT,
      delivery_policy TEXT,
      quick_replies TEXT,
      flex_template TEXT,
      default_password TEXT DEFAULT '12345678',
      locale TEXT DEFAULT 'zh-TW',
      google_sheets_url TEXT,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      allow_scheduled_pickup INTEGER DEFAULT 1,
      store_status TEXT DEFAULT 'open',
      closed_date TEXT DEFAULT NULL,
      logo_url TEXT DEFAULT NULL,
      announcement TEXT DEFAULT NULL,
      store_notice TEXT DEFAULT NULL,
      allow_dine_in INTEGER DEFAULT 0,
      allow_takeaway INTEGER DEFAULT 1,
      allow_delivery INTEGER DEFAULT 0,
      features TEXT DEFAULT '[]',
      customer_order_domain TEXT DEFAULT 'blabfood',
      legacy_liff_endpoint_url TEXT DEFAULT NULL,
      order_prefix TEXT,
      latitude REAL DEFAULT NULL,
      longitude REAL DEFAULT NULL,
      cuisine_type TEXT DEFAULT 'vietnamese',
      is_marketplace_visible INTEGER DEFAULT 1,
      ai_order_redirect_enabled INTEGER DEFAULT 1,
      prep_time_minutes INTEGER DEFAULT 5,
      payment_methods TEXT DEFAULT '["line_pay"]',
      auto_open_before_minutes INTEGER DEFAULT 60,
      is_demo INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tenant_images (
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      bare_name TEXT
    );
    CREATE TABLE IF NOT EXISTS bundle_rules (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      title TEXT NOT NULL,
      bundle_price REAL NOT NULL,
      is_active INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS item_modifiers (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      modifier_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS category_modifiers (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      modifier_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS operating_shifts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      shift_type TEXT DEFAULT 'operating',
      display_mode TEXT DEFAULT 'switcher',
      dining_policy TEXT DEFAULT 'inherit',
      sort_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS operating_shift_windows (
      id TEXT PRIMARY KEY,
      shift_id TEXT NOT NULL,
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      is_active INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS qr_channels (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      label TEXT NOT NULL,
      is_active INTEGER DEFAULT 1
    );
    INSERT INTO tenant_config (tenant_id, brand_name, store_address, is_active, is_marketplace_visible)
    VALUES ('${tenantId}', 'Maps Test Shop', '台中市南屯區黎明里干城街302號', 1, 1);
  `);

  const kv = new Map();
  const env = {
    DB: {
      prepare(sql) {
        const stmt = {
          sql,
          args: [],
          bind(...args) {
            stmt.args = args;
            return stmt;
          },
          async first() {
            return f.db.prepare(sql).get(...stmt.args) ?? null;
          },
          async all() {
            return { results: f.db.prepare(sql).all(...stmt.args) };
          },
          async run() {
            return { meta: { changes: Number(f.db.prepare(sql).run(...stmt.args).changes) } };
          },
        };
        return stmt;
      },
      async batch(statements) {
        return statements.map((s) => {
          if (/^\s*SELECT/i.test(s.sql)) {
            return { success: true, results: f.db.prepare(s.sql).all(...s.args) };
          }
          return { success: true, meta: { changes: Number(f.db.prepare(s.sql).run(...s.args).changes) } };
        });
      },
    },
    ORDER_STATE: {
      async get(key) {
        return kv.has(key) ? kv.get(key) : null;
      },
      async put(key, val) {
        kv.set(key, val);
      },
      async delete(key) {
        kv.delete(key);
      },
    },
  };

  const tenant = {
    tenantId,
    brandName: 'Maps Test Shop',
    storeAddress: '台中市南屯區黎明里干城街302號',
    defaultPassword: 'test',
    features: [],
    liffId: 'test-liff-id',
    storeStatus: 'open',
    orderPrefix: 'A',
  };

  return { f, env, tenant, kv };
}

test('extractAndNormalizeGoogleMapsUrl validates domains and extracts share snippets', () => {
  assert.deepEqual(
    extractAndNormalizeGoogleMapsUrl('Shop Name\nhttp://maps.app.goo.gl/AbC123)」'),
    { ok: true, value: 'https://maps.app.goo.gl/AbC123' }
  );
  assert.deepEqual(extractAndNormalizeGoogleMapsUrl(''), { ok: true, value: null });
  assert.deepEqual(
    extractAndNormalizeGoogleMapsUrl('https://evil.example.com/maps'),
    { ok: false, error: 'INVALID_GOOGLE_MAPS_URL' }
  );
  assert.deepEqual(
    extractAndNormalizeGoogleMapsUrl('javascript:alert(1)'),
    { ok: false, error: 'INVALID_GOOGLE_MAPS_URL' }
  );
});

test('config, bootstrap, and marketplace persist and expose googleMapsUrl safely', async () => {
  const { f, env, tenant } = createWorkerFixture('t1');
  try {
    // 1. Initially null
    const cfg0 = await (await getConfig(new Request('https://api.test/api/config?tenant=t1'), env, tenant)).json();
    assert.equal(cfg0.googleMapsUrl, null);

    // 2. Reject invalid URL with 400
    const rBad = await updateConfig(
      new Request('https://api.test/api/config?tenant=t1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleMapsUrl: 'https://evil.example.com/fake' }),
      }),
      env,
      tenant
    );
    assert.equal(rBad.status, 400);
    assert.equal((await rBad.json()).error, 'INVALID_GOOGLE_MAPS_URL');

    // 3. Extract & save share snippet
    const rSave = await updateConfig(
      new Request('https://api.test/api/config?tenant=t1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          googleMapsUrl: 'Maps Test Shop\nhttps://maps.app.goo.gl/PlaceABC123',
        }),
      }),
      env,
      tenant
    );
    assert.equal(rSave.status, 200);

    const cfg1 = await (await getConfig(new Request('https://api.test/api/config?tenant=t1'), env, tenant)).json();
    assert.equal(cfg1.googleMapsUrl, 'https://maps.app.goo.gl/PlaceABC123');

    const boot1 = await (await getTenantBootstrap(new Request('https://api.test/api/tenant/bootstrap?tenant_id=t1'), env)).json();
    assert.equal(boot1.tenant.googleMapsUrl, 'https://maps.app.goo.gl/PlaceABC123');

    const mp1 = await (await getMarketplaceTenants(new Request('https://api.test/api/marketplace/tenants?nocache=1'), env)).json();
    const mpTenant = mp1.data.find((x) => x.tenantId === 't1');
    assert.equal(mpTenant.googleMapsUrl, 'https://maps.app.goo.gl/PlaceABC123');

    // 4. Updating another field without googleMapsUrl leaves it untouched
    const rOther = await updateConfig(
      new Request('https://api.test/api/config?tenant=t1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ announcement: 'Hello' }),
      }),
      env,
      tenant
    );
    assert.equal(rOther.status, 200);
    const cfg2 = await (await getConfig(new Request('https://api.test/api/config?tenant=t1'), env, tenant)).json();
    assert.equal(cfg2.googleMapsUrl, 'https://maps.app.goo.gl/PlaceABC123');

    // 5. Empty string clears googleMapsUrl
    const rClear = await updateConfig(
      new Request('https://api.test/api/config?tenant=t1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleMapsUrl: '' }),
      }),
      env,
      tenant
    );
    assert.equal(rClear.status, 200);
    const cfg3 = await (await getConfig(new Request('https://api.test/api/config?tenant=t1'), env, tenant)).json();
    assert.equal(cfg3.googleMapsUrl, null);
  } finally {
    f.db.close();
  }
});

test('LINE handleQuickReply appends googleMapsUrl to address reply when configured', () => {
  const withUrl = {
    tenantId: 't1',
    brandName: 'Test Shop',
    storeAddress: '台中市南屯區黎明里干城街302號',
    googleMapsUrl: 'https://maps.app.goo.gl/PlaceABC123',
    locale: 'zh-TW',
    quickReplies: [],
  };
  assert.equal(
    handleQuickReply('請問地址在哪裡？', withUrl),
    '台中市南屯區黎明里干城街302號\nhttps://maps.app.goo.gl/PlaceABC123'
  );

  const withoutUrl = { ...withUrl, googleMapsUrl: null };
  assert.equal(handleQuickReply('請問地址在哪裡？', withoutUrl), '台中市南屯區黎明里干城街302號');
});
