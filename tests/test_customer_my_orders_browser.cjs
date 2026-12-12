const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const playwright = require('playwright');

const engine = process.env.MY_ORDERS_BROWSER || 'webkit';
const root = path.resolve(__dirname, '..');
const origin = 'https://dev.benmi-order.pages.dev';
const menu = {
  menuComplete: true, unifiedMenu: true, orderDetailVersion: 1, menuCatalogRevision: 4,
  tenant: { id: 'fixture', brandName: '測試餐廳', storeStatus: 'open', allowScheduledPickup: false, features: [] },
  catalog: [{ slug: 'food', name: '餐點', items: [{ id: 'meal', name: '餐點 A', price: 135 }] }],
  customizations: [],
};
const order = {
  id: 'owned-order', displayKey: 'A028', status: 'ACCEPTED', total: 100, diningOption: 'takeaway',
  pickupTime: '2026-11-29 18:40', createdAt: '2026-11-29 10:00:00', names: ['餐點 A'], count: 1,
};
const historicalLine = {
  lineId: 'stored', itemId: 'meal', name: '餐點 A', quantity: 1, unitPrice: 100, subtotal: 100, note: '',
  portions: [{ portionIndex: 0, note: '不加蔥', groups: [] }],
};
const snapshot = { schemaVersion: 1, total: 100, rounds: [{ roundNumber: 1, items: [historicalLine], groups: [], note: '', total: 100 }] };

