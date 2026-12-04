import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const origin = "https://albion-scanner.alexromanov432.workers.dev";
const day = new Date().toISOString().slice(0, 10);
const source = path => readFile(new URL(path, import.meta.url), "utf8");
const storeSource = (await source("../worker/store.js")).replace(
  'import { DurableObject } from "cloudflare:workers";',
  "class DurableObject { constructor(ctx) { this.ctx = ctx; } }",
);
const { handleApi, Store } = await import("data:text/javascript;base64," + Buffer.from(storeSource).toString("base64"));
const clientSource = await source("../site/funnel-client.js");

function browserContext({ browserOrigin = origin, dnt, gpc, android, optOut, saved = new Map(), events = [] } = {}) {
  let time = Date.parse("2026-12-03T23:55:00Z");
  const ctx = vm.createContext({
    Date: class extends Date { static now() { return time; } },
    location: { origin: browserOrigin }, window: { Capacitor: android }, navigator: { doNotTrack: dnt, globalPrivacyControl: gpc },
    localStorage: { getItem: () => optOut ? "1" : null },
    sessionStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    fetch: (url, opts) => { events.push([url, opts]); return Promise.resolve(); },
  });
  const track = vm.runInContext(clientSource + "\nscanFunnel", ctx);
  return { track, events, saved, advance: ms => { time += ms; } };
}

test("ordered stages are counted once per session, including after reload and across UTC midnight", () => {
  const b = browserContext();
  b.track("added");
  b.track("started");
  b.track("opened");
  const id = b.track("started");
  b.advance(10 * 60000);
  b.track("started");
  b.track("empty", id);
  b.track("empty", id);
  b.track("found", id);
  b.track("added", id);
  b.track("added", id);
  assert.deepEqual(b.events.map(([, opts]) => JSON.parse(opts.body)),
    ["opened","started","empty","found","added"].map(event => ({ event, day: "2026-12-03" })));
  assert.ok(b.events.every(([url, opts]) => url === "/api/scan-funnel/event" && opts.credentials === "omit" && opts.referrerPolicy === "no-referrer"));
  const reloaded = browserContext({ saved: b.saved, events: b.events });
  reloaded.advance(10 * 60000);
  reloaded.track("opened");
  reloaded.track("started");
  assert.equal(b.events.length, 5);
  reloaded.advance(31 * 60000);
  reloaded.track("found", id); // Old scan finishing must not start a new cohort.
  reloaded.track("opened");
  assert.equal(b.events.length, 6);
  assert.deepEqual(JSON.parse(b.events.at(-1)[1].body), { event:"opened", day:"2026-12-04" });
});

test("tracking is disabled in previews, in Android, and for browser privacy signals", () => {
  for (const opt of [{ browserOrigin:"https://preview.example" }, { android:true }, { dnt:"1" }, { gpc:true }, { optOut:true }]) {
    const b = browserContext(opt);
    assert.equal(b.track("opened"), undefined);
    assert.deepEqual(b.events, []);
  }
});

function memory() {
  const values = new Map();
  const storage = {
    get: async key => structuredClone(values.get(key)),
    put: async (key, value) => values.set(key, structuredClone(value)),
    list: async ({ prefix }) => new Map([...values].filter(([key]) => key.startsWith(prefix))),
  };
  storage.transaction = async op => op(storage);
  const object = new Store({ storage });
  const env = {
    ADMIN_KEY: "owner-key",
    STORE: { idFromName: name => name, get: name => {
      assert.equal(name, "analytics:scan-funnel-v1");
      return { fetch: (url, options) => object.fetch(new Request(url, options)) };
    } },
  };
  return { env, values };
}
async function request(env, path, { method = "GET", data, headers = {}, base = origin } = {}) {
  const url = new URL("/api/scan-funnel/" + path, base);
  return handleApi(new Request(url, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) }), env, url);
}
const eventHeaders = { "Origin":origin, "Content-Type":"application/json", "Sec-Fetch-Site":"same-origin" };
const post = (env, data, headers = eventHeaders) => request(env, "event", { method:"POST", data, headers });

test("collection accepts only two bounded fields and persists only daily counters", async () => {
  const { env, values } = memory();
  assert.equal((await post(env, { event:"opened", day }, { ...eventHeaders, Origin:"https://elsewhere.example" })).status, 403);
  assert.equal((await post(env, { event:"unknown", day })).status, 400);
  assert.equal((await post(env, { event:"opened", day, item:"T4_BAG" })).status, 400);
  assert.equal((await post(env, { event:"opened", day:"a".repeat(120) })).status, 413);
  const response = await post(env, { event:"opened", day });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await post(env, { event:"started", day })).status, 204);
  assert.equal(values.size, 1);
  const row = [...values.values()][0];
  assert.deepEqual(Object.keys(row).sort(), ["counts","day"]);
  assert.deepEqual(row.counts, [1,1,0,0,0,0]);
});

test("reports require the owner key, honor the selected period, and are not cached", async () => {
  const { env, values } = memory();
  const n = Math.floor(Date.now()/86400000);
  values.set("day:current", { day: n, counts:[5,4,3,2,1,0] });
  values.set("day:older", { day: n-12, counts:[2,1,0,0,0,1] });
  values.set("day:expired", { day: n-30, counts:[500,0,0,0,0,0] });
  assert.equal((await request(env, "report")).status, 403);
  assert.equal((await request(env, "report", {base:"https://preview.example"})).status, 404);
  assert.equal((await request({ ...env, ADMIN_KEY:"" }, "report")).status, 503);
  assert.equal((await request({ ...env, FUNNEL_ADMIN_KEY:"new-key" }, "report", {headers:{"X-Admin-Key":"owner-key"}})).status, 403);
  const read = days => request(env, "report?days=" + days, {headers:{"X-Admin-Key":"owner-key"}});
  const seven = await read(7);
  assert.equal(seven.headers.get("Cache-Control"), "no-store");
  assert.deepEqual((await seven.json()).totals, { opened:5, started:4, found:3, added:2, empty:1, failed:0 });
  assert.deepEqual((await (await read(30)).json()).totals, { opened:7, started:5, found:3, added:2, empty:1, failed:1 });
  assert.equal((await read(40)).status, 400);
});

test("new domain tracks locally and shares the existing report without allowing cross-origin writes", async () => {
  const base = "https://albionscan.online";
  const browser = browserContext({ browserOrigin: base });
  browser.track("opened");
  assert.equal(browser.events.length, 1);
  const optedOut = browserContext({ browserOrigin: base, optOut: true });
  optedOut.track("opened");
  assert.deepEqual(optedOut.events, []);
  const { env } = memory();
  const data = { event: "opened", day };
  const submit = (host, source) => request(env, "event", {
    method: "POST", data, base: host, headers: { ...eventHeaders, Origin: source },
  });
  assert.equal((await submit(base, origin)).status, 403);
  assert.equal((await submit(origin, base)).status, 403);
  assert.equal((await submit(base, base)).status, 204);
  for (const host of [origin, base]) {
    const report = await request(env, "report", { base: host, headers: { "X-Admin-Key": "owner-key" } });
    assert.equal(report.status, 200);
    assert.equal((await report.json()).totals.opened, 1);
  }
});
