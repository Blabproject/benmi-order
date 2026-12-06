const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const browsers = require('playwright');
const { getPosDistDir } = require('./helpers/pos-dist.cjs');

test('POS resolves a pending takeaway request and prints only its kitchen round without device pairing', async t => {
  const dist = getPosDistDir();
  const browser = await browsers[process.env.TAKEAWAY_POS_BROWSER || 'chromium'].launch();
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
      name: '加點奶茶', quantity: 1, unitPrice: 30, subtotal: 30, note: '',
      portions: [{ portionIndex: 0, groups: [{ groupId: 'ice', groupName: '冰塊', items: [
        { optionId: 'no-ice', name: '去冰', quantity: 1, surcharge: 0 }
      ] }] }] }] };
    const order = { key, orderId: 'uuid-1', displayKey: 'K1206-T123', status: 'NEW', diningOption: 'takeaway',
      time: pickup, createdAt: Date.now(), total: 100, content: '原訂餐點', revision: 1, detailRevision: 1, roundCount: 1, takeawayAddOnManaged: true,
      detailSnapshot: { schemaVersion: 1, total: 100, rounds: [oldRound] } };
    const addOn = { id: 'addon-1', orderKey: key, orderId: order.orderId, displayKey: order.displayKey,
      pickupTime: pickup, state: 'PENDING', roundNumber: null, roundTotal: 30, round, orderStatus: order.status, revision: 1 };
    window.updateFixtureOrderStatus = () => { order.status = addOn.orderStatus = 'ACCEPTED'; };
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
        order.detailRevision++;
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
    dismissNewAlert();
  });
  const banner = page.locator('#takeaway-pos-toolbar');
  assert.equal(await banner.locator('.takeaway-toolbar-btn--pair').count(), 0);
  assert.equal(await banner.locator('.takeaway-toolbar-btn--pending').count(), 0);
  assert.equal(await banner.isHidden(), true);
  const tile = page.locator('.tile[data-order-key="order-1"]');
  const pendingBadge = tile.locator('.badge-append');
  await pendingBadge.getByText('加點待確認', { exact: true }).waitFor();
  await tile.click();
  const panel = page.locator('#review-takeaway-add-ons');
  await panel.getByText('加點奶茶', { exact: true }).waitFor();
  await panel.getByText('去冰', { exact: true }).waitFor();
  assert.equal(await page.locator('#review-items-count').count(), 0);
  const originalCard = page.locator('#review-content .round-card');
  await originalCard.getByText('原訂單', { exact: true }).waitFor();
  await originalCard.locator('.round-card-count').getByText('1 項', { exact: true }).waitFor();
  await originalCard.locator('.round-card-total').getByText('$100', { exact: true }).waitFor();
  const [panelPos, itemsPos] = await Promise.all([panel.boundingBox(), page.locator('#review-content').boundingBox()]);
  assert.ok(panelPos.y < itemsPos.y);
  assert.equal(await panel.locator('.review-item-price').textContent(), '$30');
  assert.equal(await panel.locator('.takeaway-pos-subtotal strong').textContent(), '$30');
  assert.equal(await panel.locator('.review-item-print-btn').count(), 0);
  const accept = panel.getByRole('button', { name: '接受加點' });
  assert.equal(await accept.isDisabled(), true);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate(() => setLanguage('vi'));
  await pendingBadge.getByText('Món thêm chờ duyệt', { exact: true }).waitFor();
  await panel.getByRole('heading', { name: 'Món gọi thêm' }).waitFor();
  await originalCard.getByText('Đơn gốc', { exact: true }).waitFor();
  assert.equal(await panel.getByRole('button', { name: 'Nhận món thêm' }).isDisabled(), true);
  if (process.env.TAKEAWAY_UI_ARTIFACTS) {
    await page.locator('.order-detail-main-col').screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, 'takeaway-pos-mobile-vi.png') });
  }
  await page.evaluate(() => setLanguage('zh-TW'));
  const declinedButton = panel.getByRole('button', { name: '拒絕加點' });
  await declinedButton.click();
  const reason = panel.getByLabel('拒絕原因', { exact: true });
  assert.ok((await reason.boundingBox()).height >= 48);
  const confirmDecline = panel.getByRole('button', { name: '確認拒絕' });
  assert.equal(await confirmDecline.isDisabled(), true);
  await reason.selectOption('PICKUP_TOO_SOON');
  assert.equal(await confirmDecline.isEnabled(), true);
  await declinedButton.click();
  assert.equal(await reason.count(), 0);
  const panelBox = await panel.boundingBox();
  assert.ok(panelBox.x >= 0 && panelBox.x + panelBox.width <= 361);
  await page.setViewportSize({ width: 990, height: 820 });
  if (process.env.TAKEAWAY_UI_ARTIFACTS) {
    await page.locator('.order-detail-main-col').screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, 'takeaway-pos.png') });
  }
  await page.evaluate(async () => {
    updateFixtureOrderStatus();
    await fetchOrders();
    await window.TakeawayPOS.refresh();
  });
  await page.locator('.takeaway-lifecycle-hint').getByText('確認或拒絕加點後，即可標記餐點已備妥。', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => updateStatus('order-1', 'DONE')), false);
  assert.equal(await page.evaluate(() => window.posRequests.some(call => call.pathname === '/api/update')), false);
  await accept.click();
  await page.waitForFunction(() => window.posRequests.some(call => call.body?.action === 'sent'));
  await page.locator('#review-content').getByText('加點奶茶', { exact: true }).waitFor();
  assert.equal(await page.locator('#review-total').textContent(), '$130');
  const evidence = await page.evaluate(() => ({ tickets: window.kitchenTickets, requests: window.posRequests, fragment: location.hash }));
  assert.equal(evidence.fragment, '');
  assert.equal(evidence.tickets.length, 1);
  assert.equal(evidence.tickets[0].takeawayAddOnRound, 2);
  assert.deepEqual(evidence.tickets[0].detailSnapshot.rounds.flatMap(round => round.items.map(item => item.name)), ['加點奶茶']);
  const decision = evidence.requests.find(call => call.pathname === '/api/pos/orders/uuid-1/add-ons/addon-1');
  assert.equal(evidence.requests.some(call => call.pathname === '/api/pos/takeaway-pair'), false);
  assert.equal(decision.credential, undefined);
  assert.deepEqual(decision.body, { expectedRevision: 1, state: 'ACCEPTED' });
  assert.deepEqual(errors, []);
});

