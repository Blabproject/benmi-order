const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const ts = require('../../benmi-worker-official/node_modules/typescript');

if (!require.extensions['.ts']) {
  require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText, file);
}

const ROOT = path.resolve(__dirname, '..', '..');
const cancellation = require('../../benmi-worker-official/src/modules/order-cancellations.ts');
const customerOrders = require('../../benmi-worker-official/src/modules/customer-orders.ts');
const intent = require('../../benmi-worker-official/src/modules/cancellation-intent.ts');
const line = require('../../benmi-worker-official/src/modules/line.ts');
const groq = require('../../benmi-worker-official/src/integrations/groq.ts');

const user = 'U' + 'a'.repeat(32);
const other = 'U' + 'b'.repeat(32);
const tenant = {
  tenantId: 'shop-a', brandName: 'Shop A', locale: 'vi',
  liffId: '2009555608-TESTLIFF', liffUrl: 'https://liff.line.me/2009555608-TESTLIFF',
  lineChannelSecret: 'channel-secret', lineChannelToken: 'token',
  aiOrderRedirectEnabled: false, features: [], quickReplies: [], groqApiKey: null, openrouterApiKey: null
};

function fixture(t, opts = {}) {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE tenants(id TEXT PRIMARY KEY); INSERT INTO tenants VALUES('shop-a'),('shop-b');
    CREATE TABLE tenant_config(tenant_id TEXT PRIMARY KEY,is_active INTEGER NOT NULL DEFAULT 1,ai_order_redirect_enabled INTEGER DEFAULT 1,ai_settings TEXT); INSERT INTO tenant_config VALUES('shop-a',1,0,NULL),('shop-b',1,0,NULL);
    CREATE TABLE tenant_lifecycle(tenant_id TEXT PRIMARY KEY,state TEXT NOT NULL DEFAULT 'active'); INSERT INTO tenant_lifecycle VALUES('shop-a','active'),('shop-b','active');`);
  db.exec(fs.readFileSync(path.join(ROOT, 'benmi-worker-official/migrations/0005_create_orders_table.sql'), 'utf8'));
  db.exec(`ALTER TABLE orders ADD COLUMN order_id TEXT; ALTER TABLE orders ADD COLUMN display_key TEXT;
    ALTER TABLE orders ADD COLUMN uuid TEXT; ALTER TABLE orders ADD COLUMN business_date TEXT; ALTER TABLE orders ADD COLUMN legacy_key TEXT;
    ALTER TABLE orders ADD COLUMN dining_option TEXT; ALTER TABLE orders ADD COLUMN table_number TEXT; ALTER TABLE orders ADD COLUMN table_id TEXT; ALTER TABLE orders ADD COLUMN round_count INTEGER DEFAULT 1;
    ALTER TABLE orders ADD COLUMN last_appended_at TEXT; ALTER TABLE orders ADD COLUMN source TEXT DEFAULT 'legacy'; ALTER TABLE orders ADD COLUMN revision INTEGER DEFAULT 0; ALTER TABLE orders ADD COLUMN detail_revision INTEGER DEFAULT 0;
    CREATE TABLE pending_actions(tenant_id TEXT,user_id TEXT,order_key TEXT,action_type TEXT,question_text TEXT,reason TEXT,note TEXT,created_at TEXT);
    CREATE TABLE line_order_receipts(id TEXT,tenant_id TEXT,user_id TEXT,order_key TEXT,flow TEXT,created_at INTEGER);
    CREATE TABLE order_items(tenant_id TEXT,order_key TEXT,item_name TEXT,quantity INTEGER,unit_price REAL,subtotal REAL,selected_options TEXT,notes TEXT,round_number INTEGER DEFAULT 1);
    CREATE TABLE order_detail_snapshots(tenant_id TEXT,order_key TEXT,schema_version INTEGER,revision INTEGER DEFAULT 0,snapshot_json TEXT,PRIMARY KEY(tenant_id,order_key));`);
  db.exec(`ALTER TABLE tenant_config ADD COLUMN cancellation_detection_enabled INTEGER NOT NULL DEFAULT 0 CHECK(cancellation_detection_enabled IN (0,1));
    ALTER TABLE tenant_config ADD COLUMN cancellation_review_threshold REAL NOT NULL DEFAULT 0.60 CHECK(cancellation_review_threshold > 0 AND cancellation_review_threshold < 1);
    ALTER TABLE tenant_config ADD COLUMN cancellation_clear_threshold REAL NOT NULL DEFAULT 0.90 CHECK(cancellation_clear_threshold > cancellation_review_threshold AND cancellation_clear_threshold <= 1);`);
  db.exec(fs.readFileSync(path.join(ROOT, 'benmi-worker-official/migrations/0113_order_cancellation_tables_idempotent.sql'), 'utf8'));
  db.exec("UPDATE tenant_config SET cancellation_detection_enabled=1 WHERE tenant_id='shop-a'");
  const calls = [], jobs = [];
  const kv = new Map();
  let probability = .95;
  const DB = {
    prepare(sql) {
      const build = params => ({
        sql,
        params,
        bind(...p) { return build(p); },
        async first() { return db.prepare(sql).get(...params) || null; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async run() { return { meta: { changes: db.prepare(sql).run(...params).changes } }; }
      });
      return build([]);
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const result = [];
        for (const s of statements) {
          if (/^\s*SELECT\b/i.test(s.sql)) result.push(await s.all());
          else result.push(await s.run());
        }
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const env = {
    DB,
    CANCELLATION_ENGINE_ENABLED: 'true',
    CANCELLATION_INLINE_FAST_PATH: opts.inlineFastPath ? 'true' : 'false',
    CANCELLATION_QUEUE: { send: async (job, options) => jobs.push({ ...job, options }) },
    AI: { run: async (model, input) => { calls.push({ model, input }); return { answers: { explicit_cancel: { type: 'noul', noul: probability }, possible_cancel: { type: 'noul', noul: 0 }, withdraw_cancel: { type: 'noul', noul: 0 } } }; } },
    ORDER_STATE: {
      get: async key => key === 'tenant:shop-a:config_cache' ? JSON.stringify(tenant) : (kv.get(key) ?? null),
      delete: async key => { kv.delete(key); },
      put: async (key, val) => { kv.set(key, val); }
    }
  };
  const sends = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const u = String(url);
    if (u.includes('api.line.me/oauth2/v2.1/verify')) {
      return new Response(JSON.stringify({ client_id: '2009555608', expires_in: 3600 }), { status: 200 });
    }
    if (u.includes('api.line.me/v2/profile')) {
      return new Response(JSON.stringify({ userId: user }), { status: 200 });
    }
    sends.push({ url: u, body: JSON.parse(options.body), headers: options.headers });
    return new Response('{}');
  });
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  const order = (key = 'order-1', status = 'NEW', userId = user, tenantId = 'shop-a', age = 60) => db.prepare(`INSERT INTO orders(key,tenant_id,user_id,customer_name,pickup_time,total_amount,order_content,status,display_key,order_id,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,datetime('now',?))`).run(key, tenantId, userId, 'Customer', '18:30', 150, 'Meal', status, key, key, `-${age} seconds`);
  const row = () => db.prepare("SELECT * FROM order_cancellation_requests WHERE status='PENDING'").get();
  return { db, env, kv, calls, jobs, sends, order, row, setProbability(p) { probability = p; } };
}

function event(text = 'hủy đơn giúp mình', id = 'event-1') {
  return { type: 'message', webhookEventId: id, timestamp: Date.now(), replyToken: 'reply-' + id, source: { type: 'user', userId: user }, message: { type: 'text', id: 'msg-' + id, text } };
}
async function receive(f, e = event(), ctxTenant = tenant) {
  const tasks = [];
  const handled = await cancellation.receiveCancellationEvent(f.env, ctxTenant, e, { waitUntil: p => tasks.push(p) });
  await Promise.all(tasks);
  return handled;
}
async function process(f, e, ctxTenant = tenant) {
  await receive(f, e, ctxTenant);
  if (f.jobs.some(j => j.id === e.webhookEventId)) await cancellation.processCancellationEvent(f.env, ctxTenant.tenantId, e.webhookEventId);
}
async function submitUi(f, orderKey = 'order-1', body = {}, ctxTenant = tenant, userId = user) {
  const ord = f.db.prepare('SELECT key,status,display_key FROM orders WHERE tenant_id=? AND key=?').get(ctxTenant.tenantId, orderKey);
  return cancellation.submitCustomerCancellationRequest(
    new Request(`https://worker.test/api/customer/orders/${orderKey}/cancellation?tenant_id=${ctxTenant.tenantId}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }),
    f.env, ctxTenant, userId, ord
  );
}
async function withdrawUi(f, orderKey = 'order-1', locale = 'vi', ctxTenant = tenant, userId = user) {
  const ord = f.db.prepare('SELECT key,status FROM orders WHERE tenant_id=? AND key=?').get(ctxTenant.tenantId, orderKey);
  return cancellation.withdrawCustomerCancellationRequest(f.env, ctxTenant, userId, ord, locale);
}
function request(body, pathStr = '') {
  return new Request('https://worker.test/api/order-cancellation-requests' + pathStr + '?tenant_id=shop-a', { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined });
}
async function resolve(f, decision = 'APPROVED', version = f.row()?.version, reason = '') {
  const r = f.db.prepare("SELECT id FROM order_cancellation_requests ORDER BY (status='PENDING') DESC, updated_at DESC").get();
  return cancellation.resolveCancellationRequest(request({ decision, expected_version: version, reason }), f.env, tenant, r.id);
}
async function webhook(f, e, valid = true, context = tenant) {
  const raw = JSON.stringify({ events: [e] });
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(tenant.lineChannelSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw))).toString('base64');
  const tasks = [];
  const response = await line.handleLineWebhook(new Request('https://worker.test/webhook/shop-a', { method: 'POST', headers: valid === null ? {} : { 'x-line-signature': valid ? signature : 'invalid' }, body: raw }), f.env, { waitUntil: p => tasks.push(p) }, context);
  await Promise.all(tasks);
  return response;
}
function customerReq(pathStr, method = 'GET', body) {
  return new Request('https://worker.test' + pathStr, {
    method,
    headers: { Authorization: 'Bearer line-access-token', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
}

module.exports = {
  cancellation, customerOrders, intent, line, groq,
  user, other, tenant, fixture, event, receive, process,
  submitUi, withdrawUi, request, resolve, webhook, customerReq
};
