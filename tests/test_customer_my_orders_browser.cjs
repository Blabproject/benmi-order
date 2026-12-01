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
const snapshot = { schemaVersion: 1, total: 100, rounds: [{ items: [historicalLine], groups: [], note: '' }] };

test('customer storefront tracks status and reorders at the confirmed current price', async () => {
  const browser = await playwright[engine].launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  let currentReads = 0;
  let quotePrice = 135;
  let submitted;
  let status = 'ACCEPTED';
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
        value = { orders: (url.searchParams.get('tab') === 'history') === (status === 'PICKED_UP') ? [{ ...order, status }] : [],
          activeCount: status === 'PICKED_UP' ? 0 : 1, nextCursor: null };
        break;
      case '/api/customer/orders/detail':
        value = { order: { ...order, status }, snapshot };
        break;
      case '/api/customer/orders/reorder':
        value = { items: [{ ...historicalLine, unitPrice: quotePrice, subtotal: quotePrice }],
          existingLines: 0, total: quotePrice, previousSubtotals: [100], catalogRevision: 4 };
        break;
      }
      return route.fulfill({ json: value, headers });
    }
    if (pathname === '/frontend/apps/staff-order/entry.ts') return route.fulfill({ contentType: 'application/javascript', body: '' });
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
    const floating = page.locator('#my-orders-launcher');
    const shortcuts = page.locator('#my-orders-shortcuts');
    const current = shortcuts.getByRole('button', { name: '進行中' });
    const historyShortcut = shortcuts.getByRole('button', { name: '歷史訂單' });
    const header = page.locator('#desktop-auth-bar');
    const headerButton = header.getByRole('button', { name: '我的訂單' });
    const fabState = floating.locator('#my-orders-fab-state');
    await fabState.getByText('餐點製作中').waitFor();
    assert.equal(await fabState.evaluate(label => getComputedStyle(label).color), 'rgb(255, 255, 255)');
    const fabBackground = () => floating.evaluate(button => getComputedStyle(button).backgroundColor);
    assert.equal(await fabBackground(), 'rgb(0, 185, 0)');
    assert.equal(await floating.locator('.my-orders-count').textContent(), ' 1');
    const cart = page.locator('.footer-inner');
    await header.locator('#desktop-auth-logged-in').getByText('Fixture Customer').waitFor();
    assert.equal(await headerButton.isHidden(), true);
    const buttonBox = await floating.boundingBox();
    assert.ok(buttonBox.y + buttonBox.height + 15 <= (await cart.boundingBox()).y);

    await floating.click();
    const [currentBox, historyBox] = await Promise.all([current.boundingBox(), historyShortcut.boundingBox()]);
    assert.ok(currentBox.x > historyBox.x && currentBox.y < historyBox.y);
    await page.keyboard.press('Escape');
    await shortcuts.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !window.history.state?.myOrdersShortcuts);
    await floating.click();
    await page.goBack();
    await shortcuts.waitFor({ state: 'hidden' });
    await floating.click();
    await page.mouse.click(16, 16);
    await shortcuts.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !window.history.state?.myOrdersShortcuts);
    await floating.click();
    await current.click();
    await dialog.getByRole('heading', { name: '餐點製作中' }).waitFor();
    await dialog.getByRole('button', { name: '查看訂單明細' }).click();
    await dialog.getByRole('heading', { name: '餐點製作中' }).waitFor();
    assert.equal(await dialog.locator('.my-orders-code').textContent(), 'A028');
    await dialog.getByText('查看訂單明細', { exact: true }).click();
    await dialog.getByText('不加蔥', { exact: true }).waitFor();

    status = 'DONE';
    await page.evaluate(() => window.__ordersRefresh.forEach(refresh => refresh()));
    await dialog.getByRole('heading', { name: '餐點已備妥' }).waitFor();
    assert.equal(await floating.getAttribute('data-tone'), 'ready');
    assert.equal(await fabBackground(), 'rgb(0, 185, 0)');

    status = 'PICKED_UP';
    await page.evaluate(() => window.__ordersRefresh.forEach(refresh => refresh()));
    await dialog.locator('.my-orders-pill[data-tone=done]').getByText('已完成', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: '歷史訂單' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await floating.locator('.my-orders-count').isHidden(), true);
    assert.equal(await fabBackground(), 'rgb(0, 185, 0)');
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
    await dialog.getByRole('heading', { name: '等待店家確認' }).waitFor();
    assert.equal(submitted.total, 135);
    assert.equal(submitted.items[0].itemId, 'meal');
    assert.deepEqual(await page.evaluate(() => ({ cart: window.cart, submitting: window.isSubmitting,
      pending: sessionStorage.getItem('order_detail_pending:fixture') })), { cart: {}, submitting: false, pending: null });
    await dialog.locator('.my-orders-card').getByRole('button', { name: '返回菜單' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.scrollY === 0);
    assert.ok(currentReads >= 4);

    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(origin + '/?tenant_id=fixture&external=1');
    await page.locator('#desktop-center-auth-overlay').waitFor();
    await headerButton.waitFor();
    assert.equal(await floating.isHidden(), true);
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
    assert.equal(await shortcuts.isHidden(), true);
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
    await dialog.getByRole('button', { name: '返回菜單' }).click();
    await headerButton.waitFor();
    const [profileBox, ordersBox] = await Promise.all([
      header.locator('#desktop-auth-logged-in').boundingBox(), headerButton.boundingBox(),
    ]);
    assert.ok(profileBox.x + profileBox.width < ordersBox.x);
    assert.equal(await floating.isHidden(), true);
    status = 'DONE';
    await headerButton.click();
    await dialog.getByRole('heading', { name: '餐點已備妥' }).waitFor();
    assert.equal(await headerButton.getAttribute('data-tone'), 'ready');
    assert.equal(await headerButton.locator('.my-orders-count').textContent(), ' 1');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
