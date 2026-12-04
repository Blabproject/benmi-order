const exploreHost = 'explore.blabfood.app';
const previewHost = /^[a-z0-9-]+\.benmi-order\.pages\.dev$/;
const directoryPath = '/stores';
const apiPath = '/api/marketplace/stores';
const pageSize = 50;
const orderHosts = new Set([
  'order.blabfood.app', 'blabfood.app', 'www.blabfood.app', 'benmi-order.pages.dev',
  'dev.benmi-order.pages.dev', 'staging.benmi-order.pages.dev',
]);
const schemaDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CONTENT_SIGNAL_DIRECTIVE = 'Content-Signal: ai-train=yes, search=yes, ai-input=yes';

/**
 * Builds a robots.txt payload with Content Signals and an optional sitemap directive.
 */
export function buildRobotsTxt(sitemapUrl) {
  const lines = ['User-agent: *', CONTENT_SIGNAL_DIRECTIVE, 'Allow: /'];
  if (sitemapUrl) lines.push(`Sitemap: ${sitemapUrl}`);
  return `${lines.join('\n')}\n`;
}
const copy = {
  'zh-TW': {
    directory: '店家目錄', hours: '營業時間', menu: '菜單精選', order: '線上點餐',
    summary: '菜單、營業時間與線上點餐', days: ['週日', '週一', '週二', '週三', '週四', '週五', '週六'],
  },
  vi: {
    directory: 'Danh sách quán', hours: 'Giờ mở cửa', menu: 'Món tiêu biểu', order: 'Đặt món',
    summary: 'Thực đơn, giờ mở cửa và đặt món', days: ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'],
  },
  en: {
    directory: 'Store directory', hours: 'Opening hours', menu: 'Menu highlights', order: 'Order online',
    summary: 'Menu, opening hours and online ordering', days: schemaDays,
  },
};

function escapeMarkup(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, char => entities[char]);
}

