const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const {fixture}=require('./helpers/staff-ordering.cjs');
const {createTenantRepository}=require('../benmi-worker-official/src/repositories/tenant.repository.ts');
const {getConfig,updateConfig}=require('../benmi-worker-official/src/modules/config.ts');
const {getTenantBootstrap,BOOTSTRAP_VERSION}=require('../benmi-worker-official/src/modules/bootstrap.ts');
const {unifiedMenuEnabled}=require('../benmi-worker-official/src/modules/option-groups.ts');
const {detailWrites}=require('../benmi-worker-official/src/modules/order-detail.ts');
const {getMarketplaceTenants}=require('../benmi-worker-official/src/modules/marketplace.ts');
const {normalizeStoreStatus,getTaiwanDateStr,getStoreBusinessDateStr}=require('../benmi-worker-official/src/types/tenant.ts');

test('normalizeStoreStatus handles 4 canonical statuses and auto-reopens expired closed dates', () => {
  assert.equal(normalizeStoreStatus('open'), 'open');
  assert.equal(normalizeStoreStatus('busy'), 'busy');
  assert.equal(normalizeStoreStatus('paused'), 'paused');
  assert.equal(normalizeStoreStatus('closed'), 'closed');

  const today = new Date('2026-11-08T12:00:00Z'); // 2026-11-08 20:00 in Taiwan
  const tomorrow = new Date('2026-11-09T02:00:00Z'); // 2026-11-09 10:00 in Taiwan

  // Same day: closed
  assert.equal(normalizeStoreStatus('closed:2026-11-08', today), 'closed');

  // Next day: auto-reopened to open
  assert.equal(normalizeStoreStatus('closed:2026-11-08', tomorrow), 'open');

  // Next day early morning before default reopen time (e.g. 05:00 Taiwan): remains closed
  const tomorrowMidnight = new Date('2026-11-08T16:05:00Z'); // 2026-11-09 00:05 in Taiwan
  assert.equal(normalizeStoreStatus('closed:2026-11-08', tomorrowMidnight), 'closed');

  // Operating hours specific testing:
  // Operating shift starts at 11:30 on Monday (day 1)
  const opHours = { 1: [{ start: '11:30', end: '20:30' }] };

  // With default 60 min lead: reopen at 10:30
  const at1000 = new Date('2026-11-09T02:00:00Z'); // 10:00 Taiwan
  const at1030 = new Date('2026-11-09T02:30:00Z'); // 10:30 Taiwan
  assert.equal(normalizeStoreStatus('closed:2026-11-08', at1000, opHours, 60), 'closed');
  assert.equal(normalizeStoreStatus('closed:2026-11-08', at1030, opHours, 60), 'open');

  // With 120 min lead: reopen at 09:30
  assert.equal(normalizeStoreStatus('closed:2026-11-08', at1000, opHours, 120), 'open');

  // With 0 min lead (on-time): reopen at 11:30
  const at1100 = new Date('2026-11-09T03:00:00Z'); // 11:00 Taiwan
  const at1130 = new Date('2026-11-09T03:30:00Z'); // 11:30 Taiwan
  assert.equal(normalizeStoreStatus('closed:2026-11-08', at1100, opHours, 0), 'closed');
  assert.equal(normalizeStoreStatus('closed:2026-11-08', at1130, opHours, 0), 'open');

  // Days off testing: Monday (day 1) is closed, Tuesday (day 2) opens at 11:00
  const opHoursWithDayOff = {
    1: [], // Monday closed
    2: [{ start: '11:00', end: '20:00' }] // Tuesday open
  };
  // Monday all day should be closed
  const mondayNoon = new Date('2026-11-09T04:00:00Z'); // Monday 12:00 Taiwan
  assert.equal(normalizeStoreStatus('closed:2026-11-08', mondayNoon, opHoursWithDayOff, 60), 'closed');
  // Tuesday at 10:00 Taiwan (1 hour before 11:00) should be open
  const tuesday1000 = new Date('2026-11-10T02:00:00Z'); // Tuesday 10:00 Taiwan
  assert.equal(normalizeStoreStatus('closed:2026-11-08', tuesday1000, opHoursWithDayOff, 60), 'open');

  // Paused remains paused across days
  assert.equal(normalizeStoreStatus('paused', tomorrow), 'paused');
});

