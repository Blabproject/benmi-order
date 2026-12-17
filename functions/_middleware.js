import {
  serveExploreDiscovery,
  serveExploreHomeMarkdown,
  buildRobotsTxt,
  acceptsMarkdown,
  appendVaryAccept,
  convertHtmlResponseToMarkdown,
} from '../frontend/apps/marketplace/explore-pages.mjs';

/**
 * Serve the marketplace on explore.blabfood.app and POS on pos.blabfood.app.
 *
 * This is an internal asset fetch: the address bar remains on the clean
 * domain and no redirect is added to the request path.
 */
const EXPLORE_HOST = "explore.blabfood.app";
const POS_HOST = "pos.blabfood.app";
const ORDER_HOST = "order.blabfood.app";
const BRAND_ORIGIN = "https://blabfood.app";
const BRAND_HOSTS = new Set(["blabfood.app", "www.blabfood.app"]);
const BRAND_LANDING_PATHS = new Set(["/landing", "/landing/", "/landing.html"]);
const BRAND_GUIDE_PATH = "/line-ordering";
const BRAND_SITEMAP_PATHS = ["/", BRAND_GUIDE_PATH, "/ai-assistant"];
const CAMPAIGN_PARAM = /^(?:utm_[a-z0-9_]+|gclid|gbraid|wbraid|fbclid|msclkid)$/i;
const TENANT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const TENANT_QUERY_DOC_PATHS = new Set(["/", "/index.html", "/orders", "/orders/", "/orders.html"]);

function resolveWorkerOrigin(url) {
  const envParam = (url.searchParams.get('env') || '').trim().toLowerCase();
  if (envParam === 'dev') return 'https://platform-worker-dev.thuanmnc.workers.dev';
  if (envParam === 'staging' || envParam === 'test') return 'https://platform-worker-staging.thuanmnc.workers.dev';
  if (envParam === 'prod' || envParam === 'production') return 'https://benmi-worker-official.thuanmnc.workers.dev';
  if (url.hostname === 'dev.benmi-order.pages.dev') return 'https://platform-worker-dev.thuanmnc.workers.dev';
  if (url.hostname === 'staging.benmi-order.pages.dev') return 'https://platform-worker-staging.thuanmnc.workers.dev';
  return 'https://benmi-worker-official.thuanmnc.workers.dev';
}

async function serveNotFound(context) {
  const isHead = context.request.method === 'HEAD';
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  try {
    if (context.env?.ASSETS?.fetch) {
      const notFoundUrl = new URL('/404.html', context.request.url);
      const assetRes = await context.env.ASSETS.fetch(new Request(notFoundUrl, { method: isHead ? 'HEAD' : 'GET' }));
      if (assetRes && assetRes.status >= 200 && assetRes.status < 300) {
        return new Response(isHead ? null : assetRes.body, { status: 404, headers });
      }
    }
  } catch {
    // Fall back to minimal 404 HTML response below.
  }
  return new Response(isHead ? null : '<!DOCTYPE html><html lang="zh-TW"><head><meta charset="UTF-8"><title>404 — Page Not Found</title></head><body><h1>404</h1><p>Tenant not found.</p></body></html>', {
    status: 404,
    headers,
  });
}

