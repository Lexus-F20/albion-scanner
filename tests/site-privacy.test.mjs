import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const read = p => readFile(new URL("../" + p, import.meta.url), "utf8");
const policy = await read("site/site-privacy.js");
const funnel = await read("site/funnel-client.js");
const key = "scan-funnel-off";
const origin = "https://albionscan.online";

function page({ prefs = new Map(), control = false, token, gpc, dnt, unavailable = false, writeError = false, native = false } = {}) {
  const requests = [], scripts = [], handlers = new Map(), tab = new Map();
  const checkbox = { addEventListener(type, cb) { handlers.set(type, cb); } };
  const status = { dataset: { ready: "ready", saved: "saved", browser: "browser", unavailable: "unavailable" } };
  const storage = {
    getItem(k) { if (unavailable) throw Error(); return prefs.get(k) ?? null; },
    setItem(k, v) { if (writeError) throw Error(); prefs.set(k, v); },
    removeItem(k) { if (writeError) throw Error(); prefs.delete(k); },
  };
  const document = {
    currentScript: { dataset: { analyticsToken: token } },
    createElement: () => ({ dataset: {} }),
    body: { append: s => scripts.push(s) },
    querySelectorAll: () => [],
    getElementById: id => control ? ({ "privacy-analytics": checkbox, "privacy-status": status })[id] : undefined,
  };
  const context = vm.createContext({
    localStorage: storage, navigator: { globalPrivacyControl: gpc, doNotTrack: dnt }, document,
    window: native ? { Capacitor: {} } : {}, location: { origin },
    sessionStorage: { getItem: k => tab.get(k), setItem: (k, v) => tab.set(k, v) },
    fetch: (...args) => { requests.push(args); return Promise.resolve(); },
  });
  vm.runInContext(policy, context);
  vm.runInContext(funnel, context);
  return {
    scripts, requests, checkbox, status,
    scan() { vm.runInContext('scanFunnel("opened"); scanFunnel("started");', context); },
    choose(checked) { checkbox.checked = checked; handlers.get("change")(); },
  };
}

test("a single saved opt-out works for both metrics and survives reloads", () => {
  const prefs = new Map([["shopping", "keep"]]), token = "b".repeat(32);
  const settings = page({ prefs, control: true });
  assert.equal(settings.checkbox.checked, true);
  assert.equal(settings.scripts.length, 0, "privacy settings themselves never load the beacon");
  settings.choose(false);
  assert.equal(settings.status.textContent, "saved");
  assert.equal(prefs.get(key), "1");
  const off = page({ prefs, token });
  off.scan();
  assert.equal(off.scripts.length, 0);
  assert.equal(off.requests.length, 0);
  const next = page({ prefs, control: true });
  assert.equal(next.checkbox.checked, false);
  next.choose(true);
  assert.equal(prefs.get("shopping"), "keep");
  const on = page({ prefs, token });
  on.scan();
  assert.equal(on.scripts.length, 1);
  assert.equal(on.scripts[0].src, "https://static.cloudflareinsights.com/beacon.min.js");
  assert.equal(on.scripts[0].crossOrigin, "anonymous");
  assert.deepEqual(JSON.parse(on.scripts[0].dataset.cfBeacon), { token });
  assert.equal(on.requests.length, 2);
  assert.equal(on.requests[0][1].credentials, "omit");
});

test("browser privacy signals and unavailable storage prevent analytics", () => {
  for (const flags of [{gpc: true}, {dnt: "1"}, {unavailable: true}]) {
    const p = page({ ...flags, control: true, token: "a".repeat(32) });
    p.scan();
    assert.equal(p.checkbox.checked, false);
    assert.equal(p.checkbox.disabled, true);
    assert.equal(p.requests.length, 0);
    assert.equal(p.scripts.length, 0);
  }
  const p = page({ control: true, writeError: true });
  p.choose(false);
  assert.equal(p.checkbox.disabled, true);
  assert.equal(p.status.textContent, "unavailable");
});

test("both privacy notices work without a tracking token", async () => {
  for (const [file, lang, other] of [["site/privacy/index.html", "ru", "/en/privacy/"], ["site/en/privacy/index.html", "en", "/privacy/"]]) {
    const html = await read(file);
    assert.ok(html.includes('<html lang="' + lang + '">'));
    assert.ok(html.includes('href="' + other + '"'));
    assert.ok(html.includes('id="privacy-analytics"'));
    assert.doesNotMatch(html, /cloudflareinsights\.com|data-analytics-token/);
  }
});
