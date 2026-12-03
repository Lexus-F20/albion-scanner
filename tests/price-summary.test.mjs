import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code = await readFile(new URL("../site/price-summary.js", import.meta.url), "utf8");
const summarize = vm.runInNewContext(code + "\nsummarizeItemQuotes");
const now = Date.parse("2026-12-03T22:00:00Z");
const before = hours => new Date(now - hours * 3600000).toISOString();
const opts = { id:"T4_BAG", quality:1, cities:["Bridgewatch","Martlock","Thetford","Black Market"], now, maxAge:3 };
function row(city, ask, askHours, bid, bidHours, quality = 1, id = "T4_BAG") {
  return { item_id:id, quality, city, sell_price_min:ask, sell_price_min_date:before(askHours), buy_price_max:bid, buy_price_max_date:before(bidHours) };
}

test("fresh buy and sell are ranked independently, not by stale extremes", () => {
  const x = summarize([
    row("Bridgewatch", 100, 8, 200, 1),
    row("Martlock", 170, 2, 1000, 7),
    row("Thetford", 180, 1, 250, 1),
    row("Black Market", 1, 1, 180, 1),
    row("Anywhere", 1, 1, 2000, 1),
    row("Thetford", 1, 1, 2000, 1, 2),
    row("Thetford", 1, 1, 2000, 1, 1, "T4_CAPE"),
  ], opts);
  assert.equal(x.buy.city, "Martlock");
  assert.equal(x.buy.quote.price, 170);
  assert.equal(x.sell.city, "Thetford");
  assert.equal(x.sell.quote.price, 250);
  assert.equal(x.rows[0].ask.fresh, false);
});
test("duplicate rows take the newest quote and equal prices break ties by timestamp", () => {
  const x = summarize([row("Bridgewatch",100,2,200,2),row("Martlock",100,1,200,1),
    row("Martlock",1,14,1000,14)], opts);
  assert.equal(x.buy.city, "Martlock");
  assert.equal(x.sell.city, "Martlock");
});
test("an unknown or future timestamp does not make a best quote", () => {
  const unknown = {...row("Bridgewatch",70,0,90,-1), sell_price_min_date:"0001-01-01T00:00:00"};
  const x = summarize([unknown,row("Martlock",20,7,30,7)], opts);
  assert.equal(x.buy, null);
  assert.equal(x.sell, null);
  assert.equal(x.rows[0].ask.at, null);
  assert.equal(x.rows[1].bid.fresh, false);
});
test("absence of fresh sell data does not hide a valid buy quote", () => {
  const x = summarize([row("Bridgewatch",100,2,200,5)], opts);
  assert.equal(x.buy.quote.price, 100);
  assert.equal(x.sell, null);
});
