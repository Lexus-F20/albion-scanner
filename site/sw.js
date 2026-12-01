/* Сервис-воркер: приложение открывается мгновенно и без интернета (цены, конечно, нужны свежие из сети). */
const VERSION = "v24-fishing";
const SHELL = [
  "./", "index.html", "style.css", "i18n.js", "app.js", "craft.js", "my.js", "pvp.js", "route.js", "analytics.js", "market.js", "ideas.js", "account.js", "journal.js", "earn.js", "dashboard.js", "inventory.js", "fishing.json",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* Свои файлы: отдаём из кэша сразу и тихо обновляем в фоне. Запросы к API цен и игры не трогаем. */
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // прокси к API игры (/gi/...) и любые запросы с параметрами — только из сети, иначе вернётся чужой ответ
  if (/^\/(?:gi|api)(?:\/|$)/.test(url.pathname) || (url.search && e.request.mode !== "navigate")) return;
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