function httpsUrl(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function storePath(tenantId) {
  return `${directoryPath}/${encodeURIComponent(tenantId)}`;
}

function directoryPagePath(page) {
  return page === 1 ? directoryPath : `${directoryPath}?page=${page}`;
}

function documentHtml({ locale, title, description, origin, path, content, structuredData }) {
  const canonical = escapeMarkup(new URL(path, origin).href);
  const pageTitle = escapeMarkup(title);
  const summary = escapeMarkup(description);
  const schema = structuredData
    ? `<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>`
    : '';
  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${pageTitle}</title>
  <meta name="description" content="${summary}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${pageTitle}">
  <meta property="og:description" content="${summary}">
  <meta property="og:url" content="${canonical}">
  <link rel="stylesheet" href="/css/explore-stores.css?v=20261130_explore_stores_v1">
  ${schema}
</head>
<body>
  <header class="site-header"><a href="/">Blab <span>美食探索</span></a></header>
  ${content}
</body>
</html>`;
}

function renderStore(store, origin, requestedId) {
  if (store?.tenantId !== requestedId || !store.brandName || !store.storeAddress) throw new Error('Invalid public store');
  const orderUrl = httpsUrl(store.orderUrl);
  if (!orderUrl || !orderHosts.has(orderUrl.hostname)) throw new Error('Invalid public order URL');
  const locale = Object.hasOwn(copy, store.locale) ? store.locale : 'zh-TW';
  const strings = copy[locale];
  const path = storePath(store.tenantId);
  const title = `${store.brandName}｜${strings.summary}`;
  const description = `${store.brandName} · ${store.storeAddress} · ${strings.summary}`;
  const logoUrl = httpsUrl(store.logoUrl, origin);
  const openingHoursSpecification = [];
  const hoursRows = strings.days.flatMap((label, day) => {
    const ranges = store.weeklyHours?.[day] || [];
    if (ranges.length === 0) return [];
    for (const { start, end } of ranges) {
      openingHoursSpecification.push({
        '@type': 'OpeningHoursSpecification', dayOfWeek: schemaDays[day],
        opens: start, closes: end === '24:00' ? '23:59' : end,
      });
    }
    const times = ranges.map(({ start, end }) => `${escapeMarkup(start)}–${escapeMarkup(end)}`).join(', ');
    return [`<li><span>${label}</span><span>${times}</span></li>`];
  });
  const hours = hoursRows.length
    ? `<ul class="hours-list">${hoursRows.join('')}</ul>`
    : store.hoursText ? `<p class="hours-text">${escapeMarkup(store.hoursText)}</p>` : '';
  const menuItems = store.menuPreview.map(name => `<li>${escapeMarkup(name)}</li>`).join('');
  const structuredData = {
    '@context': 'https://schema.org', '@type': 'Restaurant',
    name: store.brandName, url: new URL(path, origin).href,
    address: { '@type': 'PostalAddress', streetAddress: store.storeAddress },
    menu: orderUrl.href,
    ...(logoUrl ? { image: logoUrl.href } : {}),
    ...(openingHoursSpecification.length ? { openingHoursSpecification } : {}),
  };

  return documentHtml({ locale, title, description, origin, path, structuredData, content: `
  <main class="content store-content">
    <a class="back-link" href="${directoryPath}">← ${strings.directory}</a>
    <section class="store-heading">
      ${logoUrl ? `<img class="store-logo" src="${escapeMarkup(logoUrl.href)}" alt="" width="72" height="72">` : ''}
      <div><h1>${escapeMarkup(store.brandName)}</h1><address>${escapeMarkup(store.storeAddress)}</address></div>
      <a class="order-link" href="${escapeMarkup(orderUrl.href)}">${strings.order}</a>
    </section>
    ${hours ? `<section class="info-section"><h2>${strings.hours}</h2>${hours}</section>` : ''}
    ${menuItems ? `<section class="info-section"><h2>${strings.menu}</h2><ul class="menu-list">${menuItems}</ul></section>` : ''}
  </main>` });
}

function renderDirectory(stores, page, origin) {
  const offset = (page - 1) * pageSize;
  const links = stores.slice(offset, offset + pageSize).map(store => `<li>
    <a href="${storePath(store.tenantId)}"><strong>${escapeMarkup(store.brandName)}</strong>
    <span>${escapeMarkup(store.storeAddress)}</span></a></li>`).join('');
  const pagination = [
    page > 1 ? `<a rel="prev" href="${directoryPagePath(page - 1)}">← 上一頁</a>` : '',
    offset + pageSize < stores.length ? `<a rel="next" href="${directoryPagePath(page + 1)}">下一頁 →</a>` : '',
  ].join('');
  return documentHtml({
    locale: 'zh-TW', title: page === 1 ? '店家目錄｜Blab 美食探索' : `店家目錄 · 第 ${page} 頁｜Blab 美食探索`,
    description: '查看 Blab 美食探索的店家地址、營業時間與菜單。', origin, path: directoryPagePath(page),
    content: `<main class="content"><h1>店家目錄</h1>
      ${links ? `<ul class="directory-list">${links}</ul>` : '<p>目前沒有公開的店家資料。</p>'}
      ${pagination ? `<nav class="pagination" aria-label="分頁">${pagination}</nav>` : ''}
    </main>`,
  });
}

export async function serveExploreDiscovery(context, url) {
  const production = url.hostname === exploreHost;
  if (!production && !previewHost.test(url.hostname)) return null;
  const { pathname } = url;
  if (pathname !== '/robots.txt' && pathname !== '/sitemap.xml' &&
      pathname !== directoryPath && !pathname.startsWith(`${directoryPath}/`)) return null;

  const respond = (body, contentType, status = 200, headers = {}) => new Response(
    context.request.method === 'HEAD' ? null : body,
    { status, headers: {
      'Content-Type': `${contentType}; charset=utf-8`,
      'Cache-Control': 'no-store',
      ...(!production ? { 'X-Robots-Tag': 'noindex' } : {}),
      ...headers,
    } },
  );
  const notFound = () => respond('找不到店家頁面。', 'text/plain', 404);

  if (context.request.method !== 'GET' && context.request.method !== 'HEAD') {
    return respond('Method not allowed', 'text/plain', 405, { Allow: 'GET, HEAD' });
  }
  if (pathname === '/robots.txt') {
    return respond(buildRobotsTxt(production ? `https://${exploreHost}/sitemap.xml` : null), 'text/plain');
  }
  if (pathname === '/sitemap.xml' && !production) return notFound();

  const storeRoute = pathname.match(/^\/stores(?:\/([a-zA-Z0-9_-]+))?\/?$/);
  if (pathname !== '/sitemap.xml' && !storeRoute) return notFound();
  if (pathname.endsWith('/')) {
    return respond(null, 'text/plain', 308, { Location: `${pathname.slice(0, -1)}${url.search}` });
  }
  const tenantId = storeRoute?.[1];
  const origin = production ? `https://${exploreHost}` : url.origin;
  const requestedPage = url.searchParams.get('page') || '1';
  const page = Number(requestedPage);
  if (pathname === directoryPath && (!/^\d+$/.test(requestedPage) || !Number.isSafeInteger(page) || page < 1)) return notFound();

  try {
    // Keep the Worker request URL environment-specific for the legacy ordering URL resolver.
    const workerOrigin = production
      ? 'https://benmi-worker-official.thuanmnc.workers.dev'
      : 'https://platform-worker-staging.thuanmnc.workers.dev';
    const endpoint = tenantId ? `${apiPath}/${tenantId}` : apiPath;
    const upstream = await context.env.PUBLIC_EXPLORE_API.fetch(new Request(new URL(endpoint, workerOrigin), {
      signal: AbortSignal.timeout(5000),
    }));
    const environment = production ? 'production' : 'staging';
    if (upstream.headers.get('X-Explore-Environment') !== environment) {
      throw new Error('Explore service binding environment mismatch');
    }
    if (tenantId && upstream.status === 404) return notFound();
    if (!upstream.ok) throw new Error(`Explore API HTTP ${upstream.status}`);
    const data = await upstream.json();
    if (tenantId) return respond(renderStore(data.store, origin, tenantId), 'text/html');
    if (!Array.isArray(data.stores) || data.stores.some(store =>
      typeof store?.tenantId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(store.tenantId))) {
      throw new Error('Invalid store directory');
    }

    if (pathname === '/sitemap.xml') {
      if (data.stores.length === 0) return notFound();
      const links = data.stores.map(store =>
        `  <url><loc>${escapeMarkup(new URL(storePath(store.tenantId), origin).href)}</loc></url>`,
      ).join('\n');
      return respond(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${links}\n</urlset>\n`, 'application/xml');
    }
    if (page > Math.max(1, Math.ceil(data.stores.length / pageSize))) return notFound();
    const emptyHeaders = data.stores.length === 0 ? { 'X-Robots-Tag': 'noindex' } : {};
    return respond(renderDirectory(data.stores, page, origin), 'text/html', 200, emptyHeaders);
  } catch (error) {
    console.error('[ExploreDiscovery] Public page unavailable', { pathname, error });
    return respond('暫時無法取得店家資料，請稍後再試。', 'text/plain', 503, { 'Retry-After': '60' });
  }
}
