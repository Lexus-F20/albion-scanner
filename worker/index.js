/*
 * Cloudflare Worker: раздаёт сайт из папки site/ и работает прокси к официальному API игры для вкладки PvP.
 * Прокси: /gi/europe/..., /gi/west/..., /gi/east/... → gameinfo API. Только GET, ответы кэшируются на минуту.
 */
import { handleApi, Store } from "./store.js";
import { handleAndroid, handleDesktop } from "./desktop.js";
import { handleInstallers } from "./installers.js";
import { handleAccount } from "./accounts.js";
import { AccountSession } from "./account-session.js";
export { Store, AccountSession };

const HOSTS = {
  europe: "gameinfo-ams.albiononline.com",
  west: "gameinfo.albiononline.com",
  east: "gameinfo-sgp.albiononline.com",
};
const ALLOWED = /^(search|players|guilds|events|battles|alliances|items)(\/|$)/;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Max-Age": "86400" };

async function gameinfo(request, url, ctx) {
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
  const m = url.pathname.match(/^\/gi\/(europe|west|east)\/(.+)$/);
  if (request.method !== "GET" || !m || !ALLOWED.test(m[2])) return new Response("Not found", { status: 404, headers: CORS });
  const target = `https://${HOSTS[m[1]]}/api/gameinfo/${m[2]}${url.search}`;
  const cache = caches.default;
  let res;
  try { res = await cache.match(target); } catch { /* Cache failure must not block API. */ }
  if (!res) {
    let upstream;
    try {
      upstream = await fetch(target, {
        headers: { "User-Agent": "albion-site-proxy", "Accept": "application/json" },
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
      return new Response(JSON.stringify({ error: timeout ? "Upstream timeout" : "Upstream unavailable" }), {
        status: timeout ? 504 : 502,
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    res = new Response(upstream.body, upstream);
    res.headers.delete("Set-Cookie");
    res.headers.set("Cache-Control", upstream.ok ? "public, max-age=60" : "no-store");
    if (upstream.ok) ctx.waitUntil(Promise.resolve().then(() => cache.put(target, res.clone())).catch(() => {}));
  }
  res = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

const LEGACY_HOST = "albion-scanner.alexromanov432.workers.dev";
const PUBLIC_ORIGIN = "https://albionscan.online";
const PRODUCTION_HOSTS = new Set([LEGACY_HOST, new URL(PUBLIC_ORIGIN).hostname]);
const GOOGLE_VERIFICATION_FILE = "google9438c891ad20734e.html";
// The Cloudflare Web Analytics site token is a public identifier, not an API key.
const PUBLIC_BEACON_TOKEN = "84a613c7b4894f2d92ffcc81a3b5350b";

function decorate(res, url, env) {
  const ct = res.headers.get("content-type") || "";
  if (res.status !== 200 || !ct.includes("text/html")) return res;
  const isHome = url.pathname === "/" || url.pathname === "/index.html";
  const isProduction = url.protocol === "https:" && PRODUCTION_HOSTS.has(url.hostname);
  if (!isHome && !isProduction) return res;

  const rewriter = new HTMLRewriter();
  const shareOrigin = isProduction ? PUBLIC_ORIGIN : url.origin;
  if (isHome) rewriter.on("head", {
    element(el) {
      el.append(`<meta property="og:url" content="${shareOrigin}/"><meta property="og:image" content="${shareOrigin}/og-albionscan.jpg">` +
                `<meta property="og:image:type" content="image/jpeg"><meta property="og:image:alt" content="Albion Scanner: цены по городам, Чёрный рынок и прибыль рейса"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:image" content="${shareOrigin}/og-albionscan.jpg">`, { html: true });
    },
  });
  const isPrivacy = /^\/(?:en\/)?privacy(?:\/|$)/.test(url.pathname);
  if (isProduction) {
    // Permit the app's manually controlled beacon, not Cloudflare's edge-injected
    // versioned /beacon.min.js/... tag. Keep same-origin challenge scripts and
    // the existing on-demand OCR script available.
    res = new Response(res.body, res);
    res.headers.append("Content-Security-Policy", isPrivacy
      ? "script-src-elem 'self'"
      : "script-src-elem 'self' 'unsafe-inline' https://static.cloudflareinsights.com/beacon.min.js https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js");
  }
  if (isProduction && !isPrivacy) {
    const token = /^[a-f0-9]{32}$/i.test(env.CF_BEACON_TOKEN || "") ? env.CF_BEACON_TOKEN : PUBLIC_BEACON_TOKEN;
    rewriter.on("body", {
      element(el) {
        if (!isHome) {
          const en = url.pathname.startsWith("/en/");
          el.append(en
            ? '<div class="wrap footer muted"><a href="/en/privacy/">Cookies and privacy</a></div>'
            : '<div class="wrap footer muted"><a href="/privacy/">Файлы cookie и приватность</a></div>', { html: true });
        }
        el.append(`<script defer src="/site-privacy.js?v=1" data-analytics-token="${token}"></script>`, { html: true });
      },
    });
  }
  return rewriter.transform(res);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Serve Google's exact .html URL before static-asset canonical redirects.
    if (url.pathname === "/" + GOOGLE_VERIFICATION_FILE) {
      if (url.protocol !== "https:" || url.hostname !== LEGACY_HOST) return new Response("Not found", { status: 404 });
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return new Response(request.method === "HEAD" ? null : "google-site-verification: " + GOOGLE_VERIFICATION_FILE, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (url.pathname.startsWith("/gi/")) return gameinfo(request, url, ctx);
    if (url.pathname.startsWith("/api/android/")) return handleAndroid(request, env, url);
    if (url.pathname.startsWith("/api/desktop/")) return handleDesktop(request, env, url);
    if (url.pathname === "/api/installers" || url.pathname.startsWith("/api/installers/")) return handleInstallers(request, env, url);
    if (url.pathname.startsWith("/api/account/")) return handleAccount(request, env, url);
    if (url.pathname.startsWith("/api/")) {
      const response = await handleApi(request, env, url);
      const safe = new Response(response.body, response);
      safe.headers.set("X-Content-Type-Options", "nosniff");
      safe.headers.set("Referrer-Policy", "no-referrer");
      return safe;
    }
    const asset = await env.ASSETS.fetch(request);
    if (/^\/(?:account|desktop)(?:\/|$)/.test(url.pathname)) {
      if (!(asset.headers.get("Content-Type") || "").includes("text/html")) return asset;
      const response = new Response(asset.body, asset);
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Content-Type-Options", "nosniff");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      response.headers.set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
      return response;
    }
    return decorate(asset, url, env);
  },
};
