/**
 * scripts/verify_history_and_menu_ui.js
 * Verification script for POS Order History and Menu Management UI/UX modernization.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('====================================================');
console.log('🧪 Verifying Order History & Menu Management Modernization');
console.log('====================================================\n');

const rootDir = path.resolve(__dirname, '..');

// 1. Emoji Prohibition Check in targeted files
console.log('1. Checking for emojis in React POS History modules and the POS catalog...');
const posHistorySources = [
  'frontend/apps/pos/PosHistoryPanel.tsx',
  'frontend/apps/pos/history-entry.tsx',
  'frontend/apps/pos/history-store.ts',
  'frontend/shared/contracts/history-model.ts',
  'frontend/shared/i18n/pos-dictionary.ts',
  'frontend/shared/ui/PosIcons.tsx'
].map(rel => [rel, fs.readFileSync(path.join(rootDir, rel), 'utf8')]);
const posHistoryPanelTsx = posHistorySources[0][1];
const historyEntryTsx = posHistorySources[1][1];
const historyStoreTs = posHistorySources[2][1];
const menuCatalogTsx = fs.readFileSync(path.join(rootDir, 'frontend/apps/pos/MenuCatalogLists.tsx'), 'utf8');

// Common emojis to guard against in POS code
const forbiddenEmojis = ['📅', '📂', '📁', '⚙️', '✏️', '🗑️', '🍽️', '🏷️', '🧪', '🟢', '🔴', '📷', '➕', '📦', '🪑'];

forbiddenEmojis.forEach(emoji => {
    for (const [rel, src] of posHistorySources) {
        assert(!src.includes(emoji), `Forbidden emoji found in ${rel}: ${emoji}`);
    }
    assert(!menuCatalogTsx.includes(emoji), `Forbidden emoji found in menu catalog editor: ${emoji}`);
});
console.log('  ✓ No forbidden emojis found in React POS History modules & menu catalog editor');

// 2. HTML & React Mount Elements Check
console.log('2. Verifying DOM structure in orders.html and PosHistoryPanel.tsx...');
const ordersHtml = fs.readFileSync(path.join(rootDir, 'orders.html'), 'utf8');
assert(ordersHtml.includes('id="pos-history-react-root"'), 'Missing #pos-history-react-root mount in orders.html');
assert(ordersHtml.includes('src="/frontend/apps/pos/history-entry.tsx"'), 'Missing history-entry module script in orders.html');

const requiredHistoryIds = [
    'history-search-input',
    'btn-history-search-clear',
    'history-filter-group',
    'i18n-hist-filter-all',
    'i18n-hist-filter-dinein',
    'i18n-hist-filter-takeaway',
    'history-total-summary-badge',
    'btn-toggle-all-history'
];
requiredHistoryIds.forEach(id => {
    assert(
        posHistoryPanelTsx.includes(`id="${id}"`) || posHistoryPanelTsx.includes(`id: '${id}'`),
        `Missing required element ID in PosHistoryPanel.tsx: ${id}`
    );
});

const requiredHtmlIds = [
    'btn-menu-save',
    'btn-menu-add-item',
    'menu-categories'
];

requiredHtmlIds.forEach(id => {
    assert(ordersHtml.includes(`id="${id}"`), `Missing required element ID in orders.html: ${id}`);
});
console.log('  ✓ All required IDs for history toolbar and menu management are present');

// 3. I18N Parity Check
console.log('3. Verifying I18N keys parity in js/orders-i18n.js...');
const i18nJs = fs.readFileSync(path.join(rootDir, 'js/orders-i18n.js'), 'utf8');

const requiredI18nKeys = [
    'historySearchPlaceholder',
    'historyFilterAll',
    'historyFilterDineIn',
    'historyFilterTakeaway',
    'historyNoSearchResults',
    'historyNoSearchResultsSub',
    'btnClearFilter',
    'categoryTypeCatalogBadge',
    'menuItemBadgePlaceholder',
    'menuItemPricePlaceholder'
];

const vm = require('vm');
const i18nContext = {
    window: {},
    document: {
        documentElement: { lang: 'zh-TW' },
        addEventListener: () => {},
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null
    }
};
vm.createContext(i18nContext);
vm.runInContext(i18nJs + '\nthis.I18N = I18N;', i18nContext);
const I18N = i18nContext.I18N;

assert(I18N && I18N['zh-TW'] && I18N['vi'], 'I18N dictionary failed to load in VM');

requiredI18nKeys.forEach(key => {
    assert(I18N['zh-TW'][key], `Missing key '${key}' in I18N['zh-TW']`);
    assert(I18N['vi'][key], `Missing key '${key}' in I18N['vi']`);

    forbiddenEmojis.forEach(emoji => {
        assert(!I18N['zh-TW'][key].includes(emoji), `Emoji found in I18N['zh-TW'][${key}]: ${emoji}`);
        assert(!I18N['vi'][key].includes(emoji), `Emoji found in I18N['vi'][${key}]: ${emoji}`);
    });
});
console.log('  ✓ I18N dictionaries have full key coverage in zh-TW and vi, with 0 emojis in history & menu keys');

// 4. CSS Touch Target, Tailwind/shadcn & Style Rules
console.log('4. Verifying Tailwind/shadcn history styling and menu classes...');
const ordersCss = fs.readFileSync(path.join(rootDir, 'css/orders.css'), 'utf8');

const requiredHistoryShadcnMarkers = [
    'data-slot="card"',
    'ps-',
    '@shared/ui/badge',
    '@shared/ui/button',
    '@shared/ui/card',
    '@shared/ui/input',
    'history-toolbar',
    'history-search-box',
    'history-filter-btn'
];
const badgeTsx = fs.readFileSync(path.join(rootDir, 'frontend/shared/ui/badge.tsx'), 'utf8');
const cardTsx = fs.readFileSync(path.join(rootDir, 'frontend/shared/ui/card.tsx'), 'utf8');
const historyCombined = `${posHistoryPanelTsx}\n${badgeTsx}\n${cardTsx}`;
requiredHistoryShadcnMarkers.forEach(marker => {
    assert(historyCombined.includes(marker), `Missing Tailwind/shadcn marker for history UI: ${marker}`);
});

const requiredClasses = [
    '.menu-sidebar-panel',
    '.menu-manage-cats-btn',
    '.menu-editor-panel',
    '.menu-action-btn',
    '.menu-item-row',
    '.menu-item-main-fields',
    '.menu-item-price-input',
    '.menu-item-status-pill',
    '.status-dot'
];

requiredClasses.forEach(cls => {
    assert(ordersCss.includes(cls), `Missing CSS class in css/orders.css: ${cls}`);
});

// Assert menu-item-price-input is narrow (52px width, <= 60px)
const priceInputMatch = ordersCss.match(/\.menu-item-price-input\s*\{[^}]*width:\s*(\d+)px/);
assert(priceInputMatch && parseInt(priceInputMatch[1], 10) <= 56, `menu-item-price-input must be narrow (<= 56px), found: ${priceInputMatch ? priceInputMatch[1] : 'none'}`);

console.log('  ✓ History uses Tailwind + shadcn/ui and menu editor classes are verified');

// 5. TypeScript / React History Logic & Method Verification
console.log('5. Verifying function signatures & logic...');
assert(historyEntryTsx.includes('store.setSearchQuery'), 'Missing search handler in frontend/apps/pos/history-entry.tsx');
assert(historyEntryTsx.includes('store.clearSearch'), 'Missing clear handler in frontend/apps/pos/history-entry.tsx');
assert(historyEntryTsx.includes('store.setFilterType'), 'Missing filter handler in frontend/apps/pos/history-entry.tsx');
assert(historyStoreTs.includes('searchQuery'), 'Missing searchQuery state in frontend/apps/pos/history-store.ts');
assert(historyStoreTs.includes('filterType'), 'Missing filterType state in frontend/apps/pos/history-store.ts');

assert(menuCatalogTsx.includes('menu-item-status-block'), 'Missing stock status block in menu catalog editor');
assert(menuCatalogTsx.includes('stock-toggle-dot'), 'Missing stock toggle dot in menu catalog editor');
assert(menuCatalogTsx.includes('menu-item-drag-handle'), 'Missing item drag handle in menu catalog editor');

console.log('  ✓ React/TS history entry, filters, and status pill renderers verified');

// 6. Detailed Search & Filter Execution Verification
console.log('6. Running simulated search & filter tests with real-world sample orders...');

const historyModel = require(path.join(rootDir, 'frontend/shared/contracts/history-model.ts'));

const mockOrders = [
  {
    key: "B0906-T005",
    customer: "NICK EN",
    time: "2026-09-06 19:55",
    content: "訂單編號：B0906-T113\n\n1份 x Set 11 小綜合+飲料\n\n📍 用餐方式：外帶",
    total: 179,
    diningOption: "takeaway"
  },
  {
    key: "B0906-D002",
    customer: "Nguyễn Văn Thuận",
    time: "2026-09-06 12:30",
    content: "1 x Bánh mì thịt nướng\n1 x Cà phê sữa đá\n\n📍 Dịch vụ: Ăn tại chỗ",
    tableNumber: "5",
    total: 95,
    diningOption: "dine_in"
  }
];

// Test matchesHistorySearch
assert(historyModel.matchesHistorySearch(mockOrders[0], "T005"), "Should match order by key T005");
assert(historyModel.matchesHistorySearch(mockOrders[0], "#005"), "Should match order by key #005");
assert(historyModel.matchesHistorySearch(mockOrders[0], "nick"), "Should match customer nick");
assert(historyModel.matchesHistorySearch(mockOrders[0], "Set 11"), "Should match dish Set 11");
assert(!historyModel.matchesHistorySearch(mockOrders[0], "thuan"), "Should not match different customer");

assert(historyModel.matchesHistorySearch(mockOrders[1], "thuan"), "Should match unaccented thuan");
assert(historyModel.matchesHistorySearch(mockOrders[1], "banh mi"), "Should match unaccented banh mi");
assert(historyModel.matchesHistorySearch(mockOrders[1], "5"), "Should match table 5");

// Test isOrderDineIn
assert(!historyModel.isOrderDineIn(mockOrders[0]), "mockOrder 0 should be takeaway");
assert(historyModel.isOrderDineIn(mockOrders[1]), "mockOrder 1 should be dine_in");

console.log('  ✓ Search multi-field matching (key, customer, table, dishes, diacritics) and dining detection passed');

console.log('\n====================================================');
console.log('🎉 ALL VERIFICATION CHECKS PASSED SUCCESSFULLY!');
console.log('====================================================\n');
