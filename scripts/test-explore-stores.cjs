const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const ts = require('../benmi-worker-official/node_modules/typescript');
const { schemaTrueFixture } = require('../tests/helpers/option-groups.cjs');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText, file);
const worker = require('../benmi-worker-official/src/index.ts').default;

const exploreOrigin = 'https://explore.blabfood.app';
const apiPath = '/api/marketplace/stores';

function fixture(t) {
  const { db, env: dbEnv } = schemaTrueFixture();
  t.after(() => db.close());
  const originalIds = db.prepare('SELECT tenant_id FROM tenant_config').all().map(row => row.tenant_id);
  const env = {
    ...dbEnv,
    BUILD_ENVIRONMENT: 'production',
    EXPLORE_SEO_MODE: 'pilot',
    EXPLORE_SEO_PILOT_IDS: JSON.stringify(['branch-a', 'branch-b', 'hidden', 'archived', 'no-address', 'disabled', 'demo']),
    EXPLORE_SEO_EXCLUDED_IDS: JSON.stringify([...originalIds, 'demo']),
  };
  const addTenant = db.prepare('INSERT INTO tenants (id, name) VALUES (?, ?)');
  const addConfig = db.prepare(`INSERT INTO tenant_config
    (tenant_id, brand_name, store_address, is_active, is_marketplace_visible, customer_order_domain, locale, operating_hours)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  function addStore(id, {
    name = id, address = 'Public address', active = 1, visible = 1,
    domain = 'blabfood', locale = 'zh-TW', hours = null,
  } = {}) {
    addTenant.run(id, name);
    addConfig.run(id, name, address, active, visible, domain, locale, hours);
  }
  async function api(path, overrides) {
    return worker.fetch(new Request('https://benmi-worker-official.thuanmnc.workers.dev' + path), { ...env, ...overrides }, {});
  }
  return { db, env, addStore, api };
}

async function pagesClient(binding) {
  const { onRequest } = await import('../functions/_middleware.js');
  return async (path, { origin = exploreOrigin, method = 'GET' } = {}) => onRequest({
    request: new Request(origin + path, { method }),
    env: { PUBLIC_EXPLORE_API: binding },
    next: async () => new Response('existing routes'),
  });
}

test('Explore API applies the same D1 visibility rules to list and detail in every rollout mode', async t => {
  const { db, addStore, api } = fixture(t);
  addStore('branch-a');
  addStore('branch-b', { domain: 'legacy' });
  addStore('hidden', { visible: 0 });
  addStore('disabled', { active: 0 });
  addStore('archived');
  addStore('no-address', { address: ' \t\n　' });
  addStore('demo');
  addStore('later');
  db.exec("UPDATE tenant_lifecycle SET state = 'deleted' WHERE tenant_id = 'archived'");
  const listedIds = async (mode) => (await (await api(apiPath, { EXPLORE_SEO_MODE: mode })).json()).stores.map(store => store.tenantId);
  assert.deepEqual(await listedIds('off'), []);
  assert.equal((await api(apiPath + '/branch-a', { EXPLORE_SEO_MODE: 'off' })).status, 404);
  assert.deepEqual(await listedIds('pilot'), ['branch-a', 'branch-b']);
  assert.deepEqual(await listedIds('public'), ['branch-a', 'branch-b', 'later']);
  assert.equal((await api(apiPath + '/later')).status, 404);
  for (const id of ['hidden', 'disabled', 'archived', 'no-address', 'demo', 'unknown', 'bad%2Fid']) {
    assert.equal((await api(apiPath + '/' + id, { EXPLORE_SEO_MODE: 'public' })).status, 404, id);
  }

  const branch = await api(apiPath + '/branch-b');
  assert.equal(branch.status, 200);
  assert.equal(branch.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await branch.json()).store.orderUrl, 'https://benmi-order.pages.dev/?tenant_id=branch-b');
  db.exec("UPDATE tenant_config SET is_marketplace_visible = 0 WHERE tenant_id = 'branch-a'");
  assert.equal((await api(apiPath + '/branch-a')).status, 404);
  assert.deepEqual(await listedIds('pilot'), ['branch-b']);
});

test('Pages renders public store fields, matching schema, and order links without JavaScript', async t => {
  const { db, env, addStore } = fixture(t);
  const branchName = 'Quán & Cơm </script>';
  addStore('branch-a', { name: branchName, address: '12 Phố A', locale: 'vi', hours: '{"1":[{"start":"9:00","end":"18:00"}]}' });
  addStore('branch-b', { name: 'Quán & Cơm - Chi nhánh 2', address: '34 Phố B', domain: 'legacy', hours: '平日 09:00-18:00' });
  db.exec(`
    INSERT INTO menu_categories (id, tenant_id, slug, name, availability_mode) VALUES
      ('food-a','branch-a','food','Food','all_shifts'),
      ('pool-a','branch-a','pool','Pool','all_shifts'),
      ('season-a','branch-a','season','Season','selected_shifts'),
      ('food-b','branch-b','food','Food','all_shifts');
    UPDATE menu_categories SET category_type='bundle_pool' WHERE id='pool-a';
    INSERT INTO menu_items (id, tenant_id, category_id, name, price, staff_only, availability_mode) VALUES
      ('public-item','branch-a','food-a','Cơm & rau',100,0,'inherit'),
      ('staff-item','branch-a','food-a','Staff item',100,1,'inherit'),
      ('scheduled-item','branch-a','food-a','Scheduled item',100,0,'selected_shifts'),
      ('allocated-item','branch-a','season-a','Season item',100,0,'inherit'),
      ('pooled-item','branch-a','pool-a','Pool item',100,0,'inherit'),
      ('other-item','branch-b','food-b','Wrong shop',100,0,'inherit');
  `);
  const requests = [];
  const pages = await pagesClient({ fetch: async request => {
    const workerUrl = new URL(request.url);
    requests.push(workerUrl);
    const stage = workerUrl.hostname === 'platform-worker-staging.thuanmnc.workers.dev';
    return worker.fetch(request, { ...env, BUILD_ENVIRONMENT: stage ? 'staging' : 'production' }, {});
  } });

  const response = await pages('/stores/branch-a?source=qr');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), null);
  const html = await response.text();
  const a = new JSDOM(html).window.document;
  assert.equal(a.querySelector('h1').textContent, branchName);
  assert.equal(a.querySelector('address').textContent, '12 Phố A');
  assert.equal(a.documentElement.lang, 'vi');
  assert.equal(a.querySelector('[rel=canonical]').href, exploreOrigin + '/stores/branch-a');
  assert.equal(a.querySelector('.order-link').href, 'https://order.blabfood.app/branch-a');
  assert.equal(a.querySelectorAll('script').length, 1);
  const schema = JSON.parse(a.querySelector('script[type="application/ld+json"]').textContent);
  assert.equal(schema['@type'], 'Restaurant');
  assert.equal(schema.name, branchName);
  assert.equal(schema.address.streetAddress, a.querySelector('address').textContent);
  assert.deepEqual(schema.openingHoursSpecification, [{
    '@type': 'OpeningHoursSpecification', dayOfWeek: 'Monday', opens: '09:00', closes: '18:00',
  }]);
  assert.deepEqual(Array.from(a.querySelectorAll('.menu-list li'), li => li.textContent), ['Cơm & rau']);
  assert.ok(!html.includes('Staff item') && !html.includes('Wrong shop'));
  const b = new JSDOM(await (await pages('/stores/branch-b')).text()).window.document;
  assert.equal(b.querySelector('address').textContent, '34 Phố B');
  assert.equal(b.querySelector('[rel=canonical]').href, exploreOrigin + '/stores/branch-b');
  assert.equal(b.querySelector('.order-link').href, 'https://benmi-order.pages.dev/?tenant_id=branch-b');
  assert.equal(b.querySelector('.hours-text').textContent, '平日 09:00-18:00');
  assert.equal(JSON.parse(b.querySelector('script').textContent).openingHoursSpecification, undefined);

  const head = await pages('/stores/branch-a', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await pages('/stores/branch-a/')).headers.get('location'), '/stores/branch-a');
  assert.equal((await pages('/stores/branch-a/extra')).status, 404);
  assert.equal((await pages('/stores/branch-a', { method: 'POST' })).status, 405);
  const previewOrigin = 'https://staging.benmi-order.pages.dev';
  const preview = await pages('/stores/branch-b', { origin: previewOrigin });
  assert.equal(preview.headers.get('x-robots-tag'), 'noindex');
  assert.equal(requests.at(-1).hostname, 'platform-worker-staging.thuanmnc.workers.dev');
  assert.match(await preview.text(), /staging\.benmi-order\.pages\.dev\/\?tenant_id=branch-b/);
  assert.equal((await pages('/sitemap.xml', { origin: previewOrigin })).status, 404);
  const previewRobots = await (await pages('/robots.txt', { origin: previewOrigin })).text();
  assert.equal(previewRobots, 'User-agent: *\nContent-Signal: ai-train=yes, search=yes, ai-input=yes\nAllow: /\n');
  assert.doesNotMatch(previewRobots, /Sitemap:/);
  assert.equal(await (await pages('/sitemap.xml', { origin: 'https://order.blabfood.app' })).text(), 'existing routes');
});

test('weekly opening hours use active operating shifts and exclude menu-only windows', async t => {
  const { db, addStore, api } = fixture(t);
  addStore('branch-a', { hours: '{"1":[{"start":"09:00","end":"18:00"}]}' });
  db.exec(`
    UPDATE tenant_config SET features='["menu_schedule"]' WHERE tenant_id='branch-a';
    INSERT INTO tenant_operating_shifts (id, tenant_id, name, shift_type, is_active) VALUES
      ('open-a','branch-a','Open','operating',1),
      ('menu-a','branch-a','Specials','menu_window',1),
      ('old-a','branch-a','Old hours','operating',0);
    INSERT INTO tenant_operating_hours (id, tenant_id, shift_id, day_of_week, start_time, end_time, is_active) VALUES
      ('open-window','branch-a','open-a',2,'11:00','20:00',1),
      ('inactive-window','branch-a','open-a',3,'11:00','20:00',0),
      ('menu-window','branch-a','menu-a',4,'11:00','15:00',1),
      ('old-window','branch-a','old-a',5,'11:00','20:00',1);
  `);
  const { store } = await (await api(apiPath + '/branch-a')).json();
  assert.deepEqual(store.weeklyHours, {
    0: [], 1: [], 2: [{ start: '11:00', end: '20:00' }], 3: [], 4: [], 5: [], 6: [],
  });
  assert.equal(store.hoursText, null);
});

test('1,000 eligible stores produce a single-fetch sitemap and 50 crawlable stores per directory page', async t => {
  const { db, env, addStore } = fixture(t);
  db.exec('BEGIN');
  for (let i = 0; i < 1000; i++) addStore('store-' + String(i).padStart(4, '0'));
  db.exec('COMMIT');

  let requestCount = 0;
  const pages = await pagesClient({ fetch: async request => {
    requestCount++;
    return worker.fetch(request, { ...env, EXPLORE_SEO_MODE: 'public' }, {});
  } });
  const robots = await pages('/robots.txt');
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  assert.equal(
    await robots.text(),
    'User-agent: *\nContent-Signal: ai-train=yes, search=yes, ai-input=yes\nAllow: /\nSitemap: https://explore.blabfood.app/sitemap.xml\n',
  );
  assert.equal(requestCount, 0);
  const sitemap = await pages('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /^application\/xml/);
  const xml = await sitemap.text();
  assert.equal((xml.match(/<loc>/g) || []).length, 1000);
  assert.match(xml, /https:\/\/explore\.blabfood\.app\/stores\/store-0999/);
  assert.equal(requestCount, 1);

  const directory = new JSDOM(await (await pages('/stores?page=2')).text()).window.document;
  const links = directory.querySelectorAll('.directory-list a');
  assert.equal(links.length, 50);
  assert.equal(links[0].getAttribute('href'), '/stores/store-0050');
  assert.equal(directory.querySelector('a[rel=prev]').getAttribute('href'), '/stores');
  assert.equal(directory.querySelector('a[rel=next]').getAttribute('href'), '/stores?page=3');
  assert.equal((await pages('/stores?page=21')).status, 404);

  db.exec("UPDATE tenant_config SET is_marketplace_visible = 0 WHERE tenant_id = 'store-0999'");
  assert.equal((await pages('/stores/store-0999')).status, 404);
  assert.doesNotMatch(await (await pages('/sitemap.xml')).text(), /store-0999/);
});

test('Pages gives temporary failures a retryable status', async () => {
  const pages = await pagesClient({ fetch: async () => new Response(null, {
    status: 503, headers: { 'X-Explore-Environment': 'production' },
  }) });
  const response = await pages('/sitemap.xml');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '60');
  assert.doesNotMatch(await response.text(), /<urlset/);
});

test('a preview with the production binding does not render production data', async () => {
  const pages = await pagesClient({ fetch: async () => Response.json({ stores: [] }, {
    headers: { 'X-Explore-Environment': 'production' },
  }) });
  const response = await pages('/stores', { origin: 'https://preview.benmi-order.pages.dev' });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
});
