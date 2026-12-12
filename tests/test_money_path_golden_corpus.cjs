const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../benmi-worker-official/node_modules/typescript');

if (!require.extensions['.ts']) {
  require.extensions['.ts'] = (module, file) =>
    module._compile(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
        },
      }).outputText,
      file
    );
}

const { fixture: menuFixture } = require('./helpers/option-groups.cjs');
const { writeDetailedOrder } = require('../benmi-worker-official/src/modules/order-detail-write.ts');
const { readDetail } = require('../benmi-worker-official/src/modules/order-detail.ts');
const { normalizeBootstrapCatalog } = require('../frontend/apps/client-order/core/catalog-normalizer.ts');
const {
  createEmptyCartState,
  addCartItem,
  setPortionSelection,
  setPortionNote,
  setOrderSelection,
} = require('../frontend/apps/client-order/core/cart-engine.ts');
const { createPricingBridge } = require('../frontend/apps/client-order/core/pricing-bridge.ts');
const { serializeDetailedOrderPayload } = require('../frontend/apps/client-order/core/wire-serializer.ts');

async function loadRealWasm() {
  const wasmModule = await import('../wasm/pricing-engine/pricing_wasm.js');
  const wasmBytes = fs.readFileSync(path.resolve(__dirname, '../wasm/pricing-engine/pricing_wasm_bg.wasm'));
  await wasmModule.default(wasmBytes);
  assert.equal(wasmModule.is_wasm_ready(), true);
  return wasmModule;
}

function goldenFixture() {
  const f = menuFixture();
  f.db.exec(`ALTER TABLE menu_categories ADD COLUMN pricing_rules TEXT;
    ALTER TABLE menu_items ADD COLUMN max_per_order INTEGER;
    CREATE TABLE orders(key TEXT PRIMARY KEY,order_id TEXT,display_key TEXT,business_date TEXT,uuid TEXT,
    tenant_id TEXT,user_id TEXT,customer_name TEXT,pickup_time TEXT,status TEXT,total_amount REAL,order_content TEXT,
    reason TEXT,note TEXT,dining_option TEXT,table_number TEXT,table_id TEXT,round_count INTEGER DEFAULT 1,last_appended_at TEXT,
    created_at TEXT,updated_at TEXT,is_modified INTEGER DEFAULT 0);
    CREATE TABLE restaurant_tables(id TEXT PRIMARY KEY,tenant_id TEXT,label TEXT,is_active INTEGER DEFAULT 1);
    INSERT INTO restaurant_tables VALUES ('tbl_1', 'a', 'A1', 1);
    CREATE UNIQUE INDEX order_uuid ON orders(tenant_id,uuid);
    CREATE TABLE tenant_lifecycle(tenant_id TEXT PRIMARY KEY,state TEXT);
    INSERT INTO tenant_lifecycle VALUES('a','active');
    CREATE TABLE daily_order_counters(tenant_id TEXT,order_date TEXT,dining_option TEXT,last_seq INTEGER,PRIMARY KEY(tenant_id,order_date,dining_option));
    CREATE TABLE pending_actions(tenant_id TEXT,order_key TEXT);
  `);
  for (const name of ['0032_create_order_items.sql', '0065_line_order_receipts.sql', '0069_order_detail_snapshots.sql', '0099_order_delivery_details.sql']) {
    f.db.exec(fs.readFileSync('benmi-worker-official/migrations/' + name, 'utf8'));
  }

  // Seed rich multi-feature catalog: bundle category + required/optional item groups + order customization + sub-options
  f.db.exec(`
    INSERT INTO menu_categories (id, tenant_id, name, slug, pricing_rules)
    VALUES ('cat_bundle', 'a', 'Drinks Bundle', 'drinks', '{"bundle_qty":2,"bundle_price":90}');
    INSERT INTO menu_items (id, tenant_id, category_id, name, price, out_of_stock_until)
    VALUES
      ('a_drink_1', 'a', 'cat_bundle', 'Milk Tea', 60, NULL),
      ('a_drink_2', 'a', 'cat_bundle', 'Green Tea', 50, NULL);

    INSERT INTO modifier_groups (id, tenant_id, name, scope, selection_type, is_required, min_selection, max_selection)
    VALUES
      ('grp_size', 'a', 'Size', 'item', 'single', 1, 1, 1),
      ('grp_toppings', 'a', 'Toppings', 'item', 'multiple', 0, 0, 3),
      ('grp_bag', 'a', 'Bag', 'order', 'single', 0, 0, 1);

    INSERT INTO modifier_options (id, tenant_id, group_id, name, price, is_default, sub_options_json)
    VALUES
      ('opt_m', 'a', 'grp_size', 'Medium', 0, 1, '[]'),
      ('opt_l', 'a', 'grp_size', 'Large', 15, 0, '[]'),
      ('opt_boba', 'a', 'grp_toppings', 'Boba', 10, 0, '[]'),
      ('opt_pudding', 'a', 'grp_toppings', 'Pudding', 12, 0, '[]'),
      ('opt_bag_yes', 'a', 'grp_bag', 'Eco Bag', 3, 0, '[{"id":"sub_hot","name":"Hot Sleeve","price":2}]');

    INSERT INTO item_modifier_links (tenant_id, item_id, group_id, sort_order)
    VALUES
      ('a', 'a_drink_1', 'grp_size', 0),
      ('a', 'a_drink_1', 'grp_toppings', 1),
      ('a', 'a_drink_2', 'grp_size', 0),
      ('a', 'a_drink_2', 'grp_toppings', 1);
  `);

  const bootstrapShape = {
    menuCatalogRevision: 1,
    catalog: [
      {
        id: 'cat_main',
        slug: 'mains',
        name: 'Mains',
        items: [{ id: 'a_main', name: 'Main Dish', price: 100 }],
      },
      {
        id: 'cat_bundle',
        slug: 'drinks',
        name: 'Drinks Bundle',
        pricingRules: { bundle_qty: 2, bundle_price: 90 },
        items: [
          { id: 'a_drink_1', name: 'Milk Tea', price: 60, modifierGroups: ['grp_size', 'grp_toppings'] },
          { id: 'a_drink_2', name: 'Green Tea', price: 50, modifierGroups: ['grp_size', 'grp_toppings'] },
        ],
      },
    ],
    modifierGroups: [
      {
        id: 'grp_size',
        name: 'Size',
        scope: 'item',
        selectionType: 'single',
        minSelection: 1,
        maxSelection: 1,
        options: [
          { id: 'opt_m', name: 'Medium', priceDelta: 0, isDefault: true },
          { id: 'opt_l', name: 'Large', priceDelta: 15, isDefault: false },
        ],
      },
      {
        id: 'grp_toppings',
        name: 'Toppings',
        scope: 'item',
        selectionType: 'multiple',
        minSelection: 0,
        maxSelection: 3,
        options: [
          { id: 'opt_boba', name: 'Boba', priceDelta: 10 },
          { id: 'opt_pudding', name: 'Pudding', priceDelta: 12 },
        ],
      },
    ],
    customizations: [
      {
        id: 'grp_bag',
        key: 'grp_bag',
        title: 'Bag',
        type: 'radio',
        isRequired: false,
        options: [
          {
            id: 'opt_bag_yes',
            name: 'Eco Bag',
            price: 3,
            subOptions: [{ id: 'sub_hot', name: 'Hot Sleeve', price: 2 }],
          },
        ],
      },
    ],
  };

  Object.assign(f.env, { ORDER_DETAIL_READS: 'true', ORDER_DETAIL_WRITES: 'true' });
  return { f, bootstrapShape };
}