async function validateTenantExists(url, tenantId) {
  if (!tenantId) return 'ok';
  if (!TENANT_ID_PATTERN.test(tenantId) || RESERVED_POS_PATHS.has(tenantId)) return 'not_found';
  if (typeof fetch !== 'function') return 'ok';
  try {
    const workerOrigin = resolveWorkerOrigin(url);
    const init = { cache: 'no-store' };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      init.signal = AbortSignal.timeout(8000);
    }
    const response = await fetch(`${workerOrigin}/api/config?tenant_id=${encodeURIComponent(tenantId)}`, init);
    if (response.status === 404 || response.status === 410) return 'not_found';
    if (response.ok) return 'ok';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

function extractExplicitQueryTenant(url) {
  const values = [...url.searchParams.getAll('tenant_id'), ...url.searchParams.getAll('tenant')]
    .map(v => v.trim())
    .filter(v => v.length > 0);
  if (values.length === 0) return { present: false, tenantId: null, invalid: false };
  const unique = [...new Set(values)];
  if (unique.length > 1) return { present: true, tenantId: null, invalid: true };
  const tenantId = unique[0];
  if (!TENANT_ID_PATTERN.test(tenantId) || RESERVED_POS_PATHS.has(tenantId)) {
    return { present: true, tenantId, invalid: true };
  }
  return { present: true, tenantId, invalid: false };
}

function extractPosTenant(url) {
  let pathTenant = null;
  const ordersMatch = url.pathname.match(/^\/([a-zA-Z0-9_-]+)\/orders\/?$/);
  if (ordersMatch && !RESERVED_POS_PATHS.has(ordersMatch[1])) {
    pathTenant = ordersMatch[1];
  } else {
    const tenantMatch = url.pathname.match(/^\/([a-zA-Z0-9_-]+)\/?$/);
    if (tenantMatch && !RESERVED_POS_PATHS.has(tenantMatch[1]) && !tenantMatch[1].includes('.')) {
      pathTenant = tenantMatch[1];
    }
  }
  const queryInfo = extractExplicitQueryTenant(url);
  if (queryInfo.invalid) return { tenantId: queryInfo.tenantId, invalid: true };
  if (pathTenant && queryInfo.tenantId && pathTenant !== queryInfo.tenantId) {
    return { tenantId: pathTenant, invalid: true };
  }
  const tenantId = pathTenant || queryInfo.tenantId;
  if (tenantId && (!TENANT_ID_PATTERN.test(tenantId) || RESERVED_POS_PATHS.has(tenantId))) {
    return { tenantId, invalid: true };
  }
  return { tenantId, invalid: false };
}

function isLineCallback(url) {
  return [...url.searchParams.keys()].some(key => key === 'code' || key === 'state' || key === 'access_token' || key.startsWith('liff.')) ||
    url.searchParams.has('liffClientId') || url.searchParams.has('liffRedirectUri');
}

function orderError(message, status) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function serveCustomerOrder(context, url, tenantId) {
  const directTenants = [...url.searchParams.getAll('tenant_id'), ...url.searchParams.getAll('tenant')];
  if (directTenants.some(value => value !== tenantId)) return orderError('點餐連結的店家資料不一致。', 400);
  try {
    const response = await fetch(`https://benmi-worker-official.thuanmnc.workers.dev/api/config?tenant_id=${encodeURIComponent(tenantId)}`, {
      cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      if (response.status === 404 || response.status === 410) return serveNotFound(context);
      return orderError('無法讀取店家設定，請稍後重試。', 503);
    }
    const config = await response.json();
    if (config.tenantId !== tenantId || !['legacy', 'blabfood'].includes(config.customerOrderDomain)) {
      return orderError('無法讀取店家設定，請稍後重試。', 503);
    }
    if (!isLineCallback(url) && (config.customerOrderDomain === 'legacy' || url.pathname === '/' || url.pathname === '/index.html')) {
      const target = new URL(config.orderUrl);
      if (!['https://benmi-order.pages.dev', 'https://blabfood.app', 'https://www.blabfood.app', 'https://order.blabfood.app'].includes(target.origin)) {
        return orderError('店家點餐連結設定有誤。', 503);
      }
      for (const [key, value] of url.searchParams) {
        if (key !== 'tenant' && key !== 'tenant_id') target.searchParams.set(key, value);
      }
      if (config.customerOrderDomain === 'legacy') target.searchParams.set('tenant_id', tenantId);
      return new Response(null, { status: 302, headers: { Location: target.toString(), 'Cache-Control': 'no-store' } });
    }
    // Internal fetch keeps both primary/secondary LIFF paths and SDK parameters intact.
    return serveInternalAsset(context, '/');
  } catch {
    return orderError('無法讀取店家設定，請稍後重試。', 503);
  }
}

const RESERVED_POS_PATHS = new Set([
  "orders",
  "orders.html",
  "index",
  "index.html",
  "marketplace",
  "marketplace.html",
  "landing",
  "landing.html",
  "payment-result",
  "staff-order",
  "favicon.ico",
  "robots.txt",
  "manifest.json",
  "css",
  "js",
  "icons",
  "fonts",
  "sound",
  "audio",
  "assets",
  "frontend",
  "dist",
  "api"
]);

function isPosRoute(pathname) {
  if (pathname === "/" || pathname === "/index.html" || pathname === "/orders" || pathname === "/orders/") {
    return true;
  }
  // Pattern /:tenant/orders or /:tenant/orders/
  const ordersMatch = pathname.match(/^\/([a-zA-Z0-9_-]+)\/orders\/?$/);
  if (ordersMatch) {
    return !RESERVED_POS_PATHS.has(ordersMatch[1]);
  }
  // Pattern /:tenant or /:tenant/ (single segment, no file extension)
  const tenantMatch = pathname.match(/^\/([a-zA-Z0-9_-]+)\/?$/);
  if (tenantMatch) {
    const seg = tenantMatch[1];
    if (!RESERVED_POS_PATHS.has(seg) && !seg.includes(".")) {
      return true;
    }
  }
  return false;
}

function isMarkdownExcluded(url) {
  return url.hostname === POS_HOST ||
    url.pathname === '/payment-result' ||
    url.pathname.startsWith('/payment-result.') ||
    url.pathname === '/staff-order' ||
    url.pathname.startsWith('/staff-order.');
}

async function negotiateHtmlResponse(context, response, url, { skipMarkdown = false } = {}) {
  if (!response || skipMarkdown || isMarkdownExcluded(url)) return response;
  const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.startsWith('text/html')) return response;

  if (acceptsMarkdown(context.request)) {
    return convertHtmlResponseToMarkdown(context.request, response, { url: url.href });
  }

  const headers = new Headers(response.headers);
  appendVaryAccept(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function serveInternalAsset(context, assetPath, { skipMarkdown = false } = {}) {
  const url = new URL(context.request.url);
  const assetUrl = new URL(context.request.url);
  assetUrl.pathname = assetPath;
  const wantsMarkdown = !skipMarkdown && !isMarkdownExcluded(url) && acceptsMarkdown(context.request);
  const assetHeaders = new Headers(context.request.headers);
  if (wantsMarkdown) assetHeaders.set('Accept', 'text/html');
  const assetInit = wantsMarkdown && context.request.method === 'HEAD'
    ? { method: 'GET', headers: assetHeaders }
    : { headers: assetHeaders };

  let response = await context.env.ASSETS.fetch(new Request(assetUrl, new Request(context.request, assetInit)));
  if (response.status >= 300 && response.status < 400 && response.headers.has("location")) {
    const redirectUrl = new URL(response.headers.get("location"), context.request.url);
    response = await context.env.ASSETS.fetch(new Request(redirectUrl, new Request(context.request, assetInit)));
  }
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");

  const assetResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  return negotiateHtmlResponse(context, assetResponse, url, { skipMarkdown });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const discovery = await serveExploreDiscovery(context, url);
  if (discovery) return discovery;

  if (BRAND_HOSTS.has(url.hostname) && ['GET', 'HEAD'].includes(context.request.method)) {
    const head = context.request.method === 'HEAD';
    if (url.pathname === '/robots.txt') {
      return new Response(head ? null : buildRobotsTxt(`${BRAND_ORIGIN}/sitemap.xml`), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      });
    }
    if (url.pathname === '/sitemap.xml') {
      const entries = BRAND_SITEMAP_PATHS.map(path => `  <url><loc>${BRAND_ORIGIN}${path}</loc></url>`).join('\n');
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
      return new Response(head ? null : sitemap, {
        headers: { 'Content-Type': 'application/xml; charset=utf-8' },
      });
    }
    if (url.pathname === `${BRAND_GUIDE_PATH}/` || url.pathname === `${BRAND_GUIDE_PATH}.html`) {
      url.pathname = BRAND_GUIDE_PATH;
      return Response.redirect(url, 308);
    }

    // Unrecognized query keys may carry legacy checkout or LIFF state.
    if ([...url.searchParams.keys()].every(key => CAMPAIGN_PARAM.test(key))) {
      if (url.pathname === '/') return serveInternalAsset(context, '/landing');
      if (BRAND_LANDING_PATHS.has(url.pathname)) return Response.redirect(new URL(`/${url.search}`, url.origin), 308);
      // The landing document sends fragment-only ordering links here on the same host.
      if (url.pathname === '/index.html') return serveInternalAsset(context, '/');
    }
  }

  // The embedded staff menu uses the shared customer document on the POS host.
  if (url.hostname === POS_HOST && url.searchParams.get('mode') === 'staff' &&
      ['/', '/index.html'].includes(url.pathname) && ['GET', 'HEAD'].includes(context.request.method)) {
    const staffTenant = extractExplicitQueryTenant(url);
    if (staffTenant.invalid || (staffTenant.tenantId && (await validateTenantExists(url, staffTenant.tenantId)) === 'not_found')) {
      return serveNotFound(context);
    }
    return serveInternalAsset(context, '/', { skipMarkdown: true });
  }

  if (url.hostname === ORDER_HOST && ['GET', 'HEAD'].includes(context.request.method)) {
    const match = url.pathname.match(/^\/([a-zA-Z0-9_-]+)\/?$/);
    if (match && !RESERVED_POS_PATHS.has(match[1])) return serveCustomerOrder(context, url, match[1]);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const tenantId = url.searchParams.get('tenant_id') || url.searchParams.get('tenant');
      if (tenantId) {
        if (TENANT_ID_PATTERN.test(tenantId) && !RESERVED_POS_PATHS.has(tenantId)) {
          return serveCustomerOrder(context, url, tenantId);
        }
        return serveNotFound(context);
      }
      return orderError('請使用包含店家名稱的點餐連結。', 400);
    }
  }

  // 1. Explore Marketplace routing: explore.blabfood.app -> /marketplace
  if (url.hostname === EXPLORE_HOST && (url.pathname === "/" || url.pathname === "/index.html")) {
    if (['GET', 'HEAD'].includes(context.request.method) && acceptsMarkdown(context.request)) {
      return serveExploreHomeMarkdown(context, url);
    }
    return serveInternalAsset(context, "/marketplace");
  }

  // 2. POS Dashboard routing: pos.blabfood.app -> /orders
  if (url.hostname === POS_HOST && isPosRoute(url.pathname)) {
    if (['GET', 'HEAD'].includes(context.request.method)) {
      const posTenant = extractPosTenant(url);
      if (posTenant.invalid || (posTenant.tenantId && (await validateTenantExists(url, posTenant.tenantId)) === 'not_found')) {
        return serveNotFound(context);
      }
    }
    return serveInternalAsset(context, "/orders", { skipMarkdown: true });
  }

  // 3. Validate explicit tenant query params on document routes (e.g. blabfood.app/?tenant_id=..., pages.dev/orders?tenant_id=...)
  if (['GET', 'HEAD'].includes(context.request.method) && TENANT_QUERY_DOC_PATHS.has(url.pathname)) {
    const queryTenant = extractExplicitQueryTenant(url);
    if (queryTenant.invalid || (queryTenant.tenantId && (await validateTenantExists(url, queryTenant.tenantId)) === 'not_found')) {
      return serveNotFound(context);
    }
  }

  const wantsMarkdown = !isMarkdownExcluded(url) && acceptsMarkdown(context.request);
  const nextResponse = wantsMarkdown && context.request.method === 'HEAD'
    ? await context.next(new Request(context.request.url, { method: 'GET', headers: context.request.headers }))
    : await context.next();
  return negotiateHtmlResponse(context, nextResponse, url);
}
