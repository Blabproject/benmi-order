import {
  CONTENT_SIGNAL_DIRECTIVE as MARKDOWN_CONTENT_SIGNAL,
  acceptsMarkdown,
  appendVaryAccept,
  buildMarkdownFrontmatter,
  convertHtmlResponseToMarkdown,
  createMarkdownResponse,
} from '../../shared/markdown/markdown-negotiation.mjs';

export {
  acceptsMarkdown,
  appendVaryAccept,
  convertHtmlResponseToMarkdown,
  createMarkdownResponse,
};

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

function buildStoreModel(store, origin, requestedId) {
  if (store?.tenantId !== requestedId || !store.brandName || !store.storeAddress) throw new Error('Invalid public store');
  const orderUrl = httpsUrl(store.orderUrl);
  if (!orderUrl || !orderHosts.has(orderUrl.hostname)) throw new Error('Invalid public order URL');
  const locale = Object.hasOwn(copy, store.locale) ? store.locale : 'zh-TW';
  const strings = copy[locale];
  const path = storePath(store.tenantId);
  const canonicalUrl = new URL(path, origin).href;
  const title = `${store.brandName}｜${strings.summary}`;
  const description = `${store.brandName} · ${store.storeAddress} · ${strings.summary}`;
  const logoUrl = httpsUrl(store.logoUrl, origin);
  const openingHoursSpecification = [];
  const weeklyHourEntries = [];
  for (let day = 0; day < strings.days.length; day++) {
    const label = strings.days[day];
    const ranges = store.weeklyHours?.[day] || [];
    if (ranges.length === 0) continue;
    for (const { start, end } of ranges) {
      openingHoursSpecification.push({
        '@type': 'OpeningHoursSpecification', dayOfWeek: schemaDays[day],
        opens: start, closes: end === '24:00' ? '23:59' : end,
      });
    }
    weeklyHourEntries.push({
      label,
      times: ranges.map(({ start, end }) => `${start}–${end}`).join(', '),
    });
  }
  return {
    locale, strings, path, canonicalUrl, title, description, logoUrl,
    orderUrl, openingHoursSpecification, weeklyHourEntries,
  };
}

