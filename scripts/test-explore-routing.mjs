import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";
import {
  serveExploreDiscovery,
  serveExploreHomeMarkdown,
  buildRobotsTxt,
  acceptsMarkdown,
  appendVaryAccept,
  convertHtmlResponseToMarkdown,
} from "../frontend/apps/marketplace/explore-pages.mjs";

const source = (await readFile(new URL("../functions/_middleware.js", import.meta.url), "utf8"))
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*\n/m, "")
  .replace("export async function", "async function");

async function dispatch(url) {
  let servedAsset;
  const sandbox = {
    URL, Request, Response, Headers,
    serveExploreDiscovery, serveExploreHomeMarkdown, buildRobotsTxt,
    acceptsMarkdown, appendVaryAccept, convertHtmlResponseToMarkdown,
  };
  vm.runInNewContext(source, sandbox);
  const response = await sandbox.onRequest({
    request: new Request(url),
    env: {
      ASSETS: {
        fetch: async (request) => {
          servedAsset = request.url;
          return new Response("marketplace document", { headers: { "Content-Type": "text/html" } });
        },
      },
    },
    next: async () => new Response("default document"),
  });
  return { response, servedAsset };
}

test("explore root serves marketplace without redirect and retains query", async () => {
  const result = await dispatch("https://explore.blabfood.app/?source=qr");
  assert.equal(result.response.status, 200);
  assert.equal(new URL(result.servedAsset).pathname, "/marketplace");
  assert.equal(new URL(result.servedAsset).search, "?source=qr");
  assert.equal(result.response.headers.get("location"), null);
});

test("pos.blabfood.app serves orders at root, /:tenant/orders, and /:tenant while retaining query", async () => {
  for (const [url, expectedSearch] of [
    ["https://pos.blabfood.app/", ""],
    ["https://pos.blabfood.app/index.html", ""],
    ["https://pos.blabfood.app/?tenant_id=bsc", "?tenant_id=bsc"],
    ["https://pos.blabfood.app/bsc/orders", ""],
    ["https://pos.blabfood.app/bsc/orders?env=prod", "?env=prod"],
    ["https://pos.blabfood.app/bsc", ""],
    ["https://pos.blabfood.app/orders", ""],
  ]) {
    const result = await dispatch(url);
    assert.equal(result.response.status, 200, `Expected 200 for ${url}`);
    assert.equal(new URL(result.servedAsset).pathname, "/orders", `Expected /orders for ${url}`);
    assert.equal(new URL(result.servedAsset).search, expectedSearch, `Expected search ${expectedSearch} for ${url}`);
    assert.equal(result.response.headers.get("location"), null);
    assert.equal(result.response.headers.get("x-robots-tag"), "noindex, nofollow", `Expected noindex for ${url}`);
  }
});

test("other domains, static assets, and reserved paths retain existing Pages behavior", async () => {
  for (const url of [
    "https://blabfood.app/?tenant_id=benmi",
    "https://benmi-order.pages.dev/",
    "https://explore.blabfood.app/marketplace",
    "https://explore.blabfood.app/js/marketplace.js",
    "https://pos.blabfood.app/css/orders.css",
    "https://pos.blabfood.app/js/orders-core.js",
    "https://pos.blabfood.app/favicon.ico",
    "https://pos.blabfood.app/manifest.json",
  ]) {
    const result = await dispatch(url);
    assert.equal(result.servedAsset, undefined, `Expected pass-through for ${url}`);
    assert.equal(await result.response.text(), "default document");
  }
});



test("POS staff mode serves the shared customer menu instead of the dashboard", async () => {
  for (const entry of ['/', '/index.html']) {
    const result = await dispatch(`https://pos.blabfood.app${entry}?mode=staff&tenant_id=demo&embedded=1`);
    assert.equal(result.response.status, 200);
    assert.equal(new URL(result.servedAsset).pathname, '/');
    assert.equal(result.response.headers.get('location'), null);
    assert.equal(result.response.headers.get('x-robots-tag'), 'noindex, nofollow');
  }
});

