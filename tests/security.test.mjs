import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const sw = await readFile(new URL('../site/sw.js', import.meta.url), 'utf8');
function serviceWorker(responseHeaders = {}) {
  const handlers = {}, writes = [], removed = [];
  const cache = { match: async () => undefined, put: async req => writes.push(req.url), delete: async () => true };
  const self = { location: { origin: 'https://scanner.example' }, addEventListener: (name, fn) => handlers[name] = fn, clients: { claim: async () => {} } };
  vm.runInNewContext(sw, { self, URL, Response, caches: { open: async () => cache, keys: async () => ['v18'], delete: async k => removed.push(k) }, fetch: async () => new Response('ok', { headers: responseHeaders }) });
  return { writes, removed, handlers, dispatch(path) {
    let pending;
    handlers.fetch({request: {url: new URL(path, self.location.origin).href, method:'GET', mode:'cors'}, respondWith: p => pending = p, waitUntil: () => {}});
    return pending;
  }};
}
test('private and game APIs bypass the service worker', () => {
  const s = serviceWorker();
  for (const p of ['/api/sync/example', '/api/feedback', '/api/account/callback', '/account/', '/api/guild/example', '/api', '/gi/europe/search']) assert.equal(s.dispatch(p), undefined);
});
test('no-store and private responses never enter Cache Storage', async () => {
  for (const value of ['no-store', 'private, max-age=0', 'max-age=10, no-store']) {
    const s = serviceWorker({'Cache-Control': value});
    assert.equal((await s.dispatch('/test')).status, 200);
    assert.deepEqual(s.writes, []);
  }
});
test('public assets remain cacheable', async () => {
  const s = serviceWorker({'Cache-Control': 'public, max-age=60'});
  await s.dispatch('/style.css');
  assert.deepEqual(s.writes, ['https://scanner.example/style.css']);
});
test('activation removes the old potentially private cache', async () => {
  const s = serviceWorker(); let done;
  s.handlers.activate({waitUntil: p => done = p}); await done;
  assert.deepEqual(s.removed, ['v18']);
});
const importSource = async (path, old, stub) => {
  const src = (await readFile(new URL(path, import.meta.url), 'utf8')).replace(old, stub)
    .replace('import { handleAccount } from "./accounts.js";', 'const handleAccount = () => Response.json({configured:false});')
    .replace('import { handleAndroid, handleDesktop } from "./desktop.js";', 'const handleDesktop = () => Response.json({}); const handleAndroid = handleDesktop;')
  .replace('import { handleInstallers } from "./installers.js";', 'const handleInstallers = () => new Response(null, {status:403});')
  .replace('import { AccountSession } from "./account-session.js";', 'const AccountSession = class {};');
  return import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
};
const worker = (await importSource('../worker/index.js', 'import { handleApi, Store } from "./store.js";', 'const handleApi = () => {}; const Store = class {};')).default;
const {handleApi, Store} = await importSource('../worker/store.js', 'import { DurableObject } from "cloudflare:workers";', 'class DurableObject { constructor(ctx) { this.ctx = ctx; } }');
test('proxy controls network failures and timeouts, survives cache failures', async () => {
  const originalFetch = globalThis.fetch, originalCaches = globalThis.caches;
  try {
    globalThis.caches = {default: {match: async () => {throw Error('cache down');}, put: async () => {throw Error('cache write failed');}}};
    const req = new Request('https://scanner.example/gi/europe/search?q=test');
    const ctx = {waitUntil: p => p};
    for (const [name,status] of [['TypeError',502],['TimeoutError',504]]) {
      globalThis.fetch = async () => {throw Object.assign(new Error('network'), {name});};
      const res = await worker.fetch(req, {}, ctx);
      assert.equal(res.status,status); assert.equal(res.headers.get('Cache-Control'),'no-store');
    }
    globalThis.fetch = async () => new Response('[]', {headers:{'Set-Cookie':'test=1'}});
    const res = await worker.fetch(req, {}, ctx);
    assert.equal(res.status,200); assert.equal(await res.text(),'[]'); assert.equal(res.headers.get('Set-Cookie'),null);
  } finally { globalThis.fetch = originalFetch; if (originalCaches === undefined) delete globalThis.caches; else globalThis.caches = originalCaches; }
});
function memoryEnv() {
  const objects = new Map();
  return { ADMIN_KEY: 'test-admin', STORE: {
    idFromName: n => n,
    get(n) {
      if (!objects.has(n)) {
        const m = new Map();
        objects.set(n, new Store({storage:{get: async k => structuredClone(m.get(k)), put: async (k,v) => m.set(k,structuredClone(v))}}));
      }
      return {fetch: (url, opts) => objects.get(n).fetch(new Request(url,opts))};
    }
  }};
}
const api = (env,path,method='GET',body,headers={}) => {
  const req = new Request('https://scanner.example/api/'+path,{method,headers,body: body===undefined?undefined:JSON.stringify(body)});
  return handleApi(req,env,new URL(req.url));
};
test('malformed JSON shapes and oversized UTF-8 bodies are rejected', async () => {
  const env = memoryEnv();
  for (const val of [null, [], 7]) assert.equal((await api(env,'feedback','POST',val)).status,400);
  assert.equal((await api(env,'feedback','POST',{text:'я'.repeat(600000)})).status,413);
  assert.equal((await api(env,'feedback','POST',{text:'test'},{'Content-Length':'2000000'})).status,413);
});
test('sync accepts existing client snapshots and rejects invalid data', async () => {
  const env = memoryEnv(), path='sync/ABCDEFGHIJKLMNOPQRST';
  assert.equal((await api(env,path,'PUT',{data:{journal:'[]'}})).status,200);
  assert.deepEqual((await (await api(env,path)).json()).data,{journal:'[]'});
  assert.equal((await api(env,path,'PUT',{data:[]})).status,400);
  assert.equal((await api(env,path,'PUT',{data:{journal:[]}})).status,400);
});
test('guild bank requires officer key, valid arrays and current version', async () => {
  const env=memoryEnv();
  const created=await (await api(env,'guild','POST',{name:'Test'})).json(), path='guild/'+created.id;
  const pub=await (await api(env,path)).json();
  assert.equal(pub.keyHash,undefined); assert.equal(pub.officer,false);
  const doc={name:'Test',ledger:[],regear:[]}, headers={'X-Officer-Key':created.key};
  assert.equal((await api(env,path,'PUT',{doc,baseVersion:1})).status,403);
  assert.equal((await api(env,path,'PUT',{doc},headers)).status,400);
  assert.equal((await api(env,path,'PUT',{doc:{...doc,ledger:'bad'},baseVersion:1},headers)).status,400);
  assert.equal((await api(env,path,'PUT',{doc,baseVersion:1},headers)).status,200);
  assert.equal((await api(env,path,'PUT',{doc,baseVersion:1},headers)).status,409);
});
test('feedback requires admin authorization for reads', async () => {
  const env=memoryEnv();
  assert.equal((await api(env,'feedback','POST',{text:'hello'})).status,200);
  assert.equal((await api(env,'feedback')).status,403);
  const r=await api(env,'feedback','GET',undefined,{'X-Admin-Key':'test-admin'});
  assert.equal(r.headers.get('Cache-Control'),'no-store');
  assert.equal((await r.json())[0].text,'hello');
});

