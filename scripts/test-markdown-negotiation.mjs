import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { onRequest } from '../functions/_middleware.js';
import {
  acceptsMarkdown,
  estimateMarkdownTokens,
  htmlToMarkdown,
} from '../frontend/shared/markdown/markdown-negotiation.mjs';

const ROOT = new URL('../', import.meta.url);
const readRootFile = name => fs.readFileSync(new URL(name, ROOT), 'utf8');

test('acceptsMarkdown parses Accept media types and quality weights accurately', () => {
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/markdown' } })), true);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/markdown; charset=utf-8' } })), true);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/markdown, text/html;q=0.9' } })), true);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/markdown, text/html' } })), true);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/html, text/markdown;q=0.5' } })), false);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } })), false);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: '*/*' } })), false);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { headers: { Accept: 'text/markdown;q=0' } })), false);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/')), false);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { method: 'POST', headers: { Accept: 'text/markdown' } })), false);
  assert.equal(acceptsMarkdown(new Request('https://blabfood.app/', { method: 'HEAD', headers: { Accept: 'text/markdown' } })), true);
});

test('htmlToMarkdown converts brand HTML pages into clean, compact Markdown', () => {
  const landingHtml = readRootFile('landing.html');
  const landingMd = htmlToMarkdown(landingHtml, { url: 'https://blabfood.app/' });
  assert.match(landingMd, /^---\ntitle: "Blab｜台灣餐飲 LINE 點餐與雲端 POS"/);
  assert.match(landingMd, /url: "https:\/\/blabfood\.app\/"/);
  assert.match(landingMd, /# 客人用 LINE 點餐/);
  assert.match(landingMd, /### 顧客點餐/);
  assert.match(landingMd, /步驟一：外帶預訂/);
  assert.match(landingMd, /### 需要 LINE 官方帳號嗎？/);
  assert.doesNotMatch(landingMd, /<svg|<script|<style|iso-flow-1|sticky-contact|跳到主要內容/);
  assert.ok(landingMd.length < landingHtml.length * 0.25);

  const guideHtml = readRootFile('line-ordering.html');
  const guideMd = htmlToMarkdown(guideHtml, { url: 'https://blabfood.app/line-ordering' });
  assert.match(guideMd, /# Blab LINE 點餐系統/);
  assert.match(guideMd, /## 顧客送出訂單後，店員在哪裡接單？/);
  assert.match(guideMd, /- \*\*菜單與營業時間。\*\*/);

  const aiHtml = readRootFile('ai-assistant.html');
  const aiMd = htmlToMarkdown(aiHtml, { url: 'https://blabfood.app/ai-assistant' });
  assert.match(aiMd, /# 店裡的數字/);
  assert.match(aiMd, /- \*\*今日營收\*\*: NT\$18,360/);
  assert.match(aiMd, /1\. 鹽烤雞腿飯 \*\*84 份\*\*/);
  assert.match(aiMd, /- \[x\] 鹽烤雞腿飯/);
  assert.match(aiMd, /## 功能願望清單/);

  const tableMd = htmlToMarkdown(`
    <html><head><title>Menu &amp; Prices</title>
    <meta name="agent:instructions" content="Use search">
    <meta name="agent:endpoint" content="https://blabfood.app/.well-known/search?q={query}">
    </head><body><main><h1>Menu &amp; Prices</h1>
    <table><tr><th>Item</th><th>Price</th></tr><tr><td>Banh Mi</td><td>NT$95</td></tr></table>
    </main></body></html>
  `);
  assert.match(tableMd, /agent:\n  instructions: "Use search"\n  endpoint: "https:\/\/blabfood\.app\/\.well-known\/search\?q=\{query\}"/);
  assert.match(tableMd, /\| Item \| Price \|\n\| --- \| --- \|\n\| Banh Mi \| NT\$95 \|/);
});