test('overnight operating hours (yanxiansuji) attribute post-midnight close to previous business day and reopen on time', () => {
  const yanxiansujiHours = {
    0: [{ start: '16:00', end: '00:00' }],
    1: [],
    2: [{ start: '16:00', end: '01:10' }],
    3: [{ start: '16:00', end: '01:10' }],
    4: [{ start: '16:00', end: '01:15' }],
    5: [{ start: '16:00', end: '01:15' }],
    6: [{ start: '16:00', end: '01:15' }]
  };

  // Closing at 00:30 TW on Friday (2026-12-04 00:30 TW = 2026-12-03 16:30 UTC)
  // is during Thursday's 16:00-01:15 shift -> attributes to Thursday 2026-12-03
  const fri0030 = new Date('2026-12-03T16:30:00Z');
  const bizDate = getStoreBusinessDateStr(fri0030, yanxiansujiHours);
  assert.equal(bizDate, '2026-12-03');
  const closedVal = `closed:${bizDate}`;

  // Friday 15:59 TW -> still closed (autoOpenBeforeMinutes = 0)
  const fri1559 = new Date('2026-12-04T07:59:00Z');
  assert.equal(normalizeStoreStatus(closedVal, fri1559, yanxiansujiHours, 0), 'closed');

  // Friday 16:00 TW -> automatically reopens for Friday shift!
  const fri1600 = new Date('2026-12-04T08:00:00Z');
  assert.equal(normalizeStoreStatus(closedVal, fri1600, yanxiansujiHours, 0), 'open');

  // Closing at 01:20 TW (shortly after 01:15 wrap-up) still attributes to Thursday 2026-12-03
  const fri0120 = new Date('2026-12-03T17:20:00Z');
  assert.equal(getStoreBusinessDateStr(fri0120, yanxiansujiHours), '2026-12-03');

  // Closing at 03:30 TW (after overnight cleanup) still attributes to Thursday 2026-12-03
  const fri0330 = new Date('2026-12-03T19:30:00Z');
  assert.equal(getStoreBusinessDateStr(fri0330, yanxiansujiHours), '2026-12-03');

  // Closing at 00:30 TW Monday after Sunday's 16:00-00:00 shift attributes to Sunday 2026-12-06
  const mon0030 = new Date('2026-12-06T16:30:00Z');
  assert.equal(getStoreBusinessDateStr(mon0030, yanxiansujiHours), '2026-12-06');

  // Closing at 10:00 TW Friday (deciding to take Friday off) attributes to Friday 2026-12-04
  const fri1000 = new Date('2026-12-04T02:00:00Z');
  assert.equal(getStoreBusinessDateStr(fri1000, yanxiansujiHours), '2026-12-04');
  assert.equal(normalizeStoreStatus('closed:2026-12-04', fri1600, yanxiansujiHours, 0), 'closed');
  const sat1600 = new Date('2026-12-05T08:00:00Z');
  assert.equal(normalizeStoreStatus('closed:2026-12-04', sat1600, yanxiansujiHours, 0), 'open');
});