test('header-based sync shares legacy records and rejects stale versions', async () => {
  const env = memoryEnv(), code = 'ABCDEFGHIJKLMNOPQRST', headers = {'X-Sync-Code':code};
  assert.equal((await api(env,'sync','PUT',{data:{journal:'[]'}},headers)).status,400);
  assert.equal((await api(env,'sync','PUT',{data:{journal:'[]'},baseVersion:0},headers)).status,200);
  assert.equal((await api(env,'sync','PUT',{data:{journal:'[1]'},baseVersion:0},headers)).status,409);
  assert.deepEqual((await (await api(env,'sync/'+code)).json()).data,{journal:'[]'});
  assert.equal((await api(env,'sync','PUT',{data:{journal:'[1]'},baseVersion:1},headers)).status,200);
  assert.equal((await api(env,'sync')).status,400);
});
test('feedback rate limit blocks repeated writes per Cloudflare address', async () => {
  const env=memoryEnv(), headers={'CF-Connecting-IP':'192.0.2.1'};
  for(let i=0;i<5;i++) assert.equal((await api(env,'feedback','POST',{text:'hello'},headers)).status,200);
  const blocked=await api(env,'feedback','POST',{text:'hello'},headers);
  assert.equal(blocked.status,429); assert.ok(Number(blocked.headers.get('Retry-After'))>0);
  assert.equal((await api(env,'feedback','POST',{text:'hello'},{'CF-Connecting-IP':'192.0.2.2'})).status,200);
});

test('older clients retain newer inventory, gathering history and widget keys', async () => {
  const env = memoryEnv(), headers = { 'X-Sync-Code': 'ABCDEFGHIJKLMNOPQRST' };
  const tracked = { inventoryLines: '[1]', gatherHistory: '[2]', dashboardWidgets: '[]' };
  assert.equal((await api(env, 'sync', 'PUT', {data:tracked, baseVersion:0}, headers)).status, 200);
  assert.equal((await api(env, 'sync', 'PUT', {data:{favorites:'[]'}, baseVersion:1}, headers)).status, 200);
  assert.deepEqual((await (await api(env, 'sync', 'GET', undefined, headers)).json()).data, {...tracked, favorites:'[]'});
});