test('unpaired POS hides pairing prompts, allows status updates, and uses dialog confirmation for reprint', async t => {
  const dist = getPosDistDir();
  const browser = await browsers[process.env.TAKEAWAY_POS_BROWSER || 'chromium'].launch();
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
    window.nativePromptUsed = false;
    window.nativeConfirmUsed = false;
    window.prompt = () => { window.nativePromptUsed = true; return null; };
    window.confirm = () => { window.nativeConfirmUsed = true; return false; };
    window.kitchenTickets = [];
    window.updateCalls = [];
    const round = { roundNumber: 2, groups: [], note: '', total: 45, items: [{ lineId: 'add', itemId: 'tea',
      name: '加點烏龍', quantity: 1, unitPrice: 45, subtotal: 45, note: '', portions: [{ groups: [] }] }] };
    const order = { key: 'order-2', orderId: 'uuid-2', displayKey: 'K1206-T124', status: 'ACCEPTED', diningOption: 'takeaway',
      time: '2026-12-06 13:00', createdAt: Date.now(), total: 145, content: '原訂餐點', revision: 2, detailRevision: 2, roundCount: 2,
      takeawayAddOnManaged: true, detailSnapshot: { schemaVersion: 1, total: 145, rounds: [{ roundNumber: 1, groups: [], note: '', total: 100, items: [] }, round] } };
    const addOn = { id: 'addon-2', orderKey: 'order-2', orderId: 'uuid-2', displayKey: 'K1206-T124',
      pickupTime: '2026-12-06 13:00', state: 'ACCEPTED', printState: 'UNKNOWN', roundNumber: 2, roundTotal: 45, round, orderStatus: 'ACCEPTED', revision: 2 };
    window.fetch = async (url, options = {}) => {
      const pathname = new URL(url).pathname;
      const body = options.body ? JSON.parse(options.body) : null;
      const res = data => new Response(JSON.stringify(data));
      if (pathname === '/api/tenant/bootstrap' || pathname === '/api/config') return res({ tenant: { features: ['takeaway_add_ons'] }, features: ['takeaway_add_ons'] });
      if (pathname === '/api/orders') return res([order]);
      if (pathname === '/api/pos/takeaway-add-ons') return res({ requests: addOn.printState === 'SENT' ? [] : [addOn] });
      if (pathname === '/api/pos/takeaway-add-ons/addon-2/print') {
        addOn.printState = body.action === 'reprint' ? 'CLAIMED' : 'SENT';
        return res(body.action === 'reprint' ? { claim: 'reprint-lease' } : { success: true });
      }
      if (pathname === '/api/update') {
        window.updateCalls.push({ body, credential: options.headers?.['X-Takeaway-Device'] });
        order.status = body.status;
        order.revision++;
        return res({ success: true });
      }
      return res({});
    };
  });
  await page.goto('http://pos.test/orders.html?tenant_id=fixture');
  await page.waitForFunction(() => Boolean(window.PosOrderDetail && window.PrinterService));
  await page.evaluate(async () => {
    window.PrinterService.getSettings = () => ({ kitchen: {}, autoPrintNewOrders: false });
    window.PrinterService.isStationConfigured = station => station === 'kitchen';
    window.PrinterService.printKitchenTicket = async order => {
      window.kitchenTickets.push(order);
      return { success: true };
    };
    await fetchOrders();
    await window.TakeawayPOS.refresh();
  });
  assert.equal(await page.locator('#takeaway-pos-toolbar .takeaway-toolbar-btn--pair').count(), 0);
  await page.locator('.tile[data-order-key="order-2"]').click();
  assert.equal(await page.locator('.takeaway-pos-pair-notice').count(), 0);

  const printCard = page.locator('.takeaway-pos-print');
  await printCard.getByRole('heading', { name: '加點 · 第 2 輪' }).waitFor();
  await printCard.getByText('加點烏龍', { exact: true }).waitFor();
  assert.equal(await page.locator('#reviewModal').getByText('加點烏龍', { exact: true }).count(), 1);
  await printCard.getByText('請確認加點列印結果', { exact: true }).waitFor();
  await printCard.locator('.round-card-total').getByText('$45', { exact: true }).waitFor();
  assert.equal(await page.locator('#review-takeaway-add-ons').count(), 0);
  if (process.env.TAKEAWAY_UI_ARTIFACTS) {
    await page.locator('.order-detail-main-col').screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, 'takeaway-pos-print-deduped.png') });
  }
  await printCard.getByRole('button', { name: '重印加點' }).click();
  const confirmDialog = page.locator('#takeaway-confirm-dialog');
  await confirmDialog.waitFor({ state: 'visible' });
  await confirmDialog.getByRole('button', { name: '取消' }).click();
  await confirmDialog.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.kitchenTickets.length), 0);

  await printCard.getByRole('button', { name: '重印加點' }).click();
  await confirmDialog.getByRole('button', { name: '重印加點' }).click();
  await page.waitForFunction(() => window.kitchenTickets.length === 1);
  assert.equal(await page.evaluate(() => updateStatus('order-2', 'DONE')), true);
  assert.equal(await page.locator('#takeaway-pair-dialog').isVisible(), false);
  const updates = await page.evaluate(() => window.updateCalls);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].credential, undefined);
  assert.deepEqual(updates[0].body, { key: 'order-2', status: 'DONE', expectedRevision: 2 });
  assert.equal(await page.evaluate(() => window.nativePromptUsed || window.nativeConfirmUsed), false);
  assert.deepEqual(errors, []);
});

