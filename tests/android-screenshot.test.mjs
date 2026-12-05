import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recognizeInventoryRows, readReviewedInventory } from "../site/inventory-scan/inventory-screenshot.js";
const items = JSON.parse(readFileSync(new URL("../site/items.json", import.meta.url), "utf8"));
test("screenshot candidate names use RU/EN exact unambiguous matches; uncertain fields are not invented", () => {
  const bag = items.T4_METALBAR;
  const text = `${bag[0]} × 13\n${bag[1]} x 13\nT4_WOOD\n???\nТолько иконка`;
  assert.deepEqual(recognizeInventoryRows(text, items), {
    rows:["T4_METALBAR | 13 | ", "T4_WOOD |  | "], unresolved:["???", "Только иконка"]
  });
  const result = recognizeInventoryRows("Bag x 9\nT4_BAG x 2\nT4_BAG x 9", {T4_BAG:["Bag"], T5_BAG:["Bag"]});
  assert.deepEqual(result, { rows:["T4_BAG |  | "], unresolved:["Bag x 9"] });
});
test("confirmation rejects duplicate, incomplete, unrecognized or invalid quantities and quality", () => {
  for (const text of ["T4_BAG | 2 | ", "T4_BAG | 1 | 6", "T4_BAG | 0 | 1", "T4_BAG | 1e4 | 1",
    "T4_BAG | 1000001 | 1", "UNLISTED | 5 | 1", "T4_BAG | 1 | 1\nT4_BAG | 2 | 1"])
    assert.ok(readReviewedInventory(text, items).error, text);
  assert.deepEqual(readReviewedInventory(`T4.1 ${items.T4_BAG[0]} | 3 | 2\nT4_WOOD | 8 | 1`, items), {
    items:[{id:"T4_BAG@1",quality:2,quantity:3},{id:"T4_WOOD",quality:1,quantity:8}]
  });
});
