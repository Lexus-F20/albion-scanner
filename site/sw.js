/* Сервис-воркер: приложение открывается мгновенно и без интернета (цены, конечно, нужны свежие из сети). */
const VERSION = "v57-market-links";
const SHELL = [
  "./", "index.html", "style.css?v=route-check-1", "terminal.css?v=search-sections-1", "img/terminal-hero.webp", "i18n.js?v=market-links-1", "funnel-client.js?v=public-domain-1", "site-privacy.js?v=1", "scan-empty.js?v=1", "price-summary.js?v=1", "favorite-routes.js?v=1", "app.js?v=deal-recheck-1", "craft.js", "my.js", "pvp.js", "route.js?v=market-language-1", "analytics.js?v=market-language-1", "market.js", "ideas.js?v=trade-tools-1", "account.js", "account-nav.js?v=1", "journal.js", "earn.js?v=craft-links-1", "dashboard.js?v=terminal-1", "bank-sales.js?v=1", "inventory.js?v=inventory-shortcuts-1", "fishing.json",
  "inventory-scan/widget.js?v=2", "inventory-scan/inventory-screenshot.js?v=1",
  "manifest.webmanifest", "icons/albion-mark.svg", "icons/albion-96.png", "icons/albion-192.png", "icons/albion-512.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== "albion-background-alert").map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* Свои файлы: отдаём из кэша сразу и тихо обновляем в фоне. Запросы к API цен и игры не трогаем. */
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // прокси к API игры (/gi/...) и любые запросы с параметрами — только из сети, иначе вернётся чужой ответ
  if (/^\/(?:gi|api|account|desktop)(?:\/|$)/.test(url.pathname) || (url.search && e.request.mode !== "navigate" && !SHELL.includes(url.pathname.slice(1) + url.search))) return;
  const cachePromise = caches.open(VERSION).catch(() => null);
  const cachedPromise = cachePromise.then(cache => cache ? cache.match(e.request, { ignoreSearch: e.request.mode === "navigate" }).catch(() => null) : null);
  const fresh = cachedPromise.then(async cached => {
    try {
      const res = await fetch(e.request);
      const cache = await cachePromise;
      if (cache && res.ok) {
        const control = res.headers.get("Cache-Control") || "";
        if (/(?:^|,)\s*(?:no-store|private)(?:\s*[=,]|\s*$)/i.test(control)) {
          await cache.delete(e.request, { ignoreSearch: e.request.mode === "navigate" }).catch(() => {});
        } else {
          await cache.put(e.request, res.clone()).catch(() => {});
        }
      }
      return res;
    } catch {
      const cache = await cachePromise;
      return cached || (cache && e.request.mode === "navigate" && await cache.match("index.html")) || Response.error();
    }
  });
  e.waitUntil(fresh.then(() => {}, () => {}));
  // Navigation must prefer current HTML; immutable/offline assets may use cached copies.
  e.respondWith(e.request.mode === "navigate" ? fresh : cachedPromise.then(cached => cached || fresh));
});

// Browsers decide when a registered periodic task may run.
self.addEventListener("periodicsync", event => {
  if (event.tag === "albion-price-alert") event.waitUntil(checkBackgroundPrice());
});

async function checkBackgroundPrice() {
  const cache = await caches.open("albion-background-alert");
  for (const key of await cache.keys()) {
    if (!/background-(settings$|rule\/)/.test(new URL(key.url).pathname)) continue;
    try { await checkRule(cache, key); } catch { /* Retry this rule at the next browser wake-up. */ }
  }
}

async function checkRule(cache, key) {
  const entry = await cache.match(key);
  if (!entry || Notification.permission !== "granted") return;
  const config = await entry.json();
  const hour = new Date().getHours();
  const {start, end} = config;
  if (start < end ? hour >= start && hour < end : start > end && (hour >= start || hour < end)) return;
  if (!["west", "east", "europe"].includes(config.server) || !/^[A-Z0-9_@]+$/.test(config.id)) return;
  const url = new URL("/api/v2/stats/prices/" + config.id + ".json", "https://" + config.server + ".albion-online-data.com");
  url.searchParams.set("qualities", String(config.q));
  if (config.city !== "any") url.searchParams.set("locations", config.city);
  const response = await fetch(url, {signal: AbortSignal.timeout(15000)});
  if (!response.ok) return;
  const field = config.cond === "below" ? "sell_price_min" : "buy_price_max";
  const rows = (await response.json()).filter(row => {
    const date = row[field + "_date"];
    const age = Date.now() - Date.parse(date && (date.endsWith("Z") ? date : date + "Z"));
    return row.quality === config.q && (config.city === "any" || row.city === config.city) &&
      (config.cond !== "below" || row.city !== "Black Market") && age >= 0 && age <= 6 * 3600000 &&
      row[field] > 0 && (config.cond === "below" ? row[field] <= config.price : row[field] >= config.price);
  });
  const latest = await cache.match(key);
  if (!latest || (await latest.json()).revision !== config.revision) return;
  const day = new Date().toLocaleDateString("en-CA");
  if (config.day !== day) { config.day = day; config.sent = 0; }
  if (rows.length && !config.hit && (config.sent || 0) < (config.limit || 3)) {
    await self.registration.showNotification(config.label, {
    body: rows[0].city + " · " + rows[0][field], tag: "albion-background-price"
  });
    config.sent = (config.sent || 0) + 1;
  }
  config.hit = Boolean(rows.length);
  await cache.put(key, new Response(JSON.stringify(config)));
}
