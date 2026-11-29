/*
 * Мини-прокси для вкладки PvP (Cloudflare Workers, бесплатно).
 * Официальный API игры не разрешает запросы из браузера, поэтому сайт ходит к нему через этот прокси.
 * Прокси пропускает ТОЛЬКО GET-запросы к API игры и кэширует ответы на минуту.
 *
 * Адреса:  https://ТВОЙ-ПРОКСИ.workers.dev/europe/search?q=Ник
 *          /west/...   /east/...
 */
const HOSTS = {
  europe: "gameinfo-ams.albiononline.com",
  west: "gameinfo.albiononline.com",
  east: "gameinfo-sgp.albiononline.com",
};
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
const ALLOWED = /^(search|players|guilds|events|battles|alliances|items)(\/|$)/;

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/(europe|west|east)\/(.+)$/);
    if (request.method !== "GET" || !m || !ALLOWED.test(m[2])) {
      return new Response("Not found", { status: 404, headers: CORS });
    }
    const target = `https://${HOSTS[m[1]]}/api/gameinfo/${m[2]}${url.search}`;
    const cache = typeof caches !== "undefined" ? caches.default : null;
    let res = cache && await cache.match(target);
    if (!res) {
      const upstream = await fetch(target, { headers: { "User-Agent": "albion-site-proxy", "Accept": "application/json" } });
      res = new Response(upstream.body, upstream);
      res.headers.delete("Set-Cookie");
      res.headers.set("Cache-Control", "public, max-age=60");
      if (cache && upstream.ok) {
        const put = cache.put(target, res.clone());
        ctx && ctx.waitUntil ? ctx.waitUntil(put) : await put;
      }
    }
    res = new Response(res.body, res);
    for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
    return res;
  },
};