test('store_status updates support closed with auto-date stamp and auto-reopening next day', async t => {
  const f = await fixture(t);
  const tenant = f.context('a');
  const url = 'https://api.test/api/config?tenant_id=a';
  const repo = createTenantRepository(f.env.DB, f.env.ORDER_STATE, f.env);

  // 1. Setting 'closed' appends current Taiwan date stamp
  const rClosed = await updateConfig(new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeStatus: 'closed' })
  }), f.env, tenant);
  assert.equal(rClosed.status, 200, await rClosed.text());

  const row = await f.DB.prepare("SELECT store_status FROM tenant_config WHERE tenant_id='a'").first();
  const todayTw = getTaiwanDateStr();
  assert.equal(row.store_status, `closed:${todayTw}`);

  // getTenantContext and getConfig report 'closed' today
  assert.equal((await repo.getTenantContext('a')).storeStatus, 'closed');
  assert.equal((await (await getConfig(new Request(url), f.env, tenant)).json()).storeStatus, 'closed');

  // 2. If closed date is in the past, it automatically evaluates to 'open'
  await f.apply("UPDATE tenant_config SET store_status='closed:2026-11-01' WHERE tenant_id='a';");
  await repo.invalidateCache('a');
  assert.equal((await repo.getTenantContext('a')).storeStatus, 'open');
  assert.equal((await (await getConfig(new Request(url), f.env, tenant)).json()).storeStatus, 'open');

  // 3. Paused remains paused
  const rPaused = await updateConfig(new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeStatus: 'paused' })
  }), f.env, tenant);
  assert.equal(rPaused.status, 200);
  assert.equal((await repo.getTenantContext('a')).storeStatus, 'paused');

  // 4. Update autoOpenBeforeMinutes
  const rAutoOpen = await updateConfig(new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoOpenBeforeMinutes: 30 })
  }), f.env, tenant);
  assert.equal(rAutoOpen.status, 200);

  const cfg = await (await getConfig(new Request(url), f.env, tenant)).json();
  assert.equal(cfg.autoOpenBeforeMinutes, 30);

  // 5. Invalid status returns 400
  const rInvalid = await updateConfig(new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeStatus: 'holiday' })
  }), f.env, tenant);
  assert.equal(rInvalid.status, 400);

  // 6. getConfig & updateConfig expose rawStoreStatus; KV caches re-evaluate expired closed dates
  const rClosedAgain = await updateConfig(new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeStatus: 'closed' })
  }), f.env, tenant);
  assert.equal(rClosedAgain.status, 200);
  const closedBody = await rClosedAgain.json();
  assert.equal(closedBody.storeStatus, 'closed');
  assert.ok(String(closedBody.rawStoreStatus || '').startsWith('closed:'));

  const cfgClosed = await (await getConfig(new Request(url), f.env, tenant)).json();
  assert.equal(cfgClosed.storeStatus, 'closed');
  assert.ok(String(cfgClosed.rawStoreStatus || '').startsWith('closed:'));

  // Populate config_cache, bootstrap, and marketplace KV caches with an expired closed date
  await f.apply("UPDATE tenant_config SET store_status='closed:2026-11-01', store_address='Test Addr' WHERE tenant_id='a';");
  await f.env.ORDER_STATE.put('tenant:a:config_cache', JSON.stringify({
    tenantId: 'a',
    brandName: 'Fixture A',
    operatingHours: null,
    autoOpenBeforeMinutes: 60,
    storeStatus: 'closed',
    rawStoreStatus: 'closed:2026-11-01',
    features: [],
    quickReplies: [],
    defaultPassword: '1234',
    locale: 'zh-TW',
    lineChannelToken: '',
    lineChannelSecret: null,
    liffId: '',
    liffUrl: '',
    groqApiKey: null,
    groqModel: 'openai/gpt-oss-20b',
    openrouterApiKey: null,
    openrouterModel: 'google/gemma-4-26b-a4b-it:free',
    aiOrderRedirectEnabled: true,
    storeAddress: 'Test Addr',
    googleSheetsUrl: null
  }));
  assert.equal((await repo.getTenantContext('a')).storeStatus, 'open');

  // Legacy config_cache without rawStoreStatus and frozen 'closed' bypasses stale cache
  await f.env.ORDER_STATE.put('tenant:a:config_cache', JSON.stringify({
    tenantId: 'a',
    brandName: 'Fixture A',
    operatingHours: null,
    autoOpenBeforeMinutes: 60,
    storeStatus: 'closed',
    features: [],
    quickReplies: [],
    defaultPassword: '1234',
    locale: 'zh-TW',
    lineChannelToken: '',
    lineChannelSecret: null,
    liffId: '',
    liffUrl: '',
    groqApiKey: null,
    groqModel: 'openai/gpt-oss-20b',
    openrouterApiKey: null,
    openrouterModel: 'google/gemma-4-26b-a4b-it:free',
    aiOrderRedirectEnabled: true,
    storeAddress: 'Test Addr',
    googleSheetsUrl: null
  }));
  assert.equal((await repo.getTenantContext('a')).storeStatus, 'open');

  // Bootstrap KV HIT re-evaluates rawStoreStatus dynamically
  const isUnified = unifiedMenuEnabled(f.env);
  const bootstrapKey = isUnified ? 'tenant:a:bootstrap:v2' : 'tenant:a:bootstrap';
  const orderDetailVer = detailWrites(f.env) ? 1 : 0;
  await f.env.ORDER_STATE.put(bootstrapKey, JSON.stringify({
    bootstrapVersion: BOOTSTRAP_VERSION,
    menuComplete: true,
    unifiedMenu: isUnified,
    orderDetailVersion: orderDetailVer,
    tenant: {
      id: 'a',
      brandName: 'Fixture A',
      operatingHours: null,
      parsedHours: {},
      storeAddress: 'Test Addr',
      deliveryPolicy: null,
      allowScheduledPickup: true,
      allowDineIn: true,
      dineInTables: [],
      features: [],
      storeStatus: 'closed',
      rawStoreStatus: 'closed:2026-11-01',
      autoOpenBeforeMinutes: 60,
      liffId: null,
      liffUrl: null,
      locale: 'zh-TW'
    },
    catalog: [],
    modifiers: []
  }));
  const bootHit = await getTenantBootstrap(new Request('https://api.test/api/bootstrap?tenant_id=a'), f.env);
  assert.equal(bootHit.headers.get('X-Cache'), 'HIT');
  const bootHitBody = await bootHit.json();
  assert.equal(bootHitBody.tenant.storeStatus, 'open');

  // Legacy bootstrap KV entry without rawStoreStatus and frozen 'closed' misses and refreshes from D1
  await f.env.ORDER_STATE.put(bootstrapKey, JSON.stringify({
    bootstrapVersion: BOOTSTRAP_VERSION,
    menuComplete: true,
    unifiedMenu: isUnified,
    orderDetailVersion: orderDetailVer,
    tenant: {
      id: 'a',
      brandName: 'Fixture A',
      operatingHours: null,
      parsedHours: {},
      storeAddress: 'Test Addr',
      deliveryPolicy: null,
      allowScheduledPickup: true,
      allowDineIn: true,
      dineInTables: [],
      features: [],
      storeStatus: 'closed',
      autoOpenBeforeMinutes: 60,
      liffId: null,
      liffUrl: null,
      locale: 'zh-TW'
    },
    catalog: [],
    modifiers: []
  }));
  const bootLegacy = await getTenantBootstrap(new Request('https://api.test/api/bootstrap?tenant_id=a'), f.env);
  assert.equal(bootLegacy.headers.get('X-Cache'), 'MISS');
  const bootLegacyBody = await bootLegacy.json();
  assert.equal(bootLegacyBody.tenant.storeStatus, 'open');

  // Marketplace re-evaluates rawStoreStatus on both MISS and KV HIT
  await f.env.ORDER_STATE.delete('marketplace:tenants_catalog');
  const mktMiss = await getMarketplaceTenants(new Request('https://api.test/api/marketplace/tenants'), f.env);
  assert.equal(mktMiss.headers.get('X-Cache'), 'MISS');
  const mktMissBody = await mktMiss.json();
  const mktTenantA = mktMissBody.data.find(x => x.tenantId === 'a');
  assert.equal(mktTenantA.storeStatus, 'open');

  const mktHit = await getMarketplaceTenants(new Request('https://api.test/api/marketplace/tenants'), f.env);
  assert.equal(mktHit.headers.get('X-Cache'), 'HIT');
  const mktHitBody = await mktHit.json();
  assert.equal(mktHitBody.data.find(x => x.tenantId === 'a').storeStatus, 'open');
});