test('Golden Corpus: Rust WASM client quote matches authoritative D1 writeDetailedOrder with 0% price drift across all order types', async t => {
  const wasm = await loadRealWasm();
  const { f, bootstrapShape } = goldenFixture();
  t.after(() => f.db.close());

  const catalog = normalizeBootstrapCatalog(bootstrapShape);
  const pricingBridge = createPricingBridge(catalog, wasm);
  assert.equal(pricingBridge.ready, true);

  const scenarios = [
    {
      name: '1. Basic item takeaway',
      buildCart: () => addCartItem(createEmptyCartState(), 'a_main', { lineId: 'l1', quantity: 2 }),
      form: { diningOption: 'takeaway', pickupTime: '2026-12-12 13:30', customerName: 'Alice' },
      expectedTotal: 200,
    },
    {
      name: '2. Multi-portion with distinct options, notes, and category bundle discount',
      buildCart: () => {
        let c = createEmptyCartState();
        c = addCartItem(c, 'a_drink_1', { lineId: 'd1', quantity: 2 });
        c = setPortionNote(c, 'd1', 0, 'Less sugar');
        c = setPortionNote(c, 'd1', 1, 'Half ice');
        c = setPortionSelection(c, 'd1', 0, [
          {
            groupId: 'grp_size',
            groupLabelSnapshot: 'Size',
            items: [{ optionId: 'opt_l', labelSnapshot: 'Large', priceDelta: 15, quantity: 1, subOptions: [], childGroups: [] }],
          },
          {
            groupId: 'grp_toppings',
            groupLabelSnapshot: 'Toppings',
            items: [{ optionId: 'opt_boba', labelSnapshot: 'Boba', priceDelta: 10, quantity: 1, subOptions: [], childGroups: [] }],
          },
        ]);
        c = setPortionSelection(c, 'd1', 1, [
          {
            groupId: 'grp_size',
            groupLabelSnapshot: 'Size',
            items: [{ optionId: 'opt_m', labelSnapshot: 'Medium', priceDelta: 0, quantity: 1, subOptions: [], childGroups: [] }],
          },
        ]);
        return c;
      },
      // 2x 60 = 120, bundle discount = 30 -> 90 + Large(15) + Boba(10) = 115
      form: { diningOption: 'dine_in', tableNumber: 'A1', pickupTime: '', customerName: 'Bob' },
      expectedTotal: 115,
    },
    {
      name: '3. Cross-item category bundle + order-level customization with sub-option + delivery',
      buildCart: () => {
        let c = createEmptyCartState();
        c = addCartItem(c, 'a_drink_1', { lineId: 'd1', quantity: 1 });
        c = setPortionSelection(c, 'd1', 0, [
          {
            groupId: 'grp_size',
            groupLabelSnapshot: 'Size',
            items: [{ optionId: 'opt_m', labelSnapshot: 'Medium', priceDelta: 0, quantity: 1, subOptions: [], childGroups: [] }],
          },
        ]);
        c = addCartItem(c, 'a_drink_2', { lineId: 'd2', quantity: 1 });
        c = setPortionSelection(c, 'd2', 0, [
          {
            groupId: 'grp_size',
            groupLabelSnapshot: 'Size',
            items: [{ optionId: 'opt_m', labelSnapshot: 'Medium', priceDelta: 0, quantity: 1, subOptions: [], childGroups: [] }],
          },
          {
            groupId: 'grp_toppings',
            groupLabelSnapshot: 'Toppings',
            items: [{ optionId: 'opt_pudding', labelSnapshot: 'Pudding', priceDelta: 12, quantity: 1, subOptions: [], childGroups: [] }],
          },
        ]);
        c = setOrderSelection(c, {
          groupId: 'grp_bag',
          groupLabelSnapshot: 'Bag',
          items: [
            {
              optionId: 'opt_bag_yes',
              labelSnapshot: 'Eco Bag',
              priceDelta: 3,
              quantity: 1,
              subOptions: ['sub_hot'],
              childGroups: [],
            },
          ],
        });
        return c;
      },
      // 60 + 50 = 110 bundled to 90 + Pudding(12) + Bag(3) + Hot Sleeve(2) = 107
      form: {
        diningOption: 'delivery',
        pickupTime: '2026-12-12 14:00',
        customerName: 'Carol',
        deliveryDetails: { recipient: 'Carol', phone: '0912345678', address: '100 Main St' },
      },
      expectedTotal: 107,
    },
  ];

  const tenantCtx = { tenantId: 'a', allowDineIn: true, features: ['dine_in', 'delivery'] };

  for (const sc of scenarios) {
    const cart = sc.buildCart();
    const quote = pricingBridge.calculateCart(cart);
    assert.equal(quote.ok, true, `${sc.name}: WASM quote failed`);
    assert.equal(quote.total, sc.expectedTotal, `${sc.name}: unexpected WASM quote`);

    const wirePayload = serializeDetailedOrderPayload(
      cart,
      sc.form,
      { total: quote.total },
      { tenantId: 'a', operationId: cart.operationId, catalog }
    );

    const res = await writeDetailedOrder(f.env, 'a', wirePayload, 'create', undefined, tenantCtx);
    const body = await res.json();
    assert.equal(res.status, 200, `${sc.name}: server write failed: ${JSON.stringify(body)}`);
    assert.equal(body.total, quote.total, `${sc.name}: 0% price drift violation`);

    const stored = await readDetail(f.env, 'a', body.key);
    assert.equal(stored.snapshot.total, quote.total, `${sc.name}: stored snapshot mismatch`);

    // Verify idempotent replay returns identical key and does not create a duplicate order
    const replayRes = await writeDetailedOrder(f.env, 'a', wirePayload, 'create', undefined, tenantCtx);
    const replayBody = await replayRes.json();
    assert.equal(replayRes.status, 200);
    assert.equal(replayBody.idempotent, true);
    assert.equal(replayBody.key, body.key);
  }

  // Verify tampered expectedRoundTotal triggers 409 PRICE_MISMATCH and writes 0 extra rows
  const beforeCount = f.db.prepare('SELECT COUNT(*) AS c FROM orders WHERE tenant_id=?').get('a').c;
  assert.equal(beforeCount, scenarios.length);

  const tamperedCart = scenarios[0].buildCart();
  const tamperedPayload = {
    ...serializeDetailedOrderPayload(
      tamperedCart,
      scenarios[0].form,
      { total: 200 },
      { tenantId: 'a', operationId: tamperedCart.operationId, catalog }
    ),
    expectedRoundTotal: 1,
  };
  const mismatchRes = await writeDetailedOrder(f.env, 'a', tamperedPayload, 'create', undefined, tenantCtx);
  assert.equal(mismatchRes.status, 409);
  const mismatchBody = await mismatchRes.json();
  assert.equal(mismatchBody.code, 'PRICE_MISMATCH');
  assert.equal(mismatchBody.serverTotal, 200);
  const afterCount = f.db.prepare('SELECT COUNT(*) AS c FROM orders WHERE tenant_id=?').get('a').c;
  assert.equal(afterCount, beforeCount);
});
