// Копирует сайт из ../albion-site в www — приложение использует тот же код, что и сайт.
import { cpSync, rmSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// сайт лежит в ../site (репозиторий) или в ../albion-site (архив)
const src = [resolve(root, "../site"), resolve(root, "../albion-site")].find(existsSync), dst = resolve(root, "www");
if (!src) { console.error("Не найдена папка с сайтом (site или albion-site) рядом с папкой приложения"); process.exit(1); }
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true, filter: p => !/[\\/](tools|proxy)([\\/]|$)|README\.md$|sw\.js$/.test(p) });
console.log("Сайт скопирован в www");

// The OCR engine and models are packaged only in Android; no screenshots or
// OCR requests go to a server. npm ci verifies these pinned packages.
const assets = resolve(dst, "android-ocr");
mkdirSync(assets, { recursive: true });
const deps = resolve(root, "node_modules");
for (const name of ["tesseract.min.js", "worker.min.js"]) {
  cpSync(resolve(deps, "tesseract.js/dist", name), resolve(assets, name));
}
cpSync(resolve(deps, "tesseract.js-core/tesseract-core-lstm.wasm.js"), resolve(assets, "tesseract-core-lstm.wasm.js"));
cpSync(resolve(deps, "tesseract.js/LICENSE.md"), resolve(assets, "LICENSE-tesseract.js.txt"));
cpSync(resolve(deps, "tesseract.js-core/LICENSE"), resolve(assets, "LICENSE-tesseract-core.txt"));
for (const lang of ["eng", "rus"]) {
  // AAPT transparently strips .gz from assets. Normalize at build time so
  // both the browser test and the installed APK use the identical URL.
  const source = resolve(deps, `@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`);
  writeFileSync(resolve(assets, `${lang}.traineddata`), gunzipSync(readFileSync(source)));
  cpSync(resolve(deps, `@tesseract.js-data/${lang}/README.md`), resolve(assets, `README-${lang}.txt`));
}
for (const name of ["inventory-screenshot.js", "android-inventory.js", "icon-index.json", "icon-matcher.js", "icon-worker.js"]) {
  cpSync(resolve(root, "web", name), resolve(dst, name));
}
const index = resolve(dst, "index.html");
const html = readFileSync(index, "utf8");
const inventory = /(<script defer src="inventory\.js\?[^"]+"><\/script>)/;
if (!inventory.test(html)) throw new Error("Inventory script marker missing");
writeFileSync(index, html.replace(inventory, '$1\n<script defer src="inventory-screenshot.js"></script>\n<script defer src="android-inventory.js"></script>'));
