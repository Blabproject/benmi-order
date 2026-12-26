const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./helpers/staff-ordering.cjs');
const {
  hashPowerUserPassword,
  verifyPowerUserPassword,
  constantTimeEqualHex,
  POWER_USER_AUTH_ID,
} = require('../benmi-worker-official/src/modules/power-user-auth.ts');
const { handlePosSessionRoute, requirePosSessionIfEnabled } = require('../benmi-worker-official/src/modules/pos-session.ts');
const { handleAuth, handleAuthChange } = require('../benmi-worker-official/src/modules/auth.ts');
const { verifyStaffSession } = require('../benmi-worker-official/src/modules/staff.ts');

const MIGRATION_0115 = fs.readFileSync(
  path.resolve(__dirname, '../benmi-worker-official/migrations/0115_pos_power_user_auth.sql'),
  'utf8'
);

const POWER_PASS = 'BlabPowerUser!2026';

async function setupPowerUserFixture(t, { password = POWER_PASS, isEnabled = 1 } = {}) {
  const f = await fixture(t);
  // schemaTrueFixture() already runs all migrations (including 0115_pos_power_user_auth.sql)
  const hasPowerTable = await f.DB.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='platform_power_user_auth'`
  ).bind().first();
  if (!hasPowerTable) {
    await f.apply(MIGRATION_0115);
  }
  await f.apply(`
    CREATE TABLE IF NOT EXISTS payment_rate_limits (
      scope TEXT PRIMARY KEY,
      window INTEGER NOT NULL,
      count INTEGER NOT NULL
    );
  `);
  if (password) {
    const { hashHex, saltHex, iterations } = await hashPowerUserPassword(password);
    await f.DB.prepare(
      `INSERT INTO platform_power_user_auth
         (id, password_hash, password_salt, hash_iterations, hash_version, is_enabled, updated_by)
       VALUES (?, ?, ?, ?, 1, ?, 'admin@blabfood.app')`
    ).bind(POWER_USER_AUTH_ID, hashHex, saltHex, iterations, isEnabled).run();
  }
  return f;
}

function posLogin(f, pin, tenant = 'a', ip = '203.0.113.10') {
  return handlePosSessionRoute(
    new Request(`https://local.test/api/pos/session?tenant_id=${tenant}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': ip,
        'User-Agent': 'PowerUserTest/1.0',
      },
      body: JSON.stringify({ pin, tenant_id: tenant }),
    }),
    f.env,
    '/api/pos/session',
    f.context(tenant)
  );
}

test('PBKDF2 hashing, verification, and constant-time comparison work properly', async () => {
  const h1 = await hashPowerUserPassword(POWER_PASS);
  const h2 = await hashPowerUserPassword(POWER_PASS);
  assert.notEqual(h1.saltHex, h2.saltHex, 'each hash should use a random salt');
  assert.equal(await verifyPowerUserPassword(POWER_PASS, h1.saltHex, h1.hashHex, h1.iterations), true);
  assert.equal(await verifyPowerUserPassword('WrongPassword!123', h1.saltHex, h1.hashHex, h1.iterations), false);
  assert.equal(constantTimeEqualHex(h1.hashHex, h1.hashHex), true);
  assert.equal(constantTimeEqualHex(h1.hashHex, h2.hashHex), false);
  assert.equal(constantTimeEqualHex('abcd', 'ab'), false);
});

test('POST /api/pos/session allows Power User login with 4h TTL and writes audit log', async t => {
  const f = await setupPowerUserFixture(t);
  const before = Date.now();
  const res = await posLogin(f, POWER_PASS, 'a');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.auth_mode, 'power_user');
  assert.ok(body.token && body.token.length >= 32);

  const ttlMs = Date.parse(body.expires_at) - before;
  assert.ok(ttlMs > 3.9 * 3600 * 1000 && ttlMs < 4.1 * 3600 * 1000, `Expected ~4h TTL, got ${ttlMs}ms`);

  // GET /api/pos/session reports auth_mode = power_user
  const getRes = await handlePosSessionRoute(
    new Request('https://local.test/api/pos/session?tenant_id=a', {
      method: 'GET',
      headers: { Authorization: `Bearer ${body.token}` },
    }),
    f.env,
    '/api/pos/session',
    f.context('a')
  );
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.authenticated, true);
  assert.equal(getBody.auth_mode, 'power_user');

  // Audit log recorded
  const log = await f.DB.prepare(
    `SELECT event_type, tenant_id, endpoint, ip_address, success FROM pos_power_user_audit_logs ORDER BY id DESC LIMIT 1`
  ).bind().first();
  assert.equal(log.event_type, 'login_success');
  assert.equal(log.tenant_id, 'a');
  assert.equal(log.endpoint, '/api/pos/session');
  assert.equal(log.ip_address, '203.0.113.10');
  assert.equal(log.success, 1);

  // Power User token works for POS protected route
  const posCtx = { ...f.context('a'), features: ['pos_web_login'] };
  const posReq = new Request('https://local.test/api/orders?tenant_id=a', {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  assert.equal(await requirePosSessionIfEnabled(posReq, f.env, posCtx, { allowPowerUser: true }), null);

  // Power User token is REJECTED by Staff App (default allowPowerUser = false)
  assert.equal(await verifyStaffSession(posReq, f.env, 'a'), null);
  const staffErr = await requirePosSessionIfEnabled(posReq, f.env, posCtx, { allowPowerUser: false });
  assert.equal(staffErr.status, 401);
});

