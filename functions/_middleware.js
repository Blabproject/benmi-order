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
const BRAND_AI_PATH = "/ai-assistant";
const BRAND_PRIVACY_PATH = "/privacy";
const BRAND_TERMS_PATH = "/terms";
const BRAND_SITEMAP_PATHS = ["/", BRAND_GUIDE_PATH, BRAND_AI_PATH, BRAND_PRIVACY_PATH, BRAND_TERMS_PATH];
const BRAND_SITEMAP_LASTMOD = "2026-12-23";
const BRAND_DISCOVERY_PATHS = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt"]);
const CAMPAIGN_PARAM = /^(?:utm_[a-z0-9_]+|gclid|gbraid|wbraid|fbclid|msclkid)$/i;
const TENANT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const TENANT_QUERY_DOC_PATHS = new Set(["/", "/index.html", "/orders", "/orders/", "/orders.html"]);

function normalizeBrandPathname(pathname) {
  if (BRAND_LANDING_PATHS.has(pathname)) return "/";
  if (pathname === `${BRAND_GUIDE_PATH}/` || pathname === `${BRAND_GUIDE_PATH}.html`) return BRAND_GUIDE_PATH;
  if (pathname === `${BRAND_AI_PATH}/` || pathname === `${BRAND_AI_PATH}.html`) return BRAND_AI_PATH;
  if (pathname === `${BRAND_PRIVACY_PATH}/` || pathname === `${BRAND_PRIVACY_PATH}.html`) return BRAND_PRIVACY_PATH;
  if (pathname === `${BRAND_TERMS_PATH}/` || pathname === `${BRAND_TERMS_PATH}.html`) return BRAND_TERMS_PATH;
  return pathname;
}

function isBrandRedirectablePath(pathname) {
  return pathname === "/" ||
    BRAND_DISCOVERY_PATHS.has(pathname) ||
    BRAND_LANDING_PATHS.has(pathname) ||
    pathname === BRAND_GUIDE_PATH ||
    pathname === `${BRAND_GUIDE_PATH}/` ||
    pathname === `${BRAND_GUIDE_PATH}.html` ||
    pathname === BRAND_AI_PATH ||
    pathname === `${BRAND_AI_PATH}/` ||
    pathname === `${BRAND_AI_PATH}.html` ||
    pathname === BRAND_PRIVACY_PATH ||
    pathname === `${BRAND_PRIVACY_PATH}/` ||
    pathname === `${BRAND_PRIVACY_PATH}.html` ||
    pathname === BRAND_TERMS_PATH ||
    pathname === `${BRAND_TERMS_PATH}/` ||
    pathname === `${BRAND_TERMS_PATH}.html`;
}

