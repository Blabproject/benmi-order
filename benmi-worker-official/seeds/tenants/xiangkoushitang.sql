-- ==============================================================================
-- Tenant Seed: xiangkoushitang (巷口食堂・百忍店)
-- Description: Initial menu catalog, unified option groups, and store config
-- Source: /Users/duccao/Desktop/xiangkoushitang.txt + LIFF URL (2026-12-24).
-- Target environment: Production (blab-db-production).
-- ONE-TIME LIVE PAYLOAD PER ENVIRONMENT. Plain INSERTs reject existing tenant/catalog IDs.
-- Do not replay over customer/POS edits. Use a scoped incremental patch for later changes.
-- Note: LINE channel access token is provisioned separately and omitted from versioned SQL.
--
-- Preflight decisions applied (per user instruction to resolve unclear items):
--   1. allow_scheduled_pickup = 1 (platform default; store can toggle in POS settings).
--   2. operating_hours normalized to structured weekly JSON (Asia/Taipei, Sun=0..Fri=5 10:30-19:30, Sat=6 closed).
--   3. mg_item_xks_main_addons (多加蛋 +15 / 加麵 +25 / 加泡菜 +30): optional multi-select
--      (selection_type='multiple', is_required=0, min=0, max=3, allow_repeats=0, auto_popup=0),
--      explicitly linked to all 17 noodle/tempura main items (xks_mn_01..xks_mn_17).
--   4. xks_sd_01 (肉燥飯套餐 $90): kept as standalone catalog item with no invented description or choices.
--   5. mg_item_xks_milk_m (加鮮奶 +10) & mg_item_xks_milk_l (加鮮奶 +20): optional toggleable add-on
--      (selection_type='multiple', is_required=0, min=0, max=1, allow_repeats=0, auto_popup=0),
--      linked to the 4 medium drinks (xks_dr_01_m..04_m) and 4 large drinks (xks_dr_01_l..04_l).
--   6. Visual menu image was not supplied directly; catalog is grounded in the extracted JSON payload.
--
-- Execution (from benmi-worker-official/):
--   node -e "require('./scripts/cloudflare-d1.cjs').executeD1File('blab-db-production', 'seeds/tenants/xiangkoushitang.sql', true, 'production')"
-- ==============================================================================

-- 1. Tenants Table (Triggers automatically create tenant_lifecycle state='active')
INSERT INTO tenants (id, name)
VALUES ('xiangkoushitang', '巷口食堂・百忍店');

-- 2. Tenant Config Table (LINE channel token is provisioned separately)
INSERT INTO tenant_config (
    tenant_id,
    brand_name,
    brand_color,
    store_address,
    operating_hours,
    delivery_policy,
    default_password,
    locale,
    allow_scheduled_pickup,
    allow_dine_in,
    store_status,
    liff_id,
    liff_url,
    order_prefix,
    features,
    ai_assistant_write_enabled,
    cuisine_type,
    is_marketplace_visible,
    is_active,
    latitude,
    longitude,
    groq_model,
    openrouter_model,
    customer_order_domain,
    legacy_liff_endpoint_url
) VALUES (
    'xiangkoushitang',
    '巷口食堂・百忍店',
    '#f59e0b',
    '新北市新店區百忍街10巷2號1樓',
    '{"0":[{"start":"10:30","end":"19:30"}],"1":[{"start":"10:30","end":"19:30"}],"2":[{"start":"10:30","end":"19:30"}],"3":[{"start":"10:30","end":"19:30"}],"4":[{"start":"10:30","end":"19:30"}],"5":[{"start":"10:30","end":"19:30"}],"6":[]}',
    '訂購專線：0981-240-373',
    '88888888',
    'zh-TW',
    1,
    1,
    'open',
    '2013398173-4LFX99HE',
    'https://liff.line.me/2013398173-4LFX99HE',
    'XKS',
    '["reports","flex_notifications","pos_web_login"]',
    1,
    'taiwanese',
    1,
    1,
    NULL,
    NULL,
    'openai/gpt-oss-20b',
    'google/gemma-4-26b-a4b-it:free',
    'blabfood',
    'https://benmi-order.pages.dev/?tenant_id=xiangkoushitang'
);

