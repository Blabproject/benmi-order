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
    if (!response.ok) return orderError('無法讀取店家設定，請稍後重試。', response.status === 404 ? 404 : 503);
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
    return serveInternalAsset(context, '/', { skipMarkdown: true });
  }

  if (url.hostname === ORDER_HOST && ['GET', 'HEAD'].includes(context.request.method)) {
    const match = url.pathname.match(/^\/([a-zA-Z0-9_-]+)\/?$/);
    if (match && !RESERVED_POS_PATHS.has(match[1])) return serveCustomerOrder(context, url, match[1]);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const tenantId = url.searchParams.get('tenant_id') || url.searchParams.get('tenant');
      if (tenantId && /^[a-zA-Z0-9_-]+$/.test(tenantId) && !RESERVED_POS_PATHS.has(tenantId)) return serveCustomerOrder(context, url, tenantId);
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
    return serveInternalAsset(context, "/orders", { skipMarkdown: true });
  }

  const wantsMarkdown = !isMarkdownExcluded(url) && acceptsMarkdown(context.request);
  const nextResponse = wantsMarkdown && context.request.method === 'HEAD'
    ? await context.next(new Request(context.request.url, { method: 'GET', headers: context.request.headers }))
    : await context.next();
  return negotiateHtmlResponse(context, nextResponse, url);
}
