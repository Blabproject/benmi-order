const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const ts = require('../benmi-worker-official/node_modules/typescript');

require.extensions['.ts'] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    file
  );

const {
  isAnalyticsChatEnabled,
  detectReplyLocale,
  executeAnalyticsTool,
  handleAnalyticsChat,
  handleAnalyticsChatSuggestions,
} = require('../benmi-worker-official/src/modules/analytics-chat.ts');
const { handleAdminRoute } = require('../benmi-worker-official/src/modules/admin.ts');
const { createTenantRepository } = require('../benmi-worker-official/src/repositories/tenant.repository.ts');

function createMockKv() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, val) {
      store.set(key, String(val));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function createAnalyticsFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE tenant_config (
      tenant_id TEXT PRIMARY KEY,
      brand_name TEXT NOT NULL,
      features TEXT DEFAULT '[]',
      analytics_chat_daily_quota INTEGER NOT NULL DEFAULT 50,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );

    CREATE TABLE tenant_lifecycle (
      tenant_id TEXT PRIMARY KEY,
      state TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE orders (
      key TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      status TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      dining_option TEXT DEFAULT 'takeaway',
      channel_id TEXT DEFAULT 'direct',
      channel_label TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_key TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      item_name TEXT NOT NULL,
      category_name TEXT,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      subtotal REAL NOT NULL,
      selected_options TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_key TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL
    );
  `);

  const kv = createMockKv();
  const env = {
    ADMIN_API_KEY: 'test_admin_key',
    ORDER_STATE: kv,
    DB: {
      prepare(sql) {
        const build = (params) => ({
          bind(...args) {
            return build(args);
          },
          async first() {
            return db.prepare(sql).get(...params) || null;
          },
          async all() {
            return { results: db.prepare(sql).all(...params) };
          },
          async run() {
            return { meta: { changes: db.prepare(sql).run(...params).changes } };
          },
        });
        return build([]);
      },
    },
  };

  return { db, env, kv };
}

test('isAnalyticsChatEnabled reads strictly from DB features array (zero env hardcoding)', () => {
  assert.equal(isAnalyticsChatEnabled({ tenantId: 'blab_demo', features: [] }), false);
  assert.equal(isAnalyticsChatEnabled(['reports']), false);
  assert.equal(isAnalyticsChatEnabled({ tenantId: 'any_store', features: ['ai_analytics_assistant'] }), true);
  assert.equal(isAnalyticsChatEnabled(['reports', 'ai_analytics_assistant']), true);
});

test('DB-driven package provisioning via PATCH /api/admin/tenants/:id/features', async () => {
  const { db, env, kv } = createAnalyticsFixture();
  db.exec(`
    INSERT INTO tenants (id, name) VALUES ('blab_demo', 'BLAB Demo'), ('benmi', 'Benmi');
    INSERT INTO tenant_config (tenant_id, brand_name, features, analytics_chat_daily_quota, is_active) VALUES
      ('blab_demo', 'BLAB Demo', '["reports"]', 50, 1),
      ('benmi', 'Benmi', '["reports"]', 50, 1);
  `);

  const repo = createTenantRepository(env.DB, kv, env);
  const beforeCtx = await repo.getTenantContext('blab_demo');
  assert.equal(isAnalyticsChatEnabled(beforeCtx), false);
  assert.equal(beforeCtx.analyticsChatDailyQuota, 50);

  // Grant package + custom daily quota via Admin API
  const patchReq = new Request('https://example.com/api/admin/tenants/blab_demo/features', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Key': 'test_admin_key',
    },
    body: JSON.stringify({
      add: ['ai_analytics_assistant'],
      analytics_chat_daily_quota: 2,
    }),
  });
  const patchRes = await handleAdminRoute(patchReq, env, '/api/admin/tenants/blab_demo/features');
  assert.equal(patchRes.status, 200);
  const patchBody = await patchRes.json();
  assert.deepEqual(patchBody.features, ['reports', 'ai_analytics_assistant']);
  assert.equal(patchBody.analytics_chat_daily_quota, 2);

  // TenantContext should reflect DB state immediately (KV cache invalidated by PATCH)
  const afterCtx = await repo.getTenantContext('blab_demo');
  assert.equal(isAnalyticsChatEnabled(afterCtx), true);
  assert.equal(afterCtx.analyticsChatDailyQuota, 2);

  // Other tenant remains disabled
  const otherCtx = await repo.getTenantContext('benmi');
  assert.equal(isAnalyticsChatEnabled(otherCtx), false);
});

test('handleAnalyticsChat enforces package entitlement and DB-configured daily quota', async () => {
  const { env } = createAnalyticsFixture();
  env.AI = { async run() { return { response: 'Doanh thu hôm nay là $0.' }; } };

  const blockedReq = new Request('https://example.com/api/analytics/chat?tenant_id=benmi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Doanh thu hôm nay' }),
  });

  const res = await handleAnalyticsChat(blockedReq, env, { tenantId: 'benmi', features: [] });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'ANALYTICS_CHAT_DISABLED');

  const sugReq = new Request('https://example.com/api/analytics/chat/suggestions?tenant_id=benmi');
  const sugRes = await handleAnalyticsChatSuggestions(sugReq, env, { tenantId: 'benmi', features: [] });
  assert.equal(sugRes.status, 403);

  // Tenant with package and DB daily quota = 2
  const allowedCtx = {
    tenantId: 'blab_demo',
    brandName: 'BLAB Demo',
    features: ['ai_analytics_assistant'],
    analyticsChatDailyQuota: 2,
  };
  for (let i = 0; i < 2; i++) {
    const okReq = new Request('https://example.com/api/analytics/chat?tenant_id=blab_demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Câu hỏi ${i + 1}`, locale: 'vi' }),
    });
    const okRes = await handleAnalyticsChat(okReq, env, allowedCtx);
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.quota_remaining_today, 1 - i);
  }

  // 3rd request hits DB-configured quota = 2
  const overReq = new Request('https://example.com/api/analytics/chat?tenant_id=blab_demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Câu hỏi 3', locale: 'vi' }),
  });
  const overRes = await handleAnalyticsChat(overReq, env, allowedCtx);
  assert.equal(overRes.status, 429);
  assert.equal((await overRes.json()).error, 'ANALYTICS_DAILY_QUOTA_EXCEEDED');
});

