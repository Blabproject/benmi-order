import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit } from 'playwright';

const root = process.cwd();
const distDir = path.join(root, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm'
};

function startDistServer(t) {
  const server = http.createServer((req, res) => {
    const reqPath = new URL(req.url, 'http://127.0.0.1').pathname;
    const cleanPages = {
      '/': 'index.html',
      '/landing': 'landing.html',
      '/line-ordering': 'line-ordering.html',
      '/ai-assistant': 'ai-assistant.html',
    };
    const rel = cleanPages[reqPath] ?? reqPath.slice(1);
    const abs = path.resolve(distDir, rel);
    if (!abs.startsWith(distDir + path.sep) && abs !== distDir) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    const ext = path.extname(abs).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(abs).pipe(res);
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      t.after(() => new Promise(r => server.close(r)));
      resolve(server);
    });
  });
}

test('Vite dist/ bundle coexists with legacy pages and serves POS React sandbox cleanly', async t => {
  execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.config.mts'], {
    cwd: root,
    stdio: 'pipe'
  });

  // 1. Verify dist/ structure: manifest, hashed /assets/*, legacy HTML/JS/CSS/WASM, Cloudflare config files
  const manifestPath = path.join(distDir, '.vite/manifest.json');
  assert.equal(fs.existsSync(manifestPath), true, 'dist/.vite/manifest.json must be generated');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const entry = manifest['frontend/apps/pos/sandbox.html'];
  assert.ok(entry?.file?.startsWith('assets/pos-sandbox-'), JSON.stringify(manifest));
  const ordersEntry = manifest['orders.html'];
  assert.ok(ordersEntry?.file?.startsWith('assets/orders-'), JSON.stringify(manifest));
  assert.ok(
    Array.isArray(ordersEntry?.css) && ordersEntry.css.some(c => c.startsWith('assets/orders-')),
    JSON.stringify(ordersEntry)
  );
  const paymentResultEntry = manifest['payment-result.html'];
  assert.ok(paymentResultEntry?.file?.startsWith('assets/payment-result-'), JSON.stringify(manifest));
  assert.ok(
    Array.isArray(paymentResultEntry?.css) && paymentResultEntry.css.some(c => c.startsWith('assets/payment-result-')),
    JSON.stringify(paymentResultEntry)
  );
  const landingEntry = manifest['landing.html'];
  assert.match(landingEntry?.file || '', /^assets\/landing-/);
  assert.ok(landingEntry?.css?.some(file => file.startsWith('assets/landing-')));
  const marketplaceEntry = manifest['marketplace.html'];
  assert.ok(marketplaceEntry?.file?.startsWith('assets/marketplace-'), JSON.stringify(manifest));
  assert.ok(
    Array.isArray(marketplaceEntry?.css) && marketplaceEntry.css.some(c => c.startsWith('assets/marketplace-')),
    JSON.stringify(marketplaceEntry)
  );
  assert.equal(fs.existsSync(path.join(distDir, entry.file)), true);
  assert.ok(entry.css?.[0]?.startsWith('assets/pos-sandbox-'));
  assert.equal(fs.existsSync(path.join(distDir, entry.css[0])), true);

  for (const requiredRel of [
    'frontend/apps/pos/sandbox.html',
    'orders.html',
    'index.html',
    'staff-order.html',
    'marketplace.html',
    'payment-result.html',
    'landing.html',
    'ai-assistant.html',
    'line-ordering.html',
    'landing-share-v1.jpg',
    'index.css',
    '404.html',
    '_headers',
    '_routes.json',
    '_redirects',
    'css/orders.css',
    'wasm/pricing-engine'
  ]) {
    assert.equal(fs.existsSync(path.join(distDir, requiredRel)), true, `dist/${requiredRel} must exist`);
  }

  const distHeaders = fs.readFileSync(path.join(distDir, '_headers'), 'utf8');
  assert.match(distHeaders, /\/assets\/\*/);
  assert.match(distHeaders, /\/404\.html[\s\S]*?Cache-Control:\s*no-store/);
  const routesJson = JSON.parse(fs.readFileSync(path.join(distDir, '_routes.json'), 'utf8'));
  assert.equal(routesJson.exclude.includes('/assets/*'), true);

  // 2. Serve dist/ over HTTP and verify both React sandbox and legacy pages load with zero broken assets
  const server = await startDistServer(t);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const pageErrors = [];
  const failedLocalRequests = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('response', res => {
    if (res.url().startsWith(baseUrl) && res.status() >= 400) {
      failedLocalRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  await page.goto(`${baseUrl}/frontend/apps/pos/sandbox.html`, { waitUntil: 'networkidle' });
  await page.locator('.blab-modern-root h1').waitFor();

  // Verify responsive tablet/desktop touch target sizing and zero horizontal overflow
  for (const viewport of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const small = Array.from(document.querySelectorAll('.blab-modern-root button, .blab-modern-root summary'))
        .map(el => ({ text: el.textContent?.trim(), ...el.getBoundingClientRect().toJSON() }))
        .filter(rect => rect.width > 0 && (rect.height < 47.9 || rect.width < 47.9));
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        small
      };
    });
    assert.equal(metrics.overflow, false, `Sandbox has horizontal overflow at ${viewport.width}px`);
    assert.deepEqual(metrics.small, [], `Interactive controls <48px at ${viewport.width}px: ${JSON.stringify(metrics.small)}`);
  }

  // Interactive check on live built React bundle: switch zh-TW -> vi, filter, search, modal
  await page.click('button:has-text("切換至 Tiếng Việt")');
  await page.locator('button:has-text("Tại bàn")').click();
  await page.fill('#pos-history-search', 'nguyen');
  assert.match(await page.locator('.pos-order-customer').first().innerText(), /Nguyễn Văn A/);
  await page.click('button:has-text("Xem")');
  await page.locator('dialog[open]').waitFor();
  await page.click('button:has-text("Đóng")');

  // Verify dist/orders.html and dist/index.html load local JS/CSS bundles cleanly without 404s
  await page.route('**/api/**', route => route.fulfill({ json: [] }));
  await page.route('**/bootstrap*', route => route.fulfill({ json: {} }));
  await page.goto(`${baseUrl}/orders.html?tenant=demo&env=dev#history`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pos-history-react-root #history-search-input');
  await page.goto(`${baseUrl}/payment-result.html?tenant_id=demo&payment_id=11111111-1111-4111-8111-111111111111`, {
    waitUntil: 'domcontentloaded'
  });
  await page.waitForSelector('#payment-result[data-state]');
  await page.goto(`${baseUrl}/index.html?tenant=demo&env=dev`, { waitUntil: 'domcontentloaded' });

  // Verify dist/marketplace.html uses Blab title, does not flash "9", and renders fetched tenants
  let releaseMarketplaceApi;
  const marketplaceApiPending = new Promise(resolve => { releaseMarketplaceApi = resolve; });
  await page.route('**/api/marketplace/tenants*', async route => {
    await marketplaceApiPending;
    await route.fulfill({
      json: {
        success: true,
        count: 2,
        data: [
          {
            tenantId: 'demo-a',
            brandName: 'Blab Store A',
            brandSubtitle: null,
            brandColor: '#059669',
            logoUrl: null,
            storeAddress: '新北市土城區學府路1號',
            latitude: 24.985,
            longitude: 121.448,
            operatingHours: '10:00 - 20:00',
            parsedHours: {},
            cuisineType: 'vietnamese',
            isOpen: true,
            storeStatus: 'open',
            deliveryPolicy: null,
            allowDineIn: true,
            allowScheduledPickup: true,
            categoriesSummary: ['法國麵包'],
            locale: 'zh-TW',
            liffUrl: null,
            orderUrl: 'https://blabfood.app/demo-a'
          },
          {
            tenantId: 'demo-b',
            brandName: 'Blab Store B',
            brandSubtitle: null,
            brandColor: '#d97706',
            logoUrl: null,
            storeAddress: '台中市南屯區公益路2號',
            latitude: 24.15,
            longitude: 120.64,
            operatingHours: '11:00 - 21:00',
            parsedHours: {},
            cuisineType: 'taiwanese',
            isOpen: false,
            storeStatus: 'closed',
            deliveryPolicy: null,
            allowDineIn: false,
            allowScheduledPickup: false,
            categoriesSummary: [],
            locale: 'zh-TW',
            liffUrl: null,
            orderUrl: 'https://blabfood.app/demo-b'
          }
        ]
      }
    });
  });
  await page.goto(`${baseUrl}/marketplace.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#storesCountBadge');
  assert.match(await page.title(), /^Blab/);
  const loadingBadgeText = await page.locator('#storesCountBadge').innerText();
  assert.equal(loadingBadgeText.includes('9'), false, `Unexpected "9" flash before API resolved: ${loadingBadgeText}`);
  releaseMarketplaceApi();
  await page.waitForFunction(() => document.getElementById('storesCountBadge')?.textContent?.includes('2'));
  assert.equal(await page.locator('.store-card').count(), 2);

  assert.deepEqual(failedLocalRequests, [], `Broken local assets in dist/: ${failedLocalRequests.join(', ')}`);
  assert.deepEqual(pageErrors, [], `Browser runtime errors in dist/: ${pageErrors.join(' | ')}`);

  await t.test('landing works with both browser engines and with JavaScript disabled', async () => {
    await Promise.all([chromium, webkit].map(async engine => {
      const landingBrowser = await engine.launch();
      try {
        await verifyLanding(landingBrowser, baseUrl);
        await verifyAiAssistant(landingBrowser, baseUrl);
      } finally {
        await landingBrowser.close();
      }
    }));
  });
});

async function verifyLanding(browser, baseUrl) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce'
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(baseUrl) && !response.ok()) errors.push(response.url());
  });
  await page.goto(`${baseUrl}/landing`);
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://blabfood.app/');
  assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), 'https://blabfood.app/');
  assert.equal(await page.locator('meta[property="og:site_name"]').getAttribute('content'), 'Blab');
  const schema = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const website = schema['@graph'].find(entity => entity['@type'] === 'WebSite');
  const organization = schema['@graph'].find(entity => entity['@type'] === 'Organization');
  assert.equal(website.name, 'Blab');
  assert.equal(website.url, 'https://blabfood.app/');
  assert.equal(website.publisher['@id'], organization['@id']);
  const logoPath = new URL(organization.logo).pathname;
  assert.equal((await page.request.get(baseUrl + logoPath)).status(), 200);
  const favicon = page.locator('link[rel="icon"]');
  assert.equal(await favicon.getAttribute('sizes'), '192x192');
  assert.equal((await page.request.get(baseUrl + await favicon.getAttribute('href'))).status(), 200);
  const shareImage = await page.locator('meta[property="og:image"]').getAttribute('content');
  assert.equal(new URL(shareImage).origin, 'https://blabfood.app');
  assert.equal((await page.request.get(baseUrl + new URL(shareImage).pathname)).status(), 200);
  const hero = page.locator('#hero-main-cta');
  assert.match(await hero.getAttribute('href'), /^https:\/\/line\.me\//);

  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Landing overflows at ${width}px`);
    const button = await hero.boundingBox();
    assert.ok(button && button.y >= 0 && button.y + button.height <= 844, `Hero CTA is off-screen at ${width}px`);
  }
  assert.ok(await page.locator('.hero-device img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0)));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: '看一筆訂單怎麼走' }).click();
  assert.equal(new URL(page.url()).hash, '#order-demo');
  await page.locator('#sticky-contact').waitFor({ state: 'visible' });
  const orderTab = page.getByRole('tab', { name: '顧客點餐' });
  await orderTab.focus();
  await orderTab.press('ArrowRight');
  await page.getByRole('tab', { name: '櫃檯接單', selected: true }).waitFor();
  await page.getByRole('tab', { name: '通知取餐' }).click();
  const pickup = page.getByRole('tabpanel').getByRole('img', { name: /D021/ });
  await pickup.waitFor();
  await page.waitForFunction(() => {
    const image = document.querySelector('#demo-interactive [role="tabpanel"]:not([hidden]) img');
    return image?.complete && image.naturalWidth > 0;
  });

  const stage = page.locator('#iso-workflow-stage');
  await stage.scrollIntoViewIfNeeded();
  assert.equal(await stage.locator('.iso-toolbar button').count(), 0);
  assert.match(await stage.getAttribute('class'), /is-paused/);
  await page.locator('.workflow-step-card[data-step="2"]').click();
  await page.locator('#iso-workflow-stage[data-active-step="2"]').waitFor();
  await stage.locator('[data-badge-step="3"]').press('Enter');
  await page.locator('#iso-workflow-stage[data-active-step="3"]').waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => document.getElementById('iso-workflow-stage').dataset.activeStep !== '3', undefined, { timeout: 6500 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#iso-workflow-stage.is-paused').waitFor();

  const faq = page.locator('#faq summary').first();
  await faq.focus();
  await faq.press('Enter');
  assert.equal(await faq.evaluate(summary => summary.parentElement.open), true);
  await page.locator('#contact-main-cta').scrollIntoViewIfNeeded();
  await page.locator('#sticky-contact').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, [], 'Landing assets and scripts should load without errors');

  await page.route(url => url.pathname === '/index.html', route => route.fulfill({ body: 'Menu', contentType: 'text/html' }));
  for (const query of ['tenant=demo', 'tenant_id=demo', 'liff.state=%2F%3Ftenant_id%3Ddemo']) {
    await page.goto(`${baseUrl}/landing?${query}&lang=vi#menu`);
    await page.waitForURL(`${baseUrl}/index.html?${query}&lang=vi#menu`);
  }
  for (const fragment of ['#tenant_id=demo', '#/menu?tenant=demo&table=12', '#mode=edit&key=opaque']) {
    await page.goto(`${baseUrl}/landing${fragment}`);
    await page.waitForURL(`${baseUrl}/index.html${fragment}`);
  }
  await page.close();

  const staticPage = await browser.newPage({ javaScriptEnabled: false });
  await staticPage.goto(`${baseUrl}/landing`);
  assert.equal(await staticPage.getByRole('heading', { level: 1 }).count(), 1);
  assert.equal(await staticPage.locator('#hero-main-cta').isVisible(), true);
  assert.equal(await staticPage.locator('header nav a[href="/line-ordering"]').isVisible(), true);
  assert.equal(await staticPage.locator('.site-footer a[href="/line-ordering"]').count() >= 1, true);
  assert.equal(await staticPage.locator('.site-footer a[href="/ai-assistant"]').count() >= 1, true);
  assert.equal(await staticPage.locator('#demo-fallback figure:visible').count(), 3);
  assert.equal(await staticPage.locator('#iso-workflow-stage svg.iso-illustration').isVisible(), true);
  await staticPage.getByRole('link', { name: '了解 Blab LINE 點餐系統' }).click();
  await staticPage.waitForURL(`${baseUrl}/line-ordering`);
  assert.equal(await staticPage.getByRole('heading', { level: 1 }).textContent(), 'Blab LINE 點餐系統');
  assert.equal(await staticPage.getByRole('heading', { level: 2 }).count(), 5);
  assert.equal(await staticPage.locator('link[rel="canonical"]').getAttribute('href'), 'https://blabfood.app/line-ordering');
  assert.equal(await staticPage.locator('script:not([type="application/ld+json"])').count(), 0);
  const guideSchema = JSON.parse(await staticPage.locator('script[type="application/ld+json"]').textContent());
  assert.equal(guideSchema.isPartOf['@id'], 'https://blabfood.app/#website');
  assert.equal(guideSchema.publisher['@id'], 'https://blabfood.app/#organization');
  assert.equal(await staticPage.getByRole('link', { name: '看點餐示範' }).getAttribute('href'), '/landing#order-demo');
  await staticPage.close();
}

async function verifyAiAssistant(browser, baseUrl) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(baseUrl) && !response.ok()) errors.push(response.url());
  });

  await page.goto(`${baseUrl}/ai-assistant`, { waitUntil: 'networkidle' });
  const canvas = page.locator('.ai-orbit-canvas');
  await canvas.waitFor({ state: 'visible' });

  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `AI assistant overflows at ${width}px`,
    );
    const canvasRect = await canvas.boundingBox();
    assert.ok(canvasRect && canvasRect.width >= width - 1 && canvasRect.height > 200, `Orbit canvas collapsed at ${width}px`);
  }

  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Verify canvas actually renders non-empty graphics
  const hasPixels = await page.evaluate(() => {
    const el = document.querySelector('.ai-orbit-canvas');
    if (!(el instanceof HTMLCanvasElement)) return false;
    const ctx = el.getContext('2d');
    if (!ctx || !el.width || !el.height) return false;
    const data = ctx.getImageData(0, 0, el.width, el.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if ((data[i] ?? 0) > 0) return true;
    }
    return false;
  });
  assert.equal(hasPixels, true, 'Orbit canvas must draw visible pixels');

  // Demo tabs and stock confirmation remain interactive
  await page.getByRole('tab', { name: '確認售完' }).click();
  await page.locator('[data-stock-form] button[type="submit"]').click();
  await page.locator('[data-stock-result]').waitFor({ state: 'visible' });
  assert.match(await page.locator('[data-stock-result]').textContent(), /模擬完成/);
  assert.deepEqual(errors, [], 'AI assistant assets and scripts should load without errors');
  await page.close();

  const staticPage = await browser.newPage({ javaScriptEnabled: false });
  await staticPage.goto(`${baseUrl}/ai-assistant`);
  assert.equal(await staticPage.getByRole('heading', { level: 1 }).count(), 1);
  await staticPage.close();
}
