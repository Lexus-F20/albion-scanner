"use strict";

// No fuzzy matching: a close match can be a different tier, enchantment or item.
function inventoryNameIndex(catalog) {
  const index = new Map();
  for (const [id, labels] of Object.entries(catalog)) {
    const [, tier, enchant = "0"] = id.match(/^T([1-8])_[^@]+(?:@([1-4]))?$/) || [];
    const withTier = tier ? labels.filter(Boolean).flatMap(name =>
      [`T${tier}.${enchant} ${name}`, `${name} T${tier}.${enchant}`]) : [];
    for (const value of [id, ...labels, ...withTier]) {
      const key = inventoryNameKey(value);
      if (!key) continue;
      if (!index.has(key)) index.set(key, id);
      else if (index.get(key) !== id) index.set(key, null);
    }
  }
  return index;
}

function inventoryNameKey(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/ё/g, "е")
    .replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim();
}

function recognizeInventoryRows(text, catalog) {
  const index = inventoryNameIndex(catalog);
  const known = new Map(), unresolved = [];
  for (const row of String(text).slice(0, 12000).split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 150)) {
    const multiple = row.match(/^(.+?)\s*[x×х]\s*([1-9]\d{0,6})$/iu);
    const plain = row.match(/^(.+?)\s+([1-9]\d{0,6})$/u);
    const exact = index.get(inventoryNameKey(row));
    const match = multiple || plain;
    const id = exact || (match && index.get(inventoryNameKey(match[1])));
    if (!id) { if (unresolved.length < 20) unresolved.push(row); continue; }
    const count = exact ? "" : match[2];
    if (!known.has(id)) known.set(id, count);
    else if (known.get(id) !== count) known.set(id, "");
  }
  // Quality and an unknown count must be filled in by the user. Repeated readings
  // are not added together; two different counts require manual reconciliation.
  return { rows: [...known].slice(0, 100).map(([id, count]) => [id, count, ""].join(" | ")), unresolved };
}

function readReviewedInventory(text, catalog) {
  if (typeof text !== "string" || text.length > 20000 || !text.trim()) return { error: "empty" };
  const names = inventoryNameIndex(catalog);
  const result = [], used = new Set();
  for (const [i, line] of text.trim().split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const fields = line.split("|").map(x => x.trim());
    const [label, count, grade] = fields;
    const id = names.get(inventoryNameKey(label));
    const quantity = Number(count), quality = Number(grade);
    const key = id + "|" + quality;
    if (fields.length !== 3 || !id || !/^[1-9]\d{0,6}$/.test(count) || quantity > 1000000 ||
        !/^[1-5]$/.test(grade) || used.has(key) || result.length >= 100) return { error: i + 1 };
    result.push({ id, quantity, quality });
    used.add(key);
  }
  return { items: result };
}

if (typeof module !== "undefined" && module.exports)
  module.exports = { recognizeInventoryRows, readReviewedInventory };
