// Shared helper to compile & cache frontend/apps/pos/printer/window-adapter.ts as an ES2019 IIFE for VM / browser tests.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('../../benmi-worker-official/node_modules/esbuild');

const ROOT = path.resolve(__dirname, '../..');
const PRINTER_DIR = path.join(ROOT, 'frontend', 'apps', 'pos', 'printer');
const PRINTER_ENTRY_TS = path.join(PRINTER_DIR, 'window-adapter.ts');
const TSCONFIG_PATH = path.join(ROOT, 'tsconfig.frontend.json');
const CACHE_DIR = path.join(ROOT, 'node_modules', '.cache');
const CACHE_META = path.join(CACHE_DIR, 'benmi-pos-printer-test-bundle.meta.json');
const CACHE_IIFE = path.join(CACHE_DIR, 'benmi-pos-printer-test.iife.js');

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
  try {
    for (const entry of fs.readdirSync(PRINTER_DIR)) {
      if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
        check(path.join(PRINTER_DIR, entry));
      }
    }
  } catch {
    // Ignore missing directory.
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

function getPrinterServiceCode() {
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
    entryPoints: [PRINTER_ENTRY_TS],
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
  getPrinterServiceCode
};
