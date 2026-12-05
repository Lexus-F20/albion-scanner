import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = file => readFile(new URL("../site/" + file, import.meta.url), "utf8");

test("lite account entry needs less than 8 KiB uncompressed with no external assets", async () => {
  const [html, css, js, portal, connect] = await Promise.all([
    "account/lite/index.html", "account/lite/sign-in.css", "account/lite/sign-in.js", "account/index.html", "desktop/connect/connect.js",
  ].map(read));
  assert.ok(Buffer.byteLength(html + css + js) < 8192);
  assert.match(html, /name="robots" content="noindex,nofollow"/);
  assert.match(html, /<form id="signin" method="post">/);
  assert.match(html, /type="password" autocomplete="current-password"/);
  assert.match(html, /<button id="submit" disabled>/);
  assert.doesNotMatch(html + css + js, /https?:\/\/|@import/);
  assert.match(js, /request\("login", \{method:"POST"/);
  assert.match(js, /credentials:"same-origin", cache:"no-store", redirect:"error"/);
  assert.match(portal, /href="\/account\/lite\/"/);
  assert.match(connect, /android \|\| nativeWindows \? "\/account\/lite\/\?"/);
});
