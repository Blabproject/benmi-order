const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const playwright = require('playwright');
const { getPosDistDir } = require('./helpers/pos-dist.cjs');

const origin = 'https://benmi-order.pages.dev';
const menu = {
  bootstrapVersion: 8,
  menuComplete: true,
  unifiedMenu: true,
  menuCatalogRevision: 4,
  tenant: {
    id: 'fixture', brandName: 'Fixture', storeStatus: 'open', allowScheduledPickup: false,
    features: ['menu_schedule'], paymentMethods: ['cash', 'line_pay'],
    operatingShifts: [{
      id: 'lunch', name: 'Lunch', shiftType: 'operating',
      windows: [{ dayOfWeek: 1, startTime: '11:00', endTime: '13:00' }]
    }]
  },
  catalog: [{
    id: 'food', slug: 'food', name: 'Food',
    items: [
      { id: 'rice', name: 'Rice', price: 135, imageUrl: '/fixture-rice.png', availabilityMode: 'all_shifts' },
      { id: 'soup', name: 'Soup', price: 100, availabilityMode: 'selected_shifts', shiftIds: ['lunch'], hideWhenUnavailable: true }
    ]
  }],
  customizations: []
};

for (const engine of ['chromium', 'webkit']) {
  test(`${engine}: menu polling preserves rendered controls and updates real changes`, async t => {
    const dist = getPosDistDir();
    const browser = await playwright[engine].launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let response = structuredClone(menu);
    let status = 200;
    let paymentStatus = 200;
    let reads = 0;
    let holdMenu;
    await page.addInitScript(() => {
      window.liff = {
        init: async () => {}, isLoggedIn: () => true, isInClient: () => true,
        getAccessToken: () => 'fixture-token',
        getProfile: async () => ({ userId: 'U' + 'a'.repeat(32), displayName: 'Fixture' })
      };
      const nativeInterval = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => {
        if (delay === 10000 && callback.name === 'fetchMenu') {
          window.pollMenu = callback;
          return -1;
        }
        return nativeInterval(callback, delay, ...args);
      };
    });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.pathname === '/api/tenant/bootstrap') {
        reads++;
        if (holdMenu) await holdMenu;
        return route.fulfill({ status, json: response, headers });
      }
      if (url.pathname.startsWith('/api/')) {
        const data = {
          '/api/config': { tenantId: 'fixture', liffId: '12345678-test', customerOrderDomain: 'legacy', liffEndpointUrl: origin + '/?tenant_id=fixture' },
          '/api/customer/orders': { orders: [], activeCount: 0 },
          '/api/payments/config': {
            paymentMethods: response.tenant.paymentMethods,
            linePay: { enabled: response.tenant.paymentMethods.includes('line_pay') }
          },
          '/api/orders/waiting-count': { waitingCount: 0 }
        };
        const status = url.pathname === '/api/payments/config' ? paymentStatus : 200;
        return route.fulfill({ status, json: data[url.pathname] || {}, headers });
      }
      if (url.pathname === '/fixture-rice.png') {
        return route.fulfill({ contentType: 'image/png', body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ioAAAAASUVORK5CYII=', 'base64') });
      }
      const asset = path.join(dist, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
      if (url.origin === origin && fs.existsSync(asset) && fs.statSync(asset).isFile()) {
        return route.fulfill({ path: asset });
      }
      return route.fulfill({ body: '', contentType: 'application/javascript' });
    });

    await page.goto(origin + '/?tenant_id=fixture');
    await page.waitForFunction(() => window.pollMenu && document.getElementById('payment-method'));
    const rice = page.locator('#item-food-Rice');
    const soup = page.locator('#item-food-Soup');
    const payment = page.locator('#payment-method input[value="line_pay"]');
    await page.evaluate(() => {
      window.testMenuTime = '11:30';
      getEffectiveMenuScheduleTime = () => ({ dateStr: '2026-11-30', timeStr: window.testMenuTime, isScheduled: false });
      renderDynamicCatalog();
      updateQty('food', 'Rice', 1);
    });
    assert(await soup.isVisible());
    await payment.check();
    await payment.focus();
    await page.evaluate(() => {
      const snapshot = () => ['#item-food-Rice', '#item-food-Rice img', '#main-nav .nav-btn',
        '#payment-method', '#cart-summary > :first-child'].map(selector => document.querySelector(selector));
      const [card, photo, nav, paymentGroup, summary] = snapshot();
      window.testMenuSnapshot = () => {
        const [nextCard, nextPhoto, nextNav, nextPayment, nextSummary] = snapshot();
        return {
          card: card === nextCard, photo: photo === nextPhoto, nav: nav === nextNav,
          payment: paymentGroup === nextPayment, summary: summary === nextSummary,
          focus: document.activeElement.value
        };
      };
    });
    const initial = { card: true, photo: true, nav: true, payment: true, summary: true, focus: 'line_pay' };
    const before = reads;
    let release;
    holdMenu = new Promise(resolve => { release = resolve; });
    try {
      assert(await page.evaluate(() => {
        window.testPendingPoll = window.pollMenu();
        return window.testPendingPoll === window.pollMenu();
      }));
      assert.deepEqual(await page.evaluate(() => window.testMenuSnapshot()), initial);
    } finally {
      release();
      holdMenu = null;
    }
    await page.evaluate(() => window.testPendingPoll);
    assert.equal(reads, before + 1);
    assert.deepEqual(await page.evaluate(() => window.testMenuSnapshot()), initial);

    status = 503;
    await page.evaluate(() => window.pollMenu());
    assert.deepEqual(await page.evaluate(() => window.testMenuSnapshot()), initial);
    status = 200;
    response.menuComplete = false;
    await page.evaluate(() => window.pollMenu());
    assert.deepEqual(await page.evaluate(() => window.testMenuSnapshot()), initial);
    response.menuComplete = true;

    response.catalog[0].items[0].price = 150;
    await page.evaluate(() => window.pollMenu());
    assert.equal(await rice.locator('.card-price').textContent(), '$150');
    assert.equal(await rice.locator('.qty-text').textContent(), '1');
    const afterPrice = { ...initial, summary: false };
    assert.deepEqual(await page.evaluate(() => window.testMenuSnapshot()), afterPrice);
    assert.equal(await payment.isChecked(), true);

    response.catalog[0].items[0].isOutOfStock = true;
    await page.evaluate(() => window.pollMenu());
    assert.equal(await rice.locator('.qty-control').count(), 0);
    assert.equal(await page.evaluate(() => window.testMenuSnapshot().photo), true);
    response.catalog[0].items[0].isOutOfStock = false;

    // The same payload must still reflect the end of the selling window.
    await page.evaluate(() => window.pollMenu());
    assert(await soup.isVisible());
    await page.evaluate(() => { window.testMenuTime = '13:01'; return window.pollMenu(); });
    assert.equal(await soup.count(), 0);
    assert.deepEqual(await page.evaluate(() => window.testMenuSnapshot()), afterPrice);

    response.catalog.push({ id: 'drinks', slug: 'drinks', name: 'Drinks', items: [{ id: 'tea', name: 'Tea', price: 40 }] });
    await page.evaluate(() => window.pollMenu());
    assert(await page.locator('#item-drinks-Tea').isVisible());
    const preserved = await page.evaluate(() => window.testMenuSnapshot());
    assert.deepEqual(preserved, { ...afterPrice, nav: false });

    response.tenant.paymentMethods = ['cash'];
    paymentStatus = 503;
    await page.evaluate(async () => {
      await window.pollMenu();
      await window.LinePayCheckout.reloadMethods();
    });
    assert(await payment.isChecked());
    paymentStatus = 200;
    await page.evaluate(() => window.pollMenu());
    await payment.waitFor({ state: 'detached' });
    assert(await page.locator('#payment-method input[value="cash"]').isChecked());

    await page.evaluate(() => openItemCustomizeModal('food', 'Rice', 0));
    const note = page.locator('#item-customize-overlay .customize-note-input');
    await note.fill('Draft note');
    await note.focus();
    await page.evaluate(() => window.pollMenu());
    assert.equal(await note.inputValue(), 'Draft note');
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('customize-note-input')), true);
    assert.deepEqual(errors, []);
  });
}
