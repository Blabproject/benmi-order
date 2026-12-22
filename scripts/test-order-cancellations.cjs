const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const ts = require('../benmi-worker-official/node_modules/typescript');
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText, file);
const cancellation = require('../benmi-worker-official/src/modules/order-cancellations.ts');
const customerOrders = require('../benmi-worker-official/src/modules/customer-orders.ts');
const intent = require('../benmi-worker-official/src/modules/cancellation-intent.ts');
const line = require('../benmi-worker-official/src/modules/line.ts');
const user = 'U' + 'a'.repeat(32), other = 'U' + 'b'.repeat(32);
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
  db.exec(fs.readFileSync('benmi-worker-official/migrations/0005_create_orders_table.sql', 'utf8'));
  db.exec(`ALTER TABLE orders ADD COLUMN order_id TEXT; ALTER TABLE orders ADD COLUMN display_key TEXT;
    ALTER TABLE orders ADD COLUMN uuid TEXT; ALTER TABLE orders ADD COLUMN business_date TEXT; ALTER TABLE orders ADD COLUMN legacy_key TEXT;
    ALTER TABLE orders ADD COLUMN dining_option TEXT; ALTER TABLE orders ADD COLUMN table_number TEXT; ALTER TABLE orders ADD COLUMN table_id TEXT; ALTER TABLE orders ADD COLUMN round_count INTEGER DEFAULT 1;
    ALTER TABLE orders ADD COLUMN last_appended_at TEXT; ALTER TABLE orders ADD COLUMN source TEXT DEFAULT 'legacy'; ALTER TABLE orders ADD COLUMN revision INTEGER DEFAULT 0; ALTER TABLE orders ADD COLUMN detail_revision INTEGER DEFAULT 0;
    CREATE TABLE pending_actions(tenant_id TEXT,user_id TEXT,order_key TEXT,action_type TEXT,question_text TEXT,reason TEXT,note TEXT,created_at TEXT);
    CREATE TABLE line_order_receipts(id TEXT,tenant_id TEXT,user_id TEXT,order_key TEXT,flow TEXT,created_at INTEGER);
    CREATE TABLE order_items(tenant_id TEXT,order_key TEXT,item_name TEXT,quantity INTEGER,unit_price REAL,subtotal REAL,selected_options TEXT,notes TEXT,round_number INTEGER DEFAULT 1);
    CREATE TABLE order_detail_snapshots(tenant_id TEXT,order_key TEXT,schema_version INTEGER,revision INTEGER DEFAULT 0,snapshot_json TEXT,PRIMARY KEY(tenant_id,order_key));`);
  db.exec(fs.readFileSync('benmi-worker-official/migrations/0066_order_cancellation_requests.sql', 'utf8'));
  db.exec(fs.readFileSync('benmi-worker-official/migrations/0067_cancellation_intent_improvements.sql', 'utf8'));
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
function request(body, path = '') {
  return new Request('https://worker.test/api/order-cancellation-requests' + path + '?tenant_id=shop-a', { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined });
}
async function resolve(f, decision = 'APPROVED', version = f.row()?.version, reason = '') {
  const r = f.db.prepare('SELECT id FROM order_cancellation_requests ORDER BY (status=\'PENDING\') DESC, updated_at DESC').get();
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
function customerReq(path, method = 'GET', body) {
  return new Request('https://worker.test' + path, {
    method,
    headers: { Authorization: 'Bearer line-access-token', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
}

test('regex is conservative across cancellation, negation, item removal and compound messages', () => {
  for (const text of ['hủy đơn giúp mình', '取消訂單', '請幫我取消訂單', 'cancel my order', 'hủy toàn bộ đơn']) assert.equal(intent.cancellationRegex(text), 'cancel', text);
  for (const text of ['đừng hủy đơn', '不要取消訂單', "don't cancel my order", '您好，不用取消了', 'Chào quán, đừng hủy đơn', 'Hello, do not cancel my order']) assert.equal(intent.cancellationRegex(text), 'not_cancel', text);
  for (const text of ['bỏ ly trà thôi', '取消珍珠', '不取消訂單，取消飲料', 'hủy đơn nếu không giao kịp', 'đừng hủy đơn nhưng bỏ trà', 'đơn này hủy được không?']) assert.equal(intent.cancellationRegex(text), 'unknown', text);
  assert.equal(cancellation.cancellationReference('hủy đơn giúp mình'), null);
});

test('Clef schema and thresholds reject malformed probabilities', () => {
  assert.equal(intent.probabilityDecision(.90, { review: .6, clear: .9 }).clarity, 'clear');
  assert.equal(intent.probabilityDecision(.6, { review: .6, clear: .9 }).clarity, 'review');
  assert.equal(intent.probabilityDecision(.599, { review: .6, clear: .9 }).clarity, 'none');
  for (const value of [NaN, Infinity, -1, 1.1]) assert.throws(() => intent.probabilityDecision(value, { review: .6, clear: .9 }));
  for (const output of [{}, { answers: { explicit_cancel: 1 } }, { answers: { explicit_cancel: { type: 'noul', noul: '0.9' } } }]) assert.throws(() => intent.readClefProbability(output));
});

test('2-step flow: chat cancel/possible_cancel sends single-order Flex via free reply without holding order', async t => {
  const f = fixture(t); f.order('order-1');
  f.env.AI.run = async (model, input) => { f.calls.push({ model, input }); return { answers: { explicit_cancel: { type: 'noul', noul: .4547 }, possible_cancel: { type: 'noul', noul: .9427 }, withdraw_cancel: { type: 'noul', noul: 0 } } }; };
  await process(f, event('Tôi nghĩ tôi không thể lấy món'));
  assert.equal(f.row(), undefined);
  assert.equal(f.db.prepare('SELECT status FROM orders').get().status, 'NEW');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cancellation_notifications').get().n, 0);
  assert.equal(f.sends.length, 1);
  assert(f.sends[0].url.endsWith('/reply'));
  const msg = f.sends[0].body.messages[0];
  assert.equal(msg.type, 'flex');
  const uri = msg.contents.footer.contents[0].action.uri;
  assert.match(uri, /tenant_id=shop-a/);
  assert.match(uri, /mode=cancel/);
  assert.match(uri, /order_id=order-1/);
  assert.equal(f.db.prepare('SELECT status FROM cancellation_events').get().status, 'done');
});

test('2-step flow: multiple active orders without code sends multi-order Flex linking to My Orders list', async t => {
  const f = fixture(t);
  f.order('o1', 'NEW', user, 'shop-a', 120);
  f.order('o2', 'ACCEPTED', user, 'shop-a', 60);
  await process(f, event('mình không qua lấy nữa được rồi'));
  assert.equal(f.row(), undefined);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].model, '@cf/cloudflare/clef-2');
  assert.equal(f.calls[0].input.model, 'clef-2');
  assert.equal(f.sends.length, 1);
  const msg = f.sends[0].body.messages[0];
  assert.equal(msg.type, 'flex');
  assert.match(msg.altText, /2 đơn/);
  const uri = msg.contents.footer.contents[0].action.uri;
  assert.match(uri, /mode=my_orders/);
  assert.doesNotMatch(uri, /order_id=/);
});

test('2-step flow: multiple active orders WITH explicit #code sends single-order Flex for that exact order', async t => {
  const f = fixture(t);
  f.order('o-old', 'NEW', user, 'shop-a', 120);
  f.order('o-new', 'ACCEPTED', user, 'shop-a', 60);
  f.setProbability(.72);
  await process(f, event('xin hủy #o-old cho mình'));
  assert.equal(f.row(), undefined);
  assert.equal(f.sends.length, 1);
  const uri = f.sends[0].body.messages[0].contents.footer.contents[0].action.uri;
  assert.match(uri, /mode=cancel/);
  assert.match(uri, /order_id=o-old/);
});

test('inline fast-path runs Clef 2 inside waitUntil for free reply and enqueues delayed safety net', async t => {
  const f = fixture(t, { inlineFastPath: true }); f.order();
  await receive(f, event('mình không qua lấy nữa được rồi'));
  assert.equal(f.calls.length, 1);
  assert.equal(f.sends.length, 1);
  assert(f.sends[0].url.endsWith('/reply'));
  assert.equal(f.jobs.length, 1);
  assert.equal(f.jobs[0].options.delaySeconds, 10);
  // Delayed safety-net job is a no-op because waitUntil already completed it.
  await cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1');
  assert.equal(f.calls.length, 1);
  assert.equal(f.sends.length, 1);
});

test('reply failure falls back to keyed push within 15 min with 3-min KV cooldown; expired events do not push', async t => {
  const f = fixture(t); f.order('order-1', 'NEW', user, 'shop-a', 20 * 60);
  t.mock.method(global, 'fetch', async (url, options) => {
    const u = String(url);
    f.sends.push({ url: u, body: JSON.parse(options.body), headers: options.headers });
    if (u.endsWith('/reply')) return new Response('expired', { status: 400 });
    return new Response('{}', { status: 200 });
  });
  await receive(f, event('取消訂單', 'e1'));
  assert.equal(f.sends.length, 2);
  assert(f.sends[0].url.endsWith('/reply'));
  assert(f.sends[1].url.endsWith('/push'));
  assert(f.sends[1].headers['X-Line-Retry-Key']);
  assert(f.kv.has(`cancel_prompt_push:shop-a:${user}`));

  // Second reply failure inside 3-min cooldown does NOT send another paid push.
  await receive(f, event('取消訂單', 'e2'));
  assert.equal(f.sends.length, 3);
  assert(f.sends[2].url.endsWith('/reply'));

  // Event older than 15 minutes does NOT push even after cooldown cleared.
  f.kv.clear();
  const old = event('取消訂單', 'e-old');
  old.timestamp = Date.now() - 16 * 60 * 1000;
  await receive(f, old);
  assert.equal(f.sends.length, 4);
  assert(f.sends[3].url.endsWith('/reply'));
});

test('My Orders submit creates PENDING request, holds order, attaches recent LINE chat, sends no push, and enforces guards', async t => {
  const f = fixture(t); f.order('order-1', 'ACCEPTED');
  // Customer chatted cancel intent on LINE first (within 30 min)
  const chatEvent = event('mình bận đột xuất chắc không lấy được', 'chat-1');
  await process(f, chatEvent);
  assert.equal(f.row(), undefined);

  // Also test unsent message is NOT attached
  const unsentChat = event('取消訂單', 'chat-unsent');
  await receive(f, unsentChat);
  await cancellation.unsendCancellationMessage(f.env, 'shop-a', user, unsentChat.message.id);

  // Customer confirms cancellation in My Orders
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
  // No paid received push created
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM cancellation_notifications WHERE kind='received'").get().n, 0);
  // Both recent LINE chat message AND My Orders reason/note attached
  const msgs = f.db.prepare('SELECT event_id, message_text FROM cancellation_request_messages ORDER BY event_at, event_id').all();
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].event_id, 'chat-1');
  assert.match(msgs[1].message_text, /Không kịp qua lấy/);
  assert.match(msgs[1].message_text, /Họp gấp/);

  // Duplicate submit rejected with 409
  assert.equal((await submitUi(f, 'order-1', { reasonCode: 'other' })).status, 409);

  // Customer withdraws ("Giữ lại đơn") on My Orders: idempotent, keeps hold, signals POS
  const w1 = await withdrawUi(f, 'order-1', 'vi');
  assert.equal(w1.status, 200);
  const wb1 = await w1.json();
  assert.equal(wb1.cancellation.customerWithdrew, true);
  assert.equal(wb1.cancellation.canWithdraw, false);
  assert.throws(() => f.db.exec("UPDATE orders SET status='DONE'"), /CANCELLATION_PENDING/);
  const w2 = await withdrawUi(f, 'order-1', 'vi');
  assert.equal((await w2.json()).alreadyWithdrew, true);

  // Customer orders API list + detail include cancellation summaries
  const listRes = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders?tenant_id=shop-a&tab=current'), f.env, tenant);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.orders[0].cancellationSummary.status, 'PENDING');
  assert.equal(listBody.orders[0].cancellationSummary.customerWithdrew, true);

  const detailRes = await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders/detail?tenant_id=shop-a&id=order-1'), f.env, tenant);
  assert.equal(detailRes.status, 200);
  const detailBody = await detailRes.json();
  assert.equal(detailBody.cancellation.status, 'PENDING');
  assert.equal(detailBody.cancellation.customerWithdrew, true);

  // POS declines with reason -> customer sees DECLINED + reason and cannot resubmit
  const dec = await resolve(f, 'DECLINED', f.row().version, 'Đã làm xong món');
  assert.equal(dec.status, 200);
  const afterDecDetail = await (await customerOrders.handleCustomerOrders(customerReq('/api/customer/orders/detail?tenant_id=shop-a&id=order-1'), f.env, tenant)).json();
  assert.equal(afterDecDetail.cancellation.status, 'DECLINED');
  assert.equal(afterDecDetail.cancellation.canCancel, false);
  assert.equal(afterDecDetail.cancellation.resolutionReason, 'Đã làm xong món');
  assert.equal((await submitUi(f, 'order-1', { reasonCode: 'other' })).status, 409);

  // Disabled tenant returns 403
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

  await receive(f, event('đừng hủy đơn', 'event-withdraw'));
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

test('terminal change during AI does not send prompt or resurrect an order, and legacy cancellation closes request', async t => {
  const f = fixture(t); f.order(); await receive(f, event('mình không lấy nữa'));
  f.db.exec("UPDATE orders SET status='PICKED_UP'");
  await cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1');
  assert.equal(f.row(), undefined); assert.equal(f.calls.length, 0); assert.equal(f.sends.length, 0);
  f.order('new'); await submitUi(f, 'new');
  f.db.exec("UPDATE orders SET status='REJECTED' WHERE key='new'");
  assert.equal(f.db.prepare('SELECT status FROM order_cancellation_requests').get().status, 'SUPERSEDED');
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

test('signed webhook validates signature and bypass requires explicit flag and owned active order', async t => {
  const f = fixture(t); f.order();
  assert.equal((await webhook(f, event(), false)).status, 401);
  assert.equal(f.sends.length, 0);
  assert.equal((await webhook(f, event())).status, 200);
  assert.equal(f.sends.length, 1);
  assert.equal(f.row(), undefined);

  const f2 = fixture(t); f2.order(); f2.env.LINE_WEBHOOK_SKIP_SIGNATURE = 'true';
  assert.equal((await webhook(f2, event(), null, { ...tenant, lineChannelSecret: null })).status, 200);
  assert.equal(f2.sends.length, 1);

  const f3 = fixture(t); f3.env.LINE_WEBHOOK_SKIP_SIGNATURE = 'false'; f3.order();
  assert.equal((await webhook(f3, event(), null, { ...tenant, lineChannelSecret: null })).status, 200);
  assert.equal(f3.sends.length, 0);
});

test('AI outage retries durably then creates a nonblocking technical alert; enqueue failure survives', async t => {
  const f = fixture(t); f.order();
  f.env.AI.run = async () => { throw new Error('outage'); };
  f.env.CANCELLATION_QUEUE.send = async () => { throw new Error('queue down'); };
  await receive(f, event('mình không qua lấy nữa'));
  for (let i = 0; i < 2; i++) await assert.rejects(cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1'));
  await cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1');
  assert.equal(f.row(), undefined);
  assert.equal(f.db.prepare('SELECT status FROM cancellation_events').get().status, 'dead');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cancellation_technical_alerts').get().n, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cancellation_notifications').get().n, 0);
  f.db.exec("UPDATE orders SET status='ACCEPTED'");
  await cancellation.processCancellationEvent(f.env, 'shop-a', 'event-1');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cancellation_technical_alerts').get().n, 1);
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

test('unsend received before original message and during model execution cannot expose the message', async t => {
  const f = fixture(t); f.order(); await cancellation.unsendCancellationMessage(f.env, 'shop-a', user, 'msg-event-1');
  assert.equal(await receive(f), true); assert.equal(f.sends.length, 0);
  const e = event('Mình không qua lấy nữa', 'event-2'); await receive(f, e);
  f.env.AI.run = async () => { await cancellation.unsendCancellationMessage(f.env, 'shop-a', user, e.message.id); return { answers: { explicit_cancel: { type: 'noul', noul: .99 }, possible_cancel: { type: 'noul', noul: 0 }, withdraw_cancel: { type: 'noul', noul: 0 } } }; };
  await cancellation.processCancellationEvent(f.env, 'shop-a', e.webhookEventId);
  assert.equal(f.row(), undefined); assert.equal(f.sends.length, 0);
  assert.equal(f.db.prepare('SELECT message_text FROM cancellation_events').get().message_text, '');
});

test('existing shop negotiation keeps priority and automatic cancellation behavior', async t => {
  const f = fixture(t); f.order('order-1', 'WAITING_CUSTOMER_CHANGE');
  f.db.prepare(`INSERT INTO pending_actions VALUES('shop-a',?,'order-1','CHANGE','Choose a new pickup time','時間需調整','19:00',datetime('now'))`).run(user);
  assert.equal((await webhook(f, event('取消'))).status, 200);
  assert.equal(f.db.prepare('SELECT status FROM orders').get().status, 'REJECTED');
  assert.equal(f.row(), undefined); assert.equal(f.calls.length, 0); assert.equal(f.jobs.length, 0);
});

test('non-cancellation resumes quick replies once and model fallback never silently approves', async t => {
  const f = fixture(t); f.order(); f.setProbability(.01);
  f.env.ORDER_STATE.get = async key => key === 'tenant:shop-a:config_cache' ? JSON.stringify({ ...tenant, quickReplies: [{ triggers: ['địa chỉ'], reply: 'Store address' }] }) : null;
  const e = event('địa chỉ', 'event-2'); await process(f, e);
  assert.equal(f.row(), undefined); assert.equal(f.sends.length, 1);
  assert.match(f.sends[0].body.messages[0].text, /Store address/);
  await cancellation.processCancellationEvent(f.env, 'shop-a', e.webhookEventId);
  assert.equal(f.sends.length, 1);
});

test('only an owned active order triggers classification; ended and other-tenant orders do not', async t => {
  const f = fixture(t); f.order('ended', 'PAID'); f.order('other-customer', 'NEW', other); f.order('other-shop', 'NEW', user, 'shop-b');
  assert.equal(await receive(f, event('mình không qua lấy nữa được rồi')), false);
  assert.equal(f.calls.length, 0); assert.equal(f.jobs.length, 0);
});

test('context contains only three earlier related non-unsent messages; progress never inherits cancellation', async t => {
  const f = fixture(t); f.order(); const at = Date.now() - 5000;
  await submitUi(f, 'order-1', { reasonCode: 'wrong_item' });
  f.db.prepare('UPDATE cancellation_request_messages SET event_at=?').run(at - 10);
  for (let i = 0; i < 4; i++) { const e = event('Hủy', 'c' + i); e.timestamp = at + i; await receive(f, e); }
  await cancellation.unsendCancellationMessage(f.env, 'shop-a', user, 'msg-c3');
  const e = event('tiến độ sao rồi', 'current'); e.timestamp = at + 3; f.setProbability(.01); await process(f, e);
  const state = f.calls.at(-1).input.state;
  assert.equal(state.has_pending_cancellation, true);
  assert.equal(state.related_messages.length, 3);
  assert.deepEqual(state.related_messages.map(m => m.event_at), [at, at + 1, at + 2]);
});

test('model withdrawal adds evidence but never auto-resolves; resolved race cannot resurrect it', async t => {
  const f = fixture(t); f.order(); await submitUi(f);
  f.env.AI.run = async () => ({ answers: { explicit_cancel: { type: 'noul', noul: .01 }, possible_cancel: { type: 'noul', noul: .01 }, withdraw_cancel: { type: 'noul', noul: .95 } } });
  const e = event('bạn tôi sẽ nhận giúp', 'withdraw'); e.timestamp = Date.now() + 1; await process(f, e);
  assert.equal(f.row().customer_withdrew, 1); assert.equal(f.row().status, 'PENDING');
  f.env.AI.run = async () => { await resolve(f, 'DISMISSED'); return { answers: { explicit_cancel: { type: 'noul', noul: 0 }, possible_cancel: { type: 'noul', noul: 0 }, withdraw_cancel: { type: 'noul', noul: .99 } } }; };
  await process(f, event('thôi không hủy nữa nhé', 'race'));
  assert.equal(f.row(), undefined);
});

test('fallback labels remain review and malformed output retries instead of manufacturing cancellation', async t => {
  const f = fixture(t); f.order(); f.env.AI.run = async () => { throw new Error('down'); };
  const groq = require('../benmi-worker-official/src/integrations/groq.ts');
  let reply = 'CANCEL';
  t.mock.method(groq, 'callAI', async () => reply);
  await process(f, event('please void this meal'));
  assert.equal(f.row(), undefined);
  assert.equal(f.sends.length, 1);
  assert.equal(f.sends[0].body.messages[0].type, 'flex');

  reply = 'UNKNOWN';
  const e = event('thanks', 'invalid'); await receive(f, e);
  await assert.rejects(cancellation.processCancellationEvent(f.env, 'shop-a', 'invalid'), /CANCELLATION_CLASSIFIER_UNAVAILABLE/);
  assert.equal(f.db.prepare('SELECT status FROM cancellation_events WHERE event_id=?').get('invalid').status, 'pending');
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

test('short receipt codes without tenant prefix match prefixed display_key, format Flex message, and ignore whitespace', async t => {
  const f = fixture(t);
  const prefixedTenant = { ...tenant, orderPrefix: 'K', locale: 'zh-TW' };
  f.env.ORDER_STATE.get = async key => key === 'tenant:shop-a:config_cache' ? JSON.stringify(prefixedTenant) : null;
  f.order('K1218-T001', 'NEW');
  assert.equal(await cancellation.receiveCancellationEvent(f.env, prefixedTenant, event('   \n  ', 'ws-1'), { waitUntil: () => {} }), false);
  assert.equal(f.jobs.length, 0);

  const e1 = event('取消 #1218-T001', 'short-1');
  await process(f, e1, prefixedTenant);
  assert.equal(f.sends.length, 1);
  assert.equal(f.sends[0].body.messages[0].type, 'flex');
  assert.match(f.sends[0].body.messages[0].altText, /#1218-T001/);
  assert.doesNotMatch(f.sends[0].body.messages[0].altText, /K1218-T001/);
  assert.match(f.sends[0].body.messages[0].contents.footer.contents[0].action.uri, /order_id=K1218-T001/);

  const bad = await cancellation.receiveCancellationEvent(f.env, prefixedTenant, event('取消 #9999-T999', 'bad-1'), { waitUntil: () => {} });
  assert.equal(bad, true);
  assert.match(f.sends[f.sends.length - 1].body.messages[0].text, /找不到與您提供編號相符/);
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

test('Clef 2 model selector and classifierVersion resolution handle clef-2, clef, and clef-flash', async t => {
  assert.equal(intent.resolveClefModelSelector('@cf/cloudflare/clef-2'), 'clef-2');
  assert.equal(intent.resolveClefModelSelector('@cf/cloudflare/clef'), 'clef');
  assert.equal(intent.resolveClefModelSelector('@cf/cloudflare/clef-flash'), 'clef-flash');

  const f = fixture(t); f.order();
  const dDefault = await intent.classifyCancellation('mình không qua lấy nữa được rồi', 'NEW', { review: .6, clear: .9 }, f.env, tenant);
  assert.equal(f.calls[0].model, '@cf/cloudflare/clef-2');
  assert.equal(f.calls[0].input.model, 'clef-2');
  assert.equal(dDefault.source, 'clef-flash');
  assert.equal(dDefault.classifierVersion, 'clef-2-cancellation-v9-tw');

  f.env.CLEF_MODEL_VARIANT = '@cf/cloudflare/clef';
  const dV1 = await intent.classifyCancellation('mình không qua lấy nữa được rồi', 'NEW', { review: .6, clear: .9 }, f.env, tenant);
  assert.equal(f.calls[1].model, '@cf/cloudflare/clef');
  assert.equal(f.calls[1].input.model, 'clef');
  assert.equal(dV1.classifierVersion, 'clef-27b-cancellation-v8-tw');

  f.env.CLEF_MODEL_VARIANT = '@cf/cloudflare/clef-flash';
  const dFlash = await intent.classifyCancellation('mình không qua lấy nữa được rồi', 'NEW', { review: .6, clear: .9 }, f.env, tenant);
  assert.equal(f.calls[2].model, '@cf/cloudflare/clef-flash');
  assert.equal(f.calls[2].input.model, 'clef-flash');
  assert.equal(dFlash.classifierVersion, intent.CLASSIFIER_VERSION);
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
