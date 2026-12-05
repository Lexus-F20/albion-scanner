import test from "node:test";
import assert from "node:assert/strict";
import { handleInstallers } from "../worker/installers.js";

const origin = "https://albionscan.online";
const unauthorized = "b".repeat(64);
const verified = "a".repeat(64);
function harness() {
  let checks = 0, access = 0;
  let ready = true;
  const env = {
    ACCOUNT_PROVIDER: "pocketbase", ACCOUNT_ENABLED: "true",
    ACCOUNT_SESSIONS: {
      idFromName: x => x,
      get: key => {
        ++access;
        assert.match(key, /^private-installer:v1:[a-f0-9]{64}$/);
        return { installerReady: async () => ready };
      },
    },
  };
  const account = async (request, _env, url) => {
    ++checks;
    assert.equal(url.href, origin + "/api/account/registration-stats");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("Origin"), origin);
    const ok = request.headers.get("Cookie") === "__Host-albion_pb=" + verified;
    return new Response(null, { status: ok ? 200 : 403 });
  };
  return {
    run: (path, init = {}, host = origin) => {
      const url = new URL(path, host);
      return handleInstallers(new Request(url, init), env, url, account);
    },
    count: () => [checks, access],
    notReady: () => { ready = false; },
  };
}
const as = token => ({ Cookie: "__Host-albion_pb=" + token });

test("direct links, metadata and staging do not reveal or read installers without owner authorization", async () => {
  const h = harness();
  for (const suffix of ["", "/android", "/windows"]) {
    for (const method of ["GET", "HEAD"]) {
      const path = "/api/installers" + suffix;
      assert.equal((await h.run(path, { method })).status, 403);
      assert.equal((await h.run(path, { method, headers: as(unauthorized) })).status, 403);
      assert.equal((await h.run(path, { method, headers: { ...as(verified), "Sec-Fetch-Site": "cross-site" } })).status, 403);
      assert.equal((await h.run(path, { method, headers: as(verified) }, "https://preview.example")).status, 404);
    }
  }
  assert.equal((await h.run("/api/installers/android?share=1", { headers: as(verified) })).status, 404);
  assert.equal((await h.run("/api/installers/stage/android", { method: "PUT", headers: { "X-Albion-Installer-Upload": verified }, body: "fake" })).status, 404);
  assert.equal((await h.run("/api/installers/constructor", { headers: as(verified) })).status, 404);
  assert.deepEqual(h.count(), [6, 0]);
});

test("only owner gets available download options and private attachment headers", async () => {
  const h = harness();
  const result = await h.run("/api/installers", { headers: as(verified) });
  assert.deepEqual(await result.json(), { ready: ["android", "windows"] });
  for (const [platform, extension] of [["android", "apk"], ["windows", "exe"]]) {
    const file = await h.run("/api/installers/" + platform, { method: "HEAD", headers: as(verified) });
    assert.equal(file.status, 200);
    assert.ok(file.headers.get("Content-Disposition").endsWith("." + extension + '"'));
    assert.match(file.headers.get("Cache-Control"), /private, no-store/);
    assert.equal(file.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
    assert.ok(Number(file.headers.get("Content-Length")) > 10000);
    assert.equal(file.headers.has("Location"), false);
  }
  h.notReady();
  assert.deepEqual(await (await h.run("/api/installers", { headers: as(verified) })).json(), { ready: [] });
  assert.equal((await h.run("/api/installers/windows", { headers: as(verified) })).status, 503);
});