test('pending takeaway add-ons hide the top banner, show tile badges, and ring via the order alert count', async t => {
  const dist = getPosDistDir();
  const browser = await browsers[process.env.TAKEAWAY_POS_BROWSER || 'chromium'].launch();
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
    window.alarmStarts = 0;
    window.alarmStops = 0;
    const round1 = { roundNumber: 1, groups: [], note: '', total: 100, items: [{ lineId: 'old', itemId: 'meal',
      name: '原訂餐點', quantity: 1, unitPrice: 100, subtotal: 100, note: '', portions: [{ groups: [] }] }] };
    const round2 = { roundNumber: 2, groups: [], note: '', total: 35, items: [{ lineId: 'add', itemId: 'tea',
      name: '加點紅茶', quantity: 1, unitPrice: 35, subtotal: 35, note: '', portions: [{ groups: [] }] }] };
    const orders = [
      { key: 'order-3', orderId: 'uuid-3', displayKey: 'A1206-T125', status: 'ACCEPTED', diningOption: 'takeaway',
        time: '2026-12-06 14:00', createdAt: Date.now(), total: 100, content: '原訂餐點', revision: 1, detailRevision: 1, roundCount: 1,
        takeawayAddOnManaged: true, detailSnapshot: { schemaVersion: 1, total: 100, rounds: [round1] } },
      { key: 'order-4', orderId: 'uuid-4', displayKey: 'A1206-T126', status: 'ACCEPTED', diningOption: 'takeaway',
        time: '2026-12-06 14:10', createdAt: Date.now(), total: 100, content: '原訂餐點', revision: 1, detailRevision: 1, roundCount: 1,
        takeawayAddOnManaged: true, detailSnapshot: { schemaVersion: 1, total: 100, rounds: [round1] } },
    ];
    window.fixtureRequests = [
      { id: 'addon-3', orderKey: 'order-3', orderId: 'uuid-3', displayKey: 'A1206-T125',
        pickupTime: '2026-12-06 14:00', state: 'PENDING', roundNumber: null, roundTotal: 35, round: round2, orderStatus: 'ACCEPTED', revision: 1 },
    ];
    window.addSecondFixtureRequest = () => {
      window.fixtureRequests.push({
        id: 'addon-4', orderKey: 'order-4', orderId: 'uuid-4', displayKey: 'A1206-T126',
        pickupTime: '2026-12-06 14:10', state: 'PENDING', roundNumber: null, roundTotal: 35, round: round2, orderStatus: 'ACCEPTED', revision: 1,
      });
    };
    window.fetch = async url => {
      const pathname = new URL(url).pathname;
      const res = data => new Response(JSON.stringify(data));
      if (pathname === '/api/tenant/bootstrap' || pathname === '/api/config') return res({ tenant: { features: ['takeaway_add_ons'] }, features: ['takeaway_add_ons'] });
      if (pathname === '/api/orders') return res(orders);
      if (pathname === '/api/pos/takeaway-add-ons') return res({ requests: window.fixtureRequests });
      if (pathname === '/api/pos/orders/uuid-3/add-ons/addon-3') {
        window.fixtureRequests = window.fixtureRequests.filter(row => row.id !== 'addon-3');
        return res({ request: { id: 'addon-3', state: 'ACCEPTED' }, revision: 2 });
      }
      return res({});
    };
  });
  await page.goto('http://pos.test/orders.html?tenant_id=fixture');
  await page.waitForFunction(() => Boolean(window.PosOrderDetail && window.PosOrderAlert && window.updateNewAlert));
  await page.evaluate(async () => {
    const shift = document.getElementById('startShiftModal');
    if (shift) shift.style.display = 'none';
    const origStart = window.startContinuousAlarm;
    const origStop = window.stopContinuousAlarm;
    window.startContinuousAlarm = () => { window.alarmStarts++; origStart?.(); };
    window.stopContinuousAlarm = () => { window.alarmStops++; origStop?.(); };
    await fetchOrders();
    await window.TakeawayPOS.refresh();
  });

  const toolbar = page.locator('#takeaway-pos-toolbar');
  assert.equal(await toolbar.isHidden(), true);
  assert.equal(await toolbar.locator('.takeaway-toolbar-btn--pending').count(), 0);
  await page.locator('.tile[data-order-key="order-3"] .badge-append').getByText('加點待確認', { exact: true }).waitFor();

  const alertBox = page.locator('#new-alert');
  await alertBox.waitFor({ state: 'visible' });
  await page.locator('#new-alert-title').getByText('1 單 加點申請', { exact: true }).waitFor();
  await page.locator('#new-alert-sub').getByText('1206-T125', { exact: false }).waitFor();
  assert.ok(await page.evaluate(() => window.alarmStarts >= 1));

  await page.evaluate(() => { setLanguage('vi'); updateNewAlert(); });
  await page.locator('.tile[data-order-key="order-3"] .badge-append').getByText('Món thêm chờ duyệt', { exact: true }).waitFor();
  await page.locator('#new-alert-title').getByText('1 Đơn gọi thêm món', { exact: true }).waitFor();
  await page.locator('#new-alert-sub').getByText('Đơn 1206-T125', { exact: false }).waitFor();

  await page.locator('#btn-alert-dismiss').click();
  await alertBox.waitFor({ state: 'hidden' });
  const stopsAfterDismiss = await page.evaluate(() => window.alarmStops);
  assert.ok(stopsAfterDismiss >= 1);

  await page.evaluate(async () => {
    window.addSecondFixtureRequest();
    await window.TakeawayPOS.refresh();
  });
  await alertBox.waitFor({ state: 'visible' });
  await page.locator('#new-alert-title').getByText('2 Đơn gọi thêm món', { exact: true }).waitFor();

  await page.locator('#btn-alert-review').click();
  await alertBox.waitFor({ state: 'hidden' });
  await page.locator('#review-takeaway-add-ons').getByText('加點紅茶', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});
