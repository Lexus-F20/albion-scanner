/*
 * Хранилище сайта на Cloudflare Durable Objects (бесплатный тариф, SQLite).
 *  /api/sync/<код>           GET — получить, PUT — сохранить данные устройства (синхронизация по коду)
 *  /api/guild                POST — создать банк гильдии → {id, key}
 *  /api/guild/<id>           GET — посмотреть (участники), PUT + заголовок X-Officer-Key — изменить (офицеры)
 *  /api/feedback             POST — оставить отзыв; GET + заголовок X-Admin-Key (= переменная ADMIN_KEY) — прочитать
 */
import { DurableObject } from "cloudflare:workers";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Officer-Key, X-Admin-Key, X-Sync-Code" };
const FUNNEL_ORIGINS = new Set(["https://albionscan.online", "https://albion-scanner.alexromanov432.workers.dev"]);
const FUNNEL_OBJECT = "analytics:scan-funnel-v1";
const FUNNEL_STAGES = ["opened", "started", "found", "added", "empty", "failed"];
const DAY_MS = 86400000;
const utcDay = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
const today = () => Math.floor(Date.now() / DAY_MS);
const bucketKey = (day) => "day:" + (day % 31);

const MAX_BODY = 1024 * 1024;   // 1 МБ на запись — журнал и настройки помещаются с запасом

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const err = (message, status) => json({ error: message }, status);

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function randomToken(len = 24) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // без похожих символов 0/O, 1/I
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map(b => abc[b % abc.length]).join("");
}
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
async function readBody(request, maximum = MAX_BODY) {
  if (Number(request.headers.get("Content-Length")) > maximum) throw bad("Слишком большие данные", 413);
  const reader = request.body?.getReader();
  if (!reader) throw bad("Неверный формат");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel().catch(() => {});
        throw bad("Слишком большие данные", 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const data = JSON.parse(text);
    if (!isObject(data)) throw bad("Неверный формат");
    return data;
  } catch (e) {
    if (e.status === 413) throw e;
    throw bad("Неверный формат");
  } finally { reader.releaseLock(); }
}

/* Один объект хранилища на одну запись (код синхронизации, банк гильдии, отзывы) */
export class Store extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const op = url.searchParams.get("op");
    if (op === "funnel-record") {
      const { event, day } = await request.json();
      const id = FUNNEL_STAGES.indexOf(event);
      return this.ctx.storage.transaction(async (tx) => {
        const key = bucketKey(day);
        const previous = await tx.get(key);
        const counts = previous?.day === day ? previous.counts : Array(FUNNEL_STAGES.length).fill(0);
        counts[id]++;
        await tx.put(key, { day, counts });
        return new Response(null, { status: 204 });
      });
    }
    if (op === "funnel-report") {
      const { days, end } = await request.json();
      const data = await this.ctx.storage.list({ prefix: "day:" });
      const totals = Array(FUNNEL_STAGES.length).fill(0);
      for (const { day, counts } of data.values()) {
        if (day > end || day <= end - days) continue;
        counts.forEach((value, i) => { totals[i] += value; });
      }
      return json({ days, from: utcDay(end - days + 1), to: utcDay(end),
        totals: Object.fromEntries(FUNNEL_STAGES.map((stage, i) => [stage, totals[i]])) });
    }
    if (op === "rate") {
      const { limit, windowMs } = await request.json();
      const now = Date.now();
      const prior = await this.ctx.storage.get("rate");
      const bucket = prior && now < prior.until ? prior : { count: 0, until: now + windowMs };
      if (bucket.count >= limit) return json({ allowed: false, retry: Math.max(1, Math.ceil((bucket.until - now) / 1000)) });
      bucket.count++;
      await this.ctx.storage.put("rate", bucket);
      return json({ allowed: true });
    }
    if (op === "get") return json((await this.ctx.storage.get("doc")) || null);
    if (op === "put") {
      const body = await request.json();
      const cur = await this.ctx.storage.get("doc");
      // защита от перезаписи чужих изменений: клиент присылает версию, от которой он правил
      if (body.baseVersion != null && body.baseVersion !== (cur?.version || 0)) return err("Данные уже изменились — обнови страницу", 409);
      const doc = { ...body.doc, version: (cur ? cur.version : 0) + 1, updated: Date.now() };
      if (body.doc.data && cur?.data) {
        for (const key of ["inventoryLines", "gatherHistory", "dashboardWidgets"]) {
          if (!(key in doc.data) && key in cur.data) doc.data[key] = cur.data[key];
        }
      }
      if (cur && cur.keyHash) doc.keyHash = cur.keyHash;
      await this.ctx.storage.put("doc", doc);
      return json({ version: doc.version, updated: doc.updated });
    }
    if (op === "init") {   // создание банка: сохраняем хэш ключа офицера
      const body = await request.json();
      if (await this.ctx.storage.get("doc")) return err("Уже существует", 409);
      const doc = { ...body.doc, keyHash: body.keyHash, version: 1, updated: Date.now() };
      await this.ctx.storage.put("doc", doc);
      return json({ version: 1 });
    }
    if (op === "append") {   // отзывы: дописываем в конец, храним последние 1000
      const item = await request.json();
      const list = (await this.ctx.storage.get("list")) || [];
      list.push({ ...item, at: Date.now() });
      await this.ctx.storage.put("list", list.slice(-1000));
      return json({ ok: true });
    }
    if (op === "list") return json((await this.ctx.storage.get("list")) || []);
    return err("Неизвестная операция", 400);
  }
}

