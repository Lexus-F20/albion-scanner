import { handleAccount } from "./accounts.js";

const ORIGIN = "https://albionscan.online";
const BASE = "/api/installers";
const BLOCK = 1024 * 1024;
const SETTINGS = {
  android: {
    name: "Albion-Scanner-Android-2.6.apk",
    type: "application/vnd.android.package-archive",
    size: 11472072,
    hash: "fafa77549662e750cff838ac963661b1f28f477586602a9c8551b1ca84126314",
  },
  windows: {
    name: "Albion-Scanner-Windows-x64.exe",
    type: "application/octet-stream",
    size: 17223680,
    hash: "49f69ac012ab9ac63c6b0c4aac6485088ec787f9e96784aa843f8c08574c2858",
    previous: {
      name: "Albion-Scanner-Windows-x64.exe",
      type: "application/octet-stream",
      size: 13370880,
      hash: "56f9ef7a7126f9ef447e43dc77d2c025c976fa05f3fbc5cfbff21e6bc4536777",
    },
  },
};
// Temporary ingest only. This verifier is not the random credential.
// After a file is sealed, writes are disabled even before the deadline.
const INGEST_HASH = "ae15618733c03ab4aca91a56010b815344e3eb058ef8a911e3100d96daf70de8";
const INGEST_END = Date.parse("2026-12-05T23:00:00Z");
const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const json = (body, status = 200) => Response.json(body, { status, headers: privateHeaders });
const missing = () => json({ error: "not_found" }, 404);
const unavailable = () => json({ error: "unavailable" }, 503);
const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), b => b.toString(16).padStart(2, "0")).join("");
function equal(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function spec(name) {
  if (!Object.hasOwn(SETTINGS, name)) return null;
  const file = SETTINGS[name];
  return { ...file, count: Math.ceil(file.size / BLOCK) };
}
function object(env, file) {
  const ns = env.ACCOUNT_SESSIONS;
  return ns.get(ns.idFromName("private-installer:v1:" + file.hash));
}
async function readyFile(env, file) {
  const versions = file.previous ? [file, file.previous] : [file];
  for (const candidate of versions) {
    const storage = object(env, candidate);
    if (await storage.installerReady()) return {
      file: { ...candidate, count: Math.ceil(candidate.size / BLOCK) }, storage,
    };
  }
  return null;
}
async function boundedBody(request, length) {
  if (Number(request.headers.get("Content-Length")) !== length || !request.body) return null;
  const body = new Uint8Array(length);
  const reader = request.body.getReader();
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return at === length ? body : null;
      if (value.byteLength > length - at) { void reader.cancel(); return null; }
      body.set(value, at);
      at += value.byteLength;
    }
  } finally { reader.releaseLock(); }
}
async function upload(request, env, file) {
  const secret = request.headers.get("X-Albion-Installer-Upload") || "";
  if (Date.now() >= INGEST_END || !/^[a-f0-9]{64}$/.test(secret) ||
      !equal(await digest(new TextEncoder().encode(secret)), INGEST_HASH)) return missing();
  const storage = object(env, file);
  if (await storage.installerReady()) return json({ sealed: true, sha256: file.hash }, 200);
  const data = await boundedBody(request, file.size);
  if (!data || !equal(await digest(data), file.hash)) return json({ error: "invalid_artifact" }, 400);
  for (let i = 0; i < file.count; i++) {
    await storage.installerWrite(i, file.count, data.slice(i * BLOCK, (i + 1) * BLOCK));
  }
  if (!(await storage.installerSeal(file.count))) return unavailable();
  return json({ sealed: true, sha256: file.hash }, 201);
}
async function ownerStatus(request, env, account) {
  if (env.ACCOUNT_PROVIDER !== "pocketbase" || env.ACCOUNT_ENABLED !== "true") return 403;
  const cookie = request.headers.get("Cookie");
  if (!(cookie || "").includes("__Host-albion_pb=")) return 403;
  // Reuse the independently pinned PocketBase owner check, not just any
  // logged-in account. Do not copy its statistics or any credentials out.
  const ownerURL = new URL("/api/account/registration-stats", ORIGIN);
  const check = await account(new Request(ownerURL, { method: "POST", headers: {
    Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: cookie,
  } }), env, ownerURL);
  await check.body?.cancel();
  if (check.status === 200) return 200;
  if (check.status === 429) return 429;
  return check.status >= 500 ? 503 : 403;
}

export async function handleInstallers(request, env, url, account = handleAccount) {
  if (url.origin !== ORIGIN || url.search || !env.ACCOUNT_SESSIONS) return missing();
  try {
    const ingest = /^\/api\/installers\/stage\/(android|windows)$/.exec(url.pathname);
    if (ingest) return request.method === "PUT" ? await upload(request, env, spec(ingest[1])) : missing();
    const name = url.pathname.startsWith(BASE + "/") ? url.pathname.slice(BASE.length + 1) : "";
    let file = spec(name);
    if (!file && url.pathname !== BASE) return missing();
    if (request.method !== "GET" && request.method !== "HEAD") return missing();
    const site = request.headers.get("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") return json({ error: "forbidden" }, 403);
    const auth = await ownerStatus(request, env, account);
    if (auth !== 200) return json({ error: auth === 403 ? "forbidden" : "unavailable" }, auth);

    if (!file) {
      const platforms = Object.keys(SETTINGS);
      const ready = await Promise.all(platforms.map(name => readyFile(env, spec(name))));
      return json({ ready: platforms.filter((_, i) => ready[i]) });
    }
    const chosen = await readyFile(env, file);
    if (!chosen) return unavailable();
    const { storage } = chosen;
    file = chosen.file;
    let part = 0;
    const body = request.method === "HEAD" ? null : new ReadableStream({
      async pull(controller) {
        const chunk = await storage.installerRead(part++);
        if (!(chunk instanceof Uint8Array) || chunk.byteLength !== Math.min(BLOCK, file.size - (part - 1) * BLOCK)) {
          controller.error(new Error("Unavailable installer block"));
          return;
        }
        controller.enqueue(chunk);
        if (part === file.count) controller.close();
      },
    });
    const sizedBody = responseLength(body, file.size);
    return new Response(sizedBody, { headers: {
      ...privateHeaders,
      "Content-Type": file.type,
      "Content-Length": String(file.size),
      "Content-Disposition": 'attachment; filename="' + file.name + '"',
    } });
  } catch {
    return unavailable();
  }
}

function responseLength(stream, size) {
  // workerd derives Content-Length from FixedLengthStream instead of
  // trusting a manual length on a regular stream (progress, size checks).
  if (stream === null || typeof FixedLengthStream !== "function") return stream;
  const fixed = new FixedLengthStream(size);
  void stream.pipeTo(fixed.writable).catch(() => {});
  return fixed.readable;
}
