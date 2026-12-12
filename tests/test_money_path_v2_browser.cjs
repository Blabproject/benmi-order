const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const distRoot = path.join(root, 'dist');

function ensureDistBuilt() {
  if (!fs.existsSync(path.join(distRoot, '.vite/manifest.json')) || !fs.existsSync(path.join(distRoot, 'index.html'))) {
    require('node:child_process').execFileSync(
      process.execPath,
      [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.config.mts'],
      { cwd: root, stdio: 'inherit' }
    );
  }
}

function contentTypeFor(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.wasm')) return 'application/wasm';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.jpg')) return 'image/jpeg';
  return 'application/octet-stream';
}

async function openIndexWithMode(browser, checkoutV2Mode, options = {}) {
  ensureDistBuilt();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const telemetryEvents = [];
  const pageErrors = [];

  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());

    if (url.hostname === 'static.line-scdn.net') {
      return route.fulfill({
        contentType: 'application/javascript',
        body: 'window.liff = { init: async () => {}, isLoggedIn: () => false, isInClient: () => false, getLanguage: () => "zh-TW" };',
      });
    }

    if (url.pathname === '/api/bootstrap' || url.pathname === '/api/tenant/bootstrap') {
      const bootstrap = {
        bootstrapVersion: 9,
        menuComplete: true,
        unifiedMenu: true,
        orderDetailVersion: 1,
        checkoutV2Mode,
        tenant: {
          id: 'a',
          brandName: 'Test Store',
          brandColor: '#00b900',
          brandColorDark: '#009900',
          rawStoreStatus: 'open',
          storeStatus: 'open',
          allowDineIn: true,
          allowScheduledPickup: false,
          dineInTables: ['A1'],
          features: checkoutV2Mode === 'active' ? ['checkout_v2'] : checkoutV2Mode === 'shadow' ? ['checkout_v2_shadow'] : [],
          operatingHours: null,
          parsedHours: {},
          paymentMethods: ['cash'],
          locale: 'zh-TW',
        },
        catalog: [
          {
            id: 'cat_1',
            slug: 'mains',
            name: 'Mains',
            items: [{ id: 'item_1', name: 'Banh Mi', price: 100, isOutOfStock: false }],
          },
        ],
        modifiers: [],
      };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify(bootstrap),
      });
    }

    if (url.pathname === '/api/telemetry/checkout-event') {
      try {
        telemetryEvents.push(JSON.parse(req.postData() || '{}'));
      } catch {
        telemetryEvents.push({ raw: req.postData() });
      }
      return route.fulfill({
        status: 202,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ success: true }),
      });
    }

    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({}),
      });
    }

    if (url.hostname !== 'fixture.test') {
      return route.abort();
    }

    const relPath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const distFile = path.join(distRoot, relPath);
    if (fs.existsSync(distFile) && fs.statSync(distFile).isFile()) {
      return route.fulfill({
        status: 200,
        contentType: contentTypeFor(distFile),
        body: fs.readFileSync(distFile),
      });
    }
    return route.abort();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const targetUrl = options.isStaffOrderMode
    ? 'https://fixture.test/?tenant_id=a&mode=staff'
    : 'https://fixture.test/?tenant_id=a';
  await page.goto(targetUrl);
  return { context, page, telemetryEvents, pageErrors };
}

