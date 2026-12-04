import { test } from "node:test";
import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { ACCOUNT_ORIGIN, handleAccount } from "../worker/accounts.js";

const issuer = "https://example.eu.auth0.com/";
const clientId = "fake_test_client_2026";
const audience = clientId;
const TX = "__Host-albion_oidc", SID = "__Host-albion_sid";
const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
const jwks = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), alg: "RS256", kid: "test-key", use: "sig" }] });

function setup(extraEnv = {}) {
  const rows = new Map(), writes = [];
  const env = {
    AUTH0_DOMAIN: "example.eu.auth0.com", AUTH0_CLIENT_ID: clientId,
    AUTH0_CLIENT_SECRET: "test_credentials_never_used_live", AUTH0_GOOGLE_ENABLED: "true",
    ACCOUNT_SESSIONS: { idFromName: id => id, get: id => ({
      create: async row => { rows.set(id, row); writes.push(id); },
      read: async realm => {
        const row = rows.get(id);
        return (row?.realm === realm && row.end > Date.now()) ? { email: row.email } : null;
      },
      delete: async () => { rows.delete(id); },
    }) },
    ...extraEnv,
  };
  const make = (path, opts, base = ACCOUNT_ORIGIN, deps) => {
    const url = new URL("/api/account/" + path, base);
    return handleAccount(new Request(url, opts), env, url, deps);
  };
  return { env, rows, writes, make };
}

function readCookie(response, name) {
  return response.headers.getSetCookie().find(x => x.startsWith(name + "="))?.split(";")[0];
}
function callback(make, state, cookie, opts) {
  return make("callback?" + new URLSearchParams({ state, code: "demo-auth0-code" }), { headers: { Cookie: cookie } }, ACCOUNT_ORIGIN, opts);
}

test("login, signup and Google use fixed callbacks, one-time state and S256", async () => {
  const { make } = setup();
  const states = new Set();
  for (const mode of ["login", "signup", "google", "reset"]) {
    const start = await make("start?mode=" + mode + "&returnTo=https://false.example");
    assert.equal(start.status, 303);
    const url = new URL(start.headers.get("Location"));
    assert.equal(url.origin + "/", issuer);
    assert.equal(url.pathname, "/authorize");
    assert.equal(url.searchParams.get("redirect_uri"), ACCOUNT_ORIGIN + "/api/account/callback");
    assert.equal(url.searchParams.get("scope"), "openid email");
    assert.equal(url.searchParams.get("connection"), mode === "google" ? "google-oauth2" : "Username-Password-Authentication");
    assert.equal(url.searchParams.get("screen_hint"), mode === "signup" ? "signup" : null);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.match(url.searchParams.get("code_challenge"), /^[\w-]{43}$/);
    states.add(url.searchParams.get("state"));
    const cookie = start.headers.get("Set-Cookie");
    assert.match(cookie, /^__Host-albion_oidc=.*; Path=\/; Max-Age=600; Secure; HttpOnly; SameSite=Lax$/);
    assert.ok(!cookie.includes("Domain="));
  }
  assert.equal(states.size, 4);
  assert.equal((await make("start?mode=bad")).status, 400);
  assert.equal((await setup({AUTH0_GOOGLE_ENABLED:"false"}).make("start?mode=google")).status, 400);
});

test("preview, old host, and incomplete or invalid config are always disabled", async () => {
  const { make } = setup();
  for (const base of ["https://preview.example", "https://albion-scanner.alexromanov432.workers.dev", "http://albionscan.online"]) {
    const response = await make("session", undefined, base);
    assert.deepEqual(await response.json(), { configured: false, google: false, user: null });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await make("start?mode=login", undefined, base)).status, 404);
  }
  for (const vars of [{ AUTH0_CLIENT_SECRET: "" }, { AUTH0_DOMAIN: "example.auth0.com.invalid" }]) {
    assert.equal((await (await setup(vars).make("session")).json()).configured, false);
  }
});

