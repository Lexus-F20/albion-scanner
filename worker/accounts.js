import { createRemoteJWKSet, jwtVerify } from "jose";

export const ACCOUNT_ORIGIN = "https://albionscan.online";
const CALLBACK = ACCOUNT_ORIGIN + "/api/account/callback";
const TX = "__Host-albion_oidc";
const SID = "__Host-albion_sid";
const FLOW_SECONDS = 600;
const SESSION_SECONDS = 12 * 60 * 60;
const RANDOM = /^[a-f0-9]{64}$/;
const NO_STORE = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
const json = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });
const encoder = new TextEncoder();
const hex = arr => Array.from(arr, byte => byte.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async input => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(input)));
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const activeKeys = new Map();

function config(env) {
  const d = env.AUTH0_DOMAIN || "";
  const id = env.AUTH0_CLIENT_ID || "";
  const secret = env.AUTH0_CLIENT_SECRET;
  const db = env.AUTH0_DB_CONNECTION || "Username-Password-Authentication";
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)?\.auth0\.com$/.test(d) ||
      !/^[a-zA-Z0-9_-]{8,128}$/.test(id) || typeof secret !== "string" ||
      secret.length < 16 || secret.length > 1024 || !/^[a-zA-Z0-9_-]{1,128}$/.test(db) || !env.ACCOUNT_SESSIONS) return null;
  return { issuer: "https://" + d + "/", id, secret, db, google: env.AUTH0_GOOGLE_ENABLED === "true", sessions: env.ACCOUNT_SESSIONS };
}

function cookies(request, name) {
  const matches = (request.headers.get("Cookie") || "").split(/;\s*/).filter(value => value.startsWith(name + "="));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function redirect(location, values = []) {
  const headers = new Headers({ ...NO_STORE, Location: location });
  for (const value of values) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
}
const result = (message, values = []) =>
  redirect("/account/?result=" + message, [cookie(TX, "", 0), ...values]);

async function sessionStub(settings, sid) {
  return settings.sessions.get(settings.sessions.idFromName(hex(await hash(sid))));
}

async function clearSession(settings, sid) {
  if (!RANDOM.test(sid)) return;
  await (await sessionStub(settings, sid)).delete();
}

function claimsKey(issuer) {
  if (!activeKeys.has(issuer)) {
    if (activeKeys.size >= 3) activeKeys.clear();
    activeKeys.set(issuer, createRemoteJWKSet(new URL(".well-known/jwks.json", issuer), { timeoutDuration: 5500 }));
  }
  return activeKeys.get(issuer);
}

export async function handleAccount(request, env, url, { outbound = fetch, resolveKeys = claimsKey } = {}) {
  const settings = url.origin === ACCOUNT_ORIGIN ? config(env) : null;
  const path = url.pathname;
  if (path === "/api/account/session" && request.method === "GET") {
    if (!settings) return json({ configured: false, google: false, user: null });
    let user = null;
    const sid = cookies(request, SID);
    if (RANDOM.test(sid)) {
      try {
        user = await (await sessionStub(settings, sid)).read(settings.issuer + settings.id);
      } catch {
        return json({ error: "Сервис входа временно недоступен" }, 503);
      }
    }
    return json({ configured: true, google: settings.google, user });
  }
  if (!settings) return json({ error: "Вход не настроен" }, 404);

  if (path === "/api/account/start" && request.method === "GET") {
    const mode = url.searchParams.get("mode");
    if (!["login", "signup", "google", "reset"].includes(mode) || (mode === "google" && !settings.google)) {
      return json({ error: "Способ входа недоступен" }, 400);
    }
    const state = random(), nonce = random(), verifier = random();
    const authorize = new URL("authorize", settings.issuer);
    authorize.search = new URLSearchParams({
      response_type: "code", client_id: settings.id, redirect_uri: CALLBACK, scope: "openid email",
      state, nonce, code_challenge_method: "S256", code_challenge: b64url(await hash(verifier)),
      connection: mode === "google" ? "google-oauth2" : settings.db,
      // Do not silently restore a previous sign-in via the provider's SSO cookie after a local logout.
      prompt: "login",
    }).toString();
    if (mode === "signup") authorize.searchParams.set("screen_hint", "signup");
    return redirect(authorize.href, [cookie(TX, [state, nonce, verifier, Date.now()].join("."), FLOW_SECONDS)]);
  }

  if (path === "/api/account/callback" && request.method === "GET") {
    const [state, nonce, verifier, time, ...extra] = cookies(request, TX).split(".");
    const now = Date.now(), age = now - Number(time);
    if (extra.length || ![state, nonce, verifier].every(value => RANDOM.test(value || "")) ||
        url.searchParams.getAll("state").length !== 1 || url.searchParams.get("state") !== state ||
        !Number.isSafeInteger(Number(time)) || age < 0 || age > FLOW_SECONDS * 1000) return result("invalid");

    const incomingError = url.searchParams.get("error");
    if (incomingError) return result(incomingError === "access_denied" ? "cancelled" : "failed");
    const code = url.searchParams.get("code");
    if (!code || code.length > 2048 || url.searchParams.getAll("code").length !== 1) return result("invalid");
    try {
      const token = await outbound(new URL("oauth/token", settings.issuer), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code", client_id: settings.id, client_secret: settings.secret,
          code, redirect_uri: CALLBACK, code_verifier: verifier,
        }),
        signal: AbortSignal.timeout(6000),
        redirect: "error",
      });
      if (!token.ok) return result("failed");
      const data = await token.json();
      if (typeof data.id_token !== "string" || data.id_token.length > 16000) return result("failed");
      const { payload } = await jwtVerify(data.id_token, resolveKeys(settings.issuer), {
        issuer: settings.issuer,
        audience: settings.id,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "iat", "sub", "nonce", "email"],
        maxTokenAge: "10m",
        clockTolerance: 30,
      });
      if (payload.nonce !== nonce || (payload.azp !== undefined && payload.azp !== settings.id) ||
          (Array.isArray(payload.aud) && payload.aud.length !== 1) ||
          typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255 ||
          typeof payload.email !== "string" || payload.email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(payload.email)) {
        return result("failed");
      }
      if (payload.email_verified !== true) return result("unverified");
      const sid = random();
      await clearSession(settings, cookies(request, SID));
      await (await sessionStub(settings, sid)).create(
        { realm: settings.issuer + settings.id, sub: payload.sub, email: payload.email, end: now + SESSION_SECONDS * 1000 },
      );
      return result("verified", [cookie(SID, sid, SESSION_SECONDS)]);
    } catch {
      return result("failed");
    }
  }

  if (path === "/api/account/logout" && request.method === "POST") {
    if (request.headers.get("Origin") !== ACCOUNT_ORIGIN ||
        (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")) {
      return json({ error: "Недопустимый источник" }, 403);
    }
    try {
      await clearSession(settings, cookies(request, SID));
    } catch {
      return json({ error: "Не удалось завершить сеанс" }, 503);
    }
    const response = json({ ok: true });
    response.headers.append("Set-Cookie", cookie(SID, "", 0));
    response.headers.append("Set-Cookie", cookie(TX, "", 0));
    return response;
  }

  return json({ error: "Не найдено" }, 404);
}
