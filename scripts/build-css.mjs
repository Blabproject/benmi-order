#!/usr/bin/env node
/**
 * Concatenates ordered CSS domain partials into the browser stylesheets:
 *   - styles/pos/*.css      -> css/orders.css
 *   - styles/pos-menu/*.css -> css/orders-menu.css
 *   - styles/client/*.css   -> index.css
 *
 * Preserves exact cascade order (partials are sorted lexicographically by NN- prefix).
 * Also validates:
 *   1. Balanced braces {} in every partial file
 *   2. With --check: verifies generated stylesheets are byte-for-byte up to date
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TARGETS = [
  {
    name: 'pos',
    sourceDir: path.join(ROOT, 'styles', 'pos'),
    outputFile: path.join(ROOT, 'css', 'orders.css')
  },
  {
    name: 'pos-menu',
    sourceDir: path.join(ROOT, 'styles', 'pos-menu'),
    outputFile: path.join(ROOT, 'css', 'orders-menu.css')
  },
  {
    name: 'client',
    sourceDir: path.join(ROOT, 'styles', 'client'),
    outputFile: path.join(ROOT, 'index.css')
  },
  {
    name: 'client-my-orders',
    sourceDir: path.join(ROOT, 'styles', 'client-my-orders'),
    outputFile: path.join(ROOT, 'css', 'client-my-orders.css')
  }
];

function checkBalancedBraces(css, relPath) {
  let depth = 0;
  let inComment = false;
  let quote = null;
  let line = 1;

  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];

    if (ch === '\n') line++;

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inComment = true;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth < 0) {
        throw new Error(`[css] Unexpected closing brace '}' in ${relPath}:${line}`);
      }
    }
  }

  if (inComment) {
    throw new Error(`[css] Unclosed comment '/*' in ${relPath}`);
  }
  if (depth !== 0) {
    throw new Error(`[css] Unbalanced braces in ${relPath} (remaining open depth: ${depth})`);
  }
}

function buildTarget(target) {
  const files = fs
    .readdirSync(target.sourceDir)
    .filter((f) => f.endsWith('.css'))
    .sort();
  if (files.length === 0) {
    throw new Error(`[css:${target.name}] No partial CSS files found in ${target.sourceDir}`);
  }

  const header = [
    '/* ==========================================================================',
    ` * AUTO-GENERATED from styles/${target.name}/ — DO NOT EDIT DIRECTLY.`,
    ` * Edit styles/${target.name}/*.css and run: npm run build:css`,
    ' * ========================================================================== */',
    ''
  ].join('\n');

  const parts = [];
  let totalLines = 0;
  for (const file of files) {
    const fullPath = path.join(target.sourceDir, file);
    const relPath = path.relative(ROOT, fullPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    checkBalancedBraces(content, relPath);
    totalLines += content.split('\n').length;
    parts.push(content.endsWith('\n') ? content : `${content}\n`);
  }

  return {
    content: header + parts.join(''),
    fileCount: files.length,
    totalLines
  };
}

export function runBuildCss({ check = false } = {}) {
  let hasDrift = false;
  for (const target of TARGETS) {
    const { content, fileCount, totalLines } = buildTarget(target);
    const relOut = path.relative(ROOT, target.outputFile);

    if (check) {
      const existing = fs.existsSync(target.outputFile)
        ? fs.readFileSync(target.outputFile, 'utf8')
        : null;
      if (existing !== content) {
        hasDrift = true;
        console.error(
          `[css:${target.name}] Out of sync: ${relOut} does not match styles/${target.name}/. Run: npm run build:css`
        );
      } else {
        console.log(`  ✓ styles/${target.name} (${fileCount} partials, ${totalLines} lines) in sync`);
      }
    } else {
      fs.writeFileSync(target.outputFile, content, 'utf8');
      console.log(`  ✓ Built ${relOut} from ${fileCount} partials (${totalLines} lines)`);
    }
  }

  if (check && hasDrift) {
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  runBuildCss({ check });
}
