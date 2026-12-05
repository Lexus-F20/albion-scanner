import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workerSource = await readFile(new URL("../worker/index.js", import.meta.url), "utf8");
const runnable = workerSource.replace('import { handleApi, Store } from "./store.js";', "const Store = class {}; const handleApi = () => {};").replace('import { handleAccount } from "./accounts.js";', 'const handleAccount = () => Response.json({configured:false});')
  .replace('import { handleAndroid, handleDesktop } from "./desktop.js";', 'const handleDesktop = () => Response.json({}); const handleAndroid = handleDesktop;')
  .replace('import { handleInstallers } from "./installers.js";', 'const handleInstallers = () => new Response(null, {status:403});')
  .replace('import { AccountSession } from "./account-session.js";', 'const AccountSession = class {};');
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(runnable).toString("base64"));
const file = "google9438c891ad20734e.html", url = "https://albion-scanner.alexromanov432.workers.dev/" + file;

test("Google verification file is exact, unauthenticated and not redirected", async () => {
  const request = new Request(url);
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  assert.equal(await response.text(), "google-site-verification: " + file);
  const head = await worker.fetch(new Request(url, { method: "HEAD" }), {});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const preview = await worker.fetch(new Request(url.replace("albion-scanner.", "preview-albion-scanner.")), {});
  assert.equal(preview.status, 404);
});

test("Workers route the exact .html path before static HTML normalization", async () => {
  const config = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const routes = JSON.parse(config.match(/"run_worker_first":\s*(\[[^\]]+\])/)[1]);
  assert.ok(routes.includes("/" + file));
});
