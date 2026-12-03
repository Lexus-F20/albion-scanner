import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code = await readFile(new URL("../site/scan-empty.js", import.meta.url), "utf8");
const diagnose = vm.runInNewContext(code + "\nscanEmptyDiagnosis", {});
const selected = (scan, lang) => {
  const d = diagnose(scan, lang);
  return [d.code, d.action.type, d.action.field];
};

test("provider failure outranks incomplete quote diagnostics and proposes retry", () => {
  assert.deepEqual(selected({ failed: 2, covered: 1, report: { stale: 4, profit: 2 }}),
    ["network","retry",undefined]);
  assert.deepEqual(selected({ networkError: true }), ["network","scan",undefined]);
  assert.deepEqual(selected({ covered:0, report:{} }), ["no-data","settings","catChips"]);
  assert.deepEqual(selected({ changed:true, failed:12 }), ["changed","scan",undefined]);
});

test("actions point to the measured margin, freshness and budget fields", () => {
  assert.deepEqual(selected({ covered:1, report:{ profit:7, roi:2 }}), ["profit","settings","minProfit"]);
  assert.deepEqual(selected({ covered:1, report:{ roi:7 }}), ["profit","settings","minRoi"]);
  assert.deepEqual(selected({ covered:1, report:{ roiCap:7 }}), ["profit","settings","maxRoi"]);
  assert.deepEqual(selected({ covered:1, report:{ staleSell:1 }}), ["stale","settings","maxAge"]);
  assert.deepEqual(selected({ covered:1, report:{ budget:1 }}), ["budget","settings","maxBuy"]);
  assert.deepEqual(selected({ covered:1, report:{ nonPositive:3 }}), ["loss","settings","toChips"]);
  assert.match(diagnose({ covered:1, report:{ staleSell:1 }}, true).title, /quotes/);
});

test("a view filter does not suggest changing saved scanner settings", () => {
  assert.deepEqual(selected({ deals:2, eligible:2, report:{ stale:5 }}), ["view","clear",undefined]);
  assert.deepEqual(selected({ deals:2, eligible:0 }), ["volume","settings","minVolume"]);
  assert.deepEqual(selected({ invalid:"options", field:"qualChips" }), ["options","settings","qualChips"]);
  assert.equal(diagnose({ visible:1, deals:1 }), null);
});