test("invalid, duplicate, or expired OAuth state never reaches the provider", async () => {
  const { make, rows } = setup();
  const start = await make("start?mode=login");
  const url = new URL(start.headers.get("Location"));
  const state = url.searchParams.get("state");
  const tx = readCookie(start, TX);
  const old = tx.replace(/\.\d+$/, "." + (Date.now() - 11 * 60 * 1000));
  const result = () => { throw Error("Provider must not be called"); };
  for (const [query, cookie] of [
    ["state=other&code=demo", tx], ["state="+state+"&code=demo", ""],
    ["state="+state+"&state="+state+"&code=demo", tx],
    ["state="+state+"&code=demo&code=demo", tx],
    ["state="+state+"&code=demo", old],
    ["state="+state+"&code=demo", tx+"; "+tx],
  ]) {
    const res = await make("callback?" + query, { headers:{Cookie:cookie} }, ACCOUNT_ORIGIN, {outbound:result});
    assert.equal(res.headers.get("Location"), "/account/?result=invalid");
  }
  const rejected = await make("callback?error=access_denied&state="+state, {headers:{Cookie:tx}});
  assert.equal(rejected.headers.get("Location"), "/account/?result=cancelled");
  assert.equal(rows.size, 0);
});

async function complete(make, overrides = {}) {
  const start = await make("start?mode=login");
  const url = new URL(start.headers.get("Location"));
  const state = url.searchParams.get("state"), nonce = url.searchParams.get("nonce");
  const tx = readCookie(start, TX);
  let request;
  const response = await callback(make, state, tx, {
    resolveKeys: () => jwks,
    outbound: async (target, options) => {
      request = [target, options];
      const idToken = await new SignJWT({ nonce, email: "reader@example.test", email_verified: true, ...overrides })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime("5m").setSubject("auth0|test-reader")
        .sign(privateKey);
      return Response.json({ id_token: idToken, access_token: "do-not-store" });
    },
  });
  assert.equal(request[0].href, issuer + "oauth/token");
  assert.equal(request[1].redirect, "error");
  assert.equal(request[1].body.get("code_verifier"), tx.split(".")[2]);
  return response;
}

test("only a signed, verified identity creates an opaque revocable server session", async () => {
  const { make, rows } = setup();
  const unverified = await complete(make, { email_verified: false });
  assert.equal(unverified.headers.get("Location"), "/account/?result=unverified");
  assert.equal(readCookie(unverified, SID), undefined);
  const wrongNonce = await complete(make, { nonce: "different" });
  assert.equal(wrongNonce.headers.get("Location"), "/account/?result=failed");
  assert.equal(rows.size, 0);
  const signedIn = await complete(make);
  assert.equal(signedIn.headers.get("Location"), "/account/?result=verified");
  assert.equal(signedIn.headers.get("Referrer-Policy"), "no-referrer");
  const full = signedIn.headers.getSetCookie().find(x => x.startsWith(SID + "="));
  assert.match(full, /Path=\/; Max-Age=43200; Secure; HttpOnly; SameSite=Lax$/);
  const session = readCookie(signedIn, SID);
  assert.match(session, /^__Host-albion_sid=[a-f0-9]{64}$/);
  assert.equal(rows.has(session.split("=")[1]), false);
  assert.ok(!JSON.stringify([...rows.values()]).includes("do-not-store"));
  const status = await make("session", { headers: { Cookie: session } });
  assert.equal(status.headers.get("Cache-Control"), "no-store");
  assert.deepEqual((await status.json()).user, { email: "reader@example.test" });
  const denied = await make("logout", { method:"POST", headers:{ Cookie:session, Origin:"https://other.example" } });
  assert.equal(denied.status, 403);
  const logout = await make("logout", { method:"POST", headers:{ Cookie:session, Origin:ACCOUNT_ORIGIN, "Sec-Fetch-Site":"same-origin" } });
  assert.equal(logout.status, 200);
  assert.equal(rows.size, 0);
  assert.equal((await (await make("session",{ headers:{ Cookie:session } })).json()).user, null);
});
