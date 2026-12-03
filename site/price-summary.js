"use strict";

// The buy card uses sell listings; the sell card uses buy orders, before tax.
function summarizeItemQuotes(raw, { id, quality, cities, now, maxAge }) {
  const ageLimit = Math.max(0, Number(maxAge) || 0);
  const citySet = new Set(cities);
  function quote(row, field) {
    const price = row[field];
    if (!Number.isFinite(price) || price <= 0) return null;
    const date = row[field + "_date"];
    const normalized = typeof date === "string" && !date.startsWith("0001")
      ? /(?:z|[+-]\d\d:?\d\d)$/i.test(date) ? date : date + "Z" : "";
    const at = Date.parse(normalized);
    const age = Number.isFinite(at) && at <= now ? (now - at) / 3600000 : null;
    return { price, at: age === null ? null : at, age, fresh: age !== null && age <= ageLimit };
  }
  const byCity = new Map();
  for (const row of raw) {
    if (!row || row.item_id !== id || Number(row.quality) !== quality || !citySet.has(row.city)) continue;
    const previous = byCity.get(row.city) ?? { city: row.city, ask: null, bid: null };
    // If the feed returns duplicate entries, keep the newer dated quote for each side.
    const choose = (a, b) => !a || (b?.at ?? -Infinity) > (a.at ?? -Infinity) ? b || a : a;
    previous.ask = choose(previous.ask, quote(row, "sell_price_min"));
    previous.bid = choose(previous.bid, quote(row, "buy_price_max"));
    byCity.set(row.city, previous);
  }
  const rows = cities.map(city => byCity.get(city)).filter(Boolean);
  const best = (key, isHigher, excludeBlackMarket = false) => rows.reduce((winner, row) => {
    const quote = row[key];
    if (!quote?.fresh || (excludeBlackMarket && row.city === "Black Market")) return winner;
    if (!winner || (isHigher ? quote.price > winner.quote.price : quote.price < winner.quote.price) ||
        (quote.price === winner.quote.price && quote.at > winner.quote.at)) return { city: row.city, quote };
    return winner;
  }, null);
  return { rows, buy: best("ask", false, true), sell: best("bid", true), ageLimit };
}