function withNoIndexHeader(response) {
  if (!response) return response;
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function buildBrandLlmsTxt() {
  return [
    "# Blab",
    "",
    "> Blab（blabfood.app）是台灣餐飲業者的 LINE 點餐與雲端 POS 平台，整合外帶預約、內用桌邊掃碼、櫃檯雲端 POS 接單、出單機列印與 LINE 取餐通知。",
    "",
    "## 核心頁面",
    "",
    "- [Blab 首頁](https://blabfood.app/): 台灣餐飲 LINE 點餐與雲端 POS 介紹、D021 外帶訂單流程示範、運作流程與常見問題。",
    "- [LINE 點餐系統指南](https://blabfood.app/line-ordering): 外帶預約取餐、內用桌邊 QR Code 掃碼、LINE 取餐通知與導入前準備清單。",
    "- [AI 營運助手](https://blabfood.app/ai-assistant): 在 Blab POS 用文字或語音查詢營收、熱銷排行與尖峰時段，並先核對再套用售完／恢復供應（目前開發環境測試中）。",
    "- [隱私權政策](https://blabfood.app/privacy): Blab 與 Blab POS（app.blabfood.pos）的資料收集、權限用途、分享與刪除說明。",
    "- [服務條款](https://blabfood.app/terms): 本米股份有限公司提供之 BLAB 線上點餐系統與 BLAB App 服務條款。",
    "",
    "## 生態與完整文件",
    "",
    "- [Blab 美食探索](https://explore.blabfood.app/): 瀏覽全台合作餐廳並直接線上點餐。",
    "- [合作店家目錄](https://explore.blabfood.app/stores): 公開合作店家的地址、營業時間、精選菜單與點餐連結。",
    "- [完整內容摘要（llms-full.txt）](https://blabfood.app/llms-full.txt): 包含流程、功能、導入清單與常見問題的完整純文字參考。",
    "- [Sitemap](https://blabfood.app/sitemap.xml): 網站公開頁面清單。",
    "",
    "## 聯絡方式",
    "",
    "- LINE 官方諮詢: https://line.me/ti/p/8k-DsB-f5Y",
    "- Email: blab.taiwan@gmail.com",
    "- 說明：所有品牌 HTML 頁面均支援 HTTP `Accept: text/markdown` 內容協商。",
    "",
  ].join("\n");
}

function buildBrandLlmsFullTxt() {
  return [
    "# Blab｜台灣餐飲 LINE 點餐與雲端 POS（完整參考）",
    "",
    "> Blab（blabfood.app）為台灣餐飲業者提供 LINE 點餐、雲端 POS 接單與取餐通知。顧客無需下載 App，可直接從店家 LINE 官方帳號、點餐連結或桌邊 QR Code 開啟菜單，外帶預訂與內用訂單皆即時進入櫃檯 Blab POS。",
    "",
    "## 核心能力",
    "",
    "- **LINE 點餐（免下載 App）**：顧客從店家分享的點餐連結、LINE 官方帳號或桌邊 QR Code 選餐與下單。",
    "- **外帶預約取餐**：店家開放外帶預約時，顧客可在點餐時選擇門市提供的取餐時段，店員在 POS 依時段安排備餐。",
    "- **內用桌邊掃碼**：啟用內用點餐並設定桌號後，訂單會自動帶上桌號，方便店員核對送餐位置。",
    "- **雲端 POS 接單與列印**：可用現有平板查看並處理訂單，需要列印時可依現有出單機或標籤機型號與連線方式確認相容性。",
    "- **LINE 取餐通知**：完成 LINE 串接並啟用後，餐點備好時由店員透過 Blab POS 發送取餐通知。",
    "- **AI 營運助手（開發環境測試中）**：在 POS 用文字或語音查營收、熱銷餐點與尖峰時段，售完／恢復供應採先確認提案再套用。",
    "",
    "## D021 外帶訂單示範流程",
    "",
    "1. **顧客點餐**：顧客在 LINE 選餐、送出外帶訂單，並看到取餐號碼 D021。",
    "2. **櫃檯接單**：D021 出現在 Blab POS，店員查看餐點和備註，確認後開始備餐。",
    "3. **通知取餐**：餐點備好後，店員標記完成，顧客透過 LINE 收到 D021 的取餐通知。",
    "",
    "## 店家運作流程（三步驟）",
    "",
    "1. **多元入口整合**：外帶預訂、內用掃碼與 LINE 點餐三管道匯入合作店家。",
    "2. **櫃檯接單與印單**：資料即時同步至 Blab POS 雲端引擎，店員查看並處理訂單。",
    "3. **LINE 取餐通知**：備餐完成後透過 LINE 推播取餐通知並累積熟客回購。",
    "",
    "## LINE 點餐導入指南（https://blabfood.app/line-ordering）",
    "",
    "### 顧客送出訂單後，店員在哪裡接單？",
    "店員在 Blab POS 查看新訂單，核對餐點、客製選項與備註，確認後開始備餐。需要列印時，可依現有出單機或標籤機的型號與連線方式確認相容性。",
    "",
    "### 外帶顧客可以預約取餐時間嗎？",
    "可以。店家開放外帶預約時，顧客可在點餐時選擇門市提供的取餐時段。店員在 POS 查看取餐時間，安排備餐與交付。",
    "",
    "### 內用掃碼點餐如何對應桌號？",
    "啟用內用點餐並設定桌號後，店家可放置對應桌號的 QR Code。顧客掃碼開啟菜單，送出的訂單會帶上桌號，方便店員在 POS 確認送餐位置。",
    "",
    "### 顧客何時會收到 LINE 取餐通知？",
    "門市完成 LINE 串接並啟用取餐通知後，店員可在餐點備好時，透過 Blab POS 通知顧客取餐。若要把點餐入口放進店家的 LINE 官方帳號，也需要先完成對應的 LINE 設定。",
    "",
    "### 餐飲店導入前要準備什麼？",
    "- **菜單與營業時間**：準備品項、價格、加料或客製選項，以及開放點餐的時段。",
    "- **外帶與內用流程**：決定是否開放外帶預約、桌邊掃碼，並整理桌號與取餐方式。",
    "- **LINE 帳號與櫃檯設備**：確認現有的 LINE 官方帳號、平板和出單機。諮詢時可提供設備型號與連線方式。",
    "",
    "## AI 營運助手（https://blabfood.app/ai-assistant）",
    "",
    "目前在開發環境測試，啟用後可從 Blab POS 側邊欄「AI 助手」開啟：",
    "- **查營收與熱銷**：用門市訂單資料查營收、完成單數與平均客單價，並比較不同期間與尖峰時段。",
    "- **用語音輸入問題**：錄音轉文字，送出前可先核對或修改辨識結果。",
    "- **核對後更新供應狀態**：提出單品或多項餐點的售完、恢復供應提案，確認勾選後才會更新菜單。",
    "- **規劃中願望清單**：新增餐點與調整價格、調整營業與接單時段、草擬 LINE 活動通知。",
    "",
    "### 在哪裡開啟 AI 營運助手？",
    "門市啟用功能後，可從 Blab POS 側邊欄的「AI 助手」開啟。功能目前在開發環境測試，可透過 LINE 詢問體驗方式。",
    "",
    "### 助手會直接修改菜單嗎？",
    "售完與恢復供應會先呈現待確認提案。您可以檢查品項、取消提案，或確認套用選取的品項。",
    "",
    "### 語音輸入需要什麼？",
    "需使用支援錄音的瀏覽器，並允許麥克風權限。也可以直接輸入文字。",
    "",
    "## 常見問題（https://blabfood.app/#faq）",
    "",
    "### 需要 LINE 官方帳號嗎？",
    "如果希望顧客從您的 LINE 官方帳號進入菜單，並收到 LINE 取餐通知，需要先完成 LINE 串接。諮詢時可以一起確認您現有的帳號和設定。",
    "",
    "### 可以用現有的平板和出單機嗎？",
    "可以先用現有平板查看 Blab POS。若需要列印，請提供設備型號和連線方式，確認您的出單機或標籤機是否適用。",
    "",
    "### 設定菜單要準備什麼？",
    "先準備品項、價格、客製選項及營業時間。如果已有紙本菜單、照片或試算表，諮詢時可以帶著一起確認。",
    "",
    "### 建置和使用費用怎麼算？",
    "請透過 LINE 告訴我們店型、需要的點餐方式和設備，我們會依您的使用需求說明適用方案與費用。",
    "",
    "## 公開店家目錄與聯絡方式",
    "",
    "- 合作店家探索：https://explore.blabfood.app/stores",
    "- LINE 官方諮詢：https://line.me/ti/p/8k-DsB-f5Y",
    "- Email：blab.taiwan@gmail.com",
    "",
  ].join("\n");
}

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
  "privacy",
  "privacy.html",
  "terms",
  "terms.html",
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
    const onlyCampaignParams = [...url.searchParams.keys()].every(key => CAMPAIGN_PARAM.test(key));
    if (url.hostname === 'www.blabfood.app' && onlyCampaignParams && isBrandRedirectablePath(url.pathname)) {
      const targetPath = normalizeBrandPathname(url.pathname);
      return Response.redirect(`${BRAND_ORIGIN}${targetPath}${url.search}`, 308);
    }
    if (url.pathname === '/robots.txt') {
      return new Response(head ? null : buildRobotsTxt(`${BRAND_ORIGIN}/sitemap.xml`), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      });
    }
    if (url.pathname === '/sitemap.xml') {
      const entries = BRAND_SITEMAP_PATHS
        .map(path => `  <url><loc>${BRAND_ORIGIN}${path}</loc><lastmod>${BRAND_SITEMAP_LASTMOD}</lastmod></url>`)
        .join('\n');
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
      return new Response(head ? null : sitemap, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      });
    }
    if (url.pathname === '/llms.txt' || url.pathname === '/llms-full.txt') {
      const body = url.pathname === '/llms.txt' ? buildBrandLlmsTxt() : buildBrandLlmsFullTxt();
      return new Response(head ? null : body, {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'Content-Signal': 'ai-train=yes, search=yes, ai-input=yes',
        },
      });
    }
    const normalizedPath = normalizeBrandPathname(url.pathname);
    if (normalizedPath !== url.pathname && !BRAND_LANDING_PATHS.has(url.pathname)) {
      return Response.redirect(`${BRAND_ORIGIN}${normalizedPath}${url.search}`, 308);
    }

    // Unrecognized query keys may carry legacy checkout or LIFF state.
    if (onlyCampaignParams) {
      if (url.pathname === '/') return serveInternalAsset(context, '/landing');
      if (BRAND_LANDING_PATHS.has(url.pathname)) return Response.redirect(`${BRAND_ORIGIN}/${url.search}`, 308);
      // The landing document sends fragment-only ordering links here on the same host.
      if (url.pathname === '/index.html') return withNoIndexHeader(await serveInternalAsset(context, '/'));
    }
  }

  // The embedded staff menu uses the shared customer document on the POS host.
  if (url.hostname === POS_HOST && url.searchParams.get('mode') === 'staff' &&
      ['/', '/index.html'].includes(url.pathname) && ['GET', 'HEAD'].includes(context.request.method)) {
    const staffTenant = extractExplicitQueryTenant(url);
    if (staffTenant.invalid || (staffTenant.tenantId && (await validateTenantExists(url, staffTenant.tenantId)) === 'not_found')) {
      return serveNotFound(context);
    }
    return withNoIndexHeader(await serveInternalAsset(context, '/', { skipMarkdown: true }));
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
    return withNoIndexHeader(await serveInternalAsset(context, "/orders", { skipMarkdown: true }));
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
