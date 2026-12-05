"use strict";
/* Планировщик рейса: лучшие маршруты, список закупки с учётом бюджета, веса и спроса, перепроверка цен,
   обратный рейс, отметки «купил» прямо в журнал, серебро в час. */

const ROUTE_DEFAULTS = {
  from: "Martlock", to: "Black Market", budget: 1000000, capacity: 1500, days: 2,
  categories: ["weapons", "armor", "accessories"], tiers: [4, 5, 6], enchants: [0, 1, 2], modes: ["instant", "order"],
  minVol: 1, maxShare: 40, buyMode: "instant", skipTransit: true, travel: {}, bestSort: "profit",
  tripCost: 0, limitWeight: true, weights: {},
};
let rs = { ...ROUTE_DEFAULTS, ...store.get("routeSettings", {}) };
rs.travel = rs.travel || {};
let routeData = null;              // {prices, deals, at, key} — цены по всем городам, загружаются один раз
let routeDeals = [];               // сделки выбранного маршрута
let routeExcluded = new Set();     // убранные позиции (предмет|качество) — вместо них подбираются другие
let routePlan = [], routeResult = null;
let routeContextVersion = 0, routeBusy = false;
let routeActive = [settings.server, rs.from, rs.to].join("|");
const routeBoughtMemo = new Map();
const routeQuantityLimits = new Map();
let routeBought = {};              // предмет|качество → id записи в журнале (отметка «купил»)
let routeDiff = null;              // результат перепроверки цен: предмет|качество → {buy, sell, profit}
let routeVanished = [];

const saveRs = () => store.set("routeSettings", rs);
const kg = n => n.toLocaleString(LANG === "en" ? "en-US" : "ru-RU", {maximumFractionDigits: 3}) + (LANG === "en" ? " kg" : " кг");
const MARKETS = CITIES.filter(c => c !== "Black Market");
const pkey = d => d.item + "|" + d.quality;
const routeQtyKey = d => [settings.server, d.from, d.to, pkey(d)].join("|");
const routeText = (ru, en) => LANG === "en" ? en : ru;
const positiveWeight = value => typeof value === "number" && Number.isFinite(value) && value > 0;
const routeWeight = item => positiveWeight(rs.weights?.[item]) ? rs.weights[item]
  : positiveWeight(WEIGHTS[item]) ? WEIGHTS[item] : null;
const routeCapacity = () => rs.limitWeight ? rs.capacity : null;
const routeExpense = () => Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Number(rs.tripCost) || 0));
const routeBuyCost = d => d.buy * (d.buyMode === "order" ? 1 + SETUP_FEE : 1);
const routeSigned = value => (value >= 0 ? "+" : "") + fmt(value);
function calculateTrip(plan, expense = routeExpense()) {
  const purchase = plan.reduce((a, p) => a + p.qty * p.buy, 0);
  const fees = plan.reduce((a, p) => a + p.qty * (p.buyCost - p.buy), 0);
  return {
    purchase, fees, expense, cost: purchase + fees + expense,
    count: plan.reduce((a, p) => a + p.qty, 0),
    profit: plan.reduce((a, p) => a + p.qty * p.profit, 0) - expense,
    alt: plan.reduce((a, p) => a + p.qty * p.profitAlt, 0) - expense,
    weight: plan.reduce((a, p) => a + p.qty * (p.weight ?? 0), 0),
    unknown: plan.reduce((a, p) => a + (p.weight === null ? p.qty : 0), 0),
  };
}

/* ---------------------------------------------------------------- время в пути (примерно) */
// Королевские города стоят кольцом; соседние ближе, через один — дальше. Чёрный рынок находится в Caerleon.
const RING = ["Thetford", "Fort Sterling", "Lymhurst", "Bridgewatch", "Martlock"];
function travelDefault(a, b) {
  a = a === "Black Market" ? "Caerleon" : a; b = b === "Black Market" ? "Caerleon" : b;
  if (a === b) return 3;
  if (a === "Brecilien" || b === "Brecilien") return 25;
  if (a === "Caerleon" || b === "Caerleon") return 14;
  const d = Math.abs(RING.indexOf(a) - RING.indexOf(b));
  return Math.min(d, 5 - d) === 1 ? 12 : 20;
}
const travelMin = (a, b) => rs.travel[a + "|" + b] || travelDefault(a, b);
const perHour = (profit, a, b) => profit / ((travelMin(a, b) + 10) / 60);   // +10 минут на закупку и продажу

/* ---------------------------------------------------------------- поиск сделок для рейса */
/* Как findDeals, но покупать можно и через свой заказ на покупку (дешевле, но ждать) */
function routeFindDeals(prices, buyMode, {
  pair = null, maxAge = settings.maxAge, preview = false, qualities = settings.qualities,
  modes = rs.modes, now = Date.now(),
} = {}) {
  const book = new Map(), selectedGrades = new Set(qualities.map(Number));
  for (const p of prices) {
    if (!p || !CITIES.includes(p.city) || ![1, 2, 3, 4, 5].includes(Number(p.quality))) continue;
    const k = p.item_id + "|" + p.quality;
    if (!book.has(k)) book.set(k, {});
    book.get(k)[p.city] = p;
  }
  const fresh = (p, pk, dk) => {
    const price = Number(p[pk]), d = parseDate(p[dk]);
    if (!Number.isSafeInteger(price) || price <= 0 || !d) return null;
    const age = (now - d) / 36e5;
    return age >= 0 && age <= maxAge ? { price, age } : null;
  };
  const out = [];
  for (const [k, cities] of book) {
    const [item, q] = k.split("|");
    if (!selectedGrades.has(+q)) continue;
    for (const [src, sp] of Object.entries(cities)) {
      if (src === "Black Market" || (pair && pair[0] !== src)) continue;
      const b = buyMode === "order" ? fresh(sp, "buy_price_max", "buy_price_max_date") : fresh(sp, "sell_price_min", "sell_price_min_date");
      if (!b) continue;
      const buy = buyMode === "order" ? b.price + 1 : b.price;
      if (!preview && buy > rs.budget) continue;
      const dsts = pair ? [pair[1]] : new Set([...Object.keys(cities), "Black Market"]);
      for (const dst of dsts) {
        const dp = cities[dst] || {};
        if (dst === src) continue;
        const opts = [];
        if (modes.includes("instant")) {
          const bo = dst === "Black Market" ? bmBestOrder(book, item, +q, fresh) : fresh(dp, "buy_price_max", "buy_price_max_date");
          if (bo) opts.push({ mode: "instant", sell: bo.price, age: bo.age, bmQ: bo.q && bo.q < +q ? bo.q : undefined });
        }
        if (modes.includes("order") && dst !== "Black Market") {
          const so = fresh(dp, "sell_price_min", "sell_price_min_date");
          if (so?.price > 1) opts.push({ mode: "order", sell: so.price - 1, age: so.age });
        }
        for (const o of opts) {
          const buyCost = routeBuyCost({buy, buyMode});
          const profit = netSell(o.sell, o.mode, settings.premium) - buyCost, roi = profit / buyCost * 100;
          if (!preview && (profit < 1 || roi < 3 || roi > settings.maxRoi)) continue;
          out.push({ item, quality: +q, from: src, to: dst, mode: o.mode, buy, sell: o.sell, buyMode, bmQ: o.bmQ,
                     profit, roi, profitAlt: netSell(o.sell, o.mode, !settings.premium) - buyCost,
                     buyAge: b.age, sellAge: o.age, age: Math.max(b.age, o.age), risky: RISKY.has(src) || RISKY.has(dst), key: `${item}|${q}|${src}|${dst}|${o.mode}` });
        }
      }
    }
  }
  return out;
}