async function dispatchWithConfig(url, { validTenants = new Set(['bsc', 'benmi', 'demo']), configStatus = null } = {}) {
  const fetchedConfigs = [];
  let servedAsset;
  const sandbox = {
    URL, Request, Response, Headers, AbortSignal,
    serveExploreDiscovery, serveExploreHomeMarkdown, buildRobotsTxt,
    acceptsMarkdown, appendVaryAccept, convertHtmlResponseToMarkdown,
    fetch: async (targetUrl) => {
      fetchedConfigs.push(String(targetUrl));
      if (configStatus !== null) return new Response('err', { status: configStatus });
      const tenant = new URL(String(targetUrl)).searchParams.get('tenant_id');
      if (validTenants.has(tenant)) {
        return Response.json({ tenantId: tenant });
      }
      return Response.json({ error: 'Tenant not found' }, { status: 404 });
    },
  };
  vm.runInNewContext(source, sandbox);
  const response = await sandbox.onRequest({
    request: new Request(url),
    env: {
      ASSETS: {
        fetch: async (request) => {
          servedAsset = request.url;
          const pathname = new URL(request.url).pathname;
          return new Response(pathname === '/404.html' ? '<html>404 page</html>' : 'ok document', {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        },
      },
    },
    next: async () => new Response('default document'),
  });
  return { response, servedAsset, fetchedConfigs };
}

test("unknown or invalid tenants return 404 with no-store across POS, brand, and preview routes", async () => {
  for (const url of [
    "https://pos.blabfood.app/unknown_shop",
    "https://pos.blabfood.app/unknown_shop/orders",
    "https://pos.blabfood.app/orders?tenant_id=unknown_shop",
    "https://pos.blabfood.app/?tenant_id=unknown_shop",
    "https://pos.blabfood.app/?mode=staff&tenant_id=unknown_shop",
    "https://pos.blabfood.app/bsc?tenant_id=benmi",
    "https://blabfood.app/?tenant_id=unknown_shop",
    "https://benmi-order.pages.dev/orders.html?tenant_id=unknown_shop",
    "https://staging.benmi-order.pages.dev/orders?tenant_id=unknown_shop",
  ]) {
    const result = await dispatchWithConfig(url);
    assert.equal(result.response.status, 404, `Expected 404 for ${url}`);
    assert.equal(result.response.headers.get("cache-control"), "no-store", `Expected no-store for ${url}`);
    assert.equal(new URL(result.servedAsset).pathname, "/404.html", `Expected /404.html for ${url}`);
  }

  // Staging preview queries staging worker, not production worker
  const stagingRes = await dispatchWithConfig("https://staging.benmi-order.pages.dev/orders?tenant_id=unknown_shop");
  assert.match(stagingRes.fetchedConfigs[0], /^https:\/\/platform-worker-staging\.thuanmnc\.workers\.dev\/api\/config\?/);

  // Root POS without explicit tenant still loads (for APK / saved localStorage)
  const barePos = await dispatchWithConfig("https://pos.blabfood.app/");
  assert.equal(barePos.response.status, 200);
  assert.equal(barePos.fetchedConfigs.length, 0);

  // Soft-deleted tenant (Worker returns 410 TENANT_DELETED) also returns 404
  const deletedTenant = await dispatchWithConfig("https://pos.blabfood.app/miyansuo", { configStatus: 410 });
  assert.equal(deletedTenant.response.status, 404);
  assert.equal(deletedTenant.response.headers.get("cache-control"), "no-store");
  assert.equal(new URL(deletedTenant.servedAsset).pathname, "/404.html");

  // Transient 503 from Worker fails open on POS so tablets are not bricked
  const transient = await dispatchWithConfig("https://pos.blabfood.app/bsc/orders", { configStatus: 503 });
  assert.equal(transient.response.status, 200);
});
