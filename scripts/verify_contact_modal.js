/**
 * scripts/verify_contact_modal.js
 * Verification test for BLAB Support & Contact Modal Redesign
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log("=================================================");
console.log("🔍 Verifying BLAB Support & Contact Modal Redesign...");
console.log("=================================================");

const ordersHtml = fs.readFileSync(path.join(__dirname, '../orders.html'), 'utf-8');
const posHistoryPanelTsx = fs.readFileSync(path.join(__dirname, '../frontend/apps/pos/PosHistoryPanel.tsx'), 'utf-8');
const historyEntryTsx = fs.readFileSync(path.join(__dirname, '../frontend/apps/pos/history-entry.tsx'), 'utf-8');
const coreJs = fs.readFileSync(path.join(__dirname, '../js/orders-core.js'), 'utf-8');
const modalsJs = fs.readFileSync(path.join(__dirname, '../js/orders-modals.js'), 'utf-8');
const posShellTsx = fs.readFileSync(path.join(__dirname, '../frontend/apps/pos/PosShell.tsx'), 'utf-8');
const dineInTsx = fs.readFileSync(path.join(__dirname, '../frontend/apps/pos/settings/DineInSettings.tsx'), 'utf-8');
const reportsTsx = fs.readFileSync(path.join(__dirname, '../frontend/apps/pos/settings/ReportsSettings.tsx'), 'utf-8');
const i18nJs = fs.readFileSync(path.join(__dirname, '../js/orders-i18n.js'), 'utf-8');

let errors = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    errors++;
  } else {
    console.log(`✓ ${message}`);
  }
}

// 1. Check HTML structure of blabContactModal
assert(ordersHtml.includes('id="blabContactModal"'), '#blabContactModal present in orders.html');

const requiredIds = [
  'id="i18n-modal-blab-title"',
  'id="i18n-modal-blab-subtitle"',
  'id="blab-contact-context-banner"',
  'id="blab-context-banner-title"',
  'id="blab-context-banner-desc"',
  'id="i18n-btn-modal-blab-line"',
  'id="i18n-blab-upgrade-title"',
  'id="i18n-blab-upgrade-sub"',
  'id="i18n-btn-modal-blab-upgrade"',
  'id="i18n-blab-hours-commitment"',
  'id="i18n-btn-modal-blab-close"'
];

for (const id of requiredIds) {
  assert(ordersHtml.includes(id), `Required semantic element ${id} present in orders.html`);
}

// 2. Check workspace call sites
assert(
  posShellTsx.includes("id === 'support' ? openBlabContactModal('support')"),
  'tab-support calls openBlabContactModal(\'support\')'
);

assert(
  dineInTsx.includes('id="setting-dinein-locked-body"') && dineInTsx.includes("actions.openBlabContactModal('upgrade')"),
  'Dine-in locked upgrade button calls openBlabContactModal(\'upgrade\')'
);

assert(
  reportsTsx.includes('id="setting-reports-locked-body"') && reportsTsx.includes("actions.openBlabContactModal('upgrade')"),
  'Reports locked upgrade button calls openBlabContactModal(\'upgrade\')'
);

// 3. Check POS History React module for clean SVG icons (No childish emojis)
assert(!posHistoryPanelTsx.includes('📦'), 'Emoji 📦 eliminated from frontend/apps/pos/PosHistoryPanel.tsx');
assert(!posHistoryPanelTsx.includes('💬'), 'Emoji 💬 eliminated from frontend/apps/pos/PosHistoryPanel.tsx');
assert(historyEntryTsx.includes('onOpenSupport={host.openSupport}') && coreJs.includes('openBlabContactModal("history")'),
  'History connects its support callback to the History contact modal');

// 4. Verify DOM VM logic & I18N
const elements = {};
function getMockElement(id) {
  if (!elements[id]) {
    elements[id] = {
      id,
      innerText: '',
      textContent: '',
      innerHTML: '',
      style: { display: 'none', background: '', borderColor: '' },
      querySelector: () => null,
      querySelectorAll: () => [],
      classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
      focus() {},
      setAttribute() {},
      getAttribute() { return null; }
    };
  }
  return elements[id];
}

const sandbox = {
  document: {
    getElementById(id) {
      return getMockElement(id);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {}
  },
  window: {},
  reviewingOrder: null,
  addEventListener() {},
  removeEventListener() {},
  getTenantIdFromUrl: () => 'test',
  fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }),
  console: { log: () => {}, warn: () => {}, error: () => {} },
  setTimeout: (fn) => fn(),
  clearTimeout: () => {}
};

sandbox.window = sandbox;
const context = vm.createContext(sandbox);

vm.runInContext(i18nJs, context);
vm.runInContext(modalsJs, context);

// Test context banner dynamic updates
vm.runInContext("openBlabContactModal('history')", context);
assert(
  getMockElement('blab-context-banner-title').textContent.includes('歷史訂單進階調閱') ||
  getMockElement('blab-context-banner-title').textContent.includes('Tra cứu dữ liệu'),
  `openBlabContactModal('history') banner title set correctly (${getMockElement('blab-context-banner-title').textContent})`
);

vm.runInContext("openBlabContactModal('upgrade')", context);
assert(
  getMockElement('blab-context-banner-title').textContent.includes('方案升級') ||
  getMockElement('blab-context-banner-title').textContent.includes('Mở khóa tính năng'),
  `openBlabContactModal('upgrade') banner title set correctly (${getMockElement('blab-context-banner-title').textContent})`
);

vm.runInContext("openBlabContactModal('support')", context);
assert(
  getMockElement('blab-contact-context-banner').style.display === 'none',
  "General support hides the order-specific banner"
);

// Test I18N switching
vm.runInContext("setLanguage('vi')", context);
assert(
  getMockElement('i18n-modal-blab-title').innerText === 'Hỗ trợ kỹ thuật & Liên hệ BLAB',
  `Vietnamese modal title translated correctly: "${getMockElement('i18n-modal-blab-title').innerText}"`
);
assert(
  getMockElement('i18n-btn-modal-blab-close').innerText === 'Đóng',
  `Vietnamese close button translated correctly: "${getMockElement('i18n-btn-modal-blab-close').innerText}"`
);

vm.runInContext("setLanguage('zh-TW')", context);
assert(
  getMockElement('i18n-modal-blab-title').innerText === 'BLAB 客服與技術支援',
  `Traditional Chinese modal title translated correctly: "${getMockElement('i18n-modal-blab-title').innerText}"`
);
assert(
  getMockElement('i18n-btn-modal-blab-close').innerText === '關閉',
  `Traditional Chinese close button translated correctly: "${getMockElement('i18n-btn-modal-blab-close').innerText}"`
);

if (errors > 0) {
  console.error(`\n❌ Completed with ${errors} error(s)`);
  process.exit(1);
} else {
  console.log("\n=================================================");
  console.log("🎉 ALL BLAB SUPPORT & CONTACT MODAL TESTS PASSED!");
  console.log("=================================================");
}