/* ---------------------------------------------------------------- укладка груза */
/* Сколько уже везём этого предмета в этот город (из «Моих сделок») */
function inTransit(item, quality, to) {
  if (!rs.skipTransit || typeof journal === "undefined") return 0;
  const mine = new Set(Object.values(routeBought));   // покупки этого же рейса — не «уже везу», а сам рейс
  return journal.filter(e => (!e.server || e.server === settings.server) && e.item === item && e.quality === quality && e.to === to && !mine.has(e.id))
    .reduce((a, e) => a + Math.max(0, e.qty - soldQty(e)), 0);
}

/* Сколько штук разумно везти: доля продаж за срок продажи (мы не единственный продавец) */
function routeCap(d) {
  let cap;
  if (d.vol == null) cap = 3;
  // заказы на покупку быстро заканчиваются: при продаже «сразу» — не больше 20% дневного спроса и до 100 шт.
  else if (d.mode === "instant") cap = Math.max(1, Math.min(100, Math.floor(d.vol * 0.2)));
  else cap = Math.max(1, Math.floor(d.vol * rs.days * 0.5));
  return cap - inTransit(d.item, d.quality, d.to);
}

/* Жадная укладка: берём сделки с лучшей прибылью на «самый дефицитный» ресурс — серебро или вес */
function planLoad(list, budget, capacity, expense = routeExpense(), useQtyLimits = true) {
  const available = budget - expense;
  if (available <= 0 || (capacity !== null && capacity <= 0)) return [];
  const shareCap = available * Math.min(100, Math.max(5, rs.maxShare)) / 100;
  const cand = list.flatMap(d => {
    const w = routeWeight(d.item), buyCost = routeBuyCost(d);
    if ((capacity !== null && w === null) || !Number.isFinite(buyCost) || buyCost <= 0) return [];
    const profit = netSell(d.sell, d.mode, settings.premium) - buyCost;
    if (!Number.isFinite(profit) || profit <= 0) return [];
    const use = Math.max(capacity === null ? 0 : w / capacity, buyCost / available);
    const deal = {...d, buyCost, profit, roi: profit / buyCost * 100,
      profitAlt: netSell(d.sell, d.mode, !settings.premium) - buyCost};
    return [{ d: deal, w, score: profit / use }];
  }).sort((a, b) => b.score - a.score);
  let money = available, load = capacity ?? Infinity;
  const picked = [], used = new Set();
  for (const c of cand) {
    const key = pkey(c.d);
    if (used.has(key)) continue; // одну вещь везём одним способом продажи
    const byMoney = Math.floor(Math.min(money, shareCap) / c.d.buyCost);
    // Small epsilon covers floating point error at decimal weight boundaries.
    const byWeight = capacity !== null ? Math.floor(load / c.w + 1e-10) : Infinity;
    const manual = useQtyLimits ? routeQuantityLimits.get(routeQtyKey(c.d)) : null;
    const qty = Math.floor(Math.min(manual ?? Infinity, c.d.requestedQty ?? Infinity, routeCap(c.d), byMoney, byWeight));
    if (qty < 1) continue;
    used.add(key);
    picked.push({ ...c.d, qty, weight: c.w, transit: inTransit(c.d.item, c.d.quality, c.d.to) });
    money -= qty * c.d.buyCost;
    if (capacity !== null) load -= qty * c.w;
  }
  return picked;
}

/* ---------------------------------------------------------------- загрузка цен (один раз на все города) */
function dataKey() {
  return JSON.stringify([settings.server, rs.categories, rs.tiers, rs.enchants, settings.qualities, rs.modes,
    rs.buyMode, rs.budget, rs.minVol, settings.maxAge, settings.maxRoi, settings.premium]);
}

const routeQuoteQualities = (grades, includesBlackMarket) =>
  includesBlackMarket && grades.length ? Array.from({length: Math.max(...grades)}, (_, i) => i + 1) : grades;
const routeDemandOk = d => Number.isFinite(d.vol) && d.vol >= rs.minVol &&
  !((d.warn || []).some(w => w.startsWith("Цена продажи")));
const routeWatchAge = () => Math.max(settings.maxAge, 24);