const stub = (env, name) => env.STORE.get(env.STORE.idFromName(name));
const call = (env, name, op, body) => stub(env, name).fetch(`https://store/?op=${op}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });

// Per-IP limits use the Cloudflare-provided address, never X-Forwarded-For.
export async function rateLimit(request, env, scope, limit, windowMs = 60000) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !env.STORE) return null;
  try {
    const key = await sha256(scope + ":" + ip);
    const response = await call(env, "rate:" + key, "rate", { limit, windowMs });
    if (!response.ok) throw new Error("rate storage");
    const result = await response.json();
    if (result.allowed === true) return null;
    if (result.allowed !== false) throw new Error("rate response");
    return new Response(JSON.stringify({ error: "Слишком много запросов" }), {
      status: 429, headers: { ...JSON_HEADERS, "Retry-After": String(result.retry), "Access-Control-Expose-Headers": "Retry-After" },
    });
  } catch {
    return err("Хранилище временно недоступно", 503);
  }
}

async function handleScanFunnel(request, env, url) {
  // Do not share a cross-origin API or write preview traffic to production counters.
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  const error = (message, status) => Response.json({ error: message }, { headers, status });
  if (!FUNNEL_ORIGINS.has(url.origin)) return error("Не найдено", 404);
  if (!env.STORE) return error("Хранилище не настроено", 503);
  try {
    let result;
    if (url.pathname === "/api/scan-funnel/event" && request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin ||
          (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")) {
        return error("Недопустимый источник", 403);
      }
      if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) {
        return error("Требуется JSON", 415);
      }
      const data = await readBody(request, 96);
      const end = today();
      const day = data.day === utcDay(end) ? end : data.day === utcDay(end - 1) ? end - 1 : null;
      if (Object.keys(data).length !== 2 || !FUNNEL_STAGES.includes(data.event) || day === null) {
        return error("Неверное событие", 400);
      }
      result = await call(env, FUNNEL_OBJECT, "funnel-record", { event: data.event, day });
    } else if (url.pathname === "/api/scan-funnel/report" && request.method === "GET") {
      const key = env.FUNNEL_ADMIN_KEY || env.ADMIN_KEY;
      if (!key) return error("Доступ к отчёту не настроен", 503);
      const candidate = request.headers.get("X-Admin-Key") || "";
      if (!candidate || candidate.length > 512 || candidate !== key) return error("Нет доступа", 403);
      const days = url.searchParams.get("days") || "7";
      if (days !== "7" && days !== "30") return error("Недопустимый период", 400);
      result = await call(env, FUNNEL_OBJECT, "funnel-report", { days: Number(days), end: today() });
    } else return error("Не найдено", 404);
    return new Response(result.body, { status: result.status, headers });
  } catch (e) {
    return e.status === 413 ? error("Слишком большие данные", 413) :
      e.status === 400 ? error("Неверный формат", 400) : error("Отчёт временно недоступен", 503);
  }
}

export async function handleApi(request, env, url) {
  if (url.pathname.startsWith("/api/scan-funnel/")) return handleScanFunnel(request, env, url);
  if (request.method === "OPTIONS") return new Response(null, { headers: JSON_HEADERS });
  if (!env.STORE) return err("Хранилище не настроено", 503);
  const parts = url.pathname.split("/").filter(Boolean);   // ["api", "sync", "<код>"]
  try {
    const scope = parts[1];
    if (["sync", "guild", "feedback"].includes(scope)) {
      const write = request.method !== "GET";
      const limit = scope === "feedback" && write ? 5 : scope === "guild" && request.method === "POST" ? 5 : write ? 60 : 120;
      const limited = await rateLimit(request, env, scope + ":" + request.method, limit);
      if (limited) return limited;
    }
    /* ---- синхронизация по коду; старые Android-клиенты используют путь */
    if (parts[1] === "sync" && parts.length <= 3) {
      const modern = !parts[2];
      const rawCode = modern ? request.headers.get("X-Sync-Code") || "" : parts[2];
      const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length < 16 || code.length > 128) return err("Неверный код синхронизации", 400);
      const name = "sync:" + await sha256(code);   // сам код на сервере не хранится
      if (request.method === "GET") return call(env, name, "get");
      if (request.method === "PUT") {
        const body = await readBody(request);
        if (!isObject(body.data) || Object.values(body.data).some(v => typeof v !== "string")) return err("Неверный формат синхронизации", 400);
        if (modern && (!Number.isSafeInteger(body.baseVersion) || body.baseVersion < 0)) return err("Требуется версия синхронизации", 400);
        return call(env, name, "put", { doc: { data: body.data }, baseVersion: modern ? body.baseVersion : null });
      }
    }
    /* ---- банк гильдии */
    if (parts[1] === "guild") {
      if (!parts[2] && request.method === "POST") {
        const body = await readBody(request);
        const id = randomToken(16), key = randomToken(20);
        const doc = { name: String(body.name || "Гильдия").slice(0, 60), regear: [], ledger: [] };
        const r = await call(env, "guild:" + id, "init", { doc, keyHash: await sha256(key) });
        if (!r.ok) return r;
        return json({ id, key });
      }
      if (parts[2]) {
        const name = "guild:" + parts[2].replace(/[^A-Z0-9]/gi, "");
        if (request.method === "GET") {
          const r = await call(env, name, "get"); const doc = await r.json();
          if (!doc) return err("Банк не найден", 404);
          const { keyHash, ...pub } = doc;
          const key = request.headers.get("X-Officer-Key");
          return json({ ...pub, officer: !!key && (await sha256(key)) === keyHash });
        }
        if (request.method === "PUT") {
          const cur = await (await call(env, name, "get")).json();
          if (!cur) return err("Банк не найден", 404);
          const key = request.headers.get("X-Officer-Key") || "";
          if ((await sha256(key)) !== cur.keyHash) return err("Нужен ключ офицера", 403);
          const body = await readBody(request);
          if (!Number.isSafeInteger(body.baseVersion) || body.baseVersion < 1) return err("Требуется версия банка", 400);
          if (!isObject(body.doc) || !Array.isArray(body.doc.regear) || !Array.isArray(body.doc.ledger) ||
              !body.doc.regear.every(isObject) || !body.doc.ledger.every(isObject)) return err("Неверный формат банка", 400);
          const doc = { name: String(body.doc.name || cur.name).slice(0, 60),
                        regear: (body.doc.regear || []).slice(-2000), ledger: (body.doc.ledger || []).slice(-5000) };
          return call(env, name, "put", { doc, baseVersion: body.baseVersion });
        }
      }
    }
    /* ---- отзывы */
    if (parts[1] === "feedback") {
      if (request.method === "POST") {
        const body = await readBody(request);
        const text = String(body.text || "").trim().slice(0, 3000);
        if (text.length < 3) return err("Пустой отзыв", 400);
        return call(env, "feedback", "append", { text, contact: String(body.contact || "").slice(0, 200), page: String(body.page || "").slice(0, 100) });
      }
      if (request.method === "GET") {
        if (!env.ADMIN_KEY || request.headers.get("X-Admin-Key") !== env.ADMIN_KEY) return err("Нет доступа", 403);
        return call(env, "feedback", "list");
      }
    }
    return err("Не найдено", 404);
  } catch (e) {
    if (e.status === 400 || e.status === 413) return err(e.message, e.status);
    console.error("API storage failure", e?.name || "Error");
    return err("Внутренняя ошибка сервера", 500);
  }
}
