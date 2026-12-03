import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code = await readFile(new URL("../site/route.js", import.meta.url), "utf8");
const vmContext = vm.createContext({
  CITIES: ["Martlock", "Bridgewatch", "Black Market"],
  store: {get: (_, fallback) => fallback, set() {}},
  document: {addEventListener() {}},
  settings: {server: "europe", premium: true},
  WEIGHTS: {known: .1, other: 2},
  SETUP_FEE: .025,
  netSell: (gross, mode, prem) => gross * (1 - (prem ? .04 : .08) - (mode === "instant" ? 0 : .025))
});
const api = vm.runInContext(code + '\n({planLoad, calculateTrip, routeQtyKey, routeQuantityLimits, rs})', vmContext);
api.rs.maxShare = 100;
const item = (name = "known", options = {}) => ({item: name, quality: 1, from: "Martlock", to: "Black Market", buy: 100, sell: 200, mode: "instant", vol: 100, ...options});
const eq = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test("reserves transport from the budget and deducts it once from premium and non-premium profit", () => {
  const plan = api.planLoad([item()], 530, null, 130);
  const t = api.calculateTrip(plan, 130);
  assert.equal(plan[0].qty, 4);
  assert.equal(t.cost, 530);
  assert.equal(t.purchase, 400);
  assert.equal(t.fees, 0);
  assert.equal(t.profit, 4 * (192 - 100) - 130);
  assert.equal(t.alt, 4 * (184 - 100) - 130);
  assert.equal(api.planLoad([item()], 530, null, 530).length, 0);
  assert.equal(api.calculateTrip(api.planLoad([item()], 250, null, 100), 100).profit, -8);
});

test("buy-order placement fee consumes budget and a sell-side fee applies to listed lots", () => {
  const plan = api.planLoad([item("known", {buyMode: "order", mode: "order"})], 215, null, 10);
  const t = api.calculateTrip(plan, 10);
  assert.equal(plan[0].qty, 2);
  eq(t.fees, 5);
  eq(t.cost, 215);
  eq(t.profit, 2 * (187 - 102.5) - 10);
});

test("never treats an unknown weight as zero; optional limit and actual weights work separately", () => {
  const possible = [item("unknown", {sell: 220}), item()];
  const limited = api.planLoad(possible, 5000, .3, 0);
  assert.equal(limited.length, 1);
  assert.equal(limited[0].qty, 3);
  assert.equal(limited[0].item, "known");
  const unlimited = api.calculateTrip(api.planLoad(possible, 5000, null, 0), 0);
  assert.equal(unlimited.unknown, 20);
  assert.equal(unlimited.count, 40);
  eq(unlimited.weight, 2);
  api.rs.weights.unknown = .11;
  try {
    const actual = api.planLoad([item("unknown")], 5000, .3, 0);
    assert.equal(actual[0].qty, 2);
    eq(api.calculateTrip(actual, 0).weight, .22);
    assert.equal(api.calculateTrip(actual, 0).unknown, 0);
  } finally { delete api.rs.weights.unknown; }
});

test("respects requested units and a smaller manual cap without affecting recommendations", () => {
  const picked = item("known", {requestedQty: 7});
  const qtyKey = api.routeQtyKey(picked);
  api.routeQuantityLimits.set(qtyKey, 2);
  try {
    assert.equal(api.planLoad([picked], 5000, 3, 0)[0].qty, 2);
    assert.equal(api.planLoad([picked], 5000, 3, 0, false)[0].qty, 7);
    assert.equal(api.planLoad([picked], 250, .1, 200).length, 0);
  } finally { api.routeQuantityLimits.delete(qtyKey); }
});
