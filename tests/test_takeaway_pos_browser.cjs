const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { getPosDistDir } = require('./helpers/pos-dist.cjs');

test('paired POS resolves a pending takeaway request and prints only its kitchen round', async t => {
  const dist = getPosDistDir();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 990, height: 820 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/orders.html') {
      const body = fs.readFileSync(path.join(dist, 'orders.html'), 'utf8')
        .replace(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi, '');
      return route.fulfill({ body, contentType: 'text/html' });
    }
    if (/^\/(js|css|assets)\/[\w.-]+$/.test(pathname)) return route.fulfill({ path: path.join(dist, pathname.slice(1)) });
    return route.fulfill({ body: '', contentType: 'application/javascript' });
  });
  await page.addInitScript(() => {
    window.posRequests = [];
    window.kitchenTickets = [];
    const key = 'order-1';
    const pickup = '2026-12-06 12:30';
    const oldRound = { roundNumber: 1, groups: [], note: '', total: 100, items: [{ lineId: 'old', itemId: 'meal',
      name: '原訂餐點', quantity: 1, unitPrice: 100, subtotal: 100, note: '', portions: [{ groups: [] }] }] };
    const round = { roundNumber: 2, groups: [], note: '', total: 30, items: [{ lineId: 'add', itemId: 'tea',
      name: '加點奶茶', quantity: 1, unitPrice: 30, subtotal: 30, note: '', portions: [{ groups: [] }] }] };
    const order = { key, orderId: 'uuid-1', displayKey: 'K1206-T123', status: 'ACCEPTED', diningOption: 'takeaway',
      time: pickup, createdAt: Date.now(), total: 100, content: '原訂餐點', revision: 1, roundCount: 1, takeawayAddOnManaged: true,
      detailSnapshot: { schemaVersion: 1, total: 100, rounds: [oldRound] } };
    const addOn = { id: 'addon-1', orderKey: key, orderId: order.orderId, displayKey: order.displayKey,
      pickupTime: pickup, state: 'PENDING', roundNumber: null, roundTotal: 30, round, orderStatus: order.status, revision: 1 };
    window.fetch = async (url, options = {}) => {
      const pathname = new URL(url).pathname;
      const body = options.body ? JSON.parse(options.body) : null;
      const tenant = { features: ['takeaway_add_ons'], allowDineIn: false };
      const res = data => new Response(JSON.stringify(data));
      if (pathname === '/api/tenant/bootstrap') return res({ tenant });
      if (pathname === '/api/config') return res(tenant);
      if (pathname === '/api/orders') return res([order]);
      if (pathname.startsWith('/api/pos/')) {
        window.posRequests.push({ pathname, body, credential: options.headers?.['X-Takeaway-Device'] });
      }
      if (pathname === '/api/pos/takeaway-pair') return res({ token: 'b'.repeat(64) });
      if (pathname === '/api/pos/takeaway-add-ons') return res({ requests: addOn.printState === 'SENT' ? [] : [addOn] });
      if (pathname === '/api/pos/orders/uuid-1/add-ons/addon-1') {
        addOn.state = 'ACCEPTED';
        addOn.roundNumber = 2;
        addOn.printState = 'QUEUED';
        order.roundCount = 2;
        order.total = 130;
        order.revision++;
        order.detailSnapshot = { schemaVersion: 1, total: 130, rounds: [oldRound, round] };
        return res({ request: addOn, revision: order.revision });
      }
      if (pathname === '/api/pos/takeaway-add-ons/addon-1/print') {
        addOn.printState = body.action === 'claim' ? 'CLAIMED' : 'SENT';
        return res(body.action === 'claim' ? { claim: 'lease' } : { success: true });
      }
      if (pathname === '/api/update') window.posRequests.push({ pathname, body });
      return res({});
    };
  });
  await page.goto('http://pos.test/orders.html?tenant_id=fixture#takeaway-pair=' + 'a'.repeat(64));
  await page.waitForFunction(() => Boolean(window.PosOrderDetail && window.PrinterService));
  await page.evaluate(async () => {
    window.PrinterService.getSettings = () => ({ kitchen: {}, autoPrintNewOrders: true });
    window.PrinterService.isStationConfigured = station => station === 'kitchen';
    window.PrinterService.printKitchenTicket = async order => {
      window.kitchenTickets.push(order);
      return { success: true };
    };
    await fetchOrders();
    await window.TakeawayPOS.refresh();
  });
  const banner = page.locator('#takeaway-pos-toolbar');
  await banner.getByRole('button', { name: /加點待確認/ }).click();
  const panel = page.locator('#review-takeaway-add-ons');
  await panel.getByText('1 × 加點奶茶').waitFor();
  assert.equal(await page.evaluate(() => updateStatus('order-1', 'DONE')), false);
  assert.equal(await page.evaluate(() => window.posRequests.some(call => call.pathname === '/api/update')), false);
  await panel.getByRole('button', { name: '接受加點' }).click();
  await page.waitForFunction(() => window.posRequests.some(call => call.body?.action === 'sent'));
  const evidence = await page.evaluate(() => ({ tickets: window.kitchenTickets, requests: window.posRequests, fragment: location.hash }));
  assert.equal(evidence.fragment, '');
  assert.equal(evidence.tickets.length, 1);
  assert.equal(evidence.tickets[0].takeawayAddOnRound, 2);
  assert.deepEqual(evidence.tickets[0].detailSnapshot.rounds.flatMap(round => round.items.map(item => item.name)), ['加點奶茶']);
  const decision = evidence.requests.find(call => call.pathname === '/api/pos/orders/uuid-1/add-ons/addon-1');
  assert.equal(decision.credential, 'b'.repeat(64));
  assert.deepEqual(decision.body, { expectedRevision: 1, state: 'ACCEPTED' });
  assert.deepEqual(errors, []);
});