test('Money Path V2 browser gate: off / shadow / active / circuit-breaker / staff isolation', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Mode OFF: legacy runs cleanly, V2 stays inert
    {
      const { context, page, telemetryEvents, pageErrors } = await openIndexWithMode(browser, 'off');
      await page.waitForFunction(() => window.__ClientOrderV2 && window.__ClientOrderV2.mode === 'off');
      const state = await page.evaluate(() => window.__ClientOrderV2);
      assert.deepEqual(state, { mode: 'off', active: false, tripped: false });
      assert.equal(telemetryEvents.length, 0);
      assert.deepEqual(pageErrors, []);
      await context.close();
    }

    // 2. Mode SHADOW: silent runner compares and dispatches deduplicated telemetry on simulated diff
    {
      const { context, page, telemetryEvents, pageErrors } = await openIndexWithMode(browser, 'shadow');
      await page.waitForFunction(() => window.__ClientOrderV2 && window.__ClientOrderV2.mode === 'shadow');
      await page.waitForFunction(() => window.PricingWasm && window.PricingWasm.isReady);

      await page.evaluate(() => {
        window.__ClientOrderV2.observeShadowCart({
          stage: 'browser_shadow_test',
          legacyTotal: 999,
          cart: {
            lines: [
              {
                lineId: 'l1',
                itemId: 'item_1',
                quantity: 1,
                note: '',
                portions: [{ portionIndex: 0, groups: [], note: '' }],
              },
            ],
            orderSelections: [],
            orderNote: '',
            businessFingerprint: 'fp',
            operationId: 'op-1',
          },
        });
      });

      await page.waitForFunction(() => window.__ClientOrderV2.mode === 'shadow');
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(telemetryEvents.length, 1);
      assert.equal(telemetryEvents[0].eventType, 'shadow_diff');
      assert.equal(telemetryEvents[0].clientTotal, 999);
      assert.equal(telemetryEvents[0].serverTotal, 100);

      // Also verify automatic non-invasive wrapping of real client-cart.js updateTotal()
      await page.evaluate(() => {
        window.cart = { 'mains_Banh Mi': 2 };
        window.DetailCheckout = {
          items: () => [{ itemId: 'item_1', quantity: 1, portionNotes: [''], bundleSelections: null }],
          selections: () => [],
        };
        window.updateTotal();
      });
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(telemetryEvents.some((e) => e.stage === 'legacy_update_total' && e.clientTotal === 200 && e.serverTotal === 100), true);
      assert.deepEqual(pageErrors, []);
      await context.close();
    }

    // 3. Mode ACTIVE: DetailCheckout.prepare enriched with WASM expectedRoundTotal + Circuit Breaker restores legacy
    {
      const { context, page, telemetryEvents, pageErrors } = await openIndexWithMode(browser, 'active');
      await page.waitForFunction(() => window.__ClientOrderV2 && window.__ClientOrderV2.mode === 'active' && window.__ClientOrderV2.active === true);

      const preparedActive = await page.evaluate(async () => {
        window.cart = { 'mains_Banh Mi': 2 };
        return await window.DetailCheckout.prepare({ tenant_id: 'a', total: 200, dining_option: 'takeaway', time: '12:30' });
      });
      assert.equal(preparedActive.expectedRoundTotal, 200);
      assert.equal(preparedActive.total, 200);

      await page.evaluate(() => {
        window.__ClientOrderV2.tripCircuitBreaker('simulated_runtime_fault');
      });
      await new Promise((r) => setTimeout(r, 250));

      const afterTrip = await page.evaluate(() => ({
        v2: window.__ClientOrderV2,
        sessionFlag: sessionStorage.getItem('client_order_v2_tripped:a'),
        prepareStillWrapped: Boolean(window.DetailCheckout?.prepare?.__v2ActiveWrapped),
      }));
      assert.equal(afterTrip.v2.active, false);
      assert.equal(afterTrip.v2.tripped, true);
      assert.equal(afterTrip.sessionFlag, '1');
      assert.equal(afterTrip.prepareStillWrapped, false);
      assert.equal(telemetryEvents.some((e) => e.eventType === 'circuit_breaker_tripped'), true);
      assert.deepEqual(pageErrors, []);
      await context.close();
    }

    // 4. Staff Order Mode isolation: ClientOrderV2 never initializes when isStaffOrderMode = true
    {
      const { context, page, pageErrors } = await openIndexWithMode(browser, 'active', { isStaffOrderMode: true });
      await page.waitForFunction(() => window.isStaffOrderMode === true);
      await new Promise((r) => setTimeout(r, 300));
      const v2 = await page.evaluate(() => window.__ClientOrderV2 ?? null);
      assert.equal(v2, null);
      assert.deepEqual(pageErrors, []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