async function ensureRouteData(pair = null) {
  const key = dataKey(), version = routeContextVersion;
  if (!pair && routeData?.key === key && Date.now() - routeData.at < 10 * 60000) return routeData;
  const prog = $("#routeProgress"), cities = pair || CITIES;
  const grades = settings.qualities.map(Number).filter(x => [1,2,3,4,5].includes(x));
  const assertCurrent = () => {
    if (version !== routeContextVersion || key !== dataKey())
      throw new Error(routeText("Настройки изменились. Запусти расчёт снова.", "Settings changed. Run the scan again."));
  };
  prog.hidden = false;
  const setProg = (t, d, n) => { $(".progress-bar", prog).style.width = (d / n * 100) + "%"; $(".progress-text", prog).textContent = `${t} ${d} из ${n}`; };
  try {
    await loadRecipes();
    assertCurrent();
    const ids = selectItems({ ...settings, categories: rs.categories, tiers: rs.tiers, enchants: rs.enchants });
    if (!ids.length || !grades.length || !rs.modes.length || (pair?.[1] === "Black Market" && !rs.modes.includes("instant"))) {
      throw new Error(routeText("Проверь категории, тиры, качество и способ продажи. Для Чёрного рынка выбери «Сразу в заказ».",
        "Check categories, tiers, quality and sale method. For the Black Market, enable selling to buy orders."));
    }
    const failed = [];
    setProg(routeText("Загружаю цены…", "Loading prices…"), 0, 1);
    const prices = await fetchPrices(ids, routeQuoteQualities(grades, cities.includes("Black Market")),
      (d, n) => setProg(routeText("Загружаю цены…", "Loading prices…"), d, n), cities, failed);
    assertCurrent();
    if (failed.length === ids.length) throw new Error(routeText("Сервис цен не ответил. Попробуй ещё раз позже.", "The quote service did not respond. Try again later."));
    const candidates = routeFindDeals(prices, rs.buyMode, {pair, qualities: grades});
    $(".progress-bar", prog).style.width = "0%";
    await enrichDeals(candidates, (d, n) => setProg(routeText("Проверяю спрос…", "Checking demand…"), d, n),
      2000, {cities, unknownVolume: null});
    assertCurrent();
    const result = { prices, candidates, deals: candidates.filter(routeDemandOk), at: Date.now(), key, failed: failed.length };
    if (!pair) routeData = result;
    return result;
  } finally { prog.hidden = true; }
}

function busy(btn, text, fn) {
  return async () => {
    if (routeBusy) return;
    routeBusy = true;
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = text;
    $("#routeSummary").textContent = "";
    try { await fn(); } catch (e) { $("#routeSummary").textContent = routeText("Ошибка: ", "Error: ") + e.message; }
    finally { routeBusy = false; btn.disabled = false; btn.textContent = old; }
  };
}

function selectPair(from, to, result = null) {
  const next = [settings.server, from, to].join("|");
  if (next !== routeActive) {
    routeBoughtMemo.set(routeActive, routeBought);
    routeActive = next;
    routeBought = routeBoughtMemo.get(next) || {};
    routeContextVersion++;
    routeExcluded = new Set();
  }
  rs.from = from; rs.to = to; saveRs();
  $("#rFrom").value = from; $("#rTo").value = to;
  $("#rSwap").disabled = to === "Black Market";
  routeResult = result;
  routeDeals = result ? result.deals.filter(d => d.from === from && d.to === to) : [];
  routeDiff = null; routeVanished = [];
  drawRoute();
}

