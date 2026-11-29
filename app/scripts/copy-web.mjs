// Копирует сайт из ../albion-site в www — приложение использует тот же код, что и сайт.
import { cpSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// сайт лежит в ../site (репозиторий) или в ../albion-site (архив)
const src = [resolve(root, "../site"), resolve(root, "../albion-site")].find(existsSync), dst = resolve(root, "www");
if (!src) { console.error("Не найдена папка с сайтом (site или albion-site) рядом с папкой приложения"); process.exit(1); }
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true, filter: p => !/[\\/](tools|proxy)([\\/]|$)|README\.md$|sw\.js$/.test(p) });
console.log("Сайт скопирован в www");