test('Semantic tools enforce strict tenant isolation and compute deterministic math', async () => {
  const { db, env } = createAnalyticsFixture();

  db.exec(`
    INSERT INTO orders VALUES
      ('b1', 'blab_demo', 'DONE', 200, 'dine_in', 'direct', '', '2026-11-20 04:00:00'),
      ('b2', 'blab_demo', 'PAID', 100, 'takeaway', 'qr_1', 'KTX A', '2026-11-20 05:00:00'),
      ('b3', 'blab_demo', 'CANCELLED', 150, 'takeaway', 'direct', '', '2026-11-20 05:30:00'),
      ('b_prev', 'blab_demo', 'DONE', 150, 'takeaway', 'direct', '', '2026-11-19 04:00:00'),
      ('other1', 'other_store', 'DONE', 9999, 'dine_in', 'direct', '', '2026-11-20 04:00:00');

    INSERT INTO order_items (order_key, tenant_id, item_name, category_name, quantity, unit_price, subtotal, selected_options, created_at) VALUES
      ('b1', 'blab_demo', 'Bánh Mì Đặc Biệt', 'Bánh Mì', 2, 100, 200, '[{"choice":"Ít cay"}]', '2026-11-20 04:00:00'),
      ('b2', 'blab_demo', 'Trà Đào', 'Đồ Uống', 2, 50, 100, '[]', '2026-11-20 05:00:00'),
      ('other1', 'other_store', 'Món Bí Mật', 'Secret', 99, 101, 9999, '[]', '2026-11-20 04:00:00');

    INSERT INTO payments VALUES
      ('pay1', 'blab_demo', 'b2', 100, 'PAID'),
      ('pay_other', 'other_store', 'other1', 9999, 'PAID');
  `);

  const summary = await executeAnalyticsTool('blab_demo', env, 'get_sales_summary', {
    tenant_id: 'other_store',
    start_date: '2026-11-20',
    end_date: '2026-11-20',
    group_by: 'dining_option',
  });
  assert.equal(summary.totalRevenue, 300);
  assert.equal(summary.completedOrders, 2);
  assert.equal(summary.cancelledOrders, 1);
  assert.equal(summary.cancelRatePct, 33.3);
  assert.equal(summary.avgOrderValue, 150);
  assert.equal(summary.breakdown.length, 2);

  const items = await executeAnalyticsTool('blab_demo', env, 'get_item_rankings', {
    tenant_id: 'other_store',
    start_date: '2026-11-20',
    end_date: '2026-11-20',
    sort_by: 'revenue',
    limit: 5,
    include_options: true,
  });
  assert.equal(items.items.length, 2);
  assert.equal(items.items[0].itemName, 'Bánh Mì Đặc Biệt');
  assert.equal(items.items.some((x) => x.itemName === 'Món Bí Mật'), false);

  const cmp = await executeAnalyticsTool('blab_demo', env, 'compare_periods', {
    current_start: '2026-11-20',
    current_end: '2026-11-20',
    previous_start: '2026-11-19',
    previous_end: '2026-11-19',
  });
  assert.equal(cmp.current.totalRevenue, 300);
  assert.equal(cmp.previous.totalRevenue, 150);
  assert.equal(cmp.delta.revenue_diff, 150);
  assert.equal(cmp.delta.revenue_pct, 100);

  const cmpZero = await executeAnalyticsTool('blab_demo', env, 'compare_periods', {
    current_start: '2026-11-20',
    current_end: '2026-11-20',
    previous_start: '2026-11-10',
    previous_end: '2026-11-10',
  });
  assert.equal(cmpZero.delta.revenue_pct, null);

  const hourly = await executeAnalyticsTool('blab_demo', env, 'get_hourly_traffic', {
    start_date: '2026-11-20',
    end_date: '2026-11-20',
  });
  assert.equal(hourly.peakHours[0].hour, 12);
  assert.equal(hourly.hourlySeries.length, 2);

  const pay = await executeAnalyticsTool('blab_demo', env, 'get_payment_breakdown', {
    start_date: '2026-11-20',
    end_date: '2026-11-20',
  });
  assert.equal(pay.totalAmount, 300);
  assert.equal(pay.methods.find((m) => m.method === 'cash_or_other').totalAmount, 200);
  assert.equal(pay.methods.find((m) => m.method === 'line_pay').totalAmount, 100);
});

