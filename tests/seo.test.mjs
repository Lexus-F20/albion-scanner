import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
const read = p => readFile(new URL('../'+p,import.meta.url),'utf8');
const origin = 'https://albionscan.online';
const pages = [["market","prices"],["craft","craft/craft"],["routes","route"],["black-market","deals"],["farming","craft/farm"],["enchanting","craft/enchant"],["pvp","pvp"],["guides","help"]];
test('sitemap lists canonical landing pages and robots permits indexing', async () => {
  const sitemap = await read('site/sitemap.xml'), robots = await read('site/robots.txt');
  assert.ok(robots.includes('Sitemap: '+origin+'/sitemap.xml'));
  assert.ok(robots.includes('Disallow: /api/'));
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1].split("?")[0]);
  assert.deepEqual(urls.slice(0, 1 + pages.length), [origin+'/',...pages.map(([slug])=>origin+'/'+slug+'/')]);
  const articles = urls.filter(url => new URL(url).pathname.startsWith('/guides/')).filter(url => !url.endsWith('/guides/'));
  const dirs = await readdir(new URL('../site/guides/', import.meta.url), {withFileTypes:true});
  assert.deepEqual(articles.slice().sort(), dirs.filter(d => d.isDirectory()).map(d => origin+'/guides/'+d.name+'/').sort());
  const hub = await read('site/guides/index.html');
  for (const url of articles) {
    const path = new URL(url).pathname;
    assert.ok(hub.includes('href="'+path+'"'));
    assert.ok((await read('site'+path+'index.html')).includes('rel="canonical" href="'+url+'"'));
  }
  const guides = urls.slice(1 + pages.length).filter(url => new URL(url).pathname.startsWith("/market/"));
  assert.equal(new Set(guides).size, 10);
  const items = JSON.parse(await read('site/items.json'));
  const market = await read('site/market/index.html');
  for (const url of guides) {
    const path = new URL(url).pathname;
    const id = path.split('/')[2].toUpperCase();
    assert.ok(Object.hasOwn(items, id));
    assert.ok(market.includes(`href="${path}"`));
    const guide = await read('site' + path + 'index.html');
    assert.ok(guide.includes(`rel="canonical" href="${url}"`));
    for (const server of ['europe', 'west', 'east']) {
      assert.ok(guide.includes(`href="/#prices/${id}/1/${server}"`));
    }
  }
  for (const [slug,tab] of pages) {
    const html=await read('site/'+slug+'/index.html');
    assert.ok(html.includes('href="'+origin+'/'+slug+'/"'));
    assert.ok(html.includes('href="/#'+tab+'"'));
    assert.match(html,/<h1>[^<]+<\/h1>/);
    assert.match(html,/<meta name="description" content="[^"]+"/);
  }
});
test('all landing pages linked from main HTML, scripts defer in original order', async () => {
  const html=await read('site/index.html');
  for(const [slug] of pages) assert.ok(html.includes('href="/'+slug+'/"'));
  const scripts=[...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(m=>m[1].split("?")[0]);
  assert.deepEqual(scripts,['i18n.js','funnel-client.js','scan-empty.js','price-summary.js','favorite-routes.js','app.js','craft.js','my.js','pvp.js','journal.js','earn.js','route.js','analytics.js','market.js','ideas.js','account.js','account-nav.js','android-account-nav.js','dashboard.js','bank-sales.js','inventory.js']);
  assert.ok(html.includes('id="main-content"'));
});
test('mobile navigation retains every existing tab and safe-area space',async()=>{
  const html=await read('site/index.html'),css=await read('site/style.css');
  for(const tab of ['dashboard','deals','prices','route','craft','analytics','my','pvp','inventory','help']) assert.ok(html.includes('data-tab="'+tab+'"'));
  assert.ok(css.includes('safe-area-inset-bottom'));
  assert.ok(css.includes('min-height: 44px'));
});
test('service worker avoids mandatory precache of large item database',async()=>{
  const sw=await read('site/sw.js');
  const shell=sw.match(/const SHELL = \[([\s\S]*?)\];/)[1];
  assert.ok(!shell.includes('items.json'));
  assert.match(sw, /const VERSION = "v\d+-[^"]+";/);
  assert.ok(sw.includes('e.request.mode === "navigate" ? fresh'));
});

test("market landing explains quote freshness and links to the existing market workflow", async () => {
  const page = await read("site/market/index.html"), guide = await read("site/guides/market-orders/index.html");
  assert.match(page, /<title>Albion Market: цены по городам — Albion Scanner<\/title>/);
  assert.match(page, /<h1>Рынок Albion Online: цены покупки и продажи<\/h1>/);
  assert.match(page, /Альбион маркет на русском/i);
  assert.match(page, /<link rel="canonical" href="https:\/\/albionscan\.online\/market\/">/);
  for (const server of ["europe", "west", "east"]) assert.ok(page.includes(`href="/#prices/T4_BAG/1/${server}"`));
  assert.ok(page.includes('href="/guides/market-orders/"'));
  assert.ok(guide.includes('href="/market/"'));
  assert.equal((page.match(/<h1>/g) || []).length, 1);
});

test("the market language pages are reciprocal and link to the localized scanner", async () => {
  const versions = {ru: "/market/", en: "/en/market/"};
  for (const [language, path] of Object.entries(versions)) {
    const html = await read("site" + path + "index.html");
    assert.ok(html.includes('<html lang="' + language + '">'));
    assert.ok(html.includes('rel="canonical" href="' + origin + path + '"'));
    for (const [hreflang, alternate] of Object.entries(versions)) {
      assert.ok(html.includes('rel="alternate" hreflang="' + hreflang + '" href="' + origin + alternate + '"'));
      if (language !== hreflang) assert.ok(html.includes('href="' + alternate + '" hreflang="' + hreflang + '"'));
    }
  }
  const english = await read("site/en/market/index.html");
  assert.ok(english.includes('href="/?lang=en#prices"'));
  for (const region of ["europe", "west", "east"]) assert.ok(english.includes('href="/?lang=en#prices/T4_BAG/1/' + region + '"'));
});

test("Black Market guide retains its canonical URL and targets the scoped scanner", async () => {
  const page = await read("site/black-market/index.html"), guide = await read("site/guides/market-orders/index.html");
  assert.match(page, /<h1>Чёрный рынок Albion Online: как продать в Caerleon/);
  assert.ok(page.includes('href="/#deals/black-market"'));
  assert.ok(page.includes('href="' + origin + '/black-market/"'));
  assert.match(page, /Условный пример, не котировка/);
  assert.ok(guide.includes('href="/black-market/"'));
});

test('all sitemap pages have distinct metadata and are reachable from ordinary links', async () => {
  const xml = await read('site/sitemap.xml');
  const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, raw]) => raw);
  assert.ok(urls.every(url => new URL(url).origin === origin));
  const known = new Set(urls.map(url => new URL(url).pathname));
  assert.equal(known.size, urls.length);
  const titles = new Set(), descriptions = new Set(), edges = new Map();
  for (const url of urls) {
    const path = new URL(url).pathname;
    const html = await read('site' + path + 'index.html');
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.ok(title && description, path);
    assert.ok(!titles.has(title) && !descriptions.has(description), path);
    titles.add(title); descriptions.add(description);
    assert.deepEqual([...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(m=>m[1]), [url], path);
    assert.doesNotMatch(html, /<meta name="(?:robots|googlebot)" content="[^"]*noindex/i, path);
    if (path !== '/') assert.equal((html.match(/<h1(?:\s[^>]*)?>/g) || []).length, 1, path);
    const links = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(m => new URL(m[1], url));
    edges.set(path, links.filter(h => h.origin === origin && !h.hash && !h.search && known.has(h.pathname)).map(h => h.pathname));
  }
  const reachable = new Set(['/']);
  for (const path of reachable) for (const next of edges.get(path)) reachable.add(next);
  assert.deepEqual([...reachable].sort(), [...known].sort());
});

