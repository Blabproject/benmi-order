const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('../benmi-worker-official/node_modules/typescript');

if (!require.extensions['.ts']) {
  require.extensions['.ts'] = (module, file) =>
    module._compile(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
      }).outputText,
      file
    );
}

const { fixture: menuFixture } = require('./helpers/option-groups.cjs');
const { normalizeCanonicalSubOptions } = require('../benmi-worker-official/src/modules/option-groups.ts');

test('Migration 0111 normalizes all 3 production sub_options_json formats idempotently', t => {
  const f = menuFixture();
  t.after(() => f.db.close());

  f.db.exec(`
    INSERT INTO modifier_groups (id, tenant_id, name, scope) VALUES ('g1', 'a', 'Flavor', 'order');
    INSERT INTO modifier_options (id, tenant_id, group_id, name, sub_options_json) VALUES
      ('opt_str', 'a', 'g1', '原味客製', '["不加香油","不加胡椒","不加胡椒加鹽巴"]'),
      ('opt_partial', 'a', 'g1', '三明治', '[{"name":"不沙拉","price":0},{"name":"加起司","price":15,"isOutOfStock":true}]'),
      ('opt_canon', 'a', 'g1', '冰塊', '[{"id":"opt_1","name":"正常","price":0,"productId":null}]'),
      ('opt_empty', 'a', 'g1', '無', '[]');
  `);

  const sql = fs.readFileSync('benmi-worker-official/migrations/0111_normalize_modifier_sub_options_json.sql', 'utf8');
  f.db.exec(sql);
  // Running a second time must be a complete no-op (idempotent)
  f.db.exec(sql);

  const rows = Object.fromEntries(
    f.db.prepare('SELECT id, sub_options_json FROM modifier_options WHERE group_id=?').all('g1').map(r => [r.id, JSON.parse(r.sub_options_json)])
  );

  assert.deepEqual(rows.opt_str, [
    { id: '不加香油', name: '不加香油', price: 0, productId: null },
    { id: '不加胡椒', name: '不加胡椒', price: 0, productId: null },
    { id: '不加胡椒加鹽巴', name: '不加胡椒加鹽巴', price: 0, productId: null },
  ]);
  assert.deepEqual(rows.opt_partial, [
    { id: '不沙拉', name: '不沙拉', price: 0, productId: null },
    { id: '加起司', name: '加起司', price: 15, productId: null, isOutOfStock: true },
  ]);
  assert.deepEqual(rows.opt_canon, [
    { id: 'opt_1', name: '正常', price: 0, productId: null },
  ]);
  assert.deepEqual(rows.opt_empty, []);
});

test('normalizeCanonicalSubOptions enforces canonical schema on write/read', () => {
  assert.deepEqual(normalizeCanonicalSubOptions(['不加香油', { name: '加蛋', price: 15 }]), [
    { id: '不加香油', name: '不加香油', price: 0, productId: null },
    { id: '加蛋', name: '加蛋', price: 15, productId: null },
  ]);
  assert.deepEqual(normalizeCanonicalSubOptions('[]'), []);
  assert.deepEqual(normalizeCanonicalSubOptions(null), []);
});
