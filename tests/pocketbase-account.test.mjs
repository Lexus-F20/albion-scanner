import test from "node:test";
import assert from "node:assert/strict";
import { handleAccount } from "../worker/accounts.js";

const origin = "https://albionscan.online";
const email = "owner@example.invalid";
const good = "local-testing-passphrase";
const token = "fake.header.signature";
const make = () => {
  const box = new Map(), upstream = [];
  let active = true;
  const env = {
    ACCOUNT_PROVIDER: "pocketbase", ACCOUNT_ENABLED: "true",
    PB_ACCESS_ID: "mock", PB_ACCESS_SECRET: "mock",
    PB_ENROLL_KEY: "a".repeat(64), PB_PILOT_EMAIL: email,
    ACCOUNT_SESSIONS: {
      idFromName: x => x,
      get: key => ({
        create: async row => box.set(key, row),
        credential: async realm => box.get(key)?.realm === realm ? box.get(key).token : null,
        delete: async () => box.delete(key),
        take: async (_window, limit, gap) => {
          const seen = box.get(key) || 0;
          if (seen >= (gap ? 1 : limit)) return false;
          box.set(key, seen + 1);
          return true;
        },
      }),
    },
  };
  const fetcher = async (url, opts) => {
    assert.equal(url.origin, "https://auth-api.albionscan.online");
    assert.equal(opts.redirect, "manual");
    assert.equal(opts.headers["CF-Access-Client-Secret"], env.PB_ACCESS_SECRET);
    upstream.push(url.pathname);
    if (url.pathname.endsWith("/auth-with-password")) {
      assert.deepEqual(JSON.parse(opts.body), { identity: email, password: good });
      return Response.json({ token, record: { email, verified: true } });
    }
    if (url.pathname.endsWith("/auth-refresh")) {
      assert.equal(opts.headers.Authorization, token);
      return active ? Response.json({ record: { email, verified: true } }) : new Response(null, {status: 401});
    }
    if (url.pathname.endsWith("/enroll")) assert.equal(opts.headers["X-Albion-Enroll"], env.PB_ENROLL_KEY);
    if (url.pathname.endsWith("/confirm-password-reset")) active = false;
    return new Response(null, { status: 204 });
  };
  return {
    env, upstream,
    req: (path, body, { host = origin, caller = origin, cookie = "" } = {}) => {
      const url = new URL("/api/account/" + path, host);
      const req = new Request(url, { method: body === undefined ? "GET" : "POST",
        headers: { Origin: caller, Cookie: cookie, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return handleAccount(req, env, url, { outbound: fetcher });
    },
  };
};

test("provider cannot activate from legacy host or without all settings", async () => {
  const { env, req, upstream } = make();
  assert.deepEqual(await (await req("session", undefined, {host: "https://legacy.workers.dev"})).json(),
    { configured: false, user: null });
  delete env.PB_ACCESS_ID;
  assert.equal((await req("signup", {email})).status, 404);
  assert.equal(upstream.length, 0);
});

test("cross-origin actions fail; signup and recover use only invited email and throttling", async () => {
  const { req, upstream } = make();
  assert.equal((await req("signup", {email}, {caller: "https://other.invalid"})).status, 403);
  const a = await (await req("signup", {email: "guest@example.invalid"})).json();
  const b = await (await req("signup", {email})).json();
  assert.deepEqual(a, b);
  assert.deepEqual(await (await req("reset", {email})).json(), b);
  assert.deepEqual(upstream, ["/api/albion/enroll", "/api/collections/users/request-password-reset"]);
});

test("session cookie is opaque and secure; reset invalidates existing session", async () => {
  const { req } = make();
  const auth = await req("login", {email,password:good});
  const header = auth.headers.get("set-cookie");
  assert.match(header,/^__Host-albion_pb=[0-9a-f]{64}; Path=\/; Max-Age=1800; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal((await auth.text()).includes(token), false);
  const cookie = header.split(";")[0];
  const session = await req("session", undefined, {cookie});
  assert.deepEqual(await session.json(), {configured:true,mode:"pocketbase",user:{email}});
  assert.equal((await req("password",{token,password:good,passwordConfirm:"mismatch"})).status, 400);
  const changed = await req("password",{token,password:good,passwordConfirm:good});
  assert.equal(changed.status, 200);
  assert.match(changed.headers.get("set-cookie"),/Max-Age=0/);
  const expired = await req("session",undefined,{cookie});
  assert.equal((await expired.json()).user,null);
  assert.match(expired.headers.get("set-cookie"),/Max-Age=0/);
});

test("logout deletes the stored session; repeated and oversized inputs fail closed", async () => {
  const { req, upstream } = make();
  assert.equal((await req("login",{email,password:"a".repeat(5000)})).status,400);
  assert.equal(upstream.length, 0);
  let auth;
  for (let i=0;i<12;i++) auth = await req("login",{email,password:good});
  assert.equal((await req("login",{email,password:good})).status,429);
  const cookie = auth.headers.get("set-cookie").split(";")[0];
  assert.equal((await req("logout",{}, {cookie})).status,200);
  assert.equal((await (await req("session",undefined,{cookie})).json()).user,null);
});

test("repair diagnostics expose only status or failure stage, and default off", async t => {
  const sink = t.mock.method(console, "info", () => {});
  const { env } = make();
  const url = new URL("/api/account/password", origin);
  const post = () => new Request(url, { method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ token, password: good, passwordConfirm: good }),
  });
  const denied = async () => new Response("mock response containing private text", { status: 403 });
  const fail = async () => { throw new Error("mock error containing private text"); };
  assert.equal((await handleAccount(post(), env, url, { outbound: denied })).status, 503);
  assert.equal(sink.mock.callCount(), 0);

  env.PB_AUTH_DIAGNOSTICS = "true";
  assert.equal((await handleAccount(post(), env, url, { outbound: denied })).status, 503);
  assert.equal((await handleAccount(post(), env, url, { outbound: fail })).status, 503);
  env.ACCOUNT_SESSIONS.get = () => ({ take: async () => { throw new Error(good); } });
  assert.equal((await handleAccount(post(), env, url, { outbound: denied })).status, 503);
  assert.deepEqual(sink.mock.calls.map(x => x.arguments), [
    ["albion-pb-diagnostic", "upstream-http", 403],
    ["albion-pb-diagnostic", "upstream-fetch", 0],
    ["albion-pb-diagnostic", "session-store", 0],
  ]);
});

test("PocketBase redirect is rejected without following its destination", async () => {
  const { env } = make();
  const url = new URL("/api/account/password", origin);
  const post = new Request(url, { method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ token, password: good, passwordConfirm: good }),
  });
  const calls = [];
  const response = await handleAccount(post, env, url, { outbound: async (target, options) => {
    calls.push(target.toString());
    assert.equal(options.redirect, "manual");
    return new Response(null, { status: 307, headers: { Location: "https://redirect.example.invalid/" } });
  } });
  assert.equal(response.status, 503);
  assert.deepEqual(calls, ["https://auth-api.albionscan.online/api/collections/users/confirm-password-reset"]);
  assert.equal(response.headers.get("Location"), null);
  assert.equal((await response.text()).includes("redirect.example.invalid"), false);
});