test('home branding follows the domain and PWA assets exist without changing launch', async () => {
  const html = await read('site/index.html');
  assert.match(html, /class="brand-domain">albionscan\.online</);
  assert.match(html, /rel="icon"[^>]+sizes="96x96"[^>]+href="\/icons\/albion-96\.png"/);
  assert.match(html, /id="dashboard-prices"[^>]+href="#prices"/);
  const manifest = JSON.parse(await read('site/manifest.webmanifest'));
  assert.equal(manifest.start_url, './#deals');
  assert.equal(manifest.scope, './');
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  for (const icon of manifest.icons) {
    const bytes = await readFile(new URL('../site/' + icon.src, import.meta.url));
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], icon.sizes.split('x').map(Number));
  }
  const cover = await readFile(new URL('../site/og-albionscan.jpg', import.meta.url));
  assert.equal(cover.readUInt16BE(0), 0xffd8);
  assert.ok(cover.length < 160_000);
});

test('localized route and Black Market guides pair with the Russian pages and link to working tools', async () => {
  const sitemap = await read('site/sitemap.xml');
  const config = await read('wrangler.jsonc');
  const market = await read('site/en/market/index.html');
  for (const [slug, tab, example] of [
    ['black-market', 'deals/black-market', '1,220 silver net profit'],
    ['routes', 'route', '8,700 silver'],
  ]) {
    const versions = {ru: '/' + slug + '/', en: '/en/' + slug + '/'};
    assert.ok(config.includes('"/en/' + slug + '/*"'));
    assert.ok(market.includes('href="' + versions.en + '"'));
    for (const [lang, path] of Object.entries(versions)) {
      const page = await read('site' + path + 'index.html');
      assert.ok(sitemap.includes('<loc>' + origin + path + '</loc>'));
      assert.ok(page.includes('<html lang="' + lang + '">'));
      assert.ok(page.includes('rel="canonical" href="' + origin + path + '"'));
      for (const [altLang, altPath] of Object.entries(versions)) {
        assert.ok(page.includes('rel="alternate" hreflang="' + altLang + '" href="' + origin + altPath + '"'));
        if (lang !== altLang) assert.ok(page.includes('href="' + altPath + '" hreflang="' + altLang + '"'));
      }
      if (lang === 'en') {
        assert.ok(page.includes('href="/?lang=en#' + tab + '"'));
        assert.ok(page.includes(example));
      }
    }
  }
});

