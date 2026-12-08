-- ==============================================================================
-- Tenant Seed: lixinnandao (里信烘焙坊/南島美食家)
-- Description: Initial multi-shift menu catalog, unified option groups, and store config
-- Source: User onboarding payload, LIFF URL, and shift menus (2026-12-07).
-- Target environment: Production (blab-db-production).
-- ONE-TIME LIVE PAYLOAD PER ENVIRONMENT. Plain INSERTs reject existing tenant/catalog IDs.
-- Do not replay over customer/POS edits. Use a scoped incremental patch for later changes.
-- Note: LINE channel access token is provisioned separately and omitted from versioned SQL.
-- Preflight decisions applied:
--   - Two daily operating shifts (Asia/Taipei, Sun=0..Sat=6):
--       1) shift_lxnd_morning: 06:00-11:00 (早安時段)
--       2) shift_lxnd_evening: 15:30-22:30 (午晚時段)
--   - Shared bakery categories (麵包類, 吐司類, 蛋糕類, 盒裝蛋糕) use availability_mode='all_shifts'.
--   - Shift-only categories use availability_mode='selected_shifts' and hide_when_unavailable=1.
--   - Morning vs Evening drink price differences (紅茶 35->40, 冷泡茶 35->40, 奶茶 45->50, 玫瑰奶 45->50)
--     are cleanly isolated in shift-scoped 飲料類 categories (cat_lxnd_drinks_am / cat_lxnd_drinks_pm).
--   - Source OCR/typing artifacts normalized:
--       * Thin toast stray '/司/' removed; missing slash in '火腿蛋起司蛋堡' split into 火腿蛋堡 + 起司蛋堡;
--         '辣味卡拉雞腿腿堡' -> '辣味卡拉雞腿蛋堡'; '牛肉60蛋餅' -> '牛肉蛋餅' ($60);
--         '草莓瑞士捲蛋糕巧克力瑞士捲蛋糕' split into two items; '菠蘿夾心草莓.花生' split into two items.
--       * Ambiguous duplicate names qualified for kitchen clarity (e.g. 紅豆麵包 vs 紅豆吐司,
--         甜不辣（烤） vs 甜不辣（炸）, 大熱狗 vs 大熱狗（炸）, 抹醬*薄片, *厚片, *乳酪餅).
--   - 鬆餅：口味 ($65) and 竹筒飯：口味 ($80) modeled as required single-select flavor groups
--     (is_required=1, min_selection=1, max_selection=1, included=0, auto_popup=1, is_default=0).
--   - Service modes: allow_scheduled_pickup=1 (allows pre-ordering within each shift window), allow_dine_in=0 pending store confirmation.
-- Execution (from benmi-worker-official/):
--   node -e "require('./scripts/cloudflare-d1.cjs').executeD1File('blab-db-production', 'seeds/tenants/lixinnandao.sql', true, 'production')"
-- ==============================================================================

-- 1. Tenants Table (Triggers automatically create tenant_lifecycle state='active')
INSERT INTO tenants (id, name)
VALUES ('lixinnandao', '里信烘焙坊/南島美食家');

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
    'lixinnandao',
    '里信烘焙坊/南島美食家',
    '#e11d48',
    '花蓮縣吉安鄉宜昌村吉祥七街37號',
    '{"0":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}],"1":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}],"2":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}],"3":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}],"4":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}],"5":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}],"6":[{"start":"06:00","end":"11:00"},{"start":"15:30","end":"22:30"}]}',
    '',
    '88888888',
    'zh-TW',
    1,
    0,
    'open',
    '2013045288-Vu24S9yY',
    'https://liff.line.me/2013045288-Vu24S9yY',
    'LXND',
    '["reports","flex_notifications","menu_schedule","pos_web_login"]',
    'taiwanese',
    1,
    1,
    NULL,
    NULL,
    'openai/gpt-oss-20b',
    'google/gemma-4-26b-a4b-it:free',
    'blabfood',
    'https://benmi-order.pages.dev/?tenant_id=lixinnandao'
);

-- 3. Relational Operating Shifts & Weekly Windows (0=Sunday .. 6=Saturday)
INSERT INTO tenant_operating_shifts (
    id, tenant_id, name, i18n_json, shift_type, display_mode, dining_policy, sort_order, is_active
) VALUES
('shift_lxnd_morning', 'lixinnandao', '早安時段', '{"zh-TW":{"name":"早安時段"},"en":{"name":"Morning (06:00-11:00)"},"vi":{"name":"Ca sáng (06:00-11:00)"}}', 'operating', 'switcher', 'inherit', 1, 1),
('shift_lxnd_evening', 'lixinnandao', '午晚時段', '{"zh-TW":{"name":"午晚時段"},"en":{"name":"Afternoon & Evening (15:30-22:30)"},"vi":{"name":"Ca chiều tối (15:30-22:30)"}}', 'operating', 'switcher', 'inherit', 2, 1);

