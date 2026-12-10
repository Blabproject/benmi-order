#!/usr/bin/env node
/**
 * Compiles modular domain I18N source files into the browser runtime bundles:
 *   - i18n/pos/locales/*.json + i18n/pos/runtime.js -> js/orders-i18n.js
 *   - i18n/client/locales/*.json + i18n/client/runtime.js -> js/client-i18n.js
 *
 * Also validates:
 *   1. Zero duplicate keys across domain JSON files
 *   2. 100% locale parity across all required locales
 *   3. Valid value types (string or string[])
 *   4. With --check: verifies generated JS files are byte-for-byte up to date
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function formatJsDictionary(byLocale, baseIndent = 2, stepIndent = 2) {
  const pad = (n) => ' '.repeat(n);
  const lines = ['{'];
  const locales = Object.keys(byLocale);
  locales.forEach((loc, locIdx) => {
    const locKey = JSON.stringify(loc);
    lines.push(`${pad(baseIndent)}${locKey}: {`);
    const entries = Object.entries(byLocale[loc]);
    entries.forEach(([key, val], entryIdx) => {
      const formattedKey = IDENTIFIER_RE.test(key) ? key : JSON.stringify(key);
      const comma = entryIdx < entries.length - 1 ? ',' : '';
      lines.push(`${pad(baseIndent + stepIndent)}${formattedKey}: ${JSON.stringify(val)}${comma}`);
    });
    const locComma = locIdx < locales.length - 1 ? ',' : '';
    lines.push(`${pad(baseIndent)}}${locComma}`);
  });
  lines.push(`${pad(Math.max(0, baseIndent - stepIndent))}}`);
  return lines.join('\n');
}

const TARGETS = [
  {
    name: 'pos',
    localesDir: path.join(ROOT, 'i18n', 'pos', 'locales'),
    runtimeFile: path.join(ROOT, 'i18n', 'pos', 'runtime.js'),
    outputFile: path.join(ROOT, 'js', 'orders-i18n.js'),
    locales: ['zh-TW', 'vi'],
    render(byLocale, runtimeCode) {
      const header = [
        '// ==========================================',
        '// Benmi POS - Module: I18N & Localization',
        '// AUTO-GENERATED from i18n/pos/ — DO NOT EDIT DIRECTLY.',
        '// Edit i18n/pos/locales/*.json or i18n/pos/runtime.js and run: npm run build:i18n',
        '// ==========================================',
        '',
        `const I18N = ${formatJsDictionary(byLocale, 2, 2)};`,
        ''
      ].join('\n');
      return `${header}\n${runtimeCode.trimStart()}`;
    }
  },
  {
    name: 'client',
    localesDir: path.join(ROOT, 'i18n', 'client', 'locales'),
    runtimeFile: path.join(ROOT, 'i18n', 'client', 'runtime.js'),
    outputFile: path.join(ROOT, 'js', 'client-i18n.js'),
    locales: ['zh-TW', 'en', 'vi'],
    render(byLocale, runtimeCode) {
      const formattedDict = formatJsDictionary(byLocale, 8, 4);
      const marker = '/* __CLIENT_I18N_DICTIONARY__ */';
      if (!runtimeCode.includes(marker)) {
        throw new Error(`Missing ${marker} placeholder in ${this.runtimeFile}`);
      }
      const header = [
        '// ==========================================',
        '// Customer Menu & LIFF - Multi-language I18N Runtime',
        '// AUTO-GENERATED from i18n/client/ — DO NOT EDIT DIRECTLY.',
        '// Edit i18n/client/locales/*.json or i18n/client/runtime.js and run: npm run build:i18n',
        '// ==========================================',
        ''
      ].join('\n');
      return `${header}${runtimeCode.replace(marker, () => formattedDict)}`;
    }
  }
];

function isValidValue(val) {
  if (typeof val === 'string') return true;
  if (Array.isArray(val) && val.every((item) => typeof item === 'string')) return true;
  return false;
}

function loadTargetDictionary(target) {
  const files = fs
    .readdirSync(target.localesDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  if (files.length === 0) {
    throw new Error(`[i18n:${target.name}] No locale JSON files found in ${target.localesDir}`);
  }

  const seenKeySource = new Map();
  const byLocale = Object.fromEntries(target.locales.map((loc) => [loc, {}]));
  const errors = [];

  for (const file of files) {
    const fullPath = path.join(target.localesDir, file);
    const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      errors.push(`[i18n:${target.name}] ${file}: root must be a JSON object`);
      continue;
    }

    for (const [key, translations] of Object.entries(data)) {
      if (seenKeySource.has(key)) {
        errors.push(`[i18n:${target.name}] Duplicate key "${key}" in ${file} (already defined in ${seenKeySource.get(key)})`);
        continue;
      }
      seenKeySource.set(key, file);

      if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
        errors.push(`[i18n:${target.name}] ${file}: key "${key}" must map to an object of locales`);
        continue;
      }

      const presentLocales = Object.keys(translations);
      for (const loc of target.locales) {
        if (!Object.prototype.hasOwnProperty.call(translations, loc)) {
          errors.push(`[i18n:${target.name}] ${file}: key "${key}" is missing locale "${loc}"`);
          continue;
        }
        if (!isValidValue(translations[loc])) {
          errors.push(`[i18n:${target.name}] ${file}: key "${key}.${loc}" must be a string or string[]`);
          continue;
        }
        byLocale[loc][key] = translations[loc];
      }

      for (const extraLoc of presentLocales) {
        if (!target.locales.includes(extraLoc)) {
          errors.push(`[i18n:${target.name}] ${file}: key "${key}" has unsupported locale "${extraLoc}"`);
        }
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  return { byLocale, fileCount: files.length, keyCount: seenKeySource.size };
}

export function runBuildI18n({ check = false } = {}) {
  let hasDrift = false;
  for (const target of TARGETS) {
    const { byLocale, fileCount, keyCount } = loadTargetDictionary(target);
    const runtimeCode = fs.readFileSync(target.runtimeFile, 'utf8');
    const generated = target.render(byLocale, runtimeCode);

    if (check) {
      const existing = fs.existsSync(target.outputFile)
        ? fs.readFileSync(target.outputFile, 'utf8')
        : null;
      if (existing !== generated) {
        hasDrift = true;
        console.error(
          `[i18n:${target.name}] Out of sync: ${path.relative(ROOT, target.outputFile)} does not match i18n/${target.name}/. Run: npm run build:i18n`
        );
      } else {
        console.log(
          `  ✓ i18n/${target.name} (${fileCount} domain files, ${keyCount} keys × ${target.locales.length} locales) in sync`
        );
      }
    } else {
      fs.writeFileSync(target.outputFile, generated, 'utf8');
      console.log(
        `  ✓ Built ${path.relative(ROOT, target.outputFile)} from ${fileCount} domain files (${keyCount} keys × ${target.locales.length} locales)`
      );
    }
  }

  if (check && hasDrift) {
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  runBuildI18n({ check });
}