async function routeScan() {
  const pair = [rs.from, rs.to];
  if (!MARKETS.includes(pair[0]) || !CITIES.includes(pair[1]) || pair[0] === pair[1]) {
    $("#routeSummary").textContent = routeText("Выбери разные рынки.", "Choose two different markets.");
    return;
  }
  const result = await ensureRouteData(pair);
  selectPair(...pair, result);
  const target = routePlan.length ? $("#routeTable") : !$("#routeAlternatives").hidden ? $("#routeAlternatives") : $("#routeEmpty");
  target.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------------------------------------------------------------- лучшие маршруты */
function bestRoutes(fromOnly) {
  const pairs = new Map();
  for (const d of routeData.deals) {
    if (fromOnly && d.from !== fromOnly) continue;
    const k = d.from + "|" + d.to;
    if (!pairs.has(k)) pairs.set(k, []);
    pairs.get(k).push(d);
  }
  const rows = [];
  for (const [k, list] of pairs) {
    const [from, to] = k.split("|");
    const plan = planLoad(list, rs.budget, routeCapacity(), routeExpense(), false);
    if (!plan.length) continue;
    const {profit, cost} = calculateTrip(plan);
    if (profit <= 0) continue;
    rows.push({ from, to, profit, cost, n: plan.length, roi: profit / cost * 100, hour: perHour(profit, from, to), min: travelMin(from, to),
                risky: RISKY.has(from) || RISKY.has(to) });
  }
  return rows.sort((a, b) => rs.bestSort === "hour" ? b.hour - a.hour : b.profit - a.profit);
}

function drawBest(fromOnly, scroll = true) {
  const box = $("#bestRoutes"), rows = bestRoutes(fromOnly).slice(0, 12);
  box.hidden = false;
  box.innerHTML = `<div class="chart-head"><h3>${fromOnly ? `↩️ Что везти из города ${CITY_RU[fromOnly]}` : "🔍 Лучшие маршруты сейчас"}</h3>
      <div class="presets" role="group" aria-label="Сортировка"><button class="pill ${rs.bestSort === "profit" ? "active" : ""}" data-bsort="profit">Больше прибыль</button><button class="pill ${rs.bestSort === "hour" ? "active" : ""}" data-bsort="hour">Больше в час</button></div></div>
    <p class="muted small-note">Для бюджета ${fmt(rs.budget)}${rs.limitWeight ? " и " + kg(rs.capacity) : " без ограничения по весу"}; расходы на рейс: ${fmt(routeExpense())}. Время в пути примерное (+10 мин на закупку и продажу) — поправь его под свой маунт в итогах рейса.</p>
    ${rows.length ? `<div class="best-grid">${rows.map(r => `<button type="button" class="best-card" data-from="${esc(r.from)}" data-to="${esc(r.to)}">
        <span class="best-route">${CITY_RU[r.from]} → ${CITY_RU[r.to]}${r.risky ? ' <span class="risk">⚠️</span>' : ""}</span>
        <span class="profit">+${fmt(r.profit)}</span>
        <span class="sub">${Math.round(r.roi)}% · ${r.n} поз. · ~${r.min} мин · ${short(r.hour)}/час</span>
      </button>`).join("")}</div>`
      : `<p class="muted">${fromOnly ? "Отсюда сейчас нечего выгодно везти — попробуй другие категории или вернись пустым." : "Выгодных маршрутов не нашлось. Попробуй другие категории или увеличь бюджет."}</p>`}`;
  box.dataset.from = fromOnly || "";
  if (scroll) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------------------------------------------------------------- перепроверка цен перед покупкой */
async function recheckRoute() {
  if (!routePlan.length) return;
  const pair = [rs.from, rs.to], key = dataKey(), version = routeContextVersion;
  const before = [...routePlan], items = [...new Set(before.map(p => p.item))];
  const prev = new Map(before.map(p => [pkey(p), p]));
  const grades = [...new Set(before.map(p => p.quality))];
  const prices = await fetchPrices(items, routeQuoteQualities(grades, pair[1] === "Black Market"), null, pair);
  if (version !== routeContextVersion || key !== dataKey())
    throw new Error(routeText("Настройки изменились. Перепроверь цены ещё раз.", "Settings changed. Recheck prices again."));
  const refresh = (old, maxAge, preview) => {
    const d = routeFindDeals(prices.filter(p => p.item_id === old.item), old.buyMode || "instant", {
      pair, maxAge, preview, qualities: [old.quality], modes: [old.mode],
    }).find(x => x.item === old.item);
    if (!d) return null;
    return {...d, vol:old.vol, warn:old.warn, avgDst:old.avgDst, requestedQty:old.requestedQty};
  };
  const oldKeys = new Set(before.map(pkey));
  const fresh = before.map(d => refresh(d, settings.maxAge, false)).filter(Boolean);
  routeDeals = [...routeDeals.filter(d => !oldKeys.has(pkey(d))), ...fresh];
  routeResult = { failed: 0, candidates:[], preview: before.map(d => refresh(d, routeWatchAge(), true)).filter(Boolean) };
  routeDiff = prev;
  routeVanished = before.filter(p => !fresh.some(d => pkey(d) === pkey(p)));
  routeData = null; // the cached rankings still contain old quotes.
  $("#bestRoutes").hidden = true;
  drawRoute(new Date());
}

function diffBadge(p) {
  if (!routeDiff) return "";
  const o = routeDiff.get(pkey(p));
  if (!o) return `<div class="sub">🆕 новая позиция</div>`;
  const parts = [];
  const pct = (a, b) => ((a - b) / b * 100);
  if (Math.abs(pct(p.buy, o.buy)) >= 1) parts.push(`покупка ${p.buy > o.buy ? "▲" : "▼"} ${Math.abs(pct(p.buy, o.buy)).toFixed(0)}%`);
  if (Math.abs(pct(p.sell, o.sell)) >= 1) parts.push(`продажа ${p.sell > o.sell ? "▲" : "▼"} ${Math.abs(pct(p.sell, o.sell)).toFixed(0)}%`);
  if (!parts.length) return `<div class="sub">✓ цена та же</div>`;
  const worse = p.profit < o.profit;
  return `<div class="sub ${worse ? "risk" : "profit"}">${parts.join(", ")}</div>`;
}

/* ---------------------------------------------------------------- отметка «купил» → журнал */
function markBought(p, qty, on, actualBuy = p.buyCost) {
  const k = pkey(p);
  if (on && !routeBought[k]) {
    addToJournal({ server: settings.server, item: p.item, quality: p.quality, qty, buy: actualBuy, from: p.from, to: p.to, planSell: p.sell, mode: p.mode });
    routeBought[k] = journal[0].id;
  } else if (!on && routeBought[k]) {
    removeJournalEntry(routeBought[k]);
    delete routeBought[k];
  }
}

function drawRouteAlternatives(plan) {
  const box = $("#routeAlternatives");
  box.hidden = true;
  box.replaceChildren();
  if (plan.length || !routeResult) return 0;
  const pair = [rs.from, rs.to];
  const options = routeResult.preview || routeFindDeals(routeResult.prices, rs.buyMode, {
    pair, maxAge: routeWatchAge(), preview: true,
  });
  const reviewed = new Map(routeResult.candidates.map(d => [d.key, d]));
  const stale = d => d.age > settings.maxAge;
  const ranked = options.sort((a,b) => Number(stale(a)) - Number(stale(b)) || b.profit - a.profit || a.age - b.age);
  const seen = new Set(), rows = [];
  for (const d of ranked) {
    if (seen.has(pkey(d))) continue;
    seen.add(pkey(d)); rows.push(d);
    if (rows.length >= 5) break;
  }
  if (!rows.length) return 0;
  const htmlText = (ru, en) => esc(routeText(ru, en));
  const when = n => LANG === "en" ? (n < 1 ? `${Math.max(1, Math.round(n*60))} min` : `${n.toFixed(1)} h`) : ago(n);
  box.innerHTML = `<h2>${htmlText("Что можно проверить", "Options to check")}</h2>
    <p class="muted small-note">${htmlText("Это ориентиры, не рекомендации к закупке. Итог за штуку после рыночных сборов, без перевозки. Сверь цену и количество в игре.", "These are leads, not shopping recommendations. Per-unit profit is after market fees, before transport. Verify price and quantity in-game.")}</p>
    <ul class="route-alternative-list">${rows.map(d => {
      const confirmed = reviewed.get(d.key) || d;
      const tags = [];
      if (stale(d)) tags.push(routeText("Котировки устарели", "Old quotes"));
      if (d.profit <= 0) tags.push(d.profit < 0 ? routeText("Убыточно", "Loss") : routeText("Без прибыли", "Break-even"));
      if (d.profit > 0 && !routeDemandOk(confirmed))
        tags.push(confirmed.vol == null ? routeText("Спрос не подтверждён", "Demand not confirmed") : routeText("Не прошла проверка спроса или цены", "Demand or price check failed"));
      if (d.profit > 0 && !stale(d) && routeDemandOk(confirmed)) tags.push(routeText("Не вошло в груз", "Not in the cargo plan"));
      const link = (d.buyMode === "order"
        ? ["prices", d.item, d.quality, settings.server]
        : ["deal", d.item, d.quality, settings.server, d.from, d.to, d.mode]).map(encodeURIComponent).join("/");
      return `<li><strong>${esc(nameOf(d.item))} · ${esc(tierLabel(d.item))}</strong> <small>${esc(QUALITY_RU[d.quality])}</small>
        <div class="risk">${esc(tags.join(" · "))}</div>
        <div>${d.buyMode === "order" ? htmlText("Заказ на покупку", "Place buy order") : htmlText("Купить", "Buy")}: ${fmt(d.buy)} <span class="muted">(${esc(when(d.buyAge))})</span> ·
          ${htmlText("Продать", "Sell")}: ${fmt(d.sell)} <span class="muted">(${esc(when(d.sellAge))}; ${d.mode === "instant" ? htmlText("в заявку", "to order") : htmlText("свой лот", "own listing")})</span></div>
        <div>${htmlText("За штуку после сборов", "Per item after fees")}: <b>${routeSigned(d.profit)}</b></div>
        <a href="#${esc(link)}">${htmlText("Проверить цены", "Check prices")}</a></li>`;
    }).join("")}</ul>`;
  box.hidden = false;
  return rows.length;
}

/* ---------------------------------------------------------------- отрисовка рейса */
function drawRoute(recheckedAt) {
  const candidates = routeDeals.filter(d => !routeExcluded.has(pkey(d)) || routeBought[pkey(d)]);
  const capacity = routeCapacity();
  const plan = planLoad(candidates, rs.budget, capacity);
  routePlan = plan;
  const alternativeCount = drawRouteAlternatives(plan);
  const {cost, purchase, fees, expense, count, profit, alt, weight, unknown} = calculateTrip(plan);
  const blocked = new Set(candidates.filter(d => routeWeight(d.item) === null).map(d => d.item)).size;
  renderRouteWeights(candidates, blocked);
  const risky = RISKY.has(rs.from) || RISKY.has(rs.to);
  const bought = plan.filter(p => routeBought[pkey(p)]).length;
  $("#routeEmpty").hidden = plan.length > 0;
  if (!plan.length) {
    let message;
    if (routeDeals.length) message = routeText("Груз не собран по текущим лимитам. Проверь бюджет, расходы, вес и долю на позицию.", "No cargo fits these limits. Check budget, expenses, weight and the share per item.");
    else if (alternativeCount) message = routeText("Подтверждённый прибыльный груз не найден. Ниже есть варианты для ручной проверки.", "No confirmed profitable cargo. See the options below for manual checks.");
    else if (routeResult) message = routeText("Нет пары котировок покупки и продажи для выбранных рынков и фильтров. Попробуй другую категорию или проверь цены в игре.", "No quote pair for these markets and filters. Try another category or verify market prices in-game.");
    else message = routeText("Выбери маршрут и нажми «Собрать рейс» или «Лучшие маршруты».", "Pick a route and press Build trip or Best routes.");
    $("#routeEmpty p").textContent = message;
  }
  $("#routeStats").innerHTML = plan.length ? `
    <h2 class="trip-heading">${CITY_RU[rs.from]} → ${CITY_RU[rs.to]}</h2>
    <div class="stat"><div class="k">${routeText("Всего потратишь", "Total outlay")}</div><div class="v" data-trip-cost>${fmt(cost)}</div>
      <div class="sub">${routeText("Товары", "Goods")}: ${fmt(purchase)} · ${routeText("Сбор за заказы", "Buy-order fees")}: ${fmt(fees)} · ${routeText("Расходы на рейс", "Trip expenses")}: ${fmt(expense)}</div>
      <div class="sub">${routeText("Остаток бюджета", "Remaining budget")}: ${fmt(rs.budget - cost)}</div></div>
    <div class="stat trip-profit"><div class="k">${routeText("Чистая прибыль за рейс", "Net profit per trip")}</div><div data-trip-profit class="v ${profit >= 0 ? "good" : "risk"}">${routeSigned(profit)}</div>
      <div class="sub">${settings.premium ? routeText("С премиумом", "With Premium") : routeText("Без премиума", "Without Premium")} · ${count} ${routeText("шт.", "units")}</div>
      <div class="sub">${settings.premium ? routeText("Без премиума", "Without Premium") : routeText("С премиумом", "With Premium")}: ${routeSigned(alt)}</div></div>
    ${profit < 0 ? `<div class="stat warn-stat"><div class="k">${routeText("Рейс убыточен после расходов", "Trip makes a loss after expenses")}</div></div>` : ""}
    <div class="stat"><div class="k">Доходность</div><div class="v ${profit >= 0 ? "good" : "risk"}">${Math.round(profit / cost * 100)}%</div></div>
    <div class="stat"><div class="k">Серебро в час ≈</div><div class="v">${short(perHour(profit, rs.from, rs.to))}</div>
      <div class="sub"><label class="travel-edit">в пути <input type="number" id="travelInput" min="1" max="120" value="${travelMin(rs.from, rs.to)}"> мин</label></div></div>
    <div class="stat"><div class="k">Вес груза</div><div class="v" data-trip-weight>${unknown ? routeText("Неизвестен", "Unknown") : kg(weight)} ${capacity === null ? "" : `<span class="sub">из ${kg(capacity)}</span>`}</div>
      <div class="sub">${unknown ? routeText("Вес известен частично", "Only partial weight known") + ": " + kg(weight) + " · " + unknown + routeText(" шт. без веса", " items with unknown weight") : capacity === null ? routeText("Лимит веса отключён", "Weight limit disabled") : routeText("Свободно", "Available") + ": " + kg(Math.max(0, capacity - weight))}</div></div>
    <div class="stat"><div class="k">Куплено</div><div class="v">${bought} из ${plan.length}</div></div>
    ${risky ? `<div class="stat warn-stat"><div class="k">⚠️ Опасный маршрут</div><div class="v small">Рискуешь грузом на ${fmt(purchase + fees)}</div></div>` : ""}` : "";
  $("#routeNotice").hidden = !routeDiff;
  if (routeDiff) {
    $("#routeNotice").innerHTML = `🔄 Цены перепроверены${recheckedAt ? " в " + recheckedAt.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : ""}.` +
      (routeVanished.length ? ` <b>Пропали:</b> ${routeVanished.map(p => esc(nameOf(p.item)) + " " + tierLabel(p.item)).join(", ")} — свежая цена недоступна или вариант больше не проходит условия рейса.` : " Все позиции на месте.");
  }
  $("#routeTable tbody").innerHTML = plan.map(p => {
    const k = pkey(p), purchase = journal.find(e => e.id === routeBought[k]), isBought = !!purchase;
    if (!isBought) delete routeBought[k];
    return `<tr data-item="${esc(p.item)}" data-q="${p.quality}" class="${isBought ? "bought" : ""}">
    <td><div class="item-cell"><img loading="lazy" src="${icon(p.item, p.quality)}" alt="">
      <div><div class="item-name">${esc(nameOf(p.item))}</div><div class="sub">${tierLabel(p.item)} · ${QUALITY_RU[p.quality]}${p.transit ? ` · уже везёшь ${p.transit}` : ""}</div></div></div></td>
    <td data-label="Купить" class="num"><b>${p.qty} шт.</b><div class="sub">${routeText("по", "at")} ${fmt(p.buyCost)}${p.buyMode === "order" ? routeText(" (со сбором)", " (incl. fee)") : ""}</div></td>
    <td data-label="Продать" class="num">${fmt(p.sell)}<div class="sub">${p.mode === "instant" ? "сразу в заказ" : "своим лотом"}${p.bmQ ? ` на «${QUALITY_RU[p.bmQ]}»` : ""}</div>${diffBadge(p)}</td>
    <td data-label="Вес" class="num">${p.weight === null ? "—" : kg(p.qty * p.weight)}</td>
    <td data-label="Продаж/день" class="num">${p.vol == null ? "—" : p.vol >= 10 ? Math.round(p.vol) : p.vol.toFixed(1).replace(".", ",")}</td>
    <td data-label="Прибыль" class="num"><span class="profit">+${fmt(p.qty * p.profit)}</span>${altProfitLine(p.qty * p.profitAlt)}<div class="sub">${Math.round(p.roi)}%</div></td>
    <td data-label="Купил" class="num route-actions">
      <label>${routeText("В план, не более", "Plan quantity cap")} <input type="number" class="planned-qty" min="1" step="1" inputmode="numeric" placeholder="${p.qty}" value="${routeQuantityLimits.get(routeQtyKey(p)) ?? ""}" ${isBought ? "disabled" : ""}></label>
      <label>${LANG === "en" ? "Quantity" : "Количество"} <input type="number" class="qty-input" min="1" step="1" max="1000000" required value="${purchase?.qty ?? p.qty}" aria-label="Сколько купил" title="Сколько штук реально купил"></label>
      <label>${LANG === "en" ? "Paid per unit" : "Цена покупки"} <input class="actual-buy" type="number" min="1" step="any" value="${purchase?.buy ?? p.buyCost}" ${isBought ? "readonly" : ""} required></label>
      <label class="buy-check" title="Отметь, когда купишь — запишется в «Мои сделки»"><input type="checkbox" data-bought ${isBought ? "checked" : ""}> купил</label>
      ${isBought ? "" : `<button class="icon-del" data-remove title="Убрать из рейса — подберётся замена" aria-label="Убрать из рейса">✕</button>`}
    </td></tr>`;
  }).join("");
  $("#routeTools").hidden = !plan.length && !routeExcluded.size;
  $("#routeRestore").hidden = !routeExcluded.size;
  $("#routeRestore").textContent = `Вернуть убранные (${routeExcluded.size})`;
  $("#routeBack").textContent = `↩️ Что везти обратно из города ${CITY_RU[rs.to === "Black Market" ? "Caerleon" : rs.to]}`;
  $("#routeSummary").textContent = routeResult || routeDeals.length
    ? `${CITY_RU[rs.from]} → ${CITY_RU[rs.to]}: ${routeText("подходящих позиций", "eligible options")} ${routeDeals.length}, ${routeText("в грузе", "in the cargo")} ${plan.length}.` +
      (routeResult?.failed ? " " + routeText("Часть цен не загрузилась; результат неполный.", "Some quotes failed to load; results are partial.") : "")
    : "";
}

function renderRouteWeights(candidates, blocked) {
  const box = $("#routeWeights"), select = $("#rWeightItem"), input = $("#rWeightKg");
  const items = [...new Set(candidates.map(d => d.item))].sort((a, b) =>
    Number(routeWeight(a) !== null) - Number(routeWeight(b) !== null) || nameOf(a).localeCompare(nameOf(b)));
  box.hidden = !items.length;
  const old = select.value;
  select.innerHTML = items.map(item =>
    `<option value="${esc(item)}">${esc(nameOf(item))} · ${esc(tierLabel(item))}${routeWeight(item) === null ? routeText(" · вес неизвестен", " · weight unknown") : ""}</option>`).join("");
  if (items.includes(old)) select.value = old;
  input.value = positiveWeight(rs.weights?.[select.value]) ? rs.weights[select.value] : "";
  input.placeholder = routeWeight(select.value) ?? "";
  $("#routeWeightStatus").textContent = blocked && rs.limitWeight
    ? routeText("Без веса пропущено видов товаров: ", "Item types skipped without weight: ") + blocked
    : routeText("Свои значения хранятся в настройках рейса.", "Your values are saved in trip settings.");
}

/* ---------------------------------------------------------------- настройки и события */
function initRoute() {
  const opts = (list, val) => list.map(c => `<option value="${esc(c)}" ${c === val ? "selected" : ""}>${CITY_RU[c]}</option>`).join("");
  $("#rFrom").innerHTML = opts(MARKETS, rs.from);
  $("#rTo").innerHTML = opts(CITIES, rs.to);
  for (const [id, k] of Object.entries({ rFrom: "from", rTo: "to" })) $("#" + id).addEventListener("change", e => {
    selectPair(k === "from" ? e.target.value : rs.from, k === "to" ? e.target.value : rs.to);
  });
  for (const [id, k] of Object.entries({ rBudget: "budget", rCap: "capacity", rDays: "days", rMinVol: "minVol", rShare: "maxShare" })) {
    const el = $("#" + id); el.value = rs[k];
    el.addEventListener("change", () => {
      rs[k] = Math.max(k === "minVol" ? 0 : k === "capacity" ? 0.01 : 1, +el.value || 0); saveRs();
      if (k === "minVol" || k === "budget") {
        routeData = null; $("#bestRoutes").hidden = true;
        if (k === "minVol" && routeResult?.deals)
          routeDeals = routeResult.candidates.filter(d => d.from === rs.from && d.to === rs.to && routeDemandOk(d));
      }
      drawRoute();
    });
  }
  const limit = $("#rLimitWeight"), cap = $("#rCap"), cost = $("#rTripCost");
  limit.checked = rs.limitWeight; cap.disabled = !limit.checked; cost.value = routeExpense();
  const redrawBest = () => {
    const best = $("#bestRoutes");
    if (routeData && !best.hidden) drawBest(best.dataset.from || undefined, false);
  };
  limit.addEventListener("change", () => {
    rs.limitWeight = limit.checked; cap.disabled = !limit.checked; saveRs(); drawRoute(); redrawBest();
  });
  cap.addEventListener("change", redrawBest);
  cost.addEventListener("change", () => {
    if (!cost.reportValidity()) { cost.value = routeExpense(); return; }
    rs.tripCost = Math.min(Number.MAX_SAFE_INTEGER, Number(cost.value)); cost.value = rs.tripCost;
    saveRs(); drawRoute();
    redrawBest();
  });
  const weightSelect = $("#rWeightItem"), weightInput = $("#rWeightKg");
  weightSelect.addEventListener("change", () => {
    const item = weightSelect.value;
    weightInput.value = positiveWeight(rs.weights?.[item]) ? rs.weights[item] : "";
    weightInput.placeholder = routeWeight(item) ?? "";
  });
  $("#routeWeightForm").addEventListener("submit", e => {
    e.preventDefault();
    const item = weightSelect.value;
    if (!routeDeals.some(d => d.item === item) || !weightInput.reportValidity()) return;
    if (!rs.weights || typeof rs.weights !== "object" || Array.isArray(rs.weights)) rs.weights = {};
    if (weightInput.value === "") delete rs.weights[item];
    else if (positiveWeight(Number(weightInput.value))) rs.weights[item] = Number(weightInput.value);
    else return;
    saveRs(); drawRoute();
    redrawBest();
  });
  const bm = $("#rBuyMode"); bm.value = rs.buyMode;
  bm.addEventListener("change", () => { rs.buyMode = bm.value; routeData = null; $("#bestRoutes").hidden = true; selectPair(rs.from, rs.to); });
  const st = $("#rSkipTransit"); st.checked = rs.skipTransit;
  st.addEventListener("change", () => { rs.skipTransit = st.checked; saveRs(); if (routeDeals.length) drawRoute(); });
  const chips = (el, options, key) => {
    el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${rs[key].includes(v)}">${esc(l)}</button>`).join("");
    el.addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
      const set = new Set(rs[key]); set.has(v) ? set.delete(v) : set.add(v);
      rs[key] = options.map(o => o[0]).filter(o => set.has(o)); b.setAttribute("aria-pressed", set.has(v)); saveRs();
      routeData = null; $("#bestRoutes").hidden = true; selectPair(rs.from, rs.to);
    });
  };
  chips($("#rCats"), Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]]), "categories");
  chips($("#rTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  chips($("#rEnch"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants");
  chips($("#rModes"), [["instant", "Сразу в заказ"], ["order", "Своим лотом"]], "modes");
  $("#rSwap").addEventListener("click", () => {
    if (rs.to === "Black Market") return;
    selectPair(rs.to, rs.from);
  });

  $("#server").addEventListener("change", () => {
    routeData = null; $("#bestRoutes").hidden = true; selectPair(rs.from, rs.to);
  });
  $("#rSwap").disabled = rs.to === "Black Market";
  const scanBtn = $("#routeBtn"), bestBtn = $("#routeBestBtn");
  scanBtn.addEventListener("click", busy(scanBtn, "Считаю…", routeScan));
  bestBtn.addEventListener("click", busy(bestBtn, "Ищу…", async () => { await ensureRouteData(); drawBest(); }));
  $("#bestRoutes").addEventListener("click", e => {
    const s = e.target.closest("[data-bsort]");
    if (s) { rs.bestSort = s.dataset.bsort; saveRs(); drawBest($("#bestRoutes").dataset.from || undefined); return; }
    const c = e.target.closest(".best-card");
    if (c) { selectPair(c.dataset.from, c.dataset.to, routeData); $("#routeTable").scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  const recheckBtn = $("#routeRecheck");
  recheckBtn.addEventListener("click", busy(recheckBtn, "Проверяю…", recheckRoute));
  $("#routeBack").addEventListener("click", busy($("#routeBack"), "Ищу…", async () => {
    await ensureRouteData();
    drawBest(rs.to === "Black Market" ? "Caerleon" : rs.to);
  }));

  $("#routeStats").addEventListener("change", e => {
    if (e.target.id !== "travelInput") return;
    rs.travel[rs.from + "|" + rs.to] = Math.max(1, +e.target.value || 0); saveRs(); drawRoute();
  });
  $("#routeTable tbody").addEventListener("click", e => {
    const tr = e.target.closest("tr"); if (!tr) return;
    const p = routePlan.find(x => x.item === tr.dataset.item && x.quality === +tr.dataset.q);
    if (e.target.closest("[data-remove]")) { routeExcluded.add(pkey(p)); drawRoute(); return; }
    if (e.target.matches("[data-bought]")) {
      const qty = tr.querySelector(".qty-input"), buy = tr.querySelector(".actual-buy");
      if (e.target.checked && (!qty.reportValidity() || !buy.reportValidity())) { e.target.checked = false; return; }
      markBought(p, qty.valueAsNumber, e.target.checked, buy.valueAsNumber);
      drawRoute(); return;
    }
    if (e.target.closest("input, button, label")) return;
    openItem(tr.dataset.item, +tr.dataset.q);
  });
  $("#routeTable tbody").addEventListener("change", e => {   // поменял количество уже отмеченной позиции — обновим журнал
    if (e.target.matches(".planned-qty")) {
      const row = e.target.closest("tr");
      const deal = routePlan.find(p => p.item === row.dataset.item && p.quality === Number(row.dataset.q));
      if (!deal) return;
      const key = routeQtyKey(deal);
      if (!e.target.reportValidity() || (e.target.value !== "" && !Number.isSafeInteger(Number(e.target.value)))) {
        e.target.value = routeQuantityLimits.get(key) ?? "";
        return;
      }
      if (e.target.value === "") routeQuantityLimits.delete(key);
      else routeQuantityLimits.set(key, Number(e.target.value));
      drawRoute();
      $("#routeTable tbody tr[data-item='" + CSS.escape(deal.item) + "'][data-q='" + deal.quality + "'] .planned-qty")?.focus({preventScroll:true});
      return;
    }
    if (!e.target.matches(".qty-input")) return;
    const tr = e.target.closest("tr"), k = tr.dataset.item + "|" + tr.dataset.q;
    const entry = journal.find(x => x.id === routeBought[k]);
    if (entry) {
      if (e.target.reportValidity()) updateJournalEntry(entry.id, { qty: e.target.valueAsNumber });
      e.target.value = entry.qty;
    }
  });
  $("#routeRestore").addEventListener("click", () => { routeExcluded.clear(); drawRoute(); });
  $("#routeAddAll").addEventListener("click", () => {
    $$("#routeTable tbody tr").forEach(tr => {
      const p = routePlan.find(x => x.item === tr.dataset.item && x.quality === +tr.dataset.q);
      const qty = tr.querySelector(".qty-input"), buy = tr.querySelector(".actual-buy");
      if (p && !routeBought[pkey(p)] && qty.reportValidity() && buy.reportValidity()) markBought(p, qty.valueAsNumber, true, buy.valueAsNumber);
    });
    drawRoute();
  });
  if (window.innerWidth < 720) $("#routePanel").open = false;
  drawRoute();
}

document.addEventListener("itemsready", initRoute);
document.addEventListener("premiumchange", () => {
  if (routeDeals.length) drawRoute();
  const best = $("#bestRoutes");
  if (routeData && !best.hidden) drawBest(best.dataset.from || undefined, false);
});

// Shopping lists stay on this device and are separate for each market server.
const shoppingKey = () => "shopping:" + settings.server;
const shoppingText = (ru, en) => LANG === "en" ? en : ru;
function shoppingRows() {
  const saved = store.get(shoppingKey(), []);
  return Array.isArray(saved) ? saved.filter(r => r && Object.hasOwn(ITEMS, r.item) &&
    CITIES.includes(r.from) && CITIES.includes(r.to) && Number.isSafeInteger(r.qty) && r.qty > 0) : [];
}
function addShoppingDeal(d) {
  const rows = shoppingRows();
  const index = rows.findIndex(r => r.item === d.item && r.quality === d.quality && r.from === d.from && r.to === d.to);
  const entry = {...d, qty:index < 0 ? 1 : rows[index].qty, quotedAt: Date.now() - d.age * 3600000};
  if (index < 0) rows.push(entry); else rows[index] = entry;
  store.set(shoppingKey(), rows);
  drawShopping();
  loadRecipes().then(drawShopping).catch(() => {});
}
function shoppingTotals(rows) {
  let cost = 0, profit = 0, weight = 0;
  for (const r of rows) {
    cost += r.qty * r.buy;
    profit += r.qty * (netSell(r.sell, r.mode, settings.premium) - r.buy);
    weight += r.qty * (routeWeight(r.item) ?? NaN);
  }
  return shoppingText("Закупка", "Cost") + ": " + fmt(cost) + " · " +
    shoppingText("Прибыль", "Profit") + ": " + fmt(profit) + " · " +
    shoppingText("Вес", "Weight") + ": " + (Number.isFinite(weight) ? kg(weight) : "—");
}
function drawShopping() {
  const rows = shoppingRows(), list = $("#shopping-list");
  $("#shopping-count").textContent = "(" + rows.length + ")";
  $("#shopping-refresh").hidden = !rows.length;
  list.replaceChildren();
  if (!rows.length) {
    list.textContent = shoppingText("Выбери «В закупку» в результатах сканирования или рекомендациях.", "Add an item from scan results or recommendations.");
    return;
  }
  const total = document.createElement("p");
  total.textContent = shoppingTotals(rows);
  list.append(total);
  const groups = new Map();
  rows.forEach((row, index) => {
    const key = row.from + "|" + row.to;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  });
  for (const indices of groups.values()) {
    const group = indices.map(i => rows[i]), first = group[0];
    const section = document.createElement("section");
    const header = document.createElement("h3");
    header.textContent = CITY_RU[first.from] + " → " + CITY_RU[first.to];
    section.append(header);
    for (const i of indices) {
      const r = rows[i], line = document.createElement("div");
      const age = Math.max(0, (Date.now() - r.quotedAt) / 3600000);
      line.className = "shopping-line";
      line.innerHTML = `<span><b>${esc(nameOf(r.item))}</b> · ${esc(tierLabel(r.item))} · ${esc(QUALITY_RU[r.quality])}<small>${fmt(r.buy)} → ${fmt(r.sell)} · ${r.unavailable ? shoppingText("Нет свежей пары цен","No fresh quote pair") : esc(ago(age))}</small></span>
        <label>${shoppingText("Количество","Quantity")} <input type="number" min="1" max="1000000" step="1" required value="${r.qty}"></label>
        <button type="button" class="btn ghost small">${shoppingText("Убрать","Remove")}</button>`;
      const input = line.querySelector("input");
      input.onchange = () => {
        if (!input.reportValidity()) {input.value = r.qty; return;}
        r.qty = Number(input.value); store.set(shoppingKey(),rows); drawShopping();
      };
      line.querySelector("button").onclick = () => {rows.splice(i,1); store.set(shoppingKey(),rows); drawShopping();};
      section.append(line);
    }
    const note = document.createElement("p");
    note.textContent = shoppingTotals(group) + " · " + shoppingText("Лимиты рейса","Trip limits") + ": " + fmt(rs.budget) + " / " + (rs.limitWeight ? kg(rs.capacity) : shoppingText("без лимита веса", "no weight limit"));
    const send = document.createElement("button");
    send.type = "button"; send.className = "btn primary small";
    send.textContent = shoppingText("Собрать рейс из списка","Plan trip from list");
    send.disabled = !group.some(shoppingEligible);
    send.onclick = () => {
      const eligible = group.filter(shoppingEligible);
      if (!eligible.length) {drawShopping(); return;}
      selectPair(first.from,first.to);
      routeDeals = eligible.map(r => ({...r, requestedQty:r.qty}));
      applyPremium(routeDeals); drawRoute(); location.hash = "#route";
    };
    section.append(note,send);list.append(section);
  }
}
function shoppingEligible(row) {
  return !row.unavailable && Date.now() - row.quotedAt <= settings.maxAge * 3600000 &&
    netSell(row.sell,row.mode,settings.premium) > row.buy && (!settings.safeOnly || !row.risky);
}
document.addEventListener("itemsready", () => {
  const panel = $("#shopping"), status = $("#shopping-status"), refresh = $("#shopping-refresh");
  function reset() {status.textContent = ""; drawShopping();}
  panel.addEventListener("toggle", () => {
    if (panel.open) {drawShopping(); loadRecipes().then(drawShopping).catch(() => {});}
    else status.textContent = "";
  });
  $("#server").addEventListener("change",reset);
  document.addEventListener("premiumchange",reset);
  refresh.onclick = async () => {
    const server = settings.server, rows = shoppingRows(), ids = [...new Set(rows.map(r => r.item))];
    if (!ids.length) return;
    refresh.disabled = true;
    status.textContent = shoppingText("Проверяю цены…","Checking prices…");
    try {
      const quotes = await fetchPrices(ids,[1,2,3,4,5]);
      if (settings.server !== server) return;
      const config = {...settings, from:CITIES,to:CITIES,modes:["order","instant"],safeOnly:false,
        minProfit:-Infinity,minRoi:-Infinity,maxRoi:Infinity,maxBuy:0};
      const found = new Map(findDeals(quotes,config).map(d => [d.key,d]));
      const latest = shoppingRows().map(r => {
        if (!ids.includes(r.item)) return r;
        const d = found.get(r.key);
        return d ? {...r,...d,unavailable:false,quotedAt:Date.now()-d.age*3600000} : {...r,unavailable:true};
      });
      store.set(shoppingKey(),latest); drawShopping();
      status.textContent = shoppingText("Проверка завершена. Итог по сохранённым ценам.","Checked. Totals use the stored quotes.");
    } catch {if (settings.server === server) status.textContent = shoppingText("Не удалось обновить цены.","Could not refresh prices.");}
    finally {refresh.disabled = false;}
  };
  drawShopping();
});