-- 3. Menu Categories (Unified Option Groups schema: applied_modifiers = '[]')
INSERT INTO menu_categories (
    id, tenant_id, name, short_name, slug, category_type, selection_type,
    is_required, min_selection, max_selection, sort_order,
    allow_customization, applied_modifiers
) VALUES
('cat_xks_noodles_and_mains', 'xiangkoushitang', '麵食主食',   '麵食',     'noodles-and-mains', 'catalog', 'single', 0, 0, 1, 1, 1, '[]'),
('cat_xks_rice_and_sides',    'xiangkoushitang', '飯食與小菜', '飯食小菜', 'rice-and-sides',    'catalog', 'single', 0, 0, 1, 2, 0, '[]'),
('cat_xks_drinks',            'xiangkoushitang', '飲料',       '飲料',     'drinks',            'catalog', 'single', 0, 0, 1, 3, 1, '[]');

-- 4. Menu Items (35 items across 3 categories)
INSERT INTO menu_items (
    id, tenant_id, category_id, name, price, description, badge_text, is_recommended, sort_order
) VALUES
-- 4.1 麵食主食 (17 items)
('xks_mn_01', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '甜不辣',         80,  NULL, '人氣推薦', 1,  1),
('xks_mn_02', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '甜不辣烏龍麵',   110, NULL, NULL,       0,  2),
('xks_mn_03', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '甜不辣王子麵',   100, NULL, NULL,       0,  3),
('xks_mn_04', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '甜不辣鍋燒意麵', 100, NULL, '人氣推薦', 1,  4),
('xks_mn_05', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '甜不辣雞絲麵',   100, NULL, NULL,       0,  5),
('xks_mn_06', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '菇菇烏龍麵',     110, NULL, NULL,       0,  6),
('xks_mn_07', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '菇菇王子麵',     100, NULL, NULL,       0,  7),
('xks_mn_08', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '菇菇鍋燒意麵',   100, NULL, NULL,       0,  8),
('xks_mn_09', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '菇菇雞絲麵',     100, NULL, NULL,       0,  9),
('xks_mn_10', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '肉片烏龍麵',     130, NULL, NULL,       0, 10),
('xks_mn_11', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '肉片王子麵',     120, NULL, NULL,       0, 11),
('xks_mn_12', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '肉片鍋燒意麵',   120, NULL, '人氣推薦', 1, 12),
('xks_mn_13', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '肉片雞絲麵',     120, NULL, NULL,       0, 13),
('xks_mn_14', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '海鮮烏龍麵',     140, NULL, NULL,       0, 14),
('xks_mn_15', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '海鮮王子麵',     130, NULL, NULL,       0, 15),
('xks_mn_16', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '海鮮鍋燒意麵',   130, NULL, '人氣推薦', 1, 16),
('xks_mn_17', 'xiangkoushitang', 'cat_xks_noodles_and_mains', '海鮮雞絲麵',     130, NULL, NULL,       0, 17),

-- 4.2 飯食與小菜 (10 items)
('xks_sd_01', 'xiangkoushitang', 'cat_xks_rice_and_sides', '肉燥飯套餐', 90, NULL, '人氣推薦', 1,  1),
('xks_sd_02', 'xiangkoushitang', 'cat_xks_rice_and_sides', '肉燥飯',     50, NULL, NULL,       0,  2),
('xks_sd_03', 'xiangkoushitang', 'cat_xks_rice_and_sides', '貢丸湯',     40, NULL, NULL,       0,  3),
('xks_sd_04', 'xiangkoushitang', 'cat_xks_rice_and_sides', '菜頭湯',     40, NULL, NULL,       0,  4),
('xks_sd_05', 'xiangkoushitang', 'cat_xks_rice_and_sides', '米血糕',     45, NULL, NULL,       0,  5),
('xks_sd_06', 'xiangkoushitang', 'cat_xks_rice_and_sides', '燙青菜',     45, NULL, NULL,       0,  6),
('xks_sd_07', 'xiangkoushitang', 'cat_xks_rice_and_sides', '滷油豆腐',   25, NULL, NULL,       0,  7),
('xks_sd_08', 'xiangkoushitang', 'cat_xks_rice_and_sides', '滷豆干',     25, NULL, NULL,       0,  8),
('xks_sd_09', 'xiangkoushitang', 'cat_xks_rice_and_sides', '滷蛋',       15, NULL, NULL,       0,  9),
('xks_sd_10', 'xiangkoushitang', 'cat_xks_rice_and_sides', '白飯',       20, NULL, NULL,       0, 10),

