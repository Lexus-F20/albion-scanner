import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const src = (await read('worker/index.js')).replace(
  'import { handleApi, Store } from "./store.js";',
  'const handleApi = () => Response.json({ok:true}); const Store = class {};',
).replace('import { handleAccount } from "./accounts.js";', 'const handleAccount = () => Response.json({configured:false});')
  .replace('import { handleAndroid, handleDesktop } from "./desktop.js";', 'const handleDesktop = () => Response.json({}); const handleAndroid = handleDesktop;')
  .replace('import { handleInstallers } from "./installers.js";', 'const handleInstallers = () => new Response(null, {status:403});')
  .replace('import { AccountSession } from "./account-session.js";', 'const AccountSession = class {};');
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const origin = 'https://albion-scanner.alexromanov432.workers.dev';
const publicOrigin = 'https://albionscan.online';
const loader = /\/site-privacy\.js\?v=1/g;
const html = '<html><head><title>Test</title></head><body>Content</body></html>';

test('production pages receive exactly one privacy-aware loader, unlike previews or assets', async t => {
  const original = globalThis.HTMLRewriter;
  t.after(() => { if (original) globalThis.HTMLRewriter = original; else delete globalThis.HTMLRewriter; });
  globalThis.HTMLRewriter = class {
    handlers = new Map();
    on(tag, handler) { this.handlers.set(tag, handler); return this; }
    transform(res) {
      return new Response(new ReadableStream({
        start: async controller => {
          let body = await res.text();
          for (const [tag, handler] of this.handlers) {
            handler.element({ append(value, opts) {
              assert.equal(opts.html, true);
              body = body.replace('</' + tag + '>', value + '</' + tag + '>');
            } });
          }
          controller.enqueue(new TextEncoder().encode(body));
          controller.close();
        },
      }), {status: res.status, headers: res.headers});
    }
  };
  const fetchSite = (url, {status = 200, content = html, type = 'text/html', token} = {}) => worker.fetch(
    new Request(url),
    { CF_BEACON_TOKEN: token, ASSETS: { fetch: () => new Response(content, {status, headers: {'Content-Type': type}}) } },
    {},
  );
  for (const base of [origin, publicOrigin]) for (const path of ['/', '/index.html', '/craft/', '/market/t4_bag/', '/guides/refining/']) {
    const response = await fetchSite(base + path);
    assert.match(response.headers.get('Content-Security-Policy'), /script-src-elem 'self'/);
    assert.match(response.headers.get('Content-Security-Policy'), /beacon\.min\.js(?: |$)/);
    const body = await response.text();
    assert.equal([...body.matchAll(loader)].length, 1, path);
    assert.match(body, /data-analytics-token="[a-f0-9]{32}"><\/script><\/body>/);
    assert.ok(!body.includes("cloudflareinsights.com"));
    assert.equal(body.includes('property="og:url"'), path === '/' || path === '/index.html');
    if (path === '/' || path === '/index.html') {
      assert.ok(body.includes('property="og:url" content="' + publicOrigin + '/"'));
      assert.deepEqual([...body.matchAll(/<meta property="og:image" content="([^"]+)"/g)].map(m => m[1]), [publicOrigin + '/og-albionscan.jpg']);
      assert.ok(body.includes('property="og:image:alt"'));
    }
  }
  for (const path of ['/privacy/', '/en/privacy/']) {
    const response = await fetchSite(publicOrigin + path);
    assert.equal(response.headers.get('Content-Security-Policy'), "script-src-elem 'self'");
  }
  const override = 'a'.repeat(32);
  assert.ok((await (await fetchSite(origin + '/', {token: override})).text()).includes(override));
  assert.doesNotMatch(await (await fetchSite(origin + '/', {token: '<unsafe>'})).text(), /<unsafe>/);
  for (const [url, options] of [
    ['https://preview-' + new URL(origin).hostname + '/', {}],
    [origin + '/missing/', {status: 404}],
    [origin + '/api/test', {}],
    [publicOrigin + '/privacy/', {}],
    [publicOrigin + '/en/privacy/', {}],
    [publicOrigin + '/account/lite/', {}],
    [origin + '/style.css', {type: 'text/css'}],
  ]) assert.equal([...(await (await fetchSite(url, options)).text()).matchAll(loader)].length, 0, url);
});

test('every page in the sitemap uses Worker routing, and the Android web bundle has no beacon', async () => {
  const config = await read('wrangler.jsonc');
  const routes = JSON.parse(config.match(/"run_worker_first":\s*(\[[^\]]+\])/)[1]);
  const sitemap = await read('site/sitemap.xml');
  const paths = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => new URL(match[1]).pathname);
  assert.ok(paths.length > 10);
  for (const path of paths) {
    assert.ok(routes.some(route => route === path || (route.endsWith('*') && path.startsWith(route.slice(0, -1)))), path);
    assert.equal([...(await read('site' + path + 'index.html')).matchAll(loader)].length, 0, path);
  }
  for (const path of ['/privacy/*', '/en/privacy/*']) assert.ok(routes.includes(path));
  assert.ok(!routes.includes('/*'));
});
