import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  serveExploreDiscovery,
  serveExploreHomeMarkdown,
  buildRobotsTxt,
  acceptsMarkdown,
  appendVaryAccept,
  convertHtmlResponseToMarkdown,
} from '../frontend/apps/marketplace/explore-pages.mjs';
const source = fs.readFileSync(new URL('../functions/_middleware.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*\n/m, '').replace('export async function', 'async function');
async function dispatch(path, domain = 'legacy', method = 'GET', fail = false) {
  const assets = [], configs = [];
  const sandbox = {
    URL, Request, Response, Headers, AbortSignal,
    serveExploreDiscovery, serveExploreHomeMarkdown, buildRobotsTxt,
    acceptsMarkdown, appendVaryAccept, convertHtmlResponseToMarkdown,
    fetch: async (url, options) => {
    configs.push({url, options});
    if (fail) throw new Error('D1 unavailable');
    const orderUrl = domain === 'legacy' ? 'https://benmi-order.pages.dev/?tenant_id=tenant-a' : 'https://order.blabfood.app/tenant-a';
    return Response.json({tenantId:'tenant-a', customerOrderDomain:domain, orderUrl});
  }};
  vm.runInNewContext(source, sandbox);
  const response = await sandbox.onRequest({request:new Request(`https://order.blabfood.app${path}`, {method}),
    env:{ASSETS:{fetch:async request=>{assets.push(request.url);return new Response('menu');}}}, next:async()=>new Response('next')});
  return {response,assets,configs};
}
test('legacy domain redirects both slash forms and preserves business parameters', async()=>{
  for(const suffix of ['', '/']) {
    const r=await dispatch(`/tenant-a${suffix}?mode=edit&key=opaque`);
    assert.equal(r.response.status,302);
    const target=new URL(r.response.headers.get('location'));
    assert.equal(target.origin,'https://benmi-order.pages.dev');
    assert.equal(target.searchParams.get('tenant_id'),'tenant-a');
    assert.equal(target.searchParams.get('key'),'opaque');
    assert.equal(r.assets.length,0);
    assert.equal(r.response.headers.get('cache-control'),'no-store');
    assert.equal(r.configs[0].options.cache,'no-store');
  }
});
test('active domain serves both forms internally and canonicalizes query-only URLs', async()=>{
  for(const suffix of ['', '/']) {
    const r=await dispatch(`/tenant-a${suffix}`,'blabfood');
    assert.equal(r.response.status,200);
    assert.equal(new URL(r.assets[0]).pathname,'/');
    assert.equal(r.response.headers.get('location'),null);
  }
  const r=await dispatch('/?tenant_id=tenant-a','blabfood');
  assert.equal(r.response.status,302);
  assert.equal(new URL(r.response.headers.get('location')).pathname,'/tenant-a');
});
test('callback parameters are never redirected, including primary LIFF state',async()=>{
  for(const query of ['code=abc&state=xyz','liff.state=%2Ftenant-a','liff.access_token=opaque','liffClientId=123','access_token=opaque']) {
    const r=await dispatch(`/tenant-a?${query}`);
    assert.equal(r.response.status,200);
    assert.equal(new URL(r.assets[0]).search,`?${query}`);
    assert.equal(r.response.headers.get('location'),null);
  }
});
test('tenant conflict, unavailable config, assets and POST do not redirect',async()=>{
  assert.equal((await dispatch('/tenant-a?tenant_id=other')).response.status,400);
  for(const path of ['/payment-result?tenant_id=tenant-a&payment_id=p1','/staff-order?tenant_id=tenant-a']) {
    const r=await dispatch(path,'blabfood');
    assert.equal(await r.response.text(),'next');
    assert.equal(r.configs.length,0);
  }
  assert.equal((await dispatch('/tenant-a','legacy','GET',true)).response.status,503);
  for(const [path,method] of [['/js/client-core.js','GET'],['/tenant-a','POST']]) {
    const r=await dispatch(path,'legacy',method);
    assert.equal(await r.response.text(),'next');
    assert.equal(r.configs.length,0);
  }
});

test('order.blabfood.app returns 404.html with no-store when tenant does not exist or is deleted (410)', async () => {
  for (const workerStatus of [404, 410]) {
    const assets = [];
    const sandbox = {
      URL, Request, Response, Headers, AbortSignal,
      serveExploreDiscovery, serveExploreHomeMarkdown, buildRobotsTxt,
      acceptsMarkdown, appendVaryAccept, convertHtmlResponseToMarkdown,
      fetch: async () => Response.json({ error: workerStatus === 410 ? 'TENANT_DELETED' : 'Tenant not found' }, { status: workerStatus }),
    };
    vm.runInNewContext(source, sandbox);
    for (const path of ['/missing_shop', '/?tenant_id=missing_shop', '/?tenant_id=bad!tenant']) {
      const response = await sandbox.onRequest({
        request: new Request(`https://order.blabfood.app${path}`),
        env: { ASSETS: { fetch: async (req) => { assets.push(new URL(req.url).pathname); return new Response('<html>404</html>', { headers: { 'Content-Type': 'text/html' } }); } } },
        next: async () => new Response('next'),
      });
      assert.equal(response.status, 404, `${workerStatus} ${path}`);
      assert.equal(response.headers.get('cache-control'), 'no-store', `${workerStatus} ${path}`);
    }
    assert.ok(assets.every(p => p === '/404.html'));
  }
});

async function dispatchBrand(path, { host = 'blabfood.app', method = 'GET' } = {}) {
  const sandbox = {
    URL, Request, Response, Headers,
    serveExploreDiscovery, serveExploreHomeMarkdown, buildRobotsTxt,
    acceptsMarkdown, appendVaryAccept, convertHtmlResponseToMarkdown,
  };
  vm.runInNewContext(source, sandbox);
  const assets = [];
  const response = await sandbox.onRequest({
    request: new Request(`https://${host}${path}`, { method }),
    env: { ASSETS: { fetch: async request => {
      const asset = new URL(request.url);
      assets.push(asset.pathname + asset.search);
      return new Response(request.method === 'HEAD' ? null : asset.pathname);
    } } },
    next: async () => new Response('next'),
  });
  return { response, assets };
}

test('brand homepage serves the landing asset and redirects its old aliases', async () => {
  const home = await dispatchBrand('/?utm_source=line&gclid=ad', { host: 'blabfood.app' });
  assert.equal(home.response.status, 200);
  assert.equal(home.response.headers.get('location'), null);
  assert.deepEqual(home.assets, ['/landing?utm_source=line&gclid=ad']);
  for (const path of ['/landing', '/landing/', '/landing.html']) {
    const alias = await dispatchBrand(`${path}?utm_source=line`, { host: 'blabfood.app' });
    assert.equal(alias.response.status, 308);
    assert.equal(alias.response.headers.get('location'), 'https://blabfood.app/?utm_source=line');
  }

  // www.blabfood.app canonicalizes directly to https://blabfood.app in a single 308 hop
  const wwwHome = await dispatchBrand('/?utm_source=line&gclid=ad', { host: 'www.blabfood.app' });
  assert.equal(wwwHome.response.status, 308);
  assert.equal(wwwHome.response.headers.get('location'), 'https://blabfood.app/?utm_source=line&gclid=ad');
  assert.deepEqual(wwwHome.assets, []);
  for (const path of ['/landing', '/landing/', '/landing.html']) {
    const alias = await dispatchBrand(`${path}?utm_source=line`, { host: 'www.blabfood.app' });
    assert.equal(alias.response.status, 308);
    assert.equal(alias.response.headers.get('location'), 'https://blabfood.app/?utm_source=line');
  }

  const head = await dispatchBrand('/', { method: 'HEAD' });
  assert.equal(head.response.status, 200);
  assert.equal(await head.response.text(), '');
  assert.deepEqual(head.assets, ['/landing']);
});

test('brand routing defers checkout and callbacks to existing routes', async () => {
  for (const path of [
    '/?tenant_id=benmi&utm_source=line', '/?code=opaque&state=opaque', '/?liff.state=opaque',
    '/?future_order_param=opaque', '/index.html?tenant=benmi', '/landing?tenant=benmi',
    '/payment-result', '/staff-order',
  ]) {
    assert.equal(await (await dispatchBrand(path)).response.text(), 'next', path);
  }
  // Legacy ordering query links on www.blabfood.app must not be redirected to the brand root.
  assert.equal(await (await dispatchBrand('/?tenant_id=benmi', { host: 'www.blabfood.app' })).response.text(), 'next');

  const fragmentDestination = await dispatchBrand('/index.html');
  assert.deepEqual(fragmentDestination.assets, ['/']);
  assert.equal(await fragmentDestination.response.text(), '/');
  assert.equal(fragmentDestination.response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(await (await dispatchBrand('/', { host: 'benmi-order.pages.dev' })).response.text(), 'next');
  assert.equal(await (await dispatchBrand('/landing', { method: 'POST' })).response.text(), 'next');
});

test('brand discovery serves text and XML with the canonical homepage URL', async () => {
  const { response: robots } = await dispatchBrand('/robots.txt', { host: 'blabfood.app' });
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  assert.equal(robots.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal(
    await robots.text(),
    'User-agent: *\nContent-Signal: ai-train=yes, search=yes, ai-input=yes\nAllow: /\nSitemap: https://blabfood.app/sitemap.xml\n',
  );
  const { response: wwwRobots } = await dispatchBrand('/robots.txt', { host: 'www.blabfood.app' });
  assert.equal(wwwRobots.status, 308);
  assert.equal(wwwRobots.headers.get('location'), 'https://blabfood.app/robots.txt');

  const { response: robotsHead } = await dispatchBrand('/robots.txt', { method: 'HEAD' });
  assert.equal(robotsHead.status, 200);
  assert.match(robotsHead.headers.get('content-type'), /^text\/plain/);
  assert.equal(await robotsHead.text(), '');

  const { response: sitemap } = await dispatchBrand('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /^application\/xml/);
  assert.equal(sitemap.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  const sitemapXml = await sitemap.text();
  assert.deepEqual(sitemapXml.match(/<loc>[^<]+<\/loc>/g), [
    '<loc>https://blabfood.app/</loc>',
    '<loc>https://blabfood.app/line-ordering</loc>',
    '<loc>https://blabfood.app/ai-assistant</loc>',
    '<loc>https://blabfood.app/privacy</loc>',
    '<loc>https://blabfood.app/terms</loc>',
  ]);
  assert.equal((sitemapXml.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) || []).length, 5);
  const { response: head } = await dispatchBrand('/sitemap.xml', { method: 'HEAD' });
  assert.equal(head.headers.get('content-type'), sitemap.headers.get('content-type'));
  assert.equal(await head.text(), '');

  for (const [path, expectedSnippet] of [
    ['/llms.txt', 'https://blabfood.app/llms-full.txt'],
    ['/llms-full.txt', 'https://explore.blabfood.app/stores'],
  ]) {
    const { response } = await dispatchBrand(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8', path);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate', path);
    assert.equal(response.headers.get('content-signal'), 'ai-train=yes, search=yes, ai-input=yes', path);
    assert.ok((await response.text()).includes(expectedSnippet), path);

    const { response: llmsHead } = await dispatchBrand(path, { method: 'HEAD' });
    assert.equal(llmsHead.status, 200, `HEAD ${path}`);
    assert.equal(await llmsHead.text(), '', `HEAD ${path}`);

    const { response: wwwLlms } = await dispatchBrand(path, { host: 'www.blabfood.app' });
    assert.equal(wwwLlms.status, 308, `www ${path}`);
    assert.equal(wwwLlms.headers.get('location'), `https://blabfood.app${path}`, `www ${path}`);
  }
});

test('product guide, ai-assistant, and privacy aliases redirect permanently and retain campaign parameters', async () => {
  for (const [aliasPath, expected] of [
    ['/line-ordering.html', '/line-ordering'],
    ['/line-ordering/', '/line-ordering'],
    ['/ai-assistant.html', '/ai-assistant'],
    ['/ai-assistant/', '/ai-assistant'],
    ['/privacy.html', '/privacy'],
    ['/privacy/', '/privacy'],
    ['/terms.html', '/terms'],
    ['/terms/', '/terms'],
  ]) {
    for (const host of ['blabfood.app', 'www.blabfood.app']) {
      const { response } = await dispatchBrand(`${aliasPath}?utm_source=line`, { host });
      assert.equal(response.status, 308, `${host}${aliasPath}`);
      assert.equal(response.headers.get('location'), `https://blabfood.app${expected}?utm_source=line`, `${host}${aliasPath}`);
    }
  }
  assert.equal(await (await dispatchBrand('/line-ordering.html', { host: 'benmi-order.pages.dev' })).response.text(), 'next');
  assert.equal(await (await dispatchBrand('/ai-assistant.html', { host: 'benmi-order.pages.dev' })).response.text(), 'next');
  assert.equal(await (await dispatchBrand('/privacy.html', { host: 'benmi-order.pages.dev' })).response.text(), 'next');
  assert.equal(await (await dispatchBrand('/terms.html', { host: 'benmi-order.pages.dev' })).response.text(), 'next');
});

test('brand HTML pages include valid SEO metadata, social cards, and structured data', () => {
  const readPage = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const parseJsonLd = html => {
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(match, 'JSON-LD script missing');
    return JSON.parse(match[1]);
  };

  const landingHtml = readPage('landing.html');
  assert.ok(landingHtml.indexOf('<title>') < landingHtml.indexOf('<script>'), 'title should precede inline redirect script');
  assert.match(landingHtml, /<meta property="og:image" content="https:\/\/blabfood\.app\/landing-share-v1\.jpg">/);
  assert.match(landingHtml, /<meta name="twitter:card" content="summary_large_image">/);
  const landingTypes = parseJsonLd(landingHtml)['@graph'].map(node => node['@type']);
  for (const type of ['WebSite', 'Organization', 'SoftwareApplication', 'FAQPage']) {
    assert.ok(landingTypes.includes(type), `landing.html missing JSON-LD ${type}`);
  }

  const guideHtml = readPage('line-ordering.html');
  assert.doesNotMatch(guideHtml, /href="\/landing/);
  assert.match(guideHtml, /<meta property="og:image" content="https:\/\/blabfood\.app\/landing-share-v1\.jpg">/);
  assert.match(guideHtml, /<meta name="twitter:card" content="summary_large_image">/);
  const guideTypes = parseJsonLd(guideHtml)['@graph'].map(node => node['@type']);
  for (const type of ['WebPage', 'BreadcrumbList', 'FAQPage']) {
    assert.ok(guideTypes.includes(type), `line-ordering.html missing JSON-LD ${type}`);
  }

  const aiHtml = readPage('ai-assistant.html');
  assert.match(aiHtml, /<meta property="og:image" content="https:\/\/blabfood\.app\/landing-share-v1\.jpg">/);
  assert.match(aiHtml, /<meta name="twitter:card" content="summary_large_image">/);
  const aiTypes = parseJsonLd(aiHtml)['@graph'].map(node => node['@type']);
  for (const type of ['WebPage', 'BreadcrumbList', 'FAQPage']) {
    assert.ok(aiTypes.includes(type), `ai-assistant.html missing JSON-LD ${type}`);
  }

  const privacyHtml = readPage('privacy.html');
  assert.match(privacyHtml, /<link rel="canonical" href="https:\/\/blabfood\.app\/privacy">/);
  assert.match(privacyHtml, /app\.blabfood\.pos/);
  assert.match(privacyHtml, /blab\.taiwan@gmail\.com/);
  const privacyTypes = parseJsonLd(privacyHtml)['@graph'].map(node => node['@type']);
  for (const type of ['WebPage', 'BreadcrumbList']) {
    assert.ok(privacyTypes.includes(type), `privacy.html missing JSON-LD ${type}`);
  }

  const termsHtml = readPage('terms.html');
  assert.match(termsHtml, /<link rel="canonical" href="https:\/\/blabfood\.app\/terms">/);
  assert.match(termsHtml, /60769775/);
  assert.match(termsHtml, /本米股份有限公司/);
  const termsTypes = parseJsonLd(termsHtml)['@graph'].map(node => node['@type']);
  for (const type of ['WebPage', 'BreadcrumbList']) {
    assert.ok(termsTypes.includes(type), `terms.html missing JSON-LD ${type}`);
  }
});