test('POST /api/auth accepts Power User password while GET /api/auth rejects it', async t => {
  const f = await setupPowerUserFixture(t);
  const postRes = await handleAuth(
    new Request('https://local.test/api/auth?tenant_id=a', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.5' },
      body: JSON.stringify({ password: POWER_PASS, tenant_id: 'a' }),
    }),
    f.env,
    undefined,
    f.context('a')
  );
  assert.equal(postRes.status, 200);
  const postBody = await postRes.json();
  assert.equal(postBody.ok, true);
  assert.equal(postBody.auth_mode, 'power_user');

  const getRes = await handleAuth(
    new Request(`https://local.test/api/auth?tenant_id=a&pw=${encodeURIComponent(POWER_PASS)}`, {
      method: 'GET',
    }),
    f.env,
    undefined,
    f.context('a')
  );
  assert.equal(getRes.status, 401);
});

test('Store PIN change rejects Power User password and preserves active Power User session', async t => {
  const f = await setupPowerUserFixture(t);
  const loginRes = await posLogin(f, POWER_PASS, 'a');
  const { token: powerToken } = await loginRes.json();

  // Power user password cannot be used as current PIN to change store PIN
  const badChange = await handleAuthChange(
    new Request('https://local.test/api/auth/change?tenant_id=a', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current: POWER_PASS, newPassword: '5678', tenant_id: 'a' }),
    }),
    f.env,
    f.context('a')
  );
  assert.equal(badChange.status, 401);

  // Store changing its own PIN revokes store_pin sessions, NOT power_user session
  const goodChange = await handleAuthChange(
    new Request('https://local.test/api/auth/change?tenant_id=a', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current: '1234', newPassword: '5678', tenant_id: 'a' }),
    }),
    f.env,
    f.context('a')
  );
  assert.equal(goodChange.status, 200);

  const staffReq = new Request('https://local.test/api/orders?tenant_id=a', {
    headers: { Authorization: `Bearer ${f.token}` },
  });
  assert.equal(await verifyStaffSession(staffReq, f.env, 'a', { allowPowerUser: true }), null);

  const powerReq = new Request('https://local.test/api/orders?tenant_id=a', {
    headers: { Authorization: `Bearer ${powerToken}` },
  });
  const verifiedPower = await verifyStaffSession(powerReq, f.env, 'a', { allowPowerUser: true });
  assert.ok(verifiedPower);
  assert.equal(verifiedPower.authMode, 'power_user');
});

test('Rotating hash_version or disabling kill-switch invalidates active Power User session immediately', async t => {
  const f = await setupPowerUserFixture(t);
  const { token } = await (await posLogin(f, POWER_PASS, 'a')).json();
  const req = new Request('https://local.test/api/orders?tenant_id=a', {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.ok(await verifyStaffSession(req, f.env, 'a', { allowPowerUser: true }));

  // Rotating hash_version immediately invalidates session
  await f.DB.prepare(
    `UPDATE platform_power_user_auth SET hash_version = hash_version + 1 WHERE id = ?`
  ).bind(POWER_USER_AUTH_ID).run();
  assert.equal(await verifyStaffSession(req, f.env, 'a', { allowPowerUser: true }), null);

  // Re-login with v2, then disable kill-switch
  const { token: token2 } = await (await posLogin(f, POWER_PASS, 'a')).json();
  const req2 = new Request('https://local.test/api/orders?tenant_id=a', {
    headers: { Authorization: `Bearer ${token2}` },
  });
  assert.ok(await verifyStaffSession(req2, f.env, 'a', { allowPowerUser: true }));

  await f.DB.prepare(
    `UPDATE platform_power_user_auth SET is_enabled = 0 WHERE id = ?`
  ).bind(POWER_USER_AUTH_ID).run();
  assert.equal(await verifyStaffSession(req2, f.env, 'a', { allowPowerUser: true }), null);
});

test('Global IP rate limit blocks brute-force Power User guesses across tenants', async t => {
  const f = await setupPowerUserFixture(t);
  const ip = '192.0.2.77';
  for (let i = 0; i < 10; i += 1) {
    const tenant = i % 2 === 0 ? 'a' : 'b';
    const res = await posLogin(f, `WrongPowerGuess_${i}_XYZ`, tenant, ip);
    assert.equal(res.status, 401);
  }
  const blocked = await posLogin(f, POWER_PASS, 'a', ip);
  assert.equal(blocked.status, 429);
  const body = await blocked.json();
  assert.equal(body.error, 'POS_LOGIN_RATE_LIMIT');
});

test('8-digit Power User password (e.g. 88888888) works when tenant uses a different store PIN', async t => {
  const f = await setupPowerUserFixture(t, { password: '88888888' });
  const res = await posLogin(f, '88888888', 'a');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.auth_mode, 'power_user');

  // If store PIN itself equals 88888888, store_pin takes precedence
  await f.env.ORDER_STATE.put('tenant:b:password', '88888888');
  const resStore = await posLogin(f, '88888888', 'b');
  assert.equal(resStore.status, 200);
  const bodyStore = await resStore.json();
  assert.equal(bodyStore.ok, true);
  assert.equal(bodyStore.auth_mode, 'store_pin');
});
