const ORIGIN = "https://albionscan.online";
const AUTH = "https://auth-api.albionscan.online";
const USERS = "/api/collections/users/";
const SID = "__Host-albion_pb";
const REALM = AUTH + "#users";
const SESSION_SECONDS = 1800;
const TIMEOUT = 5000;
const safeHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
const json = (body, status = 200) => Response.json(body, { status, headers: safeHeaders });
const unavail = () => json({ error: "Вход временно недоступен." }, 503);
const opaque = /^[a-f0-9]{64}$/;
const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const bytes = new TextEncoder();
const hex = data => Array.from(data, b => b.toString(16).padStart(2, "0")).join("");
const hash = async input => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.encode(input))));
const setCookie = (sid, maxAge) => `${SID}=${sid}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const withCookie = (response, sid, maxAge) => {
  response.headers.append("Set-Cookie", setCookie(sid, maxAge));
  return response;
};

function configured(env, origin) {
  const email = env.PB_PILOT_EMAIL?.trim().toLowerCase();
  return origin === ORIGIN && env.ACCOUNT_ENABLED === "true" && emailFormat.test(email || "") &&
    opaque.test(env.PB_ENROLL_KEY || "") && env.PB_ACCESS_ID && env.PB_ACCESS_SECRET &&
    env.ACCOUNT_SESSIONS ? email : "";
}

async function smallJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { void reader.cancel(); return null; }
      text += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(text + decoder.decode());
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  } finally { reader.releaseLock(); }
}

function sameOrigin(request) {
  const site = request.headers.get("Sec-Fetch-Site");
  return request.headers.get("Origin") === ORIGIN && (!site || site === "same-origin");
}
function sessionCookie(request) {
  const cookies = (request.headers.get("Cookie") || "").split(/;\s*/).filter(x => x.startsWith(SID + "="));
  const sid = cookies.length === 1 ? cookies[0].slice(SID.length + 1) : "";
  return opaque.test(sid) ? sid : "";
}

export async function handlePocketBase(request, env, url, outbound) {
  const email = configured(env, url.origin);
  const route = url.pathname;
  const isSession = route === "/api/account/session" && request.method === "GET";
  if (!email) return isSession ? json({ configured: false, user: null }) : json({ error: "Вход не настроен." }, 404);

  // Opt-in HTTP status and stage only; never log addresses, URLs, request/response
  // bodies, cookies, credentials, or raw exceptions (which may contain them).
  const diag = (stage, status = 0) => {
    if (env.PB_AUTH_DIAGNOSTICS === "true") console.info("albion-pb-diagnostic", stage, status);
  };
  let stage = "request";
  const call = async (path, body, extra) => {
    stage = "upstream-fetch";
    const response = await outbound(new URL(path, AUTH), {
      method: "POST",
      headers: {
        "CF-Access-Client-Id": env.PB_ACCESS_ID,
        "CF-Access-Client-Secret": env.PB_ACCESS_SECRET,
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...extra,
      },
      body: JSON.stringify(body),
      // workerd accepts "manual", not "error". Never forward auth headers to a redirect.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    diag("upstream-http", response.status);
    stage = "upstream-response";
    if (response.status >= 300 && response.status < 400) throw new Error("Unexpected PocketBase redirect");
    return response;
  };
  const obj = async key => {
    stage = "session-store";
    return env.ACCOUNT_SESSIONS.get(env.ACCOUNT_SESSIONS.idFromName(await hash(key)));
  };
  const sid = sessionCookie(request);
  const session = user => json({ configured: true, mode: "pocketbase", user });
  const loginError = () => json({ error: "Не удалось войти. Проверь почту, пароль и ссылку подтверждения." }, 401);

  try {
    if (isSession) {
      if (!sid) return session(null);
      const stub = await obj(sid);
      const token = await stub.credential(REALM);
      if (!token) return withCookie(session(null), "", 0);
      const remote = await call(USERS + "auth-refresh", {}, { Authorization: token });
      if ([401, 403, 404].includes(remote.status)) {
        await stub.delete();
        return withCookie(session(null), "", 0);
      }
      if (!remote.ok) return unavail();
      const { record } = await remote.json();
      return record?.verified === true && record.email === email ? session({ email }) : session(null);
    }
    if (request.method !== "POST") return json({ error: "Не найдено." }, 404);
    if (!sameOrigin(request)) return json({ error: "Недопустимый источник." }, 403);
    if (route === "/api/account/logout") {
      if (sid) await (await obj(sid)).delete();
      return withCookie(json({ ok: true }), "", 0);
    }
    if (route === "/api/account/registration-stats") {
      const denied = () => json({ error: "Нет доступа к статистике." }, 403);
      if (!sid) return denied();
      const session = await obj(sid);
      const token = await session.credential(REALM);
      if (typeof token !== "string" || !jwt.test(token)) return denied();
      const rate = await obj("pb:registration-stats:" + sid);
      if (!(await rate.take(60, 12))) return json({ error: "Слишком много попыток. Попробуй через минуту." }, 429);
      const reply = await call("/api/albion/enroll", { operation: "registrationStats" }, {
        "X-Albion-Enroll": env.PB_ENROLL_KEY, Authorization: token,
      });
      if ([401, 403].includes(reply.status)) return denied();
      if (!reply.ok) return json({ error: "Статистика временно недоступна." }, 503);
      const { total, verified, last7Days } = await reply.json();
      if (![total, verified, last7Days].every(x => Number.isSafeInteger(x) && x >= 0) ||
          verified > total || last7Days > total) return json({ error: "Статистика временно недоступна." }, 503);
      return json({ total, verified, last7Days });
    }
    const action = route.slice("/api/account/".length);
    if (!["login", "signup", "reset", "password"].includes(action)) return json({ error: "Не найдено." }, 404);
    const input = await smallJson(request);
    if (!input) return json({ error: "Проверь поля формы." }, 400);
    if (action === "password") {
      if (typeof input.token !== "string" || input.token.length > 1024 || !jwt.test(input.token) ||
          typeof input.password !== "string" || input.password.length < 12 ||
          bytes.encode(input.password).length > 71 || input.password !== input.passwordConfirm) {
        return json({ error: "Проверь ссылку и пароль: от 12 символов, не больше 71 байта; оба поля должны совпадать." }, 400);
      }
      const rate = await obj("pb:password:" + email);
      if (!(await rate.take(60, 12))) return json({ error: "Слишком много попыток. Попробуй через минуту." }, 429);
      const remote = await call(USERS + "confirm-password-reset", {
        token: input.token, password: input.password, passwordConfirm: input.passwordConfirm,
      });
      if (remote.status === 204) {
        if (sid) await (await obj(sid)).delete();
        return withCookie(json({ ok: true }), "", 0);
      }
      if (remote.status === 400) return json({ error: "Ссылка истекла или уже использована. Запроси новую." }, 400);
      return unavail();
    }
    if (typeof input.email !== "string" || input.email.length > 254 || !emailFormat.test(input.email.trim())) {
      return json({ error: "Проверь адрес почты." }, 400);
    }
    const isPilot = input.email.trim().toLowerCase() === email;
    if (action === "login") {
      if (!isPilot || typeof input.password !== "string" || bytes.encode(input.password).length > 71) return loginError();
      if (!(await (await obj("pb:login:" + email)).take(15 * 60, 12))) {
        return json({ error: "Слишком много попыток. Попробуй через 15 минут." }, 429);
      }
      const remote = await call(USERS + "auth-with-password", { identity: email, password: input.password });
      if ([400, 401, 403].includes(remote.status)) return loginError();
      if (!remote.ok) return unavail();
      const { token, record } = await remote.json();
      if (record?.verified !== true || record.email !== email || typeof token !== "string" || !jwt.test(token)) {
        return loginError();
      }
      const fresh = hex(crypto.getRandomValues(new Uint8Array(32)));
      if (sid) await (await obj(sid)).delete();
      await (await obj(fresh)).create({ realm: REALM, token, end: Date.now() + SESSION_SECONDS * 1000 });
      return withCookie(json({ ok: true }), fresh, SESSION_SECONDS);
    }
    // Same public response for invited and uninvited addresses; only one address can receive email.
    if (!isPilot || !(await (await obj("pb:mail:" + email)).take(3600, 5, 60))) return json({ ok: true });
    if (action === "signup") {
      const enroll = await call("/api/albion/enroll", { email }, { "X-Albion-Enroll": env.PB_ENROLL_KEY });
      if (enroll.status !== 204) return unavail();
    }
    const remote = await call(USERS + "request-password-reset", { email });
    return remote.status === 204 ? json({ ok: true }) : unavail();
  } catch {
    diag(stage);
    return unavail();
  }
}
