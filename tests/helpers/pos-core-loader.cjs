// Shared helper to compile & cache frontend/apps/pos/core/window-adapter.ts as an ES2019 IIFE for VM tests.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('../../benmi-worker-official/node_modules/esbuild');

const ROOT = path.resolve(__dirname, '../..');
const CORE_DIR = path.join(ROOT, 'frontend', 'apps', 'pos', 'core');
const CORE_ENTRY_TS = path.join(CORE_DIR, 'window-adapter.ts');
const I18N_DIR = path.join(ROOT, 'i18n', 'pos', 'locales');
const SHARED_I18N = path.join(ROOT, 'frontend', 'shared', 'i18n', 'pos-dictionary.ts');
const TSCONFIG_PATH = path.join(ROOT, 'tsconfig.frontend.json');
const CACHE_DIR = path.join(ROOT, 'node_modules', '.cache');
const CACHE_META = path.join(CACHE_DIR, 'benmi-pos-core-test-bundle.meta.json');
const CACHE_IIFE = path.join(CACHE_DIR, 'benmi-pos-core-test.iife.js');

function getNewestMtime() {
  let max = 0;
  const check = filePath => {
    try {
      const m = fs.statSync(filePath).mtimeMs;
      if (m > max) max = m;
    } catch {
      // Ignore missing files.
    }
  };
  check(TSCONFIG_PATH);
  check(SHARED_I18N);
  check(path.join(ROOT, 'frontend', 'shared', 'infra', 'http.ts'));
  for (const dir of [CORE_DIR, I18N_DIR]) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if ((entry.endsWith('.ts') || entry.endsWith('.json')) && !entry.endsWith('.test.ts')) {
          check(path.join(dir, entry));
        }
      }
    } catch {
      // Ignore missing directory.
    }
  }
  return max;
}

function writeFileAtomic(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  const tmpPath = `${targetPath}.${suffix}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

function getPosCoreCode() {
  const newest = getNewestMtime();
  try {
    const meta = JSON.parse(fs.readFileSync(CACHE_META, 'utf8'));
    if (meta && meta.mtime >= newest && fs.existsSync(CACHE_IIFE)) {
      return fs.readFileSync(CACHE_IIFE, 'utf8');
    }
  } catch {
    // Rebuild cache cleanly.
  }

  const result = buildSync({
    entryPoints: [CORE_ENTRY_TS],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2019',
    tsconfig: TSCONFIG_PATH
  });

  const code = result.outputFiles[0].text;
  writeFileAtomic(CACHE_IIFE, code);
  writeFileAtomic(CACHE_META, JSON.stringify({ mtime: newest }));
  return code;
}

module.exports = {
  getPosCoreCode
};
