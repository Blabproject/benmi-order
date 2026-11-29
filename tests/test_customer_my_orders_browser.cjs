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
    window.liff = {
      init: async () => {}, isLoggedIn: () => true, isInClient: () => true, getAccessToken: () => 'synthetic-token',
      getProfile: async () => ({ userId: 'U' + 'a'.repeat(32), displayName: 'Fixture Customer' }),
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
    const floating = page.locator('#my-orders-active');
    await floating.getByText('餐點製作中', { exact: false }).waitFor();
    const cart = page.locator('.footer-inner');
    assert.ok((await floating.boundingBox()).y < (await cart.boundingBox()).y);
    await floating.click();
    await dialog.getByRole('heading', { name: '餐點製作中' }).waitFor();
    assert.equal(await dialog.locator('.my-orders-code').textContent(), 'A028');
    await dialog.getByText('查看訂單明細', { exact: true }).click();
    await dialog.getByText('不加蔥', { exact: true }).waitFor();

    status = 'DONE';
    await page.evaluate(() => window.__ordersRefresh.forEach(refresh => refresh()));
    await dialog.getByRole('heading', { name: '餐點已備妥' }).waitFor();
    assert.equal(await floating.getAttribute('data-tone'), 'ready');

    status = 'PICKED_UP';
    await page.evaluate(() => window.__ordersRefresh.forEach(refresh => refresh()));
    await dialog.locator('.my-orders-pill[data-tone=done]').getByText('已完成', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: '歷史訂單' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await floating.isHidden(), true);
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
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    assert.ok(currentReads >= 4);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