test("registration counts are POST only, same-origin, and require a live account session", async () => {
  const {env, req, upstream} = make();
  assert.equal((await req("registration-stats", undefined)).status,404);
  assert.equal((await req("registration-stats", {})).status,403);
  assert.equal((await req("registration-stats", {}, {caller:"https://other.invalid"})).status,403);
  assert.equal((await req("registration-stats", {}, {host:"https://legacy.workers.dev"})).status,404);
  assert.equal((await req("registration-stats", {}, {cookie:"__Host-albion_pb="+"e".repeat(64)})).status,403);
  assert.equal(upstream.length,0);
  assert.ok(env.ACCOUNT_SESSIONS);
});

test("registration stats use a fixed aggregate operation; never forward or return caller or upstream private fields", async () => {
  const { env, req } = make();
  const auth = await req("login", {email,password:good});
  const cookie = auth.headers.get("set-cookie").split(";")[0];
  const url = new URL("/api/account/registration-stats",origin);
  const post = () => new Request(url, {method:"POST",
    headers:{ Origin:origin, Cookie:cookie, "Content-Type":"application/json" },
    body:JSON.stringify({ email:"ordinary@example.invalid", operation:"anything" })});
  const outbound = reply => async (target, options) => {
    assert.equal(target.href,"https://auth-api.albionscan.online/api/albion/enroll");
    assert.equal(options.headers.Authorization,token);
    assert.equal(options.headers["X-Albion-Enroll"],env.PB_ENROLL_KEY);
    assert.equal(options.redirect,"manual");
    assert.deepEqual(JSON.parse(options.body),{operation:"registrationStats"});
    return reply;
  };
  const full = await handleAccount(post(),env,url,{outbound:outbound(Response.json({
    total:12,verified:9,last7Days:4,records:[{email:"hidden@example.invalid"}]
  }))});
  assert.equal(full.status,200);
  assert.equal(full.headers.get("cache-control"),"no-store");
  assert.deepEqual(await full.json(),{total:12,verified:9,last7Days:4});
  const other = await handleAccount(post(),env,url,{outbound:outbound(Response.json({private:"no"},{status:403}))});
  assert.equal(other.status,403);
  assert.deepEqual(await other.json(),{error:"Нет доступа к статистике."});
  const bad = await handleAccount(post(),env,url,{outbound:outbound(Response.json({total:2,verified:3,last7Days:1}))});
  assert.equal(bad.status,503);
  assert.deepEqual(await bad.json(),{error:"Статистика временно недоступна."});
  await req("logout",{}, {cookie});
  const old = await handleAccount(post(),env,url,{outbound:()=>assert.fail("revoked session should never reach PocketBase")});
  assert.equal(old.status,403);
});