INSERT INTO tenant_operating_hours (
    id, tenant_id, shift_id, day_of_week, start_time, end_time, is_active
) VALUES
('oh_lxnd_am_0', 'lixinnandao', 'shift_lxnd_morning', 0, '06:00', '11:00', 1),
('oh_lxnd_am_1', 'lixinnandao', 'shift_lxnd_morning', 1, '06:00', '11:00', 1),
('oh_lxnd_am_2', 'lixinnandao', 'shift_lxnd_morning', 2, '06:00', '11:00', 1),
('oh_lxnd_am_3', 'lixinnandao', 'shift_lxnd_morning', 3, '06:00', '11:00', 1),
('oh_lxnd_am_4', 'lixinnandao', 'shift_lxnd_morning', 4, '06:00', '11:00', 1),
('oh_lxnd_am_5', 'lixinnandao', 'shift_lxnd_morning', 5, '06:00', '11:00', 1),
('oh_lxnd_am_6', 'lixinnandao', 'shift_lxnd_morning', 6, '06:00', '11:00', 1),
('oh_lxnd_pm_0', 'lixinnandao', 'shift_lxnd_evening', 0, '15:30', '22:30', 1),
('oh_lxnd_pm_1', 'lixinnandao', 'shift_lxnd_evening', 1, '15:30', '22:30', 1),
('oh_lxnd_pm_2', 'lixinnandao', 'shift_lxnd_evening', 2, '15:30', '22:30', 1),
('oh_lxnd_pm_3', 'lixinnandao', 'shift_lxnd_evening', 3, '15:30', '22:30', 1),
('oh_lxnd_pm_4', 'lixinnandao', 'shift_lxnd_evening', 4, '15:30', '22:30', 1),
('oh_lxnd_pm_5', 'lixinnandao', 'shift_lxnd_evening', 5, '15:30', '22:30', 1),
('oh_lxnd_pm_6', 'lixinnandao', 'shift_lxnd_evening', 6, '15:30', '22:30', 1);

-- 4. Menu Categories (Unified Option Groups schema: applied_modifiers = '[]')
INSERT INTO menu_categories (
    id, tenant_id, name, short_name, slug, category_type, selection_type,
    is_required, min_selection, max_selection, sort_order,
    allow_customization, applied_modifiers, availability_mode, hide_when_unavailable
) VALUES
-- Shared Bakery Categories (Both shifts)
('cat_lxnd_bread',          'lixinnandao', '麵包類',       '麵包',       'bread',              'catalog', 'single', 0, 0, 1,  1, 0, '[]', 'all_shifts',      0),
('cat_lxnd_loaf_toast',     'lixinnandao', '吐司類',       '吐司',       'loaf-toast',         'catalog', 'single', 0, 0, 1,  2, 0, '[]', 'all_shifts',      0),
('cat_lxnd_cake_slice',     'lixinnandao', '蛋糕類',       '蛋糕',       'cake-slice',         'catalog', 'single', 0, 0, 1,  3, 0, '[]', 'all_shifts',      0),
('cat_lxnd_cake_box',       'lixinnandao', '盒裝蛋糕',     '盒裝蛋糕',   'cake-box',           'catalog', 'single', 0, 0, 1,  4, 0, '[]', 'all_shifts',      0),

-- Morning Shift Categories (06:00-11:00)
('cat_lxnd_thin_toast',     'lixinnandao', '薄片吐司',     '薄片',       'thin-toast',         'catalog', 'single', 0, 0, 1,  5, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_thick_toast',    'lixinnandao', '厚片吐司',     '厚片',       'thick-toast',        'catalog', 'single', 0, 0, 1,  6, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_burger',         'lixinnandao', '漢堡',         '漢堡',       'burger',             'catalog', 'single', 0, 0, 1,  7, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_egg_pancake',    'lixinnandao', '蛋餅類',       '蛋餅',       'egg-pancake',        'catalog', 'single', 0, 0, 1,  8, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_cheese_pie',     'lixinnandao', '乳酪餅類',     '乳酪餅',     'cheese-pie',         'catalog', 'single', 0, 0, 1,  9, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_morning_snacks', 'lixinnandao', '點心類',       '點心',       'morning-snacks',     'catalog', 'single', 0, 0, 1, 10, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_drinks_am',      'lixinnandao', '飲料類',       '飲料',       'drinks-am',          'catalog', 'single', 0, 0, 1, 11, 0, '[]', 'selected_shifts', 1),

