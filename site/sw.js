/* Сервис-воркер: приложение открывается мгновенно и без интернета (цены, конечно, нужны свежие из сети). */
const VERSION = "v18";
const SHELL = [
  "./", "index.html", "style.css", "i18n.js", "app.js", "craft.js", "my.js", "pvp.js", "route.js", "analytics.js", "market.js", "ideas.js", "account.js", "journal.js", "earn.js",
  "items.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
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
  if (url.pathname.startsWith("/gi/") || (url.search && e.request.mode !== "navigate")) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const cached = await cache.match(e.request, { ignoreSearch: e.request.mode === "navigate" });
    const fresh = fetch(e.request).then(res => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => cached || (e.request.mode === "navigate" ? cache.match("index.html") : Response.error()));
    return cached || fresh;
  }));
});
