import { handleAccount } from "./accounts.js";

export const DESKTOP_ORIGIN = "https://albionscan.online";
// Publish and verify the versioned download before increasing minimum.
export const DESKTOP_LATEST = 3;
export const DESKTOP_MINIMUM = 2;
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
const json = (body, status = 200) => Response.json(body, { status, headers });
const release = { minimum: DESKTOP_MINIMUM, latest: DESKTOP_LATEST };
const opaque = /^[a-f0-9]{64}$/;
const hex = data => Array.from(data, b => b.toString(16).padStart(2, "0")).join("");
const hash = async input => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input))));

async function smallBody(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decode = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decode.decode());
      size += value.byteLength;
      if (size > 512) { void reader.cancel(); return null; }
      text += decode.decode(value, { stream: true });
    }
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export function handleDesktop(request, env, url, account = handleAccount) {
  return handlePairing(request, env, url, "desktop", account);
}

export function handleAndroid(request, env, url, account = handleAccount) {
  return handlePairing(request, env, url, "android", account);
}

async function handlePairing(request, env, url, platform, account) {
  if (url.origin !== DESKTOP_ORIGIN) return json({ error: "not_found" }, 404);
  const path = url.pathname;
  const base = "/api/" + platform;
  const desktop = platform === "desktop";
  if (desktop && path === base + "/version" && request.method === "GET") return json(release);
  const approve = path === base + "/approve";
  if (request.method !== "POST" || (!approve && path !== base + "/status")) return json({ error: "not_found" }, 404);
  if (!env.ACCOUNT_SESSIONS || env.ACCOUNT_ENABLED !== "true") return json({ error: "unavailable" }, 503);
  const same = request.headers.get("Origin") === DESKTOP_ORIGIN;
  if (approve && (!same || (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")))
    return json({ error: "origin" }, 403);
  if (!approve && request.headers.has("Origin")) return json({ error: "origin" }, 403);
  const input = await smallBody(request);
  if (typeof input?.proof !== "string" || !opaque.test(input.proof) || (desktop && (!Number.isSafeInteger(input.version) || input.version < 1)))
    return json({ error: "bad_request" }, 400);
  if (desktop && input.version < DESKTOP_MINIMUM) return json({ state: "update", ...release }, 426);
  if (desktop && input.version > DESKTOP_LATEST) return json({ error: "unknown_version" }, 400);

  try {
    const sessions = env.ACCOUNT_SESSIONS;
    const session = key => sessions.get(sessions.idFromName(key));
    if (approve) {
      // Only a verified site session can approve a companion. The session cookie stays here.
      const cookieName = env.ACCOUNT_PROVIDER === "pocketbase" ? "__Host-albion_pb" : "__Host-albion_sid";
      const cookies = (request.headers.get("Cookie") || "").split(/;\s*/).filter(value => value.startsWith(cookieName + "="));
      const sid = cookies.length === 1 ? cookies[0].slice(cookieName.length + 1) : "";
      if (!opaque.test(sid)) return json({ error: "sign_in" }, 401);
      const accountUrl = new URL("/api/account/session", DESKTOP_ORIGIN);
      const verified = await account(new Request(accountUrl, { headers: { Cookie: cookieName + "=" + sid } }), env, accountUrl);
      if (!verified.ok) return json({ error: "unavailable" }, 503);
      const { user } = await verified.json();
      if (!user?.email) return json({ error: "sign_in" }, 401);
      const source = await hash(sid);
      // A local account partition identifier, not the email or session credential.
      const owner = await hash("albion-desktop-owner:v1:" + user.email.toLowerCase());
      if (!(await session(platform + "-v1:" + input.proof).approveDesktop(source, owner))) return json({ error: "already_approved" }, 409);
      return json({ ok: true });
    }
    const grant = await session(platform + "-v1:" + await hash(input.proof)).desktopGrant();
    if (!grant || !(await session(grant.source).desktopSourceActive())) return json(desktop ? { state: "login", ...release } : { state: "login" });
    return json(desktop ? { state: "ready", owner: grant.owner, ...release } : { state: "ready" });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
