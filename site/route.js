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
let routePlan = [];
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
// Королевские города стоят кольцом; соседние ближе, через один — дальше. Чёрный рынок находится в Карлеоне.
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
function routeFindDeals(prices, buyMode) {
  const now = new Date(), maxAge = settings.maxAge;
  const book = new Map();
  for (const p of prices) {
    if (!CITY_RU[p.city]) continue;
    const k = p.item_id + "|" + p.quality;
    if (!book.has(k)) book.set(k, {});
    book.get(k)[p.city] = p;
  }
  const fresh = (p, pk, dk) => {
    const price = p[pk] || 0, d = parseDate(p[dk]);
    if (!price || !d) return null;
    const age = (now - d) / 36e5;
    return age <= maxAge ? { price, age } : null;
  };
  const out = [];
  for (const [k, cities] of book) {
    const [item, q] = k.split("|");
    for (const [src, sp] of Object.entries(cities)) {
      if (src === "Black Market") continue;
      const b = buyMode === "order" ? fresh(sp, "buy_price_max", "buy_price_max_date") : fresh(sp, "sell_price_min", "sell_price_min_date");
      if (!b) continue;
      const buy = buyMode === "order" ? b.price + 1 : b.price;
      if (buy > rs.budget) continue;
      const dsts = new Set([...Object.keys(cities), "Black Market"]);
      for (const dst of dsts) {
        const dp = cities[dst] || {};
        if (dst === src) continue;
        const opts = [];
        if (rs.modes.includes("instant")) {
          const bo = dst === "Black Market" ? bmBestOrder(book, item, +q, fresh) : fresh(dp, "buy_price_max", "buy_price_max_date");
          if (bo) opts.push({ mode: "instant", sell: bo.price, age: bo.age, bmQ: bo.q && bo.q < +q ? bo.q : undefined });
        }
        if (rs.modes.includes("order") && dst !== "Black Market") {
          const so = fresh(dp, "sell_price_min", "sell_price_min_date");
          if (so) opts.push({ mode: "order", sell: so.price - 1, age: so.age });
        }
        for (const o of opts) {
          const buyCost = routeBuyCost({buy, buyMode});
          const profit = netSell(o.sell, o.mode, settings.premium) - buyCost, roi = profit / buyCost * 100;
          if (profit < 1 || roi < 3 || roi > settings.maxRoi) continue;
          out.push({ item, quality: +q, from: src, to: dst, mode: o.mode, buy, sell: o.sell, buyMode, bmQ: o.bmQ,
                     profit, roi, profitAlt: netSell(o.sell, o.mode, !settings.premium) - buyCost,
                     age: Math.max(b.age, o.age), risky: RISKY.has(src) || RISKY.has(dst), key: `${item}|${q}|${src}|${dst}|${o.mode}` });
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
  return journal.filter(e => e.item === item && e.quality === quality && e.to === to && !mine.has(e.id))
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
  return JSON.stringify([settings.server, rs.categories, rs.tiers, rs.enchants, settings.qualities, rs.modes, rs.buyMode, rs.budget, settings.maxAge]);
}

async function ensureRouteData(force = false) {
  const key = dataKey();
  if (!force && routeData && routeData.key === key && Date.now() - routeData.at < 10 * 60000) return routeData;
  const prog = $("#routeProgress");
  prog.hidden = false;
  const setProg = (t, d, n) => { $(".progress-bar", prog).style.width = (d / n * 100) + "%"; $(".progress-text", prog).textContent = `${t} ${d} из ${n}`; };
  try {
    await loadRecipes();
    const ids = selectItems({ ...settings, categories: rs.categories, tiers: rs.tiers, enchants: rs.enchants });
    if (!ids.length) throw new Error("не выбрано ни одного предмета — проверь категории, тиры и зачарования");
    const prices = await fetchPrices(ids, settings.qualities, (d, n) => setProg("Загружаю цены всех городов…", d, n), CITIES);
    if (key !== dataKey()) throw new Error("Настройки изменились. Запусти расчёт снова.");
    let deals = routeFindDeals(prices, rs.buyMode);
    $(".progress-bar", prog).style.width = "0%";
    await enrichDeals(deals, (d, n) => setProg("Проверяю спрос…", d, n), 2000);
    deals = deals.filter(d => d.vol != null && d.vol >= rs.minVol && !(d.warn || []).some(w => w.startsWith("Цена продажи")));
    if (key !== dataKey()) throw new Error("Настройки изменились. Запусти расчёт снова.");
    routeData = { prices, deals, at: Date.now(), key };
    return routeData;
  } finally {
    prog.hidden = true;
  }
}

function busy(btn, text, fn) {
  return async () => {
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = text;
    try { await fn(); } catch (e) { $("#routeSummary").textContent = "Ошибка: " + e.message; }
    finally { btn.disabled = false; btn.textContent = old; }
  };
}

/* ---------------------------------------------------------------- маршрут */
function selectPair(from, to) {
  rs.from = from; rs.to = to; saveRs();
  $("#rFrom").value = from; $("#rTo").value = to;
  routeDeals = routeData ? routeData.deals.filter(d => d.from === from && d.to === to) : [];
  routeExcluded = new Set(); routeBought = {}; routeDiff = null; routeVanished = [];
  drawRoute();
}

async function routeScan() {
  if (rs.from === rs.to) { $("#routeSummary").textContent = "Выбери разные города."; return; }
  await ensureRouteData();
  selectPair(rs.from, rs.to);
  $("#routeTable").scrollIntoView({ behavior: "smooth", block: "nearest" });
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
  const items = [...new Set(routePlan.map(p => p.item))];
  const prev = new Map(routePlan.map(p => [pkey(p), p]));
  const prices = await fetchPrices(items, settings.qualities, null, [rs.from, rs.to]);
  const fresh = routeFindDeals(prices, rs.buyMode).filter(d => d.from === rs.from && d.to === rs.to);
  const old = new Map(routeDeals.map(d => [d.key, d]));
  for (const d of fresh) { const o = old.get(d.key); if (o) { d.vol = o.vol; d.warn = o.warn; d.avgDst = o.avgDst; d.requestedQty = o.requestedQty; } }
  const touched = new Set(items);
  routeDeals = [...routeDeals.filter(d => !touched.has(d.item)), ...fresh.filter(d => d.vol != null)];
  routeDiff = prev;
  routeVanished = [...prev.values()].filter(p => !fresh.some(d => pkey(d) === pkey(p)));
  if (routeData) routeData.prices = routeData.prices.filter(p => !touched.has(p.item_id)).concat(prices);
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
    addToJournal({ item: p.item, quality: p.quality, qty, buy: actualBuy, from: p.from, to: p.to, planSell: p.sell, mode: p.mode });
    routeBought[k] = journal[0].id;
  } else if (!on && routeBought[k]) {
    removeJournalEntry(routeBought[k]);
    delete routeBought[k];
  }
}

/* ---------------------------------------------------------------- отрисовка рейса */
function drawRoute(recheckedAt) {
  const candidates = routeDeals.filter(d => !routeExcluded.has(pkey(d)) || routeBought[pkey(d)]);
  const capacity = routeCapacity();
  const plan = planLoad(candidates, rs.budget, capacity);
  routePlan = plan;
  const {cost, purchase, fees, expense, count, profit, alt, weight, unknown} = calculateTrip(plan);
  const blocked = new Set(candidates.filter(d => routeWeight(d.item) === null).map(d => d.item)).size;
  renderRouteWeights(candidates, blocked);
  const risky = RISKY.has(rs.from) || RISKY.has(rs.to);
  const bought = plan.filter(p => routeBought[pkey(p)]).length;
  $("#routeEmpty").hidden = plan.length > 0;
  if (!plan.length) $("#routeEmpty").innerHTML = routeDeals.length
    ? "<p>" + routeText("По текущим лимитам ничего не подошло. Проверь бюджет с учётом расходов, вес и долю на одну позицию.", "Nothing fits these limits. Check budget with expenses, weight and the share per item.") + "</p>"
    : routeData ? "<p>Выгодных сделок на этом маршруте сейчас нет. Нажми «🔍 Лучшие маршруты» — сайт подскажет, куда ехать.</p>"
    : "<p>Выбери маршрут и нажми <b>«Собрать рейс»</b> или <b>«🔍 Лучшие маршруты»</b>.</p>";
  $("#routeStats").innerHTML = plan.length ? `
    <h2 class="trip-heading">${CITY_RU[rs.from]} → ${CITY_RU[rs.to]}</h2>
    <div class="stat"><div class="k">${routeText("Всего потратишь", "Total outlay")}</div><div class="v" data-trip-cost>${fmt(cost)}</div>
      <div class="sub">${routeText("Товары", "Goods")}: ${fmt(purchase)} · ${routeText("Сбор за заказы", "Buy-order fees")}: ${fmt(fees)} · ${routeText("Расходы на рейс", "Trip expenses")}: ${fmt(expense)}</div>
      <div class="sub">${routeText("Остаток бюджета", "Remaining budget")}: ${fmt(rs.budget - cost)}</div></div>
    <div class="stat trip-profit"><div class="k">${routeText("Чистая прибыль за рейс", "Net profit per trip")}</div><div data-trip-profit class="v ${profit >= 0 ? "good" : "risk"}">${routeSigned(profit)}</div>
      <div class="sub">${settings.premium ? routeText("С премиумом", "With Premium") : routeText("Без премиума", "Without Premium")} · ${count} ${routeText("шт.", "units")}</div>
      <div class="sub">${settings.premium ? routeText("Без премиума", "Without Premium") : routeText("С премиумом", "With Premium")}: ${routeSigned(alt)}</div></div>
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
      (routeVanished.length ? ` <b>Пропали:</b> ${routeVanished.map(p => esc(nameOf(p.item)) + " " + tierLabel(p.item)).join(", ")} — их раскупили или цена изменилась, вместо них подобраны другие.` : " Все позиции на месте.");
  }
  $("#routeTable tbody").innerHTML = plan.map(p => {
    const k = pkey(p), isBought = !!routeBought[k];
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
      <label>${LANG === "en" ? "Quantity" : "Количество"} <input type="number" class="qty-input" min="1" value="${p.qty}" aria-label="Сколько купил" title="Сколько штук реально купил"></label>
      <label>${LANG === "en" ? "Paid per unit" : "Цена покупки"} <input class="actual-buy" type="number" min="1" step="any" value="${routeBought[k] ? journal.find(e => e.id === routeBought[k])?.buy ?? p.buyCost : p.buyCost}" ${isBought ? "readonly" : ""} required></label>
      <label class="buy-check" title="Отметь, когда купишь — запишется в «Мои сделки»"><input type="checkbox" data-bought ${isBought ? "checked" : ""}> купил</label>
      ${isBought ? "" : `<button class="icon-del" data-remove title="Убрать из рейса — подберётся замена" aria-label="Убрать из рейса">✕</button>`}
    </td></tr>`;
  }).join("");
  $("#routeTools").hidden = !plan.length && !routeExcluded.size;
  $("#routeRestore").hidden = !routeExcluded.size;
  $("#routeRestore").textContent = `Вернуть убранные (${routeExcluded.size})`;
  $("#routeBack").textContent = `↩️ Что везти обратно из города ${CITY_RU[rs.to === "Black Market" ? "Caerleon" : rs.to]}`;
  $("#routeSummary").textContent = routeData
    ? `${CITY_RU[rs.from]} → ${CITY_RU[rs.to]}: выгодных сделок ${routeDeals.length}, в рейс взято ${plan.length}. Количество ограничено спросом и долей бюджета (до ${rs.maxShare}% на позицию).`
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
    rs[k] = e.target.value; saveRs();
    if (routeData && rs.from !== rs.to) selectPair(rs.from, rs.to);
  });
  for (const [id, k] of Object.entries({ rBudget: "budget", rCap: "capacity", rDays: "days", rMinVol: "minVol", rShare: "maxShare" })) {
    const el = $("#" + id); el.value = rs[k];
    el.addEventListener("change", () => {
      rs[k] = Math.max(k === "minVol" ? 0 : k === "capacity" ? 0.01 : 1, +el.value || 0); saveRs();
      if (k === "minVol" || k === "budget") { routeData = null; $("#bestRoutes").hidden = true; } // обновим список сделок при следующем запуске
      if (routeDeals.length) drawRoute();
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
  bm.addEventListener("change", () => { rs.buyMode = bm.value; saveRs(); routeData = null; });
  const st = $("#rSkipTransit"); st.checked = rs.skipTransit;
  st.addEventListener("change", () => { rs.skipTransit = st.checked; saveRs(); if (routeDeals.length) drawRoute(); });
  const chips = (el, options, key) => {
    el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${rs[key].includes(v)}">${esc(l)}</button>`).join("");
    el.addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
      const set = new Set(rs[key]); set.has(v) ? set.delete(v) : set.add(v);
      rs[key] = options.map(o => o[0]).filter(o => set.has(o)); b.setAttribute("aria-pressed", set.has(v)); saveRs();
      routeData = null;
    });
  };
  chips($("#rCats"), Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]]), "categories");
  chips($("#rTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  chips($("#rEnch"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants");
  chips($("#rModes"), [["instant", "Сразу в заказ"], ["order", "Своим лотом"]], "modes");
  $("#rSwap").addEventListener("click", () => {
    if (rs.to === "Black Market") return;
    [rs.from, rs.to] = [rs.to, rs.from]; $("#rFrom").value = rs.from; $("#rTo").value = rs.to; saveRs();
    if (routeData) selectPair(rs.from, rs.to);
  });

  const scanBtn = $("#routeBtn"), bestBtn = $("#routeBestBtn");
  scanBtn.addEventListener("click", busy(scanBtn, "Считаю…", routeScan));
  bestBtn.addEventListener("click", busy(bestBtn, "Ищу…", async () => { await ensureRouteData(); drawBest(); }));
  $("#bestRoutes").addEventListener("click", e => {
    const s = e.target.closest("[data-bsort]");
    if (s) { rs.bestSort = s.dataset.bsort; saveRs(); drawBest($("#bestRoutes").dataset.from || undefined); return; }
    const c = e.target.closest(".best-card");
    if (c) { selectPair(c.dataset.from, c.dataset.to); $("#routeTable").scrollIntoView({ behavior: "smooth", block: "start" }); }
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
      if (!tr.querySelector(".actual-buy").reportValidity()) { e.target.checked = false; return; }
      markBought(p, Math.max(1, Math.floor(+tr.querySelector(".qty-input").value || p.qty)), e.target.checked, Number(tr.querySelector(".actual-buy").value));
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
    if (routeBought[k]) updateJournalEntry(routeBought[k], { qty: Math.max(1, +e.target.value || 1) });
  });
  $("#routeRestore").addEventListener("click", () => { routeExcluded.clear(); drawRoute(); });
  $("#routeAddAll").addEventListener("click", () => {
    $$("#routeTable tbody tr").forEach(tr => {
      const p = routePlan.find(x => x.item === tr.dataset.item && x.quality === +tr.dataset.q);
      if (p && !routeBought[pkey(p)] && tr.querySelector(".actual-buy").reportValidity()) markBought(p, Math.max(1, Math.floor(+tr.querySelector(".qty-input").value || p.qty)), true, Number(tr.querySelector(".actual-buy").value));
    });
    drawRoute();
  });
  if (window.innerWidth < 720) $("#routePanel").open = false;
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