-- Afternoon & Evening Shift Categories (15:30-22:30)
('cat_lxnd_bbq',            'lixinnandao', '燒烤類',       '燒烤',       'bbq',                'catalog', 'single', 0, 0, 1, 12, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_fried',          'lixinnandao', '炸物類',       '炸物',       'fried',              'catalog', 'single', 0, 0, 1, 13, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_specialty',      'lixinnandao', '鬆餅・竹筒飯', '鬆餅竹筒飯', 'waffle-bamboo-rice', 'catalog', 'single', 0, 0, 1, 14, 1, '[]', 'selected_shifts', 1),
('cat_lxnd_soups',          'lixinnandao', '湯品',         '湯品',       'soups',              'catalog', 'single', 0, 0, 1, 15, 0, '[]', 'selected_shifts', 1),
('cat_lxnd_drinks_pm',      'lixinnandao', '飲料類',       '飲料',       'drinks-pm',          'catalog', 'single', 0, 0, 1, 16, 0, '[]', 'selected_shifts', 1);

-- 5. Category Shift Bindings
INSERT INTO menu_category_shifts (tenant_id, category_id, shift_id) VALUES
('lixinnandao', 'cat_lxnd_thin_toast',     'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_thick_toast',    'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_burger',         'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_egg_pancake',    'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_cheese_pie',     'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_morning_snacks', 'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_drinks_am',      'shift_lxnd_morning'),
('lixinnandao', 'cat_lxnd_bbq',            'shift_lxnd_evening'),
('lixinnandao', 'cat_lxnd_fried',          'shift_lxnd_evening'),
('lixinnandao', 'cat_lxnd_specialty',      'shift_lxnd_evening'),
('lixinnandao', 'cat_lxnd_soups',          'shift_lxnd_evening'),
('lixinnandao', 'cat_lxnd_drinks_pm',      'shift_lxnd_evening');