test('brand routes negotiate text/markdown while keeping HTML default and Vary: Accept', async () => {
  const pagesByPath = {
    '/landing': readRootFile('landing.html'),
    '/line-ordering': readRootFile('line-ordering.html'),
    '/ai-assistant': readRootFile('ai-assistant.html'),
    '/payment-result': readRootFile('payment-result.html'),
    '/orders': readRootFile('orders.html'),
  };

  const makeCtx = (url, { accept, method = 'GET' } = {}) => {
    const headers = accept ? { Accept: accept } : {};
    return {
      request: new Request(url, { method, headers }),
      env: {
        ASSETS: {
          fetch: async req => {
            const p = new URL(req.url).pathname;
            const body = pagesByPath[p] ?? '<html><body>default</body></html>';
            return new Response(req.method === 'HEAD' ? null : body, {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            });
          },
        },
      },
      next: async nextReq => {
        const req = nextReq || new Request(url, { method, headers });
        const p = new URL(req.url).pathname;
        const body = pagesByPath[p] ?? '<html><body>default</body></html>';
        return new Response(req.method === 'HEAD' ? null : body, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    };
  };

  // Browser default returns HTML + Vary: Accept
  const htmlRes = await onRequest(makeCtx('https://blabfood.app/', {
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  }));
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get('content-type'), /^text\/html/);
  assert.equal(htmlRes.headers.get('vary'), 'Accept');
  assert.equal(htmlRes.headers.get('x-markdown-tokens'), null);
  assert.match(await htmlRes.text(), /<!doctype html>/i);

  // Agent request returns Markdown + token count + Vary: Accept + Content-Signal
  for (const [url, expectedHeading] of [
    ['https://blabfood.app/', /# 客人用 LINE 點餐/],
    ['https://blabfood.app/line-ordering', /# Blab LINE 點餐系統/],
    ['https://blabfood.app/ai-assistant', /# 店裡的數字/],
  ]) {
    const mdRes = await onRequest(makeCtx(url, { accept: 'text/markdown' }));
    assert.equal(mdRes.status, 200, url);
    assert.equal(mdRes.headers.get('content-type'), 'text/markdown; charset=utf-8', url);
    assert.equal(mdRes.headers.get('vary'), 'Accept', url);
    assert.equal(mdRes.headers.get('content-signal'), 'ai-train=yes, search=yes, ai-input=yes', url);
    const mdBody = await mdRes.text();
    assert.match(mdBody, expectedHeading, url);
    assert.equal(mdRes.headers.get('x-markdown-tokens'), String(estimateMarkdownTokens(mdBody)), url);

    const headRes = await onRequest(makeCtx(url, { accept: 'text/markdown', method: 'HEAD' }));
    assert.equal(headRes.status, 200, `HEAD ${url}`);
    assert.equal(headRes.headers.get('content-type'), 'text/markdown; charset=utf-8', `HEAD ${url}`);
    assert.equal(headRes.headers.get('x-markdown-tokens'), mdRes.headers.get('x-markdown-tokens'), `HEAD ${url}`);
    assert.equal(await headRes.text(), '', `HEAD ${url}`);
  }

  // www.blabfood.app redirects permanently even when Accept: text/markdown is requested
  const wwwMd = await onRequest(makeCtx('https://www.blabfood.app/', { accept: 'text/markdown' }));
  assert.equal(wwwMd.status, 308);
  assert.equal(wwwMd.headers.get('location'), 'https://blabfood.app/');

  // Non-HTML discovery & redirects remain unchanged even when Accept includes text/markdown
  const robots = await onRequest(makeCtx('https://blabfood.app/robots.txt', { accept: 'text/markdown, */*;q=0.8' }));
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  const sitemap = await onRequest(makeCtx('https://blabfood.app/sitemap.xml', { accept: 'text/markdown, */*;q=0.8' }));
  assert.match(sitemap.headers.get('content-type'), /^application\/xml/);
  const alias = await onRequest(makeCtx('https://blabfood.app/landing', { accept: 'text/markdown' }));
  assert.equal(alias.status, 308);

  // POS & payment-result stay HTML
  const posRes = await onRequest(makeCtx('https://pos.blabfood.app/', { accept: 'text/markdown' }));
  assert.match(posRes.headers.get('content-type'), /^text\/html/);
  const payRes = await onRequest(makeCtx('https://blabfood.app/payment-result', { accept: 'text/markdown' }));
  assert.match(payRes.headers.get('content-type'), /^text\/html/);
});

test('explore.blabfood.app negotiates Markdown for home, store directory, and store detail pages', async () => {
  const sampleStores = [
    {
      tenantId: 'branch-a',
      brandName: 'Blab 越式麵包',
      storeAddress: '台北市大安區信義路四段 1 號',
      locale: 'zh-TW',
      orderUrl: 'https://order.blabfood.app/branch-a',
      logoUrl: 'https://explore.blabfood.app/blab_logo.png',
      weeklyHours: { 1: [{ start: '10:00', end: '20:00' }] },
      menuPreview: ['招牌越式法國麵包', '冰煉乳咖啡'],
    },
  ];

  const makeExploreCtx = (url, { accept, method = 'GET', withApi = true } = {}) => ({
    request: new Request(url, { method, headers: accept ? { Accept: accept } : {} }),
    env: {
      ASSETS: {
        fetch: async () => new Response(readRootFile('marketplace.html'), {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
      },
      ...(withApi ? {
        PUBLIC_EXPLORE_API: {
          fetch: async req => {
            const p = new URL(req.url).pathname;
            const headers = { 'X-Explore-Environment': 'production' };
            if (p === '/api/marketplace/stores/branch-a') {
              return Response.json({ store: sampleStores[0] }, { headers });
            }
            return Response.json({ stores: sampleStores }, { headers });
          },
        },
      } : {}),
    },
    next: async () => new Response('next'),
  });

  // Home page with Accept: text/markdown
  const homeMd = await onRequest(makeExploreCtx('https://explore.blabfood.app/', { accept: 'text/markdown' }));
  assert.equal(homeMd.status, 200);
  assert.equal(homeMd.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(homeMd.headers.get('vary'), 'Accept');
  assert.ok(Number(homeMd.headers.get('x-markdown-tokens')) > 0);
  const homeText = await homeMd.text();
  assert.match(homeText, /# Blab 美食探索/);
  assert.match(homeText, /https:\/\/explore\.blabfood\.app\/stores\/branch-a/);

  // Home page gracefully falls back when PUBLIC_EXPLORE_API is unavailable
  const fallbackMd = await onRequest(makeExploreCtx('https://explore.blabfood.app/', { accept: 'text/markdown', withApi: false }));
  assert.equal(fallbackMd.status, 200);
  assert.equal(fallbackMd.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.match(await fallbackMd.text(), /\[瀏覽完整店家目錄\]\(https:\/\/explore\.blabfood\.app\/stores\)/);

  // Home page without Accept: text/markdown returns HTML
  const homeHtml = await onRequest(makeExploreCtx('https://explore.blabfood.app/', { accept: 'text/html' }));
  assert.match(homeHtml.headers.get('content-type'), /^text\/html/);
  assert.equal(homeHtml.headers.get('vary'), 'Accept');

  // Directory /stores with Accept: text/markdown
  const dirMd = await onRequest(makeExploreCtx('https://explore.blabfood.app/stores', { accept: 'text/markdown' }));
  assert.equal(dirMd.status, 200);
  assert.equal(dirMd.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(dirMd.headers.get('vary'), 'Accept');
  assert.match(await dirMd.text(), /# 店家目錄[\s\S]*Blab 越式麵包/);

  // Store detail /stores/branch-a with Accept: text/markdown
  const storeMd = await onRequest(makeExploreCtx('https://explore.blabfood.app/stores/branch-a', { accept: 'text/markdown' }));
  assert.equal(storeMd.status, 200);
  assert.equal(storeMd.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(storeMd.headers.get('vary'), 'Accept');
  const storeText = await storeMd.text();
  assert.match(storeText, /# Blab 越式麵包/);
  assert.match(storeText, /台北市大安區信義路四段 1 號/);
  assert.match(storeText, /\[線上點餐\]\(https:\/\/order\.blabfood\.app\/branch-a\)/);
  assert.match(storeText, /## 營業時間[\s\S]*\*\*週一\*\*: 10:00–20:00/);
  assert.match(storeText, /## 菜單精選[\s\S]*- 招牌越式法國麵包/);
});