test('LIFF checkout and POS helpers resolve auto-reopen without mutating rawStoreStatus', () => {
  const root = path.resolve(__dirname, '..');
  const clientCoreSrc = fs.readFileSync(path.join(root, 'js/client-core.js'), 'utf8');
  const clientCheckoutSrc = fs.readFileSync(path.join(root, 'js/client-checkout.js'), 'utf8');
  const ordersSettingsSrc = fs.readFileSync(path.join(root, 'js/orders-settings.js'), 'utf8');

  const overnightHours = {
    0: [{ start: '16:00', end: '01:00' }],
    1: [{ start: '16:00', end: '01:00' }],
    2: [{ start: '16:00', end: '01:00' }],
    3: [{ start: '16:00', end: '01:00' }],
    4: [{ start: '16:00', end: '01:00' }],
    5: [{ start: '16:00', end: '01:00' }],
    6: [{ start: '16:00', end: '01:00' }]
  };

  const clientCtx = vm.createContext({
    console, Date, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Intl, URLSearchParams,
    location: { search: '?tenant=yanxiansuji', hostname: 'order.blabfood.app', pathname: '/' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      documentElement: { style: { setProperty: () => {} }, classList: { add: () => {}, remove: () => {}, toggle: () => {} } }
    },
    window: {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout: () => {},
    addEventListener: () => {}
  });
  clientCtx.window = clientCtx;
  vm.runInContext(clientCoreSrc, clientCtx);
  vm.runInContext(clientCheckoutSrc, clientCtx);

  clientCtx.storeConfig = {
    rawStoreStatus: 'closed:2026-12-05',
    storeStatus: 'closed',
    autoOpenBeforeMinutes: 0,
    operatingHours: overnightHours
  };
  const activeCfg = clientCtx.getActiveStoreConfig();
  assert.equal(activeCfg.rawStoreStatus, 'closed:2026-12-05');
  assert.equal(clientCtx.resolveStoreStatus(clientCtx.storeConfig, new Date('2026-12-06T07:59:00Z')), 'closed');
  assert.equal(clientCtx.resolveStoreStatus(clientCtx.storeConfig, new Date('2026-12-06T08:00:00Z')), 'open');
  assert.equal(clientCtx.storeConfig.rawStoreStatus, 'closed:2026-12-05');

  const elements = {
    'store-status-btn': { className: '', classList: { toggle: () => {}, add: () => {}, remove: () => {} } },
    'store-status-label': { innerText: '' }
  };
  const posCtx = vm.createContext({
    console, Date, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Intl, URLSearchParams,
    location: { search: '?tenant=yanxiansuji', hostname: 'pos.blabfood.app', pathname: '/orders.html' },
    document: {
      getElementById: id => elements[id] || null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    },
    window: {},
    t: k => k,
    getTenantIdFromUrl: () => 'yanxiansuji',
    WORKER_BASE: 'https://api.test',
    addEventListener: () => {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout: () => {}
  });
  posCtx.window = posCtx;
  vm.runInContext(ordersSettingsSrc, posCtx);
  vm.runInContext('storeOperatingHours = ' + JSON.stringify(overnightHours) + '; currentAutoOpenBeforeMinutes = 0;', posCtx);
  posCtx.renderStoreStatusUI('closed:2026-11-01');
  assert.equal(vm.runInContext('currentStoreStatus', posCtx), 'open');
  assert.equal(elements['store-status-label'].innerText, 'statusOpen');
});
