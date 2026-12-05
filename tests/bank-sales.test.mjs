import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const [priceCode, bankCode, appCode] = await Promise.all(["price-summary", "bank-sales", "app"].map(name =>
  readFile(new URL(`../site/${name}.js`, import.meta.url), "utf8")));
const feeHelpers = appCode.match(/const SETUP_FEE = [^;]+;/)[0] + "\n" +
  appCode.match(/const taxRate = [^;]+;\nconst netSell = [^;]+;/)[0];
const compare = vm.runInNewContext(priceCode + "\n" + feeHelpers + "\n" + bankCode + "\ncompareBankSales");

const now = Date.parse("2026-12-05T12:00:00Z");
const before = h => new Date(now - h * 3600000).toISOString();
const line = { id: "T4_BAG", quality: 2, quantity: 5 };
const opts = { line, cities: ["Bridgewatch", "Martlock", "Thetford", "Caerleon", "Black Market"],
  now, maxAge: 3, premium: true, origin: "Bridgewatch", transport: 300, catalog: {"T4_BAG": {}} };
const q = (city, bid, hours, extra = {}) => ({ city, item_id: line.id, quality: line.quality,
  buy_price_max: bid, buy_price_max_date: before(hours), sell_price_min: bid + 1000000, sell_price_min_date: before(0.1), ...extra });
const prices = [q("Bridgewatch", 1000, 0.1), q("Martlock", 1500, 1)];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test("highest fresh city bid is after-tax batch proceeds, extra subtracts transport once", () => {
  const x = compare(prices, opts);
  assert.equal(x.best.city, "Martlock");
  close(x.best.net, 7200);
  close(x.baseline.net, 4800);
  close(x.extra, 2100);
  const y = compare(prices, { ...opts, premium:false, transport: 2500 });
  close(y.best.net, 6900); close(y.extra, -200);
});

test("future, stale, wrong quality, ask-only and Black Market quotes cannot win", () => {
  const x = compare([
    null, q("Caerleon", 100000, -.1), q("Thetford", 500000, 3.01),
    q("Martlock", 100000, 0.5, {quality: 3}), q("Black Market", 1000000, .1),
    q("Thetford", 0, .2), q("Unknown City", 1000000, .1),
    q("Caerleon", 200000, .3, {buy_price_max_date: "n/a"}), ...prices
  ], opts);
  assert.equal(x.rows.length, 2);
  assert.equal(x.best.city, "Martlock");
  assert.equal(x.best.at, Date.parse(before(1)));
  const y = compare([q("Bridgewatch", 1000, 3)], opts);
  assert.equal(y.best.city, "Bridgewatch");
});

test("latest bid wins duplicate city quotes; a tie prefers staying local", () => {
  const x = compare([
    q("Bridgewatch", 1000, 1), q("Martlock", 1000, .2), q("Martlock", 2000, 2)
  ], opts);
  assert.equal(x.best.city, "Bridgewatch");
  assert.equal(x.extra, 0);
});

test("no extra-proceeds figure without an observed local quote and an entered cost", () => {
  for (const transport of [null, -1, 0.5, "", Infinity]) {
    const x = compare(prices, {...opts, transport});
    assert.equal(x.best.city, "Martlock");
    assert.equal(x.extra, null);
  }
  assert.equal(compare(prices, {...opts, origin: "Thetford"}).extra, null);
  assert.equal(compare(prices, {...opts, origin: ""}).extra, null);
  assert.equal(compare(prices, {...opts, transport: 0}).extra, 2400);
});

test("invalid inputs and account-bound items cannot be valued", () => {
  for (const bad of [ {...line, quantity:0}, {...line, quantity:1000001}, {...line, quantity:2.5}, {...line, quality:6}, {...line, id:"not-cataloged"} ]) {
    assert.equal(compare(prices, {...opts, line:bad}).best, null);
  }
  const id = "T4_SKILLBOOK_NONTRADABLE";
  assert.equal(compare([q("Bridgewatch", 1000, 1, {item_id:id})],
    {...opts, catalog:{[id]:{}}, line:{...line,id}}).best, null);
  assert.equal(compare(prices, {...opts, maxAge:0}).best, null);
});

test("overview uses exact quality, de-duplicates stock, and ranks positive extra separately from payouts", () => {
  const overview = vm.runInNewContext(priceCode + "\n" + feeHelpers + "\n" + bankCode + "\nsummarizeBankSaleOverview");
  const lines = [
    line, {...line}, {...line, quality: 3}, {...line, id:"T4_CAPE", quantity:2},
    {...line, id:"T4_HIDE", quantity:5}
  ];
  const sample = [
    ...prices,
    q("Thetford", 3000, 1, {quality:3}), q("Martlock", 500, .5, {quality:3}),
    q("Bridgewatch", 100, 1, {item_id:"T4_CAPE"}), q("Thetford", 2000, .3, {item_id:"T4_CAPE"})
  ];
  const result = overview(sample, lines, {...opts, catalog:{"T4_BAG":{}, "T4_CAPE":{}, "T4_HIDE":{}}});
  assert.equal(result.covered, 3);
  assert.equal(result.total, 4);
  assert.equal(result.transfers.length, 2);
  assert.equal(result.transfers[0].line.id, "T4_CAPE");
  assert.equal(result.transfers[1].line.id, "T4_BAG");
  assert.equal(result.payouts.length, 1);
  assert.equal(result.payouts[0].line.quality, 3);
  assert.equal(result.payouts[0].best.city, "Thetford");
  assert.equal(result.payouts[0].extra, null);
});