test('customer storefront tracks status and reorders at the confirmed current price', async () => {
  const browser = await playwright[engine].launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  let currentReads = 0;
  let quotePrice = 135;
  let addOnContext;
  let addOnPrice = 135;
  let addOnLimitReached = false;
  const addOnSubmissions = [];
  let submitted;
  let status = 'ACCEPTED';
  let currentSnapshot = snapshot;
  const currentOrder = () => {
    const req = addOnContext?.request;
    const addOnSummary = req && ['PENDING', 'DECLINED'].includes(req.state)
      ? { state: req.state, roundTotal: req.roundTotal } : undefined;
    return { ...order, status, total: currentSnapshot.total, revision: addOnContext?.revision, ...(addOnSummary ? { addOnSummary } : {}) };
  };
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const external = new URLSearchParams(location.search).has('external');
    window.__signedIn = !external || new URLSearchParams(location.search).has('signed_in');
    window.liff = {
      init: async () => {}, isLoggedIn: () => window.__signedIn, isInClient: () => !external,
      getAccessToken: () => 'synthetic-token',
      getProfile: async () => ({ userId: 'U' + 'a'.repeat(32), displayName: 'Fixture Customer' }),
      login: () => { window.__loginStarted = true; },
    };
    const setIntervalOriginal = window.setInterval;
    window.__ordersRefresh = [];
    window.setInterval = (callback, time, ...args) => {
      if (time === 30000) window.__ordersRefresh.push(callback);
      return setIntervalOriginal(callback, time, ...args);
    };
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (pathname.startsWith('/api/')) {
      let value = {};
      switch (pathname) {
      case '/api/config':
        value = { tenantId: 'fixture', liffId: '12345678-test', customerOrderDomain: 'legacy',
          liffEndpointUrl: origin + '/?tenant_id=fixture' };
        break;
      case '/api/tenant/bootstrap': value = menu; break;
      case '/api/create':
        submitted = route.request().postDataJSON();
        status = 'NEW';
        value = { success: true, orderId: order.id, key: 'internal-order-key', displayKey: order.displayKey };
        break;
      case '/api/customer/orders':
        assert.equal(route.request().headers().authorization, 'Bearer synthetic-token');
        currentReads++;
        value = { orders: (url.searchParams.get('tab') === 'history') === (status === 'PICKED_UP') ? [currentOrder()] : [],
          activeCount: status === 'PICKED_UP' ? 0 : 1, nextCursor: null };
        break;
      case '/api/customer/orders/detail':
        value = { order: currentOrder(), snapshot: currentSnapshot, ...(addOnContext ? { addOn: addOnContext } : {}) };
        break;
      case '/api/customer/orders/owned-order/add-ons': {
        assert.equal(route.request().headers().authorization, 'Bearer synthetic-token');
        const submission = route.request().postDataJSON();
        if (addOnLimitReached) {
          addOnContext = { ...addOnContext, canAppend: false };
          return route.fulfill({ status: 409, json: { code: 'ADD_ON_LIMIT_REACHED', maxPendingRounds: 5 }, headers });
        }
        addOnSubmissions.push(submission);
        if (submission.total !== addOnPrice) {
          return route.fulfill({ status: 409, json: { code: 'ORDER_PRICE_CHANGED', total: addOnPrice }, headers });
        }
        const mergedIntoOrder = status === 'NEW';
        const round = { items: [{ ...historicalLine, lineId: 'added', name: '加點餐點 B', subtotal: addOnPrice }],
          groups: [], note: '分開包裝', total: addOnPrice, roundNumber: mergedIntoOrder ? 2 : 0 };
        const revision = addOnContext.revision + 1;
        const submittedAt = Date.parse(mergedIntoOrder ? '2026-11-30T00:03:00+08:00' : '2026-11-29T18:13:00+08:00');
        const submittedRequest = { id: 'request-' + revision, state: mergedIntoOrder ? 'ACCEPTED' : 'PENDING',
          mergedIntoOrder, roundNumber: mergedIntoOrder ? 2 : null, submittedAt, roundTotal: addOnPrice, round };
        const requests = [...(addOnContext.requests || []), mergedIntoOrder ? { ...submittedRequest, round: undefined } : submittedRequest];
        const pendingRounds = requests.filter(r => r.state === 'PENDING');
        const pendingCount = pendingRounds.length;
        const pendingTotal = pendingRounds.reduce((sum, r) => sum + (Number(r.roundTotal) || 0), 0);
        addOnContext = {
          canAppend: pendingCount < 5,
          pendingCount,
          pendingTotal,
          maxPendingRounds: 5,
          revision,
          request: submittedRequest,
          requests,
        };
        if (mergedIntoOrder) currentSnapshot = { ...snapshot, rounds: [...snapshot.rounds, round], total: snapshot.total + round.total };
        value = { request: addOnContext.request, revision };
        break;
      }
      case '/api/customer/orders/reorder':
        value = { items: [{ ...historicalLine, unitPrice: quotePrice, subtotal: quotePrice }],
          existingLines: 0, total: quotePrice, previousSubtotals: [100], catalogRevision: 4 };
        break;
      }
      return route.fulfill({ json: value, headers });
    }
    if (pathname === '/frontend/apps/staff-order/entry.ts' || pathname === '/frontend/apps/client-order/entry.ts') {
      return route.fulfill({ contentType: 'application/javascript', body: '' });
    }
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    const resource = path.join(root, name);
    if (url.origin === origin && fs.existsSync(resource) && fs.statSync(resource).isFile() && /\.(html|css|m?js)$/.test(name)) {
      return route.fulfill({ path: resource });
    }
    return route.fulfill({ status: 200, body: '' });
  });

  try {
    await page.goto(origin + '/?tenant_id=fixture');
    const dialog = page.locator('#my-orders');
    const header = page.locator('#desktop-auth-bar');
    const headerButton = header.getByRole('button', { name: '我的訂單' });
    await header.locator('#desktop-auth-logged-in').getByText('Fixture Customer').waitFor();
    await headerButton.waitFor();
    assert.equal(await page.locator('#my-orders-launcher').count(), 0);
    assert.equal(await page.locator('#my-orders-shortcuts').count(), 0);
    assert.equal(await headerButton.locator('.my-orders-count').textContent(), ' 1');
    const [profileInLine, ordersInLine] = await Promise.all([
      header.locator('#desktop-auth-logged-in').boundingBox(), headerButton.boundingBox(),
    ]);
    assert.ok(profileInLine.x + profileInLine.width < ordersInLine.x);
    assert.ok(ordersInLine.x + ordersInLine.width < 390);

    await headerButton.click();
    await dialog.getByRole('heading', { name: '餐點製作中' }).waitFor();
    assert.equal(await dialog.locator('.my-orders-code').textContent(), 'A028');
    await dialog.getByText('不加蔥', { exact: true }).waitFor();
    await dialog.locator('#my-orders-footer .my-orders-total').getByText('NT$100', { exact: true }).waitFor();

    status = 'DONE';
    await page.evaluate(() => window.__ordersRefresh.forEach(refresh => refresh()));
    await dialog.getByRole('heading', { name: '餐點已備妥' }).waitFor();
    await dialog.getByText('不加蔥', { exact: true }).waitFor();
    assert.equal(await headerButton.getAttribute('data-tone'), 'ready');

    status = 'PICKED_UP';
    await page.evaluate(() => window.__ordersRefresh.forEach(refresh => refresh()));
    await dialog.locator('.my-orders-state-badge[data-tone=done]').getByText('已完成', { exact: true }).waitFor();
    assert.equal(await headerButton.locator('.my-orders-count').isHidden(), true);
    await dialog.getByRole('button', { name: '進行中' }).click();
    await dialog.getByText('目前沒有進行中的訂單。').waitFor();
    await dialog.getByRole('button', { name: '歷史訂單' }).click();
    await dialog.getByRole('button', { name: '查看訂單明細' }).click();
    await dialog.locator('.my-orders-state-badge[data-tone=done]').getByText('已完成', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: '歷史訂單' }).click();
    await dialog.getByRole('button', { name: '再次訂購' }).click();
    await dialog.getByText('原價 NT$100，目前 NT$135', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.cart), {});

    quotePrice = 140;
    await dialog.getByRole('button', { name: '加入購物車' }).click();
    await dialog.getByText('原價 NT$100，目前 NT$140', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.cart), {});
    quotePrice = 135;
    await dialog.getByRole('button', { name: '加入購物車' }).click();
    await dialog.getByText('原價 NT$100，目前 NT$135', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: '加入購物車' }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.cart), { 'food_餐點 A': 1 });
    assert.equal(await page.evaluate(() => window.customizeData['food_餐點 A'][0].note), '不加蔥');
    await page.evaluate(() => doSubmitOrderExecution('2026-11-29', '18:40'));
    await dialog.getByRole('heading', { name: '訂單已送出成功！' }).waitFor();
    assert.equal(await dialog.getByRole('heading', { name: '等待店家確認' }).count(), 0);
    await dialog.getByText('將於 5 秒後自動顯示訂單內容…', { exact: true }).waitFor();
    assert.equal(submitted.total, 135);
    assert.equal(submitted.items[0].itemId, 'meal');
    assert.deepEqual(await page.evaluate(() => ({ cart: window.cart, submitting: window.isSubmitting,
      pending: sessionStorage.getItem('order_detail_pending:fixture') })), { cart: {}, submitting: false, pending: null });
    // Verify the 5s confirmation automatically transitions to order details
    await dialog.getByRole('heading', { name: '等待店家確認' }).waitFor({ timeout: 7000 });
    await dialog.locator('#my-orders-footer').getByRole('button', { name: '返回菜單' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.scrollY === 0);
    // Verify "View Order Details" button skips the remaining countdown immediately
    await page.evaluate(() => {
      window.cart = { 'food_餐點 A': 1 };
      window.updateTotal?.();
      return doSubmitOrderExecution('2026-11-29', '18:45');
    });
    await dialog.getByRole('heading', { name: '訂單已送出成功！' }).waitFor();
    await dialog.getByRole('button', { name: '立即查看訂單內容' }).click();
    await dialog.getByRole('heading', { name: '等待店家確認' }).waitFor();
    await dialog.locator('#my-orders-footer').getByRole('button', { name: '返回菜單' }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(currentReads >= 4);

    // Use the active-order detail, an isolated add-on cart, and a changed server quote.
    status = 'ACCEPTED';
    addOnContext = { canAppend: true, request: null, revision: 2 };
    addOnPrice = 150;
    await page.evaluate(() => {
      window.cart = { 'food_餐點 A': 2 };
      window.customizeData = {};
      window.updateTotal();
    });
    await headerButton.click();
    await dialog.getByRole('heading', { name: '餐點製作中' }).waitFor();
    await dialog.locator('#my-orders-footer').getByRole('button', { name: '加點', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.cart), {});
    const addOnBanner = page.locator('#takeaway-addon-banner');
    await addOnBanner.getByText('A028', { exact: true }).waitFor();
    await addOnBanner.getByRole('heading', { name: '加點' }).waitFor();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const bannerCard = await addOnBanner.locator('section').boundingBox();
      const menu = await page.locator('.main-order-layout').boundingBox();
      const cancel = await addOnBanner.getByRole('button', { name: '取消加點' }).boundingBox();
      assert.ok(bannerCard.x > menu.x && bannerCard.x + bannerCard.width < width);
      assert.ok(cancel.height >= 44 && cancel.x + cancel.width <= bannerCard.x + bannerCard.width);
      await page.evaluate(() => {
        window.cart = { 'food_餐點 A': 1 };
        window.updateTotal();
        window.updateFooterButtonState();
      });
      assert.equal(await page.locator('.cart-summary-total').isHidden(), true);
      const subtotal = page.locator(width === 320 ? '.checkout-footer-amount' : '.desktop-sidebar-total-row');
      await subtotal.getByText('加點小計', { exact: true }).waitFor();
      assert.match(await subtotal.textContent(), /135/);
      if (width === 320) {
        assert.equal(await page.locator('#takeaway-addon-footer-code').textContent(), ' · A028');
        await page.setViewportSize({ width: 320, height: 320 });
        await page.evaluate(() => { window.scrollTo(0, 0); window.updateFooterButtonState(); });
        assert.equal(await page.locator('#btn-submit').textContent(), '查看加點明細');
        await page.setViewportSize({ width: 320, height: 800 });
        await page.evaluate(() => window.updateFooterButtonState());
        assert.equal(await page.locator('#btn-submit').textContent(), '送出加點申請');
      }
      if (process.env.TAKEAWAY_UI_ARTIFACTS) {
        await page.screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, `takeaway-liff-${width}.png`) });
      }
    }
    // Verify cancel guard dialog when add-on cart is non-empty
    await addOnBanner.getByRole('button', { name: '取消加點' }).click();
    const cancelDialog = page.locator('#takeaway-cancel-dialog');
    await cancelDialog.getByText('確定要取消這次加點並清除已選餐點嗎？', { exact: true }).waitFor();
    await cancelDialog.getByRole('button', { name: '繼續加點' }).click();
    await cancelDialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.cart), { 'food_餐點 A': 1 });
    assert.equal(await page.locator('#pickup-time-section').isHidden(), true);
    await page.evaluate(() => {
      window.cart = { 'food_餐點 A': 1 };
      window.updateTotal();
      window.customAlert = text => { window.__lastNotice = text; };
      return submitOrder();
    });
    assert.match(await page.evaluate(() => window.__lastNotice), /NT\$150/);
    assert.deepEqual(await page.evaluate(() => window.cart), { 'food_餐點 A': 1 });
    await page.evaluate(() => submitOrder());
    const sections = dialog.locator('.my-orders-order-section');
    const addOnStatus = sections.filter({ hasText: '第 1 次加點' });
    await dialog.getByRole('heading', { name: '原訂單', exact: true }).waitFor();
    assert.deepEqual(await sections.locator('time').evaluateAll(times => times.map(time => time.dateTime)),
      ['2026-11-29T10:00:00.000Z', '2026-11-29T10:13:00.000Z']);
    const sectionStyles = await sections.evaluateAll(elements => elements.map(element => {
      const css = getComputedStyle(element);
      return { background: css.backgroundColor, borderWidth: css.borderTopWidth, radius: css.borderTopLeftRadius };
    }));
    assert.deepEqual(sectionStyles, [
      { background: 'rgb(255, 255, 255)', borderWidth: '1px', radius: '14px' },
      { background: 'rgb(255, 255, 255)', borderWidth: '1px', radius: '14px' }
    ]);
    await addOnStatus.getByText('加點待店家確認', { exact: true }).waitFor();
    assert.equal(await addOnStatus.locator('header .my-orders-row strong').textContent(), 'NT$150');
    await addOnStatus.getByText('1 × 加點餐點 B', { exact: true }).waitFor();
    await addOnStatus.getByText('分開包裝', { exact: true }).waitFor();
    await addOnStatus.getByText('不加蔥', { exact: true }).waitFor();
    const myOrdersFooter = dialog.locator('#my-orders-footer');
    await myOrdersFooter.getByText('原訂單金額', { exact: true }).waitFor();
    await myOrdersFooter.getByText('待確認加點', { exact: true }).waitFor();
    await myOrdersFooter.getByText('+NT$150', { exact: true }).waitFor();
    await myOrdersFooter.getByText('預計總金額（尚未確認）', { exact: true }).waitFor();
    await myOrdersFooter.getByText('NT$250', { exact: true }).waitFor();
    const estimateBg = await myOrdersFooter.locator('.my-orders-footer-estimate').evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(estimateBg, 'rgb(255, 251, 235)');
    assert.equal(await dialog.locator('.my-orders-addon-status-row').count(), 0);
    assert.equal(await myOrdersFooter.locator('.my-orders-total').textContent(), 'NT$100');
    await myOrdersFooter.getByRole('button', { name: '加點', exact: true }).waitFor();
    assert.equal(await myOrdersFooter.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    if (process.env.TAKEAWAY_UI_ARTIFACTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await dialog.screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, 'takeaway-liff-pending-390.png') });
      await page.setViewportSize({ width: 760, height: 860 });
      await dialog.screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, 'takeaway-liff-pending-760.png') });
      await page.setViewportSize({ width: 320, height: 800 });
    }
    assert.deepEqual(await page.evaluate(() => window.cart), { 'food_餐點 A': 2 });
    assert.equal(addOnSubmissions.length, 2);
    assert.equal(addOnSubmissions[1].items[0].quantity, 1);
    assert.equal(addOnSubmissions[1].expectedRevision, 2);
    assert.notEqual(addOnSubmissions[0].operationId, addOnSubmissions[1].operationId);

    // Verify ADD_ON_LIMIT_REACHED refreshes detail and displays localized limit notice instead of retry
    await myOrdersFooter.getByRole('button', { name: '加點', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    addOnLimitReached = true;
    await page.evaluate(() => {
      window.cart = { 'food_餐點 A': 1 };
      window.updateTotal();
      window.__lastNotice = '';
      window.customAlert = text => { window.__lastNotice = text; };
      return submitOrder();
    });
    assert.equal(await page.evaluate(() => window.__lastNotice), '待確認加點已達上限，請等候店家確認後再試。');
    addOnLimitReached = false;
    await addOnBanner.getByRole('button', { name: '取消加點' }).click();
    await cancelDialog.getByRole('button', { name: '取消加點' }).click();
    await dialog.waitFor({ state: 'visible' });

    // A decline can change only the revision. The open detail must still refresh.
    const declinedRequest = { ...addOnContext.request, state: 'DECLINED', reason: 'UNAVAILABLE' };
    addOnContext = { ...addOnContext, canAppend: true, pendingCount: 0, pendingTotal: 0, revision: 4, request: declinedRequest, requests: [declinedRequest] };
    await page.evaluate(() => window.__ordersRefresh.forEach(callback => callback()));
    await addOnStatus.getByText('店家未接受加點', { exact: true }).waitFor();
    await addOnStatus.locator('.my-orders-addon-reason').getByText('加點品項目前無法供應', { exact: true }).waitFor();
    await dialog.locator('.my-orders-addon-status-row').getByText('上次加點未接受', { exact: true }).waitFor();
    assert.equal(await dialog.locator('.my-orders-total').textContent(), 'NT$100');
    await page.keyboard.press('Escape');

    status = 'NEW';
    addOnContext = { canAppend: true, request: declinedRequest, requests: [declinedRequest], revision: 5 };
    addOnPrice = 135;
    await headerButton.click();
    await dialog.getByRole('heading', { name: '等待店家確認' }).waitFor();
    await dialog.locator('#my-orders-footer').getByRole('button', { name: '加點', exact: true }).click();
    await page.evaluate(() => {
      window.cart = { 'food_餐點 A': 1 };
      window.updateTotal();
      window.updateFooterButtonState();
    });
    await page.getByRole('button', { name: '加入訂單', exact: true }).click();
    const addedSection = sections.filter({ hasText: '第 2 次加點' });
    await addedSection.getByText('已加入原訂單', { exact: true }).waitFor();
    await addedSection.getByText('1 × 加點餐點 B', { exact: true }).waitFor();
    assert.equal(await addedSection.getByText('1 × 加點餐點 B', { exact: true }).count(), 1);
    assert.deepEqual(await sections.locator('h3').allTextContents(), ['原訂單', '第 1 次加點', '第 2 次加點']);
    assert.equal(await addedSection.locator('time').getAttribute('datetime'), '2026-11-29T16:03:00.000Z');
    assert.match(await addedSection.locator('time').textContent(), /11\/30.*00:03/);
    await page.setViewportSize({ width: 320, height: 740 });
    const fits = await sections.evaluateAll(elements => elements.every(element => element.scrollWidth <= element.clientWidth));
    assert.equal(fits, true);
    if (process.env.TAKEAWAY_UI_ARTIFACTS) {
      await dialog.screenshot({ path: path.join(process.env.TAKEAWAY_UI_ARTIFACTS, 'takeaway-liff-timeline-320.png') });
    }
    assert.equal(await dialog.locator('.my-orders-total').textContent(), 'NT$235');
    assert.equal(addOnSubmissions[2].expectedRevision, 5);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(origin + '/?tenant_id=fixture&external=1');
    await page.locator('#desktop-center-auth-overlay').waitFor();
    await headerButton.waitFor();
    const narrowHeader = await headerButton.boundingBox();
    assert.ok(narrowHeader.x + narrowHeader.width < 320);
    await page.evaluate(() => setClientLocale('vi'));
    const translatedHeader = header.getByRole('button', { name: 'Đơn hàng của tôi' });
    const translatedBox = await translatedHeader.boundingBox();
    assert.ok(translatedBox.x + translatedBox.width < 320);
    await page.evaluate(() => setClientLocale('zh-TW'));
    const signedOutReads = currentReads;
    await headerButton.click();
    await dialog.getByRole('button', { name: '歷史訂單' }).click();
    const login = dialog.getByRole('button', { name: '登入 LINE' });
    await login.waitFor();
    assert.equal(await dialog.getByRole('button', { name: '歷史訂單' }).getAttribute('aria-pressed'), 'true');
    assert.equal(currentReads, signedOutReads);
    await login.click();
    await page.waitForFunction(() => window.__loginStarted);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('my_orders_tab:fixture')), 'history');
    status = 'PICKED_UP';
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(origin + '/?tenant_id=fixture&external=1&signed_in=1');
    await dialog.getByRole('button', { name: '再次訂購' }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: '歷史訂單' }).getAttribute('aria-pressed'), 'true');
    await dialog.getByRole('button', { name: '關閉我的訂單' }).click();
    await headerButton.waitFor();
    const [profileBox, ordersBox] = await Promise.all([
      header.locator('#desktop-auth-logged-in').boundingBox(), headerButton.boundingBox(),
    ]);
    assert.ok(profileBox.x + profileBox.width < ordersBox.x);
    status = 'DONE';
    await headerButton.click();
    await dialog.getByRole('heading', { name: '餐點已備妥' }).waitFor();
    assert.equal(await headerButton.getAttribute('data-tone'), 'ready');
    assert.equal(await headerButton.locator('.my-orders-count').textContent(), ' 1');

    // Verify Flex CTA deep link (?mode=add_on&order_id=...) opens Add-On Mode directly when eligible, or opens detail when locked
    status = 'ACCEPTED';
    addOnContext = { canAppend: true, request: null, requests: [], revision: 6 };
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + '/?tenant_id=fixture&order_id=owned-order&mode=add_on');
    await addOnBanner.getByText('A028', { exact: true }).waitFor();
    await addOnBanner.getByRole('heading', { name: '加點' }).waitFor();
    assert.equal(await dialog.isVisible(), false);

    status = 'DONE';
    addOnContext = { canAppend: false, reason: 'ORDER_LOCKED', request: null, requests: [], revision: 7 };
    await page.goto(origin + '/?tenant_id=fixture&order_id=owned-order&mode=add_on');
    await dialog.getByRole('heading', { name: '餐點已備妥' }).waitFor();
    assert.equal(await addOnBanner.isHidden(), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