test('handleAnalyticsChat executes multi-step tool calling loop and persists KV history', async () => {
  const { db, env, kv } = createAnalyticsFixture();
  db.exec(`
    INSERT INTO orders VALUES
      ('b1', 'blab_demo', 'DONE', 240, 'dine_in', 'direct', '', '2026-11-20 04:00:00');
    INSERT INTO order_items (order_key, tenant_id, item_name, category_name, quantity, unit_price, subtotal, selected_options, created_at) VALUES
      ('b1', 'blab_demo', 'Phở Bò', 'Món chính', 2, 120, 240, '[]', '2026-11-20 04:00:00');
  `);

  let aiCallCount = 0;
  env.AI = {
    async run(_model, payload) {
      aiCallCount += 1;
      if (aiCallCount === 1) {
        return {
          response: '',
          tool_calls: [
            {
              id: 'tc_1',
              name: 'get_item_rankings',
              arguments: { start_date: '2026-11-20', end_date: '2026-11-20', limit: 5 },
            },
          ],
        };
      }
      const hasToolMsg = payload.messages.some((m) => m.role === 'tool');
      assert.equal(hasToolMsg, true);
      return {
        response: 'Ngày 20/11 món bán chạy nhất là Phở Bò với 2 phần, doanh thu $240.',
      };
    },
  };

  const req = new Request('https://example.com/api/analytics/chat?tenant_id=blab_demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session_id: 'sess_test',
      message: 'Ngày 20/11 món nào bán chạy nhất?',
      locale: 'vi',
    }),
  });

  const res = await handleAnalyticsChat(req, env, {
    tenantId: 'blab_demo',
    brandName: 'BLAB Demo',
    locale: 'vi',
    features: ['ai_analytics_assistant'],
    analyticsChatDailyQuota: 50,
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.tools_used, ['get_item_rankings']);
  assert.equal(body.highlights.length, 1);
  assert.equal(body.highlights[0].value, 'Phở Bò');
  assert.match(body.reply, /Phở Bò/);

  const savedHist = JSON.parse(await kv.get('analytics:chat:blab_demo:sess_test'));
  assert.equal(savedHist.length, 2);
  assert.equal(savedHist[0].role, 'user');
  assert.equal(savedHist[1].role, 'assistant');
});

test('detectReplyLocale matches user message language and prompt enforces read-only refusal', async () => {
  assert.equal(detectReplyLocale('Tìm món đang hot', 'zh-TW'), 'vi');
  assert.equal(detectReplyLocale('Bạn có thể giúp tôi sửa tên món được không', 'zh-TW'), 'vi');
  assert.equal(detectReplyLocale('今天熱銷前5名是什麼？', 'vi'), 'zh-TW');
  assert.equal(detectReplyLocale('Top 5?', 'zh-TW'), 'zh-TW');

  const { env } = createAnalyticsFixture();
  let capturedSystemPrompt = '';
  env.AI = {
    async run(_model, payload) {
      capturedSystemPrompt = payload.messages[0]?.content || '';
      return {
        response: 'Xin lỗi, việc chỉnh sửa tên món nằm ngoài quyền hạn của tôi.',
      };
    },
  };

  const req = new Request('https://example.com/api/analytics/chat?tenant_id=bsc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session_id: 'sess_refusal',
      message: 'Bạn có thể giúp tôi sửa tên món được không',
      locale: 'zh-TW',
    }),
  });

  const res = await handleAnalyticsChat(req, env, {
    tenantId: 'bsc',
    brandName: '干城鹹水雞',
    locale: 'zh-TW',
    features: ['ai_analytics_assistant'],
    analyticsChatDailyQuota: 50,
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.tools_used, []);
  assert.deepEqual(body.highlights, []);
  assert.match(capturedSystemPrompt, /natural Vietnamese/);
  assert.match(capturedSystemPrompt, /OUT-OF-SCOPE \/ WRITE REQUESTS/);
});