-- 6. Menu Items (149 items across 16 categories)
INSERT INTO menu_items (
    id, tenant_id, category_id, name, price, description, badge_text, is_recommended, sort_order, item_type, availability_mode
) VALUES
-- 6.1 麵包類 (29 items, shared)
('lxnd_br_01', 'lixinnandao', 'cat_lxnd_bread', '紅豆麵包',     25, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_br_02', 'lixinnandao', 'cat_lxnd_bread', '克林姆麵包',   25, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_br_03', 'lixinnandao', 'cat_lxnd_bread', '芋頭麵包',     25, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_br_04', 'lixinnandao', 'cat_lxnd_bread', '椰子麵包',     25, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_br_05', 'lixinnandao', 'cat_lxnd_bread', '原味菠蘿',     25, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_br_06', 'lixinnandao', 'cat_lxnd_bread', '花生麵包',     25, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_br_07', 'lixinnandao', 'cat_lxnd_bread', '夾心花生麵包', 25, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_br_08', 'lixinnandao', 'cat_lxnd_bread', '夾心草莓麵包', 25, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_br_09', 'lixinnandao', 'cat_lxnd_bread', '螺旋奶油',     30, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_br_10', 'lixinnandao', 'cat_lxnd_bread', '巧克力螺旋',   30, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_br_11', 'lixinnandao', 'cat_lxnd_bread', '菠蘿奶酥',     30, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_br_12', 'lixinnandao', 'cat_lxnd_bread', '甜甜圈',       30, NULL, NULL, 0, 12, 'standard', 'inherit'),
('lxnd_br_13', 'lixinnandao', 'cat_lxnd_bread', '沙拉肉鬆',     30, NULL, NULL, 0, 13, 'standard', 'inherit'),
('lxnd_br_14', 'lixinnandao', 'cat_lxnd_bread', '菠蘿夾心草莓', 30, NULL, NULL, 0, 14, 'standard', 'inherit'),
('lxnd_br_15', 'lixinnandao', 'cat_lxnd_bread', '菠蘿夾心花生', 30, NULL, NULL, 0, 15, 'standard', 'inherit'),
('lxnd_br_16', 'lixinnandao', 'cat_lxnd_bread', '滷蛋沙拉',     35, NULL, NULL, 0, 16, 'standard', 'inherit'),
('lxnd_br_17', 'lixinnandao', 'cat_lxnd_bread', '肉鬆蔥捲',     35, NULL, NULL, 0, 17, 'standard', 'inherit'),
('lxnd_br_18', 'lixinnandao', 'cat_lxnd_bread', '小熱狗玉米',   35, NULL, NULL, 0, 18, 'standard', 'inherit'),
('lxnd_br_19', 'lixinnandao', 'cat_lxnd_bread', '小熱狗蔥',     35, NULL, NULL, 0, 19, 'standard', 'inherit'),
('lxnd_br_20', 'lixinnandao', 'cat_lxnd_bread', '原味蛋塔',     35, NULL, NULL, 0, 20, 'standard', 'inherit'),
('lxnd_br_21', 'lixinnandao', 'cat_lxnd_bread', '三顆肉鬆蔥',   40, NULL, NULL, 0, 21, 'standard', 'inherit'),
('lxnd_br_22', 'lixinnandao', 'cat_lxnd_bread', '起酥肉鬆',     40, NULL, NULL, 0, 22, 'standard', 'inherit'),
('lxnd_br_23', 'lixinnandao', 'cat_lxnd_bread', '起酥奶酥',     40, NULL, NULL, 0, 23, 'standard', 'inherit'),
('lxnd_br_24', 'lixinnandao', 'cat_lxnd_bread', '大熱狗',       40, NULL, NULL, 0, 24, 'standard', 'inherit'),
('lxnd_br_25', 'lixinnandao', 'cat_lxnd_bread', '三顆小菠蘿',   40, NULL, NULL, 0, 25, 'standard', 'inherit'),
('lxnd_br_26', 'lixinnandao', 'cat_lxnd_bread', '炸彈肉鬆',     40, NULL, NULL, 0, 26, 'standard', 'inherit'),
('lxnd_br_27', 'lixinnandao', 'cat_lxnd_bread', '炸蛋奶酥',     40, NULL, NULL, 0, 27, 'standard', 'inherit'),
('lxnd_br_28', 'lixinnandao', 'cat_lxnd_bread', '法式芋頭',     40, NULL, NULL, 0, 28, 'standard', 'inherit'),
('lxnd_br_29', 'lixinnandao', 'cat_lxnd_bread', '葡式蛋塔',     45, NULL, NULL, 0, 29, 'standard', 'inherit'),

-- 6.2 吐司類 (3 items, shared)
('lxnd_lt_01', 'lixinnandao', 'cat_lxnd_loaf_toast', '椰子奶酥吐司', 85, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_lt_02', 'lixinnandao', 'cat_lxnd_loaf_toast', '椰子葡萄吐司', 85, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_lt_03', 'lixinnandao', 'cat_lxnd_loaf_toast', '紅豆吐司',     85, NULL, NULL, 0, 3, 'standard', 'inherit'),

-- 6.3 蛋糕類 (3 items, shared)
('lxnd_cs_01', 'lixinnandao', 'cat_lxnd_cake_slice', '三角形原味蛋糕',   35, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_cs_02', 'lixinnandao', 'cat_lxnd_cake_slice', '三角形草莓蛋糕',   35, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_cs_03', 'lixinnandao', 'cat_lxnd_cake_slice', '三角形巧克力蛋糕', 35, NULL, NULL, 0, 3, 'standard', 'inherit'),

-- 6.4 盒裝蛋糕 (8 items, shared)
('lxnd_cb_01', 'lixinnandao', 'cat_lxnd_cake_box', '蜂蜜蛋糕',         80, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_cb_02', 'lixinnandao', 'cat_lxnd_cake_box', '原味瑞士捲蛋糕',   80, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_cb_03', 'lixinnandao', 'cat_lxnd_cake_box', '草莓瑞士捲蛋糕',   80, NULL, NULL, 0, 3, 'standard', 'inherit'),
('lxnd_cb_04', 'lixinnandao', 'cat_lxnd_cake_box', '巧克力瑞士捲蛋糕', 80, NULL, NULL, 0, 4, 'standard', 'inherit'),
('lxnd_cb_05', 'lixinnandao', 'cat_lxnd_cake_box', '黑森林蛋糕',       90, NULL, NULL, 0, 5, 'standard', 'inherit'),
('lxnd_cb_06', 'lixinnandao', 'cat_lxnd_cake_box', '五彩米巧克力',     90, NULL, NULL, 0, 6, 'standard', 'inherit'),
('lxnd_cb_07', 'lixinnandao', 'cat_lxnd_cake_box', '檸檬片巧克力',     90, NULL, NULL, 0, 7, 'standard', 'inherit'),
('lxnd_cb_08', 'lixinnandao', 'cat_lxnd_cake_box', '三種顏色蛋糕',     80, NULL, NULL, 0, 8, 'standard', 'inherit'),

-- 6.5 薄片吐司 (17 items, morning only)
('lxnd_tt_01', 'lixinnandao', 'cat_lxnd_thin_toast', '抹醬奶油薄片',       30, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_tt_02', 'lixinnandao', 'cat_lxnd_thin_toast', '抹醬奶酥薄片',       30, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_tt_03', 'lixinnandao', 'cat_lxnd_thin_toast', '抹醬草莓薄片',       30, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_tt_04', 'lixinnandao', 'cat_lxnd_thin_toast', '抹醬花生薄片',       30, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_tt_05', 'lixinnandao', 'cat_lxnd_thin_toast', '抹醬巧克力薄片',     30, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_tt_06', 'lixinnandao', 'cat_lxnd_thin_toast', '起司蛋吐司',         55, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_tt_07', 'lixinnandao', 'cat_lxnd_thin_toast', '培根蛋吐司',         55, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_tt_08', 'lixinnandao', 'cat_lxnd_thin_toast', '火腿蛋吐司',         55, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_tt_09', 'lixinnandao', 'cat_lxnd_thin_toast', '肉鬆蛋吐司',         55, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_tt_10', 'lixinnandao', 'cat_lxnd_thin_toast', '玉米蛋吐司',         55, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_tt_11', 'lixinnandao', 'cat_lxnd_thin_toast', '鮪魚玉米蛋吐司',     55, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_tt_12', 'lixinnandao', 'cat_lxnd_thin_toast', '肉排蛋吐司',         55, NULL, NULL, 0, 12, 'standard', 'inherit'),
('lxnd_tt_13', 'lixinnandao', 'cat_lxnd_thin_toast', '燻雞蛋吐司',         55, NULL, NULL, 0, 13, 'standard', 'inherit'),
('lxnd_tt_14', 'lixinnandao', 'cat_lxnd_thin_toast', '牛肉蛋吐司',         65, NULL, NULL, 0, 14, 'standard', 'inherit'),
('lxnd_tt_15', 'lixinnandao', 'cat_lxnd_thin_toast', '里肌肉蛋吐司',       65, NULL, NULL, 0, 15, 'standard', 'inherit'),
('lxnd_tt_16', 'lixinnandao', 'cat_lxnd_thin_toast', '原味卡拉雞腿蛋吐司', 75, NULL, NULL, 0, 16, 'standard', 'inherit'),
('lxnd_tt_17', 'lixinnandao', 'cat_lxnd_thin_toast', '辣味卡拉雞腿蛋吐司', 75, NULL, NULL, 0, 17, 'standard', 'inherit'),

-- 6.6 厚片吐司 (5 items, morning only)
('lxnd_tk_01', 'lixinnandao', 'cat_lxnd_thick_toast', '奶油厚片',   40, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_tk_02', 'lixinnandao', 'cat_lxnd_thick_toast', '奶酥厚片',   40, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_tk_03', 'lixinnandao', 'cat_lxnd_thick_toast', '草莓厚片',   40, NULL, NULL, 0, 3, 'standard', 'inherit'),
('lxnd_tk_04', 'lixinnandao', 'cat_lxnd_thick_toast', '花生厚片',   40, NULL, NULL, 0, 4, 'standard', 'inherit'),
('lxnd_tk_05', 'lixinnandao', 'cat_lxnd_thick_toast', '巧克力厚片', 40, NULL, NULL, 0, 5, 'standard', 'inherit'),

-- 6.7 漢堡 (12 items, morning only)
('lxnd_bg_01', 'lixinnandao', 'cat_lxnd_burger', '肉排蛋堡',         55, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_bg_02', 'lixinnandao', 'cat_lxnd_burger', '培根蛋堡',         55, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_bg_03', 'lixinnandao', 'cat_lxnd_burger', '火腿蛋堡',         55, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_bg_04', 'lixinnandao', 'cat_lxnd_burger', '起司蛋堡',         55, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_bg_05', 'lixinnandao', 'cat_lxnd_burger', '肉鬆蛋堡',         55, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_bg_06', 'lixinnandao', 'cat_lxnd_burger', '玉米蛋堡',         55, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_bg_07', 'lixinnandao', 'cat_lxnd_burger', '鮪魚蛋堡',         55, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_bg_08', 'lixinnandao', 'cat_lxnd_burger', '燻雞蛋堡',         55, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_bg_09', 'lixinnandao', 'cat_lxnd_burger', '里肌肉蛋堡',       65, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_bg_10', 'lixinnandao', 'cat_lxnd_burger', '牛肉蛋堡',         65, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_bg_11', 'lixinnandao', 'cat_lxnd_burger', '原味卡拉雞腿蛋堡', 85, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_bg_12', 'lixinnandao', 'cat_lxnd_burger', '辣味卡拉雞腿蛋堡', 85, NULL, NULL, 0, 12, 'standard', 'inherit'),

-- 6.8 蛋餅類 (12 items, morning only)
('lxnd_ep_01', 'lixinnandao', 'cat_lxnd_egg_pancake', '原味蛋餅',   40, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_ep_02', 'lixinnandao', 'cat_lxnd_egg_pancake', '玉米蛋餅',   50, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_ep_03', 'lixinnandao', 'cat_lxnd_egg_pancake', '肉鬆蛋餅',   50, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_ep_04', 'lixinnandao', 'cat_lxnd_egg_pancake', '起司蛋餅',   50, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_ep_05', 'lixinnandao', 'cat_lxnd_egg_pancake', '火腿蛋餅',   50, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_ep_06', 'lixinnandao', 'cat_lxnd_egg_pancake', '培根蛋餅',   50, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_ep_07', 'lixinnandao', 'cat_lxnd_egg_pancake', '燻雞蛋餅',   50, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_ep_08', 'lixinnandao', 'cat_lxnd_egg_pancake', '鮪魚蛋餅',   50, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_ep_09', 'lixinnandao', 'cat_lxnd_egg_pancake', '肉排蛋餅',   50, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_ep_10', 'lixinnandao', 'cat_lxnd_egg_pancake', '小熱狗蛋餅', 50, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_ep_11', 'lixinnandao', 'cat_lxnd_egg_pancake', '里肌肉蛋餅', 60, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_ep_12', 'lixinnandao', 'cat_lxnd_egg_pancake', '牛肉蛋餅',   60, NULL, NULL, 0, 12, 'standard', 'inherit'),

-- 6.9 乳酪餅類 (3 items, morning only)
('lxnd_cp_01', 'lixinnandao', 'cat_lxnd_cheese_pie', '巧克力乳酪餅', 55, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_cp_02', 'lixinnandao', 'cat_lxnd_cheese_pie', '奶酥乳酪餅',   55, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_cp_03', 'lixinnandao', 'cat_lxnd_cheese_pie', '花生乳酪餅',   55, NULL, NULL, 0, 3, 'standard', 'inherit'),

-- 6.10 點心類 (12 items, morning only)
('lxnd_ms_01', 'lixinnandao', 'cat_lxnd_morning_snacks', '荷包蛋',         15, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_ms_02', 'lixinnandao', 'cat_lxnd_morning_snacks', '蔥抓餅',         45, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_ms_03', 'lixinnandao', 'cat_lxnd_morning_snacks', '蔥抓餅加蛋',     50, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_ms_04', 'lixinnandao', 'cat_lxnd_morning_snacks', '蘿蔔糕',         50, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_ms_05', 'lixinnandao', 'cat_lxnd_morning_snacks', '蘿蔔糕加蛋',     60, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_ms_06', 'lixinnandao', 'cat_lxnd_morning_snacks', '薯條',           50, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_ms_07', 'lixinnandao', 'cat_lxnd_morning_snacks', '雞塊',           50, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_ms_08', 'lixinnandao', 'cat_lxnd_morning_snacks', '洋蔥圈',         50, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_ms_09', 'lixinnandao', 'cat_lxnd_morning_snacks', '小熱狗（三條）', 15, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_ms_10', 'lixinnandao', 'cat_lxnd_morning_snacks', '歐姆蛋捲',       30, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_ms_11', 'lixinnandao', 'cat_lxnd_morning_snacks', '法式吐司',       35, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_ms_12', 'lixinnandao', 'cat_lxnd_morning_snacks', '玉米濃湯',       50, NULL, NULL, 0, 12, 'standard', 'inherit'),

-- 6.11 飲料類 - 早安時段 (8 items, morning only)
('lxnd_dam_01', 'lixinnandao', 'cat_lxnd_drinks_am', '可樂',     35, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_dam_02', 'lixinnandao', 'cat_lxnd_drinks_am', '雪碧',     35, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_dam_03', 'lixinnandao', 'cat_lxnd_drinks_am', '紅茶',     35, NULL, NULL, 0, 3, 'standard', 'inherit'),
('lxnd_dam_04', 'lixinnandao', 'cat_lxnd_drinks_am', '奶茶',     45, NULL, NULL, 0, 4, 'standard', 'inherit'),
('lxnd_dam_05', 'lixinnandao', 'cat_lxnd_drinks_am', '豆漿',     40, NULL, NULL, 0, 5, 'standard', 'inherit'),
('lxnd_dam_06', 'lixinnandao', 'cat_lxnd_drinks_am', '豆漿紅茶', 50, NULL, NULL, 0, 6, 'standard', 'inherit'),
('lxnd_dam_07', 'lixinnandao', 'cat_lxnd_drinks_am', '玫瑰奶',   45, NULL, NULL, 0, 7, 'standard', 'inherit'),
('lxnd_dam_08', 'lixinnandao', 'cat_lxnd_drinks_am', '冷泡茶',   35, NULL, NULL, 0, 8, 'standard', 'inherit'),

-- 6.12 燒烤類 (13 items, afternoon & evening only)
('lxnd_bq_01', 'lixinnandao', 'cat_lxnd_bbq', '鹹豬肉',       150, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_bq_02', 'lixinnandao', 'cat_lxnd_bbq', '雞皮',          40, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_bq_03', 'lixinnandao', 'cat_lxnd_bbq', '雞屁股',        40, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_bq_04', 'lixinnandao', 'cat_lxnd_bbq', '百頁豆腐',      40, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_bq_05', 'lixinnandao', 'cat_lxnd_bbq', '香腸',          50, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_bq_06', 'lixinnandao', 'cat_lxnd_bbq', '馬告香腸',      80, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_bq_07', 'lixinnandao', 'cat_lxnd_bbq', '糯米腸',        50, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_bq_08', 'lixinnandao', 'cat_lxnd_bbq', '豆干',          40, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_bq_09', 'lixinnandao', 'cat_lxnd_bbq', '甜不辣（烤）',  30, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_bq_10', 'lixinnandao', 'cat_lxnd_bbq', '牛五花',        65, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_bq_11', 'lixinnandao', 'cat_lxnd_bbq', '豬五花',        55, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_bq_12', 'lixinnandao', 'cat_lxnd_bbq', '烤魷魚',       150, NULL, NULL, 0, 12, 'standard', 'inherit'),
('lxnd_bq_13', 'lixinnandao', 'cat_lxnd_bbq', '米血',          40, NULL, NULL, 0, 13, 'standard', 'inherit'),

-- 6.13 炸物類 (14 items, afternoon & evening only)
('lxnd_fr_01', 'lixinnandao', 'cat_lxnd_fried', '花枝丸',         40, NULL, NULL, 0,  1, 'standard', 'inherit'),
('lxnd_fr_02', 'lixinnandao', 'cat_lxnd_fried', '大熱狗（炸）',   40, NULL, NULL, 0,  2, 'standard', 'inherit'),
('lxnd_fr_03', 'lixinnandao', 'cat_lxnd_fried', '甜不辣（炸）',   40, NULL, NULL, 0,  3, 'standard', 'inherit'),
('lxnd_fr_04', 'lixinnandao', 'cat_lxnd_fried', '薯條',           50, NULL, NULL, 0,  4, 'standard', 'inherit'),
('lxnd_fr_05', 'lixinnandao', 'cat_lxnd_fried', '雞排',           90, NULL, NULL, 0,  5, 'standard', 'inherit'),
('lxnd_fr_06', 'lixinnandao', 'cat_lxnd_fried', '芋粿',           40, NULL, NULL, 0,  6, 'standard', 'inherit'),
('lxnd_fr_07', 'lixinnandao', 'cat_lxnd_fried', '洋蔥圈',         50, NULL, NULL, 0,  7, 'standard', 'inherit'),
('lxnd_fr_08', 'lixinnandao', 'cat_lxnd_fried', '青椒',           40, NULL, NULL, 0,  8, 'standard', 'inherit'),
('lxnd_fr_09', 'lixinnandao', 'cat_lxnd_fried', '四季豆',         50, NULL, NULL, 0,  9, 'standard', 'inherit'),
('lxnd_fr_10', 'lixinnandao', 'cat_lxnd_fried', '玉米筍',         50, NULL, NULL, 0, 10, 'standard', 'inherit'),
('lxnd_fr_11', 'lixinnandao', 'cat_lxnd_fried', '肥腸',          160, NULL, NULL, 0, 11, 'standard', 'inherit'),
('lxnd_fr_12', 'lixinnandao', 'cat_lxnd_fried', '銀絲捲',         40, NULL, NULL, 0, 12, 'standard', 'inherit'),
('lxnd_fr_13', 'lixinnandao', 'cat_lxnd_fried', '花枝燒',        120, NULL, NULL, 0, 13, 'standard', 'inherit'),
('lxnd_fr_14', 'lixinnandao', 'cat_lxnd_fried', '蔥抓餅加蛋',     50, NULL, NULL, 0, 14, 'standard', 'inherit'),

-- 6.14 鬆餅・竹筒飯 (2 items with mandatory flavor choice, afternoon & evening only)
('lxnd_sp_01', 'lixinnandao', 'cat_lxnd_specialty', '鬆餅',   65, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_sp_02', 'lixinnandao', 'cat_lxnd_specialty', '竹筒飯', 80, NULL, NULL, 0, 2, 'standard', 'inherit'),

-- 6.15 湯品 (2 items, afternoon & evening only)
('lxnd_su_01', 'lixinnandao', 'cat_lxnd_soups', '貢丸湯',   50, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_su_02', 'lixinnandao', 'cat_lxnd_soups', '玉米濃湯', 50, NULL, NULL, 0, 2, 'standard', 'inherit'),

-- 6.16 飲料類 - 午晚時段 (6 items, afternoon & evening only)
('lxnd_dpm_01', 'lixinnandao', 'cat_lxnd_drinks_pm', '紅茶',   40, NULL, NULL, 0, 1, 'standard', 'inherit'),
('lxnd_dpm_02', 'lixinnandao', 'cat_lxnd_drinks_pm', '冷泡茶', 40, NULL, NULL, 0, 2, 'standard', 'inherit'),
('lxnd_dpm_03', 'lixinnandao', 'cat_lxnd_drinks_pm', '奶茶',   50, NULL, NULL, 0, 3, 'standard', 'inherit'),
('lxnd_dpm_04', 'lixinnandao', 'cat_lxnd_drinks_pm', '玫瑰奶', 50, NULL, NULL, 0, 4, 'standard', 'inherit'),
('lxnd_dpm_05', 'lixinnandao', 'cat_lxnd_drinks_pm', '可樂',   35, NULL, NULL, 0, 5, 'standard', 'inherit'),
('lxnd_dpm_06', 'lixinnandao', 'cat_lxnd_drinks_pm', '雪碧',   35, NULL, NULL, 0, 6, 'standard', 'inherit');

-- 7. Unified Option Groups (鬆餅：口味 & 竹筒飯：口味)
INSERT INTO modifier_groups (
    id, tenant_id, name, scope, selection_type, is_required, min_selection, max_selection,
    allow_repeats, included, auto_popup, sort_order, sources_json, labels_json, source_metadata_json
) VALUES
('mg_item_lxnd_waffle_flavor', 'lixinnandao', '鬆餅口味',   'item', 'single', 1, 1, 1, 0, 0, 1, 1, '[]', '{"zh-TW":"請選擇 1 種口味","vi":"Chọn 1 hương vị"}', '{}'),
('mg_item_lxnd_bamboo_flavor', 'lixinnandao', '竹筒飯口味', 'item', 'single', 1, 1, 1, 0, 0, 1, 2, '[]', '{"zh-TW":"請選擇 1 種口味","vi":"Chọn 1 hương vị"}', '{}');

INSERT INTO modifier_options (
    id, tenant_id, group_id, name, price, is_default, sort_order, sub_options_json, eligibility_rules_json, source_metadata_json
) VALUES
('opt_lxnd_wf_01', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '奶油',   0, 0, 1, '[]', '[]', '{}'),
('opt_lxnd_wf_02', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '煉乳',   0, 0, 2, '[]', '[]', '{}'),
('opt_lxnd_wf_03', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '草莓',   0, 0, 3, '[]', '[]', '{}'),
('opt_lxnd_wf_04', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '花生',   0, 0, 4, '[]', '[]', '{}'),
('opt_lxnd_wf_05', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '奶酥',   0, 0, 5, '[]', '[]', '{}'),
('opt_lxnd_wf_06', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '抹茶',   0, 0, 6, '[]', '[]', '{}'),
('opt_lxnd_wf_07', 'lixinnandao', 'mg_item_lxnd_waffle_flavor', '巧克力', 0, 0, 7, '[]', '[]', '{}'),
('opt_lxnd_bm_01', 'lixinnandao', 'mg_item_lxnd_bamboo_flavor', '原味',   0, 0, 1, '[]', '[]', '{}'),
('opt_lxnd_bm_02', 'lixinnandao', 'mg_item_lxnd_bamboo_flavor', '紫米',   0, 0, 2, '[]', '[]', '{}'),
('opt_lxnd_bm_03', 'lixinnandao', 'mg_item_lxnd_bamboo_flavor', '蝦米',   0, 0, 3, '[]', '[]', '{}');

INSERT INTO item_modifier_links (tenant_id, item_id, group_id, sort_order, option_ids_json, is_disabled) VALUES
('lixinnandao', 'lxnd_sp_01', 'mg_item_lxnd_waffle_flavor', 1, NULL, 0),
('lixinnandao', 'lxnd_sp_02', 'mg_item_lxnd_bamboo_flavor', 1, NULL, 0);