-- 4.3 飲料 (8 items: 4 drinks x 2 sizes)
('xks_dr_01_m', 'xiangkoushitang', 'cat_xks_drinks', '紅茶 (中杯)',   40, NULL, NULL,       0, 1),
('xks_dr_01_l', 'xiangkoushitang', 'cat_xks_drinks', '紅茶 (大杯)',   50, NULL, NULL,       0, 2),
('xks_dr_02_m', 'xiangkoushitang', 'cat_xks_drinks', '綠茶 (中杯)',   40, NULL, NULL,       0, 3),
('xks_dr_02_l', 'xiangkoushitang', 'cat_xks_drinks', '綠茶 (大杯)',   50, NULL, NULL,       0, 4),
('xks_dr_03_m', 'xiangkoushitang', 'cat_xks_drinks', '冬瓜茶 (中杯)', 40, NULL, '人氣推薦', 1, 5),
('xks_dr_03_l', 'xiangkoushitang', 'cat_xks_drinks', '冬瓜茶 (大杯)', 50, NULL, '人氣推薦', 1, 6),
('xks_dr_04_m', 'xiangkoushitang', 'cat_xks_drinks', '仙草茶 (中杯)', 40, NULL, '人氣推薦', 1, 7),
('xks_dr_04_l', 'xiangkoushitang', 'cat_xks_drinks', '仙草茶 (大杯)', 50, NULL, '人氣推薦', 1, 8);

-- 5. Unified Option Groups (3 optional item-level add-on groups)
INSERT INTO modifier_groups (
    id, tenant_id, name, scope, selection_type, is_required, min_selection, max_selection,
    allow_repeats, included, auto_popup, sort_order, sources_json, labels_json, source_metadata_json
) VALUES
('mg_item_xks_main_addons', 'xiangkoushitang', '主食加料',    'item', 'multiple', 0, 0, 3, 0, 0, 0, 1, '[]', '{}', '{}'),
('mg_item_xks_milk_m',      'xiangkoushitang', '加料 (中杯)', 'item', 'multiple', 0, 0, 1, 0, 0, 0, 1, '[]', '{}', '{}'),
('mg_item_xks_milk_l',      'xiangkoushitang', '加料 (大杯)', 'item', 'multiple', 0, 0, 1, 0, 0, 0, 2, '[]', '{}', '{}');

-- 6. Modifier Options (5 options)
INSERT INTO modifier_options (
    id, tenant_id, group_id, name, price, is_default, sort_order,
    sub_options_json, eligibility_rules_json, source_metadata_json
) VALUES
('opt_xks_egg',    'xiangkoushitang', 'mg_item_xks_main_addons', '多加蛋', 15, 0, 1, '[]', '[]', '{}'),
('opt_xks_noodle', 'xiangkoushitang', 'mg_item_xks_main_addons', '加麵',   25, 0, 2, '[]', '[]', '{}'),
('opt_xks_kimchi', 'xiangkoushitang', 'mg_item_xks_main_addons', '加泡菜', 30, 0, 3, '[]', '[]', '{}'),
('opt_xks_milk_m', 'xiangkoushitang', 'mg_item_xks_milk_m',      '加鮮奶', 10, 0, 1, '[]', '[]', '{}'),
('opt_xks_milk_l', 'xiangkoushitang', 'mg_item_xks_milk_l',      '加鮮奶', 20, 0, 1, '[]', '[]', '{}');

-- 7. Explicit Item-Modifier Links (25 links: 17 main dishes + 4 medium drinks + 4 large drinks)
INSERT INTO item_modifier_links (tenant_id, item_id, group_id, sort_order, option_ids_json, is_disabled) VALUES
('xiangkoushitang', 'xks_mn_01',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_02',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_03',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_04',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_05',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_06',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_07',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_08',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_09',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_10',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_11',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_12',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_13',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_14',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_15',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_16',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_mn_17',   'mg_item_xks_main_addons', 1, NULL, 0),
('xiangkoushitang', 'xks_dr_01_m', 'mg_item_xks_milk_m',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_02_m', 'mg_item_xks_milk_m',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_03_m', 'mg_item_xks_milk_m',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_04_m', 'mg_item_xks_milk_m',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_01_l', 'mg_item_xks_milk_l',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_02_l', 'mg_item_xks_milk_l',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_03_l', 'mg_item_xks_milk_l',      1, NULL, 0),
('xiangkoushitang', 'xks_dr_04_l', 'mg_item_xks_milk_l',      1, NULL, 0);

-- 8. Bump Catalog Revision (triggers also auto-create/bump this row on catalog inserts)
INSERT INTO menu_catalog_revisions (tenant_id, revision)
VALUES ('xiangkoushitang', 1)
ON CONFLICT(tenant_id) DO UPDATE SET revision = revision + 1;