function renderStore(store, origin, requestedId) {
  const {
    locale, strings, path, title, description, logoUrl,
    orderUrl, openingHoursSpecification, weeklyHourEntries,
  } = buildStoreModel(store, origin, requestedId);
  const hoursRows = weeklyHourEntries.map(({ label, times }) =>
    `<li><span>${label}</span><span>${escapeMarkup(times)}</span></li>`,
  );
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

function renderStoreMarkdown(store, origin, requestedId) {
  const {
    strings, canonicalUrl, title, description, logoUrl, orderUrl, weeklyHourEntries,
  } = buildStoreModel(store, origin, requestedId);
  const directoryUrl = new URL(directoryPath, origin).href;
  const parts = [
    buildMarkdownFrontmatter({
      title,
      description,
      url: canonicalUrl,
      image: logoUrl ? logoUrl.href : '',
    }),
    `[← ${strings.directory}](${directoryUrl})`,
    `# ${store.brandName}`,
    store.storeAddress,
    `[${strings.order}](${orderUrl.href})`,
  ];

  if (weeklyHourEntries.length > 0) {
    parts.push(`## ${strings.hours}\n\n${weeklyHourEntries.map(({ label, times }) => `- **${label}**: ${times}`).join('\n')}`);
  } else if (store.hoursText) {
    parts.push(`## ${strings.hours}\n\n${store.hoursText}`);
  }

  if (Array.isArray(store.menuPreview) && store.menuPreview.length > 0) {
    parts.push(`## ${strings.menu}\n\n${store.menuPreview.map(name => `- ${name}`).join('\n')}`);
  }

  return `${parts.filter(Boolean).join('\n\n')}\n`;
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

function renderDirectoryMarkdown(stores, page, origin) {
  const offset = (page - 1) * pageSize;
  const pageStores = stores.slice(offset, offset + pageSize);
  const title = page === 1 ? '店家目錄｜Blab 美食探索' : `店家目錄 · 第 ${page} 頁｜Blab 美食探索`;
  const description = '查看 Blab 美食探索的店家地址、營業時間與菜單。';
  const canonicalUrl = new URL(directoryPagePath(page), origin).href;

  const parts = [
    buildMarkdownFrontmatter({ title, description, url: canonicalUrl }),
    '# 店家目錄',
  ];

  if (pageStores.length > 0) {
    parts.push(
      pageStores.map(store =>
        `- [${store.brandName}](${new URL(storePath(store.tenantId), origin).href}) — ${store.storeAddress}`
      ).join('\n'),
    );
  } else {
    parts.push('目前沒有公開的店家資料。');
  }

  const navLinks = [];
  if (page > 1) navLinks.push(`[← 上一頁](${new URL(directoryPagePath(page - 1), origin).href})`);
  if (offset + pageSize < stores.length) navLinks.push(`[下一頁 →](${new URL(directoryPagePath(page + 1), origin).href})`);
  if (navLinks.length > 0) parts.push(navLinks.join(' | '));

  return `${parts.join('\n\n')}\n`;
}

/**
 * Renders a clean Markdown overview for the Explore Marketplace root (`explore.blabfood.app/`).
 */
export async function serveExploreHomeMarkdown(context, url) {
  const production = url.hostname === exploreHost;
  const origin = production ? `https://${exploreHost}` : url.origin;
  const canonicalUrl = new URL('/', origin).href;
  const directoryUrl = new URL(directoryPath, origin).href;
  const parts = [
    buildMarkdownFrontmatter({
      title: 'Blab 美食探索 | 多店家線上點餐平台',
      description: '探索全台 Blab 平台合作優質餐廳、越式法國麵包、台式小吃、點心炸物，支援地圖導航、GPS 距離計算與即時線上點餐。',
      url: canonicalUrl,
    }),
    '# Blab 美食探索',
    '探索全台 Blab 平台合作優質餐廳、越式法國麵包、台式小吃、點心炸物，支援即時查看營業狀態與線上點餐。',
    `[瀏覽完整店家目錄](${directoryUrl})`,
  ];

  if (typeof context.env?.PUBLIC_EXPLORE_API?.fetch === 'function') {
    try {
      const workerOrigin = production
        ? 'https://benmi-worker-official.thuanmnc.workers.dev'
        : 'https://platform-worker-staging.thuanmnc.workers.dev';
      const upstream = await context.env.PUBLIC_EXPLORE_API.fetch(new Request(new URL(apiPath, workerOrigin), {
        signal: AbortSignal.timeout(3000),
      }));
      const environment = production ? 'production' : 'staging';
      if (upstream.ok && upstream.headers.get('X-Explore-Environment') === environment) {
        const data = await upstream.json();
        if (Array.isArray(data.stores) && data.stores.length > 0) {
          const validStores = data.stores
            .filter(store => typeof store?.tenantId === 'string' && /^[a-zA-Z0-9_-]+$/.test(store.tenantId))
            .slice(0, 20);
          if (validStores.length > 0) {
            parts.push(
              `## 合作店家\n\n${validStores.map(store =>
                `- [${store.brandName}](${new URL(storePath(store.tenantId), origin).href}) — ${store.storeAddress}`
              ).join('\n')}`,
            );
          }
        }
      }
    } catch {
      // Fall back to static marketplace overview when the directory binding is unavailable.
    }
  }

  return createMarkdownResponse(`${parts.join('\n\n')}\n`, {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    ...(!production ? { 'X-Robots-Tag': 'noindex' } : {}),
  }, {
    head: context.request.method === 'HEAD',
    contentSignal: MARKDOWN_CONTENT_SIGNAL,
  });
}

export async function serveExploreDiscovery(context, url) {
  const production = url.hostname === exploreHost;
  if (!production && !previewHost.test(url.hostname)) return null;
  const { pathname } = url;
  if (pathname !== '/robots.txt' && pathname !== '/sitemap.xml' &&
      pathname !== directoryPath && !pathname.startsWith(`${directoryPath}/`)) return null;

  const wantsMarkdown = acceptsMarkdown(context.request);
  const respond = (body, contentType, status = 200, headers = {}) => {
    const responseHeaders = new Headers({
      'Content-Type': `${contentType}; charset=utf-8`,
      'Cache-Control': 'no-store',
      ...(!production ? { 'X-Robots-Tag': 'noindex' } : {}),
      ...headers,
    });
    if (contentType === 'text/html') appendVaryAccept(responseHeaders);
    return new Response(
      context.request.method === 'HEAD' ? null : body,
      { status, headers: responseHeaders },
    );
  };
  const respondMarkdown = (markdown, extraHeaders = {}) => createMarkdownResponse(markdown, {
    'Cache-Control': 'no-store',
    ...(!production ? { 'X-Robots-Tag': 'noindex' } : {}),
    ...extraHeaders,
  }, {
    head: context.request.method === 'HEAD',
    contentSignal: MARKDOWN_CONTENT_SIGNAL,
  });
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
    if (tenantId) {
      return wantsMarkdown
        ? respondMarkdown(renderStoreMarkdown(data.store, origin, tenantId))
        : respond(renderStore(data.store, origin, tenantId), 'text/html');
    }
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
    return wantsMarkdown
      ? respondMarkdown(renderDirectoryMarkdown(data.stores, page, origin), emptyHeaders)
      : respond(renderDirectory(data.stores, page, origin), 'text/html', 200, emptyHeaders);
  } catch (error) {
    console.error('[ExploreDiscovery] Public page unavailable', { pathname, error });
    return respond('暫時無法取得店家資料，請稍後再試。', 'text/plain', 503, { 'Retry-After': '60' });
  }
}