test('both market hubs offer a visible, crawlable explanation next to their quick price check', async () => {
  const home = await read('site/index.html');
  assert.match(home, /href="\/en\/market\/" lang="en" hreflang="en"/);
  for (const [path, heading, cutoff] of [
    ['/market/', 'Быстрая проверка рыночных цен', '6 часов'],
    ['/en/market/', 'Quick market price check', '6 hours'],
  ]) {
    const html = await read('site' + path + 'index.html');
    assert.ok(html.includes('>' + heading + '</h2>'), path);
    assert.ok(html.includes(cutoff), path);
    assert.match(html, /href="\/\?lang=(ru|en)#prices\/T4_BAG\/1\/europe" id="market-preview-details"/);
    assert.ok(html.indexOf('src="/price-summary.js"') < html.indexOf('src="/market-preview.js"'));
    assert.match(html, /<section class="panel" id="market-preview"/);
  }
});

test('inventory and fishing search pages have reciprocal language variants and accurate tool links', async () => {
  const sitemap = await read('site/sitemap.xml');
  const pairs = [
    {ru:['/inventory/','/?lang=ru#inventory/import','/?lang=ru#inventory/sell'], en:['/en/inventory/','/?lang=en#inventory/import','/?lang=en#inventory/sell']},
    {ru:['/guides/fishing-income/','/?lang=ru#inventory/fishing'], en:['/en/guides/fishing-income/','/?lang=en#inventory/fishing']},
  ];
  for (const pair of pairs) for (const [lang,[path,...targets]] of Object.entries(pair)) {
    const html = await read('site' + path + 'index.html');
    assert.ok(sitemap.includes('<loc>' + origin + path + '</loc>'));
    assert.ok(html.includes('<html lang="' + lang + '">'));
    assert.ok(html.includes('rel="canonical" href="' + origin + path + '"'));
    for (const [other,[alt]] of Object.entries(pair)) {
      assert.ok(html.includes('rel="alternate" hreflang="' + other + '" href="' + origin + alt + '"'));
      if (other !== lang) assert.ok(html.includes('href="' + alt + '" hreflang="' + other + '"'));
    }
    for (const target of targets) assert.ok(html.includes('href="' + target + '"'));
  }
});

test('homepage states the site identity and exposes crawlable localized section links', async () => {
  const html = await read('site/index.html');
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(([, script]) => JSON.parse(script));
  const sites = data.filter(x => x['@type'] === 'WebSite');
  assert.equal(sites.length, 1);
  assert.equal(sites[0].name, 'Albion Scanner');
  assert.equal(sites[0].url, origin + '/');
  assert.ok(html.includes('property="og:site_name" content="Albion Scanner"'));
  const icon = await readFile(new URL('../site/icons/albion-96.png', import.meta.url));
  assert.ok(html.includes('sizes="96x96" href="/icons/albion-96.png"'));
  assert.equal(icon.readUInt32BE(16), 96);
  assert.equal(icon.readUInt32BE(20), 96);
  const nav = html.match(/<nav class="panel home-section-links"[\s\S]+?<\/nav>/)[0];
  const sitemap = await read('site/sitemap.xml');
  for (const slug of ['market', 'black-market', 'routes', 'inventory']) {
    assert.ok(nav.includes(`href="/${slug}/" data-en-href="/en/${slug}/"`));
    for (const prefix of ['', '/en']) assert.ok(sitemap.includes(`<loc>${origin}${prefix}/${slug}/</loc>`));
  }
});

test('market hubs have contextual links from the homepage and trading guides', async () => {
  const home = await read('site/index.html');
  assert.match(home, /<a id="dashboard-market-guide" href="\/market\/" data-en-href="\/en\/market\/">[^<]+<\/a>/);
  for (const [guide, path] of [
    ['guides/first-trade', '/market/'],
    ['guides/fishing-income', '/market/'],
    ['en/guides/fishing-income', '/en/market/'],
  ]) {
    const page = await read(`site/${guide}/index.html`);
    const main = page.split('<main')[1].split('</main>')[0];
    assert.equal(main.split(`href="${path}"`).length, 2, guide);
  }
});
