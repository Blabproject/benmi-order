const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  cancellation, groq, user, other, tenant,
  fixture, event, receive, process, submitUi, request, resolve, webhook
} = require('./fixtures/cancellation-fixture.cjs');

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

  await receive(f, event('取消訂單', 'e2'));
  assert.equal(f.sends.length, 3);
  assert(f.sends[2].url.endsWith('/reply'));

  f.kv.clear();
  const old = event('取消訂單', 'e-old');
  old.timestamp = Date.now() - 16 * 60 * 1000;
  await receive(f, old);
  assert.equal(f.sends.length, 4);
  assert(f.sends[3].url.endsWith('/reply'));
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
