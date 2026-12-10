const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadOrdersCore(ordersSequence) {
  let callIndex = 0;
  let alarmCount = 0;
  let alertUpdateCount = 0;
  const printedAppends = [];

  const sandbox = {
    console,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    AbortController,
    addEventListener: () => {},
    window: {},
    location: { hostname: 'staging.benmi.test', search: '?tenant_id=test-store', pathname: '/orders.html', hash: '' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      hidden: false,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    },
    WORKER_BASE: 'https://test.workers.dev',
    t: (k) => k,
    renderAll: () => {},
    isPosAuthLocked: () => false,
    checkStaffOrderingCapability: async () => {},
    startContinuousAlarm: () => { alarmCount += 1; },
    stopContinuousAlarm: () => {},
    updateNewAlert: () => { alertUpdateCount += 1; },
    PrinterService: {
      handleIncomingOrders: () => {},
      handleAppendedRounds: (list) => { printedAppends.push(...list); },
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({}),
    }),
  };
  sandbox.window = sandbox;
  sandbox.window.TakeawayPOS = { refresh: async () => {} };

  const code = fs.readFileSync(path.join(root, 'js/orders-core.js'), 'utf8');
  vm.runInNewContext(code, sandbox);

  // Override auth/fetch globals defined inside orders-core.js for isolated testing
  sandbox.isPosAuthLocked = () => false;
  sandbox.getTenantIdFromUrl = () => 'test-store';
  sandbox.renderAll = () => {};
  sandbox.posApiFetch = async (url) => {
    if (!String(url).includes('/api/orders')) {
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) };
    }
    const payload = ordersSequence[Math.min(callIndex, ordersSequence.length - 1)];
    callIndex += 1;
    return {
      ok: true,
      status: 200,
      headers: { get: () => `"v${callIndex}"` },
      json: async () => payload,
    };
  };

  return {
    sandbox,
    getAlarmCount: () => alarmCount,
    getAlertUpdateCount: () => alertUpdateCount,
    getPrintedAppends: () => printedAppends,
  };
}

test('accepting a managed add-on (roundCount 1 -> 2) does not re-alert or alarm POS', async () => {
  const { sandbox, getAlarmCount } = loadOrdersCore([
    [{ key: 'B001-T001', status: 'ACCEPTED', source: 'line', roundCount: 1, takeawayAddOnManaged: true }],
    [{ key: 'B001-T001', status: 'ACCEPTED', source: 'line', roundCount: 2, takeawayAddOnManaged: true }],
  ]);

  await sandbox.fetchOrders();
  assert.equal(getAlarmCount(), 0);
  assert.equal(sandbox.unacknowledgedAppends.size, 0);

  await sandbox.fetchOrders();
  assert.equal(getAlarmCount(), 0, 'managed add-on acceptance must not trigger second alarm');
  assert.equal(sandbox.unacknowledgedAppends.size, 0, 'managed add-on acceptance must not populate unacknowledgedAppends');
});

test('staff order add-on (roundCount 1 -> 2) does not alert POS but still triggers staff round auto-print', async () => {
  const { sandbox, getAlarmCount, getPrintedAppends } = loadOrdersCore([
    [{ key: 'B001-D001', status: 'ACCEPTED', source: 'staff', roundCount: 1, tableNumber: 'A1' }],
    [{ key: 'B001-D001', status: 'ACCEPTED', source: 'staff', roundCount: 2, tableNumber: 'A1' }],
  ]);

  await sandbox.fetchOrders();
  assert.equal(getAlarmCount(), 0);
  assert.equal(sandbox.unacknowledgedAppends.size, 0);

  await sandbox.fetchOrders();
  assert.equal(getAlarmCount(), 0, 'staff add-on must not trigger alarm');
  assert.equal(sandbox.unacknowledgedAppends.size, 0, 'staff add-on must not populate unacknowledgedAppends');
  assert.equal(getPrintedAppends().length, 1, 'staff add-on must still pass through to PrinterService.handleAppendedRounds');
  assert.equal(getPrintedAppends()[0].fromRound, 2);
  assert.equal(getPrintedAppends()[0].toRound, 2);
});

test('legacy unmanaged customer append (roundCount 1 -> 2) still alerts POS', async () => {
  const { sandbox, getAlarmCount } = loadOrdersCore([
    [{ key: 'B001-D002', status: 'ACCEPTED', source: 'line', roundCount: 1, tableNumber: 'B2' }],
    [{ key: 'B001-D002', status: 'ACCEPTED', source: 'line', roundCount: 2, tableNumber: 'B2' }],
  ]);

  await sandbox.fetchOrders();
  assert.equal(getAlarmCount(), 0);

  await sandbox.fetchOrders();
  assert.equal(getAlarmCount(), 1, 'legacy unmanaged customer append must still alarm');
  assert.equal(sandbox.unacknowledgedAppends.size, 1);
  assert.equal(sandbox.unacknowledgedAppends.get('B001-D002').round, 2);
});

test('TakeawayPOS.refresh queues a follow-up fetch when called while another refresh is in flight', async () => {
  let resolveFirstFetch;
  let fetchCount = 0;

  const sandbox = {
    console,
    AbortSignal,
    window: {
      location: { hash: '', pathname: '/orders.html', search: '?tenant_id=test-store' },
      history: { replaceState: () => {} },
      addEventListener: () => {},
      setInterval: () => {},
    },
    document: { hidden: false, getElementById: () => null },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    WORKER_BASE: 'https://test.workers.dev',
    getTenantIdFromUrl: () => 'test-store',
    t: (k) => k,
    renderAll: () => {},
    updateNewAlert: () => {},
    showToast: () => {},
    fetchOrders: async () => {},
    lastOrdersETag: '',
    fetch: async () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return new Promise((resolve) => {
          resolveFirstFetch = () => resolve({
            ok: true,
            status: 200,
            json: async () => ({
              requests: [{ id: 'addon-1', orderKey: 'B001-T001', state: 'PENDING' }],
            }),
          });
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          requests: [{ id: 'addon-1', orderKey: 'B001-T001', state: 'ACCEPTED' }],
        }),
      };
    },
  };

  const code = fs.readFileSync(path.join(root, 'js/orders-takeaway-add-ons.js'), 'utf8');
  vm.runInNewContext(code, sandbox);

  const first = sandbox.window.TakeawayPOS.refresh();
  const second = sandbox.window.TakeawayPOS.refresh();
  resolveFirstFetch();
  await Promise.all([first, second]);

  assert.equal(fetchCount, 2, 'second refresh call during in-flight refresh must trigger a follow-up fetch');
  assert.equal(sandbox.window.TakeawayPOS.pendingRequests().length, 0, 'post-decision refresh must clear PENDING add-on');
});
