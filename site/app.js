"use strict";
/* Торговый сканер Albion — всё работает в браузере, данные: Albion Online Data Project */

const API = {
  europe: "https://europe.albion-online-data.com",
  west: "https://west.albion-online-data.com",
  east: "https://east.albion-online-data.com",
};
const CITIES = ["Bridgewatch", "Martlock", "Lymhurst", "Fort Sterling", "Thetford", "Caerleon", "Brecilien", "Black Market"];
// City names are the in-game English names in both locales. The Black Market is a market, not a city.
const CITY_RU = Object.fromEntries(CITIES.map(city => [city, city === "Black Market" ? "Чёрный рынок" : city]));
// цвет закреплён за городом (а не за порядком), чтобы не менялся при фильтрации
const CITY_COLOR = Object.fromEntries(CITIES.map((c, i) => [c, `var(--s${i + 1})`]));
const RISKY = new Set(["Caerleon", "Black Market", "Brecilien"]);
const QUALITY_RU = { 1: "Обычное", 2: "Хорошее", 3: "Выдающееся", 4: "Превосходное", 5: "Шедевр" };
const CATEGORIES = {
  weapons: ["Оружие", /_(MAIN|2H|OFF)_(?!TOOL)/],
  armor: ["Броня", /_(HEAD|ARMOR|SHOES)_/],
  accessories: ["Сумки и плащи", /_(BAG|CAPE)(?:_|@|$)/],
  resources: ["Ресурсы", /^T\d_(WOOD|ORE|HIDE|FIBER|ROCK|PLANKS|METALBAR|LEATHER|CLOTH|STONEBLOCK)(_LEVEL\d)?(@\d)?$/],
  artifacts: ["Артефакты", /_ARTEFACT_/],
  mounts: ["Маунты", /_MOUNT_/],
  consumables: ["Зелья и еда", /_(POTION|MEAL)_/],
};
const SETUP_FEE = 0.025;

const DEFAULTS = {
  server: "europe",
  categories: ["weapons", "armor", "accessories", "resources"],
  tiers: [4, 5, 6, 7, 8], enchants: [0, 1, 2, 3], qualities: [1, 2, 3],
  from: CITIES.filter(c => c !== "Black Market"), to: [...CITIES],
  modes: ["instant", "order"],
  minProfit: 5000, minRoi: 10, maxBuy: 0, maxAge: 3, maxRoi: 300,
  premium: true, safeOnly: false, autoMinutes: 10, minVolume: 0,
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};

let ITEMS = {};       // id -> [ru, en]
let settings = { ...DEFAULTS, ...store.get("settings", {}) };
let deals = [];
let seenKeys = new Set(store.get("seenDeals", []));
let newKeys = new Set();
let view = { preset: "all", search: "", sort: "profit", asc: false, shown: 100 };
let scanning = false, autoTimer = null;

/* ---------------------------------------------------------------- утилиты */

const fmt = n => Math.round(n).toLocaleString(typeof LOCALE !== "undefined" ? LOCALE : "ru-RU");
const short = n => typeof LANG !== "undefined" && LANG === "en"
  ? (n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(Math.round(n)))
  : (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(".", ",") + " млн" : n >= 1e3 ? Math.round(n / 1e3) + " тыс" : String(Math.round(n)));
const tierOf = id => { const m = /^T(\d)_/.exec(id); return m ? +m[1] : null; };
const enchOf = id => { const m = /@(\d)$/.exec(id); return m ? +m[1] : 0; };
const nameOf = id => (ITEMS[id] ? ITEMS[id][typeof LANG !== "undefined" && LANG === "en" ? 1 : 0] : id);
const tierLabel = id => tierOf(id) ? `T${tierOf(id)}.${enchOf(id)}` : "";
const icon = (id, q = 1, size = 64) => `https://render.albiononline.com/v1/item/${encodeURIComponent(id)}.png?quality=${q}&size=${size}`;
const parseDate = s => (!s || s.startsWith("0001")) ? null : new Date(s.endsWith("Z") ? s : s + "Z");
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
function ago(hours) {
  if (hours == null) return "—";
  const m = hours * 60;
  if (m < 60) return `${Math.max(1, Math.round(m))} мин`;
  if (hours < 48) return `${Math.round(hours)} ч`;
  return `${Math.round(hours / 24)} дн`;
}

/* ---------------------------------------------------------------- данные */

async function loadItems() {
  const r = await fetch("items.json");
  ITEMS = await r.json();
}

function selectItems(s) {
  const rx = s.categories.filter(c => Object.hasOwn(CATEGORIES, c)).map(c => CATEGORIES[c][1]);
  const tiers = new Set(s.tiers), ench = new Set(s.enchants);
  return Object.keys(ITEMS).filter(id => tiers.has(tierOf(id)) && ench.has(enchOf(id)) && rx.some(r => r.test(id)));
}

function batches(ids, maxLen = 3000) {
  const out = []; let cur = [], len = 0;
  for (const id of ids) {
    if (len + id.length + 1 > maxLen && cur.length) { out.push(cur); cur = []; len = 0; }
    cur.push(id); len += id.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function getJSON(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (r.status === 429 && i < tries - 1) {
        const retryAfter = r.headers.get("Retry-After");
        const delay = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : 30000;
        await sleep(Math.min(30000, Math.max(1000, delay)));
        continue;
      }
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(2000 * (i + 1));
    }
  }
  throw new Error("Сервер цен не отвечает");
}

async function fetchPrices(ids, qualities, onProgress, locations = CITIES, failed = null) {
  const base = API[settings.server];
  const loc = encodeURIComponent(locations.join(","));
  const list = batches(ids);
  const results = [];
  let done = 0, idx = 0;
  async function worker() {  // 3 запроса параллельно — в пределах лимита API
    while (idx < list.length) {
      const b = list[idx++];
      const url = `${base}/api/v2/stats/prices/${b.map(encodeURIComponent).join(",")}.json?locations=${loc}&qualities=${qualities.join(",")}`;
      try { results.push(...await getJSON(url)); } catch (error) {
        if (!failed) throw error;
        failed.push(...b);
      }
      onProgress && onProgress(++done, list.length);
      await sleep(350);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return results;
}

/* История продаж: сколько штук в день продаётся и средняя цена за неделю */
async function fetchHistoryStats(items, qualities, days = 7, onProgress, cities = CITIES) {
  const base = API[settings.server], loc = encodeURIComponent(cities.join(","));
  const since = Date.now() - days * 864e5;
  const date = new Date(since).toISOString().slice(0, 10);
  const out = new Map(), list = batches(items, 2500);
  let n = 0;
  for (const b of list) {
    const url = `${base}/api/v2/stats/history/${b.map(encodeURIComponent).join(",")}.json?locations=${loc}&qualities=${qualities.join(",")}&time-scale=24&date=${date}`;
    try {
      for (const s of await getJSON(url, 2)) {
        const pts = (s.data || []).filter(p => parseDate(p.timestamp) >= since);
        const sold = pts.reduce((a, p) => a + p.item_count, 0);
        const avg = sold ? pts.reduce((a, p) => a + p.avg_price * p.item_count, 0) / sold : 0;
        out.set(`${s.item_id}|${s.quality}|${s.location}`, { perDay: sold / days, avg });
      }
    } catch { /* без истории — просто не покажем объём */ }
    onProgress && onProgress(++n, list.length);
    await sleep(300);
  }
  return out;
}

async function enrichDeals(list, onProgress, top = 600, {cities = CITIES, unknownVolume = 0} = {}) {
  const best = [...list].sort((a, b) => b.profit - a.profit).slice(0, top);
  const items = [...new Set(best.map(d => d.item))];
  const quals = [...new Set(best.map(d => d.quality))];
  if (!items.length) return;
  const stats = await fetchHistoryStats(items, quals, 7, onProgress, cities);
  for (const d of best) {
    const dst = stats.get(`${d.item}|${d.quality}|${d.to}`), src = stats.get(`${d.item}|${d.quality}|${d.from}`);
    d.vol = dst ? dst.perDay : unknownVolume;
    d.avgDst = dst ? dst.avg : 0;
    d.warn = [];
    if (d.mode === "order" && d.avgDst && d.sell > d.avgDst * 1.5)
      d.warn.push(`Цена продажи в ${(d.sell / d.avgDst).toFixed(1).replace(".", ",")} раза выше средней за неделю (${fmt(d.avgDst)}) — по такой цене могут не купить`);
    if (d.vol != null && d.vol < 1) d.warn.push("Продаётся реже раза в день — можно долго ждать покупателя");
    if (src && src.avg && d.buy < src.avg * 0.5) d.warn.push("Подозрительно дешёвый лот — его могли уже купить");
  }
}

/* ---------------------------------------------------------------- поиск сделок */

/* Налог рынка: 4% с премиумом, 8% без; за свой лот ещё 2.5% */
const taxRate = prem => (prem ? 0.04 : 0.08);
const netSell = (gross, mode, prem) => gross * (1 - taxRate(prem) - (mode === "instant" ? 0 : SETUP_FEE));

/* Пересчитать прибыль сделок под текущий переключатель премиума (цены не меняются) */
function applyPremium(list) {
  for (const d of list) {
    d.profit = netSell(d.sell, d.mode, settings.premium) - d.buy;
    d.profitAlt = netSell(d.sell, d.mode, !settings.premium) - d.buy;
    d.roi = d.profit / d.buy * 100;
  }
}

/* Строка «с премом / без према» под прибылью */
function altProfitLine(alt) {
  return `<div class="sub">${settings.premium ? "без према" : "с премом"}: ${alt >= 0 ? "+" : ""}${fmt(alt)}</div>`;
}

/* Чёрный рынок принимает вещь качеством не ниже заказанного: для вещи качества q
   подходит лучший заказ ЧР на любое качество от 1 до q. */
function bmBestOrder(book, item, q, fresh) {
  let best = null;
  for (let qq = 1; qq <= q; qq++) {
    const row = (book.get(item + "|" + qq) || {})["Black Market"];
    const bo = row && fresh(row, "buy_price_max", "buy_price_max_date");
    if (bo && (!best || bo.price > best.price)) best = { ...bo, q: qq };
  }
  return best;
}

function findDeals(prices, s, now = new Date(), report = null) {
  const tax = s.premium ? 0.04 : 0.08;
  const book = new Map();
  for (const p of prices) {
    if (!CITY_RU[p.city]) continue;
    const k = p.item_id + "|" + p.quality;
    if (!book.has(k)) book.set(k, {});
    book.get(k)[p.city] = p;
  }
  const olderQuote = (p, pk, dk) => {
    const date = p?.[pk] > 0 && parseDate(p[dk]);
    return date && (now - date) / 36e5 > s.maxAge;
  };
  const fresh = (p, pk, dk) => {
    const price = p[pk] || 0, d = parseDate(p[dk]);
    if (!price || !d) return null;
    const age = (now - d) / 36e5;
    return age >= 0 && age <= s.maxAge ? { price, age } : null;
  };
  const from = new Set(s.from), to = new Set(s.to), out = [];
  for (const [k, cities] of book) {
    const [item, q] = k.split("|");
    // Lower qualities are fetched only to match buy orders, not as sale candidates.
    if (s.blackMarketOnly && !s.qualities.includes(+q)) continue;
    for (const [src, sp] of Object.entries(cities)) {
      if (src === "Black Market" || !from.has(src)) continue;
      const buy = fresh(sp, "sell_price_min", "sell_price_min_date");
      if (!buy || (s.maxBuy && buy.price > s.maxBuy)) {
        if (report) report[buy ? "budget" : olderQuote(sp, "sell_price_min", "sell_price_min_date") ? "stale" : "missing"]++;
        continue;
      }
      for (const dst of to) {
        const dp = cities[dst] || {};
        if (dst === src || !to.has(dst)) continue;
        const risky = RISKY.has(src) || RISKY.has(dst);
        if (risky && s.safeOnly) continue;
        const opts = [];
        if (s.modes.includes("instant")) {
          const bo = dst === "Black Market" ? bmBestOrder(book, item, +q, fresh) : fresh(dp, "buy_price_max", "buy_price_max_date");
          if (bo) opts.push({ mode: "instant", sell: bo.price, net: bo.price * (1 - tax), age: bo.age, bmQ: bo.q && bo.q < +q ? bo.q : undefined });
        }
        if (s.modes.includes("order") && dst !== "Black Market") {
          const so = fresh(dp, "sell_price_min", "sell_price_min_date");
          if (so) opts.push({ mode: "order", sell: so.price - 1, net: (so.price - 1) * (1 - tax - SETUP_FEE), age: so.age });
        }
        if (!opts.length && report) {
          report.noDestination++;
          let staleInstant = false;
          if (s.modes.includes("instant")) {
            if (dst === "Black Market") {
              for (let qq = 1; qq <= +q && !staleInstant; qq++)
                staleInstant = olderQuote(book.get(item + "|" + qq)?.[dst], "buy_price_max", "buy_price_max_date");
            } else staleInstant = olderQuote(dp, "buy_price_max", "buy_price_max_date");
          }
          if (staleInstant || (s.modes.includes("order") && dst !== "Black Market" &&
              olderQuote(dp, "sell_price_min", "sell_price_min_date"))) report.staleSell++;
        }
        for (const o of opts) {
          const profit = o.net - buy.price, roi = profit / buy.price * 100;
          if (profit < s.minProfit || roi < s.minRoi || roi > s.maxRoi) {
            if (report) {
              report.threshold++;
              if (profit <= 0) report.nonPositive++;
              else {
                if (profit < s.minProfit) report.profit++;
                if (roi < s.minRoi) report.roi++;
                if (roi > s.maxRoi) report.roiCap++;
              }
            }
            continue;
          }
          out.push({ item, quality: +q, from: src, to: dst, mode: o.mode, buy: buy.price, sell: o.sell,
                     profit, roi, profitAlt: netSell(o.sell, o.mode, !s.premium) - buy.price, bmQ: o.bmQ,
                     buyAge: buy.age, sellAge: o.age, age: Math.max(buy.age, o.age), risky, key: `${item}|${q}|${src}|${dst}|${o.mode}` });
        }
      }
    }
  }
  return out;
}

/* ---------------------------------------------------------------- сканирование */

let incompleteScan = null, scanDiagnostic = null;
let blackMarketScope = false, favoriteRouteScope = null, scanScopeVersion = 0;
const effectiveScanSettings = () => {
  if (favoriteRouteScope) {
    const { from, to } = favoriteRouteScope;
    const blackMarketOnly = to === "Black Market";
    return { ...settings, from: [from], to: [to], modes: blackMarketOnly ? ["instant"] : settings.modes, blackMarketOnly, favoriteRouteOnly: true };
  }
  return blackMarketScope
    ? {...settings, to: ["Black Market"], modes: ["instant"], safeOnly: false, blackMarketOnly: true}
    : settings;
};
const currentScanSignature = () => JSON.stringify(effectiveScanSettings());
const scanQualities = config => config.blackMarketOnly
  ? Array.from({length: Math.max(...config.qualities)}, (_, index) => index + 1)
  : config.qualities;
const scanCities = config => config.favoriteRouteOnly || config.blackMarketOnly
  ? [...new Set([...config.from, ...config.to])]
  : CITIES;
async function recommendPurchases() {
  const panel = $("#buyIdeas"), button = $("#buyIdeasBtn"), en = LANG === "en";
  const config = {...settings, to:[...new Set([...settings.to, "Black Market"])], modes:[...new Set([...settings.modes, "instant"])]};
  const signature = JSON.stringify(settings);

  panel.hidden = false;
  panel.textContent = en ? "Checking market prices…" : "Проверяю рыночные цены…";
  button.disabled = true;
  try {
    if (!Object.keys(ITEMS).length) await loadItems();
    const items = selectItems(config);
    if (!items.length || !config.qualities.length || !config.from.length) {
      panel.textContent = en ? "Select items, qualities and a purchase city." : "Выбери предметы, качество и город покупки.";
      return;
    }
    const failed = [];
    // Lower-quality Black Market orders can accept higher-quality gear.
    const qualities = Array.from({length: Math.max(...config.qualities)}, (_, i) => i + 1);
    const prices = await fetchPrices(items, qualities, (done, total) => {
      panel.textContent = (en ? "Checking market prices" : "Проверяю рыночные цены") + ": " + done + " / " + total;
    }, CITIES, failed);
    const offers = findDeals(prices, config).filter(d => config.qualities.includes(d.quality) &&
      d.profit > 0 && (config.modes.includes(d.mode)) && (d.to === "Black Market" || settings.modes.includes(d.mode)));
    if (config.minVolume > 0) await enrichDeals(offers);
    if (signature !== JSON.stringify(settings)) {
      panel.textContent = en ? "Settings changed. Calculate again." : "Настройки изменились. Запусти расчёт ещё раз.";
      return;
    }
    const ranked = offers.filter(d => !config.minVolume || d.vol >= config.minVolume)
      .sort((a,b) => b.roi - a.roi || b.profit - a.profit);
    const heading = document.createElement("h2");
    heading.textContent = en ? "What to buy" : "Что выгодно купить";
    const calculatedAt = new Date().toLocaleTimeString(LOCALE);
    let page = 0;
    function showPage() {
      panel.replaceChildren(heading);
      let more = false;
      for (const black of [false, true]) {
        const unique = new Map();
        for (const deal of ranked) {
          if ((deal.to === "Black Market") === black && !unique.has(deal.item)) unique.set(deal.item, deal);
        }
        const all = [...unique.values()];
        const best = all.slice(page * 3, (page + 1) * 3);
        more ||= (page + 1) * 3 < all.length;
        if (page && !best.length) continue;
        const group = document.createElement("h3");
        group.textContent = black ? (en ? "Caerleon Black Market" : "Чёрный рынок Caerleon") : (en ? "City markets" : "Городские рынки");
        panel.append(group);
        if (!best.length) {
          const empty = document.createElement("p");
          empty.textContent = black && config.safeOnly ? (en ? "Excluded by safe routes filter." : "Исключён фильтром безопасных маршрутов.") :
            (en ? "No qualifying offers in the received quotes." : "Среди полученных цен подходящих сделок нет.");
          panel.append(empty);
        }
        for (const d of best) {
          const card = document.createElement("article");
          card.className = "buy-idea";
          const method = d.mode === "instant" ? (en ? "Sell to order" : "Продать в заявку") : (en ? "List for sale" : "Выставить лот");
          const leg = (label, city, price) => `<div><small>${label}</small><span>${esc(CITY_RU[city])}</span><b>${fmt(price)}</b></div>`;
          card.innerHTML = `<header><img loading="lazy" width="48" height="48" alt="" src="${esc(icon(d.item, d.quality, 64))}">
            <div><strong>${esc(nameOf(d.item))}</strong><small>${esc(tierLabel(d.item))} · ${esc(QUALITY_RU[d.quality])}</small></div></header>
            <div class="idea-route">${leg(en ? "Buy" : "Купить", d.from, d.buy)}<span aria-hidden="true">→</span>${leg(method, d.to, d.sell)}</div>
            <footer><div><small>${en ? "Net per item" : "Чистая прибыль за штуку"}</small><b>+${fmt(d.profit)}</b></div>
            <span>ROI ${d.roi.toFixed(1)}%</span></footer>
            <small>${en ? "Quote age" : "Возраст цен"} · ${esc(ago(d.age))}</small>`; panel.append(card);
            const add = document.createElement("button");
            add.className = "btn ghost small"; add.type = "button";
            add.textContent = en ? "Add to shopping list" : "В закупку";
            add.onclick = () => {
              if (settings.server !== config.server) return;
              addShoppingDeal(d);
              add.textContent = en ? "Saved to list" : "В списке";
            };
            card.append(add);
        }
      }
      const note = document.createElement("small");
      note.textContent = (en ? "Calculated at " : "Расчёт в ") + calculatedAt +
        (failed.length ? (en ? " · Incomplete data: " : " · Не загрузилось предметов: ") + failed.length : "");
      panel.append(note);
      for (const [label, enabled, step] of [
        [en ? "Previous items" : "Предыдущие товары", page > 0, -1],
        [en ? "Next items" : "Следующие товары", more, 1]
      ]) {
        if (!enabled) continue;
        const nav = document.createElement("button");
        nav.type = "button"; nav.className = "btn ghost small"; nav.textContent = label;
        nav.addEventListener("click", () => { page += step; showPage(); });
        panel.append(nav);
      }
    }
    showPage();
  } catch {
    panel.textContent = en ? "Could not load market data. Try again." : "Не удалось получить цены. Повтори расчёт.";
  } finally { button.disabled = false; }
}

let manualDeals = null;
async function scan(retry = false, goToResults = false) {
  const startLocation = location.hash;
  if (scanning) return;
  const signature = currentScanSignature();
  const scanSettings = JSON.parse(signature), scopeVersion = scanScopeVersion;
  const ids = selectItems(scanSettings);
  const routes = scanSettings.from.some(from => scanSettings.to.some(to => from !== to &&
    (!scanSettings.safeOnly || (!RISKY.has(from) && !RISKY.has(to))) &&
    (to !== "Black Market" || scanSettings.modes.includes("instant"))));
  const invalid = !ids.length ? "items" : !scanSettings.qualities.length || !scanSettings.modes.length ? "options" : !routes ? "routes" : null;
  if (invalid) {
    scanDiagnostic = { invalid, field: !scanSettings.qualities.length ? "qualChips" : "modeChips" };
    renderScanEmpty(visibleDeals());
    if (goToResults && !$("#tab-deals").hidden) focusScanSection($("#scanResultsHeading"));
    return;
  }
  const server = scanSettings.server;
  const previous = retry === true && incompleteScan?.signature === signature ? incompleteScan : null;
  incompleteScan = null;
  scanDiagnostic = null;
  $("#emptyState").hidden = true;
  $("#scanRetry").hidden = true;
  $("#scanDetails").textContent = "";
  $("#scan-report").hidden = true;
  $("#scan-report").open = false;
  if (goToResults) scanFunnel("opened");
  const funnelSession = goToResults ? scanFunnel("started") : undefined;
  if (goToResults) manualDeals = null;
  scanning = true;
  const btn = $("#scanBtn"), prog = $("#progress");
  btn.disabled = true; btn.textContent = "Сканирую…";
  prog.hidden = false;
  const setProg = (d, t) => {
    $(".progress-bar", prog).style.width = (d / t * 100) + "%";
    $(".progress-text", prog).textContent = `Загружено ${d} из ${t} · ${ids.length.toLocaleString("ru-RU")} предметов`;
  };
  setProg(0, 1);
  try {
    const failed = [];
    const loaded = await fetchPrices(previous ? previous.failed : ids, scanQualities(scanSettings), setProg, scanCities(scanSettings), failed);
    const prices = previous ? previous.prices.concat(loaded) : loaded;
    if (server !== settings.server || scopeVersion !== scanScopeVersion) return;
    renderFreshness(prices);
    const report = {budget:0, stale:0, staleSell:0, missing:0, noDestination:0, threshold:0, profit:0, roi:0, roiCap:0, nonPositive:0};
    const found = findDeals(prices, scanSettings, new Date(), report);
    if (failed.length) incompleteScan = {signature, failed, prices};
    $("#scanRetry").hidden = !failed.length || !found.length;
    const covered = new Set(prices.map(p => p.item_id)).size;
    $("#scanDetails").textContent = LANG === "en"
      ? `Items returned: ${covered}/${ids.length}. Failed to load: ${failed.length}. Buy quotes missing / stale / over budget: ${report.missing} / ${report.stale} / ${report.budget}. Routes without a fresh selling price: ${report.noDestination}. Offers outside profit filters: ${report.threshold}.`
      : `Предметов в ответе: ${covered} из ${ids.length}. Не загрузилось: ${failed.length}. Котировки покупки: отсутствуют — ${report.missing}, устарели — ${report.stale}, выше бюджета — ${report.budget}. Маршрутов без свежей цены продажи: ${report.noDestination}. Вариантов вне порогов прибыли: ${report.threshold}.`;
    $(".progress-bar", prog).style.width = "0%";
    await enrichDeals(found, (d, t) => {
      $(".progress-bar", prog).style.width = (d / t * 100) + "%";
      $(".progress-text", prog).textContent = `Проверяю объёмы продаж… ${d} из ${t}`;
    });
    if (server !== settings.server || scopeVersion !== scanScopeVersion) return;
    if (signature !== currentScanSignature()) {
      deals = [];
      lastScanTime = null;
      incompleteScan = null;
      scanDiagnostic = { signature };
      $("#scanRetry").hidden = true;
      $("#scanDetails").textContent = "";
      $("#summary").textContent = "";
      renderDeals();
      return;
    }
    deals = found;
    scanDiagnostic = { report, covered, failed: failed.length, signature };
    if (funnelSession != null) {
      const outcome = found.length ? "found" : failed.length || !prices.length ? "failed" : "empty";
      if (scanFunnel(outcome, funnelSession) != null && outcome === "found") {
        manualDeals = { session: funnelSession, server, rows: new WeakSet(found) };
      }
    }
    const firstRun = seenKeys.size === 0;
    newKeys = firstRun ? new Set() : new Set(deals.filter(d => !seenKeys.has(d.key)).map(d => d.key));
    deals.forEach(d => seenKeys.add(d.key));
    store.set("seenDeals", [...seenKeys].slice(-5000));
    view.shown = 100;
    renderDeals(new Date());
    if (goToResults && location.hash === startLocation && !$("#tab-deals").hidden && matchMedia("(max-width: 720px)").matches) {
      focusScanSection($("#scanResultsHeading"));
    }
    if (!firstRun) notifyNew();
  } catch (e) {
    if (funnelSession != null) scanFunnel("failed", funnelSession);
    if (server !== settings.server || scopeVersion !== scanScopeVersion) return;
    deals = [];
    lastScanTime = null;
    scanDiagnostic = { networkError: true, signature };
    $("#summary").textContent = "";
    renderDeals();
    if (goToResults && location.hash === startLocation && !$("#tab-deals").hidden) focusScanSection($("#scanResultsHeading"));
  } finally {
    scanning = false;
    btn.disabled = false; btn.textContent = "Сканировать рынок";
    prog.hidden = true;
    const action = $("#emptyState button");
    if (action) action.disabled = false;
  }
}

function notifyNew() {
  const fresh = deals.filter(d => newKeys.has(d.key)).sort((a, b) => b.profit - a.profit);
  if (!fresh.length || !("Notification" in window) || Notification.permission !== "granted") return;
  const top = fresh[0];
  const n = new Notification(`Albion: ${fresh.length} новых сделок`, {
    body: `${nameOf(top.item)} ${tierLabel(top.item)}: ${CITY_RU[top.from]} → ${CITY_RU[top.to]}, прибыль ${fmt(top.profit)}`,
    icon: icon(top.item, top.quality, 128),
    tag: "albion-deals",
  });
  n.onclick = () => { window.focus(); n.close(); };
}

/* ---------------------------------------------------------------- живой режим */
/* Раз в минуту перепроверяем только предметы, по которым уже есть сделки (несколько запросов вместо полного скана). */
const LIVE_SECONDS = 60;
let liveTimer = null, liveNext = 0, liveBusy = false;

async function liveTick() {
  if (liveBusy || scanning || !deals.length || !settings.qualities.length) return;
  const server = settings.server, scopeVersion = scanScopeVersion;
  const signature = currentScanSignature(), config = JSON.parse(signature);
  liveBusy = true;
  $("#liveStatus").textContent = "· обновляю…";
  try {
    const items = [...new Set([...deals].sort((a, b) => b.profit - a.profit).slice(0, 400).map(d => d.item))];
    const prices = await fetchPrices(items, scanQualities(config), undefined, scanCities(config));
    if (server !== settings.server || scopeVersion !== scanScopeVersion || signature !== currentScanSignature()) return;
    const old = new Map(deals.map(d => [d.key, d]));
    const fresh = findDeals(prices, config);
    for (const d of fresh) {  // объём продаж и предупреждения берём из прошлого скана
      const o = old.get(d.key);
      if (o) { d.vol = o.vol; d.avgDst = o.avgDst; d.warn = o.warn; }
    }
    const touched = new Set(items);
    deals = [...deals.filter(d => !touched.has(d.item)), ...fresh];
    const added = fresh.filter(d => !seenKeys.has(d.key));
    added.forEach(d => { seenKeys.add(d.key); newKeys.add(d.key); });
    store.set("seenDeals", [...seenKeys].slice(-5000));
    if (!deals.length) scanDiagnostic = { report: {}, covered: prices.length, signature: currentScanSignature() };
    renderDeals(new Date());
    if (added.length) notifyNew();
    $("#liveStatus").textContent = added.length ? `· +${added.length} новых` : "· новых нет";
  } catch {
    $("#liveStatus").textContent = "· нет связи, повторю";
  } finally {
    liveBusy = false;
    liveNext = Date.now() + LIVE_SECONDS * 1000;
  }
}

function setLive(on) {
  clearInterval(liveTimer);
  liveTimer = null;
  if (!on) { $("#liveStatus").textContent = ""; return; }
  liveNext = Date.now() + 1000;
  liveTimer = setInterval(() => {
    if (document.hidden) return;  // во фоновой вкладке не тратим запросы
    const left = Math.round((liveNext - Date.now()) / 1000);
    if (left <= 0) liveTick();
    else if (!liveBusy) $("#liveStatus").textContent = `· через ${left} с`;
  }, 1000);
  if (!deals.length && !scanning) scan();
}

function setAuto() {
  clearInterval(autoTimer);
  if ($("#autoScan").checked) autoTimer = setInterval(scan, settings.autoMinutes * 60000);
}

/* ---------------------------------------------------------------- свежесть цен по городам */

function renderFreshness(prices) {
  const now = Date.now(), ages = {};
  for (const c of CITIES) ages[c] = [];
  for (const p of prices) {
    const a = ages[p.city]; if (!a) continue;
    for (const k of ["sell_price_min_date", "buy_price_max_date"]) {
      const d = parseDate(p[k]);
      if (d) a.push((now - d.getTime()) / 36e5);
    }
  }
  const rows = CITIES.map(c => {
    const a = ages[c].sort((x, y) => x - y);
    return { c, n: a.length, last: a.length ? a[0] : null, median: a.length ? a[Math.floor(a.length / 2)] : null,
             fresh: a.length ? a.filter(x => x <= 1).length / a.length : 0 };
  }).sort((x, y) => (x.median ?? 1e9) - (y.median ?? 1e9));
  // оцениваем город по типичному возрасту цен, а не по одной самой свежей
  const level = r => r.median == null ? "bad" : r.median <= 3 ? "good" : r.median <= 12 ? "mid" : "bad";
  const badge = { good: "🟢 свежо", mid: "🟡 так себе", bad: "🔴 устарело" };
  $("#freshTable").innerHTML = `<thead><tr><th>Город</th><th>Обычный возраст цен</th><th class="num">Свежее 1 ч</th><th>Последнее обновление</th><th>Состояние</th></tr></thead><tbody>` +
    rows.map(r => `<tr><td>${CITY_RU[r.c]}</td><td>${r.median != null ? ago(r.median) : "нет данных"}</td>
      <td class="num">${r.n ? Math.round(r.fresh * 100) + "%" : "—"}</td>
      <td>${r.last != null ? ago(r.last) + " назад" : "—"}</td><td>${badge[level(r)]}</td></tr>`).join("") + "</tbody>";
  const stale = rows.filter(r => level(r) === "bad").map(r => CITY_RU[r.c]);
  $("#freshSummary").textContent = stale.length ? `· устарели: ${stale.join(", ")}` : "· цены в норме";
  $("#freshPanel").hidden = false;
}

function initHelpBanner() {
  const b = $("#helpBanner");
  if (!store.get("helpBannerHidden", false)) b.hidden = false;
  $("#helpBannerClose").addEventListener("click", () => { b.hidden = true; store.set("helpBannerHidden", true); });
}

/* ---------------------------------------------------------------- таблица сделок */

function visibleDeals() {
  const q = view.search.trim().toLowerCase();
  let list = deals.filter(d => {
    if (view.preset === "bm" && d.to !== "Black Market") return false;
    if (view.preset === "safe" && d.risky) return false;
    if (view.preset === "instant" && d.mode !== "instant") return false;
    if (view.preset === "reliable" && !(d.vol >= 3 && d.warn && !d.warn.length)) return false;
    if (view.preset === "fresh" && !(d.age <= 1)) return false;
    if (settings.minVolume > 0 && !(d.vol >= settings.minVolume)) return false;
    if (q) {
      const it = ITEMS[d.item] || [d.item, d.item];
      if (!(`${it[0]} ${it[1]} ${d.item}`.toLowerCase().includes(q))) return false;
    }
    return true;
  });
  const key = { name: d => nameOf(d.item), from: d => CITY_RU[d.from], to: d => CITY_RU[d.to],
                profit: d => d.profit, roi: d => d.roi, age: d => d.age, vol: d => d.vol ?? -1 }[view.sort];
  list.sort((a, b) => { const x = key(a), y = key(b); const c = typeof x === "string" ? x.localeCompare(y, "ru") : x - y; return view.asc ? c : -c; });
  return list;
}

let lastScanTime = null;
function dealConfidence(deal) {
  const age = Math.max(0, deal.age);
  const freshness = Math.max(0, 60 - Math.round(age * 5));
  const liquidity = deal.vol == null ? 0 : Math.min(40, Math.round(Math.max(0, deal.vol) * 4));
  const warnings = Math.min(30, (deal.warn?.length || 0) * 10);
  return { score: Math.max(0, freshness + liquidity - warnings), freshness, liquidity, warnings };
}

function renderScanEmpty(list) {
  const el = $("#emptyState");
  const result = scanEmptyDiagnosis({
    ...scanDiagnostic, visible: list.length, deals: deals.length,
    eligible: deals.filter(d => !settings.minVolume || d.vol >= settings.minVolume).length,
    changed: scanDiagnostic?.signature && scanDiagnostic.signature !== currentScanSignature(),
  }, LANG === "en");
  el.hidden = !result;
  if (!result) return;
  el.dataset.reason = result.code;
  const heading = document.createElement("h3");
  const note = document.createElement("p");
  const action = document.createElement("button");
  heading.textContent = result.title;
  note.textContent = result.note;
  action.type = "button";
  action.className = "btn primary";
  action.textContent = ({
    settings: LANG === "en" ? "Open this setting" : "Открыть настройку",
    clear: LANG === "en" ? "Show all deals" : "Показать все сделки",
    retry: LANG === "en" ? "Retry missing requests" : "Повторить незагруженные запросы",
    scan: LANG === "en" ? "Scan market" : "Сканировать рынок",
  })[result.action.type];
  action.disabled = scanning;
  action.onclick = () => {
    const { type, field } = result.action;
    if (type === "settings") {
      const fieldEl = document.getElementById(field);
      $("#settingsPanel").open = true;
      focusScanSection(fieldEl.querySelector("button") || (fieldEl.matches("input") ? fieldEl : $("#settingsPanel summary")));
    } else if (type === "clear") {
      $("#dealSearch").value = "";
      $("#dealSearch").dispatchEvent(new Event("input"));
      $(".results-head [data-preset='all']").click();
      focusScanSection($("#scanResultsHeading"));
    } else scan(type === "retry", true);
  };
  el.replaceChildren(heading, note, action);
}

// A manual check does not change the scan, its filters, or saved shopping rows.
let activeDealCheck;
async function recheckDeal(deal, trigger) {
  const panel = $("#dealRecheck"), result = $("#dealRecheckResult");
  const {item, quality, from, to, mode} = deal;
  const {server, premium, maxAge} = settings;
  const en = LANG === "en";
  const label = (ru, english) => en ? english : ru;
  const number = new Intl.NumberFormat(LOCALE, {maximumFractionDigits: 1});
  const signed = n => (n > 0 ? "+" : "") + fmt(n);
  const age = h => h < 1 ? label(`${Math.floor(h * 60)} мин`, `${Math.floor(h * 60)} min`)
    : label(`${number.format(h)} ч`, `${number.format(h)} h`);
  $("#dealRecheckTitle").textContent = label("Перепроверка цен", "Price recheck");
  $("#dealRecheckRoute").textContent = `${nameOf(item)} ${tierLabel(item)} · ${trText(QUALITY_RU[quality])} · ${trText($("#server").selectedOptions[0].textContent)} · ${trText(CITY_RU[from])} → ${trText(CITY_RU[to])}`;
  $("#dealRecheckClose").textContent = label("Закрыть", "Close");
  $("#dealRecheckNote").textContent = label(
    "Оценка за штуку с комиссиями, без перевозки. Котировки не гарантируют наличие товара или исполнение заявки: сверь их в игре.",
    "Estimate per item after fees, before transport. Quotes do not guarantee stock or order execution: verify in game.");
  result.textContent = label("Запрашиваю цены по двум рынкам…", "Checking prices at both markets…");
  const controller = new AbortController();
  activeDealCheck = controller;
  panel.showModal();
  panel.addEventListener("close", () => {
    controller.abort();
    if (activeDealCheck !== controller) return;
    activeDealCheck = null;
    if (!trigger.isConnected) $("#scanResultsHeading").focus();
  }, {once: true});
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const loc = encodeURIComponent([from, to].join(","));
    const grades = to === "Black Market" ? Array.from({length: quality}, (_, i) => i + 1) : [quality];
    const url = `${API[server]}/api/v2/stats/prices/${encodeURIComponent(item)}.json?locations=${loc}&qualities=${grades.join(",")}`;
    const response = await fetch(url, {
      cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) throw new Error("Price request failed");
    const rows = await response.json();
    if (activeDealCheck !== controller || !panel.open) return;
    if (server !== settings.server || premium !== settings.premium || maxAge !== settings.maxAge) {
      result.textContent = label("Настройки изменились. Закрой окно и проверь ещё раз.", "Settings changed. Close this window and check again.");
      return;
    }
    const config = {
      from: [from], to: [to], modes: [mode], qualities: [quality], blackMarketOnly: true,
      safeOnly: false, maxBuy: 0, maxAge, premium, minProfit: -Infinity, minRoi: -Infinity, maxRoi: Infinity,
    };
    const exactRows = rows.filter(row => row?.item_id === item);
    const now = new Date();
    const find = limit => findDeals(exactRows, {...config, maxAge: limit}, now).find(row => row.quality === quality && row.sell > 0);
    const quote = find(maxAge);
    if (!quote) {
      result.textContent = find(Infinity)
        ? label(`Котировки устарели (лимит: ${number.format(maxAge)} ч). Новую прибыль не подтверждаю.`,
          `Quotes are stale (limit: ${number.format(maxAge)} h). Updated profit could not be verified.`)
        : label("Нет обеих котировок для этой сделки. Новую прибыль не подтверждаю.",
          "One or both quotes are missing. Updated profit could not be verified.");
      return;
    }
    const comparison = (title, old, updated, time) => {
      const row = document.createElement("li");
      row.textContent = `${title}: ${fmt(old)} → ${fmt(updated)}${time ? ` · ${time}` : ""}`;
      return row;
    };
    const summary = document.createElement("p");
    summary.textContent = label(
      `Прибыль: ${signed(deal.profit)} → ${signed(quote.profit)} серебра`,
      `Profit: ${signed(deal.profit)} → ${signed(quote.profit)} silver`);
    summary.className = quote.profit <= 0 ? "risk" : "profit";
    const prices = document.createElement("ul");
    const bm = quote.bmQ ? ` · ${label("Качество заявки", "Order quality")}: ${trText(QUALITY_RU[quote.bmQ])}` : "";
    const sellType = mode === "order" ? label("Выставить лот", "List for sale") : label("Продать в заявку", "Sell to order");
    prices.append(comparison(label("Купить", "Buy"), deal.buy, quote.buy, age(quote.buyAge)),
      comparison(sellType, deal.sell, quote.sell, age(quote.sellAge) + bm));
    const legend = document.createElement("p");
    legend.className = "muted";
    legend.textContent = label("В скане → последний снимок рынка", "Scan → latest market snapshot");
    result.replaceChildren(summary, legend, prices);
  } catch {
    if (activeDealCheck !== controller || !panel.open) return;
    result.textContent = label("Не удалось загрузить цены. Закрой окно и попробуй ещё раз.",
      "Could not load prices. Close this window and try again.");
  } finally {
    clearTimeout(timeout);
  }
}

function renderDeals(scanTime) {
  if (scanTime) lastScanTime = scanTime;
  const list = visibleDeals();
  document.dispatchEvent(new Event("dashboardchange"));
  const tb = $("#dealsTable tbody");
  $("#scan-report").hidden = !$("#scanDetails").textContent;
  renderScanEmpty(list);
  tb.innerHTML = list.slice(0, view.shown).map(d => {
    const confidence = dealConfidence(d);
    const share = [d.item, d.quality, settings.server, d.from, d.to, d.mode].map(encodeURIComponent).join("/");
    const mode = d.mode === "instant" ? "сразу в заказ" : "своим лотом";
    const en = LANG === "en";
    const money = n => (n >= 0 ? "+" : "") + fmt(n);
    return `<tr data-item="${esc(d.item)}" data-q="${d.quality}">
      <td class="deal-item"><div class="item-cell"><span class="deal-icon" aria-hidden="true">
        <svg class="terminal-icon" focusable="false"><use href="#terminal-item"></use></svg>
        <img loading="lazy" width="44" height="44" src="${icon(d.item, d.quality)}" alt="">
        </span>
        <div><div class="item-name">${esc(nameOf(d.item))} ${newKeys.has(d.key) && lastScanTime ? '<span class="tag new">новая</span>' : ""}</div>
        <div class="sub">${tierLabel(d.item)} · ${QUALITY_RU[d.quality]}</div></div></div></td>
      <td class="deal-buy" data-label="${en ? "Buy" : "Купить"}">${CITY_RU[d.from]}<div class="price">${fmt(d.buy)}</div></td>
      <td class="deal-sell" data-label="${en ? "Sell" : "Продать"}">${CITY_RU[d.to]}<div class="price">${fmt(d.sell)}</div><div class="sub">${mode}${d.bmQ ? ` на «${QUALITY_RU[d.bmQ]}»` : ""}</div></td>
      <td class="deal-profit num" data-label="${en ? "Net profit" : "Чистая прибыль"}"><span class="profit${d.profit < 0 ? " negative" : ""}">${money(d.profit)}</span>${altProfitLine(d.profitAlt)}${d.risky ? '<div class="risk">⚠️ опасный путь</div>' : ""}${d.warn && d.warn.length ? `<div class="risk" title="${esc(d.warn.join("\n"))}">❗ ${esc(d.warn[0].split(" — ")[0])}</div>` : ""}</td>
      <td class="deal-roi num" data-label="${en ? "ROI" : "Доходность"}">${Math.round(d.roi)}%</td>
      <td class="deal-volume num" data-label="${en ? "Sales/day" : "Продаж в день"}">${d.vol == null ? '<span class="muted">—</span>' : d.vol >= 10 ? Math.round(d.vol) : d.vol.toFixed(1).replace(".", ",")}</td>
      <td class="deal-freshness num ${d.age > 2 ? "old" : ""}" data-label="${en ? "Quote age" : "Возраст цен"}">${ago(d.age)}
        <details class="deal-confidence"><summary>${confidence.score}/100</summary>
          <div class="sub">${d.buyAge == null ? "" : CITY_RU[d.from] + ": " + ago(d.buyAge) + " · " + CITY_RU[d.to] + ": " + ago(d.sellAge)}</div>
          <div class="sub">Свежесть: ${confidence.freshness}/60 · Спрос: ${confidence.liquidity}/40 · Штраф: −${confidence.warnings}</div>
          <div class="sub">${d.vol == null ? "Объём продаж не проверен" : "Оценка по данным рынка"}</div>
        </details></td>
      <td class="deal-controls"><div class="deal-actions">
        <button type="button" class="btn primary small deal-shopping" data-shopping-deal="${esc(d.key)}">${en ? "Add to shopping list" : "В закупку"}</button>
        ${window.Capacitor ? "" : `<button type="button" class="btn ghost small" data-recheck-deal="${esc(d.key)}">${en ? "Recheck prices" : "Перепроверить цены"}</button>`}
        <button type="button" class="btn ghost small" data-route-deal="${esc(d.key)}">${en ? "Add to trip" : "В рейс"}</button>
        <button type="button" class="btn ghost small" data-share-deal="${esc(share)}">Поделиться</button>
      </div></td>
    </tr>`;
  }).join("");
  $("#moreBtn").hidden = list.length <= view.shown;
  if (lastScanTime) {
    $("#summary").textContent = deals.length
      ? `Найдено ${deals.length} сделок (показано ${Math.min(list.length, view.shown)} из ${list.length}) · обновлено в ${lastScanTime.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`
      : `Обновлено в ${lastScanTime.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
  }
  $$("#dealsTable th").forEach(th => {
    th.classList.toggle("sorted", th.dataset.sort === view.sort);
    th.classList.toggle("asc", th.dataset.sort === view.sort && view.asc);
  });
}

/* ---------------------------------------------------------------- настройки */

function chipGroup(el, options, key, onChange) {
  el.innerHTML = options.map(([v, label]) =>
    `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${settings[key].includes(v)}">${esc(label)}</button>`).join("");
  el.addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    const raw = b.dataset.v, v = typeof options[0][0] === "number" ? +raw : raw;
    const set = new Set(settings[key]);
    set.has(v) ? set.delete(v) : set.add(v);
    settings[key] = options.map(o => o[0]).filter(o => set.has(o));
    b.setAttribute("aria-pressed", set.has(v));
    onChange();
  });
}

function saveSettings() {
  store.set("settings", settings);
  if (scanDiagnostic && !scanning && !deals.length) renderScanEmpty([]);
}

/* Переключатель премиума: меняет расчёт прибыли везде — в сделках, крафте и рейсе */
function setPremium(on) {
  settings.premium = !!on;
  saveSettings();
  applyPremium(deals);
  renderDeals();
  document.dispatchEvent(new Event("premiumchange"));
}

function initSettings() {
  chipGroup($("#catChips"), Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]]), "categories", saveSettings);
  chipGroup($("#tierChips"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers", saveSettings);
  chipGroup($("#enchChips"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants", saveSettings);
  chipGroup($("#qualChips"), [1, 2, 3, 4, 5].map(q => [q, QUALITY_RU[q]]), "qualities", saveSettings);
  const refilter = () => { saveSettings(); };
  chipGroup($("#fromChips"), CITIES.filter(c => c !== "Black Market").map(c => [c, CITY_RU[c]]), "from", refilter);
  chipGroup($("#toChips"), CITIES.map(c => [c, CITY_RU[c]]), "to", refilter);
  chipGroup($("#modeChips"), [["instant", "Сразу в заказ"], ["order", "Своим лотом"]], "modes", saveSettings);

  const nums = { minProfit: "#minProfit", minRoi: "#minRoi", maxBuy: "#maxBuy", maxAge: "#maxAge", maxRoi: "#maxRoi", minVolume: "#minVolume" };
  for (const [k, sel] of Object.entries(nums)) {
    const el = $(sel); el.value = settings[k];
    el.addEventListener("change", () => { settings[k] = Math.max(0, +el.value || 0); saveSettings(); if (k === "minVolume") renderDeals(); });
  }
  const so = $("#safeOnly"); so.checked = settings.safeOnly;
  so.addEventListener("change", () => { settings.safeOnly = so.checked; saveSettings(); });
  const pb = $("#premBtn");
  const syncPrem = () => { pb.setAttribute("aria-pressed", settings.premium); pb.title = settings.premium ? "Премиум включён: налог 4%. Нажми, чтобы считать без према (8%)" : "Без према: налог 8%. Нажми, чтобы считать с премом (4%)"; };
  pb.addEventListener("click", () => setPremium(!settings.premium));
  document.addEventListener("premiumchange", syncPrem);
  syncPrem();
  const srv = $("#server"); srv.value = settings.server;
  srv.addEventListener("change", event => {
    $("#buyIdeas").hidden = true;
    settings.server = srv.value;
    saveSettings();
    seenKeys.clear();
    deals = [];
    scanDiagnostic = null;
    incompleteScan = null;
    lastScanTime = null;
    $("#scanRetry").hidden = true;
    $("#scanDetails").textContent = "";
    $("#summary").textContent = "";
    $("#freshPanel").hidden = true;
    renderDeals();
    if (currentItem && !event.detail?.sharedItem) openItem(currentItem, undefined, false);
  });
  const am = $("#autoMinutes"); am.value = settings.autoMinutes;
  am.addEventListener("change", () => { settings.autoMinutes = +am.value; saveSettings(); setAuto(); });
  if (window.innerWidth < 720) $("#settingsPanel").open = false;
}

/* ---------------------------------------------------------------- поиск предмета */

function searchItems(query, limit = 12) {
  let q = query.toLowerCase().trim(), tier = null, ench = null, m;
  if ((m = /(?:^|\s)[tт]?(\d)\.(\d)(?=\s|$)/.exec(q))) { tier = +m[1]; ench = +m[2]; q = q.replace(m[0], " "); }
  else if ((m = /(?:^|\s)[tт](\d)(?=\s|$)/.exec(q))) { tier = +m[1]; q = q.replace(m[0], " "); }
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length && !tier) return [];
  const out = [];
  for (const [id, [ru, en]] of Object.entries(ITEMS)) {
    if (tier && tierOf(id) !== tier) continue;
    const e = enchOf(id);
    if (ench !== null ? e !== ench : e !== 0) continue;
    const hay = `${ru} ${en} ${id}`.toLowerCase();
    if (words.every(w => hay.includes(w))) { out.push(id); if (out.length >= limit) break; }
  }
  return out;
}

const marketGuides = new Set([
  "T4_BAG", "T4_CAPE", "T4_MOUNT_HORSE", "T4_MOUNT_OX", "T4_ORE",
  "T4_WOOD", "T4_HIDE", "T4_FIBER", "T4_ROCK", "T4_METALBAR",
]);
let priceRequest = 0, historyRequest = 0;
let quoteSnapshot = null;
let currentSharedDeal = null;
let currentItem = null, historyRange = 7, hiddenCities = new Set(store.get("hiddenCities", []));

function initPriceSearch() {
  const input = $("#itemSearch"), list = $("#itemList");
  let active = -1, results = [];
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; };
  const draw = () => {
    list.innerHTML = results.map((id, i) =>
      `<li role="option" data-id="${esc(id)}" aria-selected="${i === active}"><img loading="lazy" src="${icon(id, 1, 48)}" alt="">
       <span>${esc(nameOf(id))} <span class="muted">${tierLabel(id)}</span></span></li>`).join("");
    list.hidden = !results.length; input.setAttribute("aria-expanded", String(!!results.length));
  };
  input.addEventListener("input", () => { results = searchItems(input.value); active = -1; draw(); });
  input.addEventListener("keydown", e => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { active = Math.min(results.length - 1, active + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter") { const id = results[Math.max(0, active)]; if (id) { close(); openItem(id); } e.preventDefault(); }
    else if (e.key === "Escape") close();
  });
  list.addEventListener("mousedown", e => { const li = e.target.closest("li"); if (li) { e.preventDefault(); close(); openItem(li.dataset.id); } });
  input.addEventListener("blur", () => setTimeout(close, 100));

  document.addEventListener("premiumchange", () => {
    if (currentSharedDeal && quoteSnapshot) showSharedDeal(quoteSnapshot.raw);
  });
  $("#price-refresh").addEventListener("click", () => {
    if (currentItem) void loadItemQuotes(currentItem, +$("#priceQuality").value);
  });
  document.addEventListener("tabshown", event => {
    if (event.detail === "prices" && quoteSnapshot) renderItemQuotes(quoteSnapshot);
  });
  setInterval(() => {
    if (!document.hidden && !$("#tab-prices").hidden && quoteSnapshot) renderItemQuotes(quoteSnapshot);
  }, 60000);

  const qs = $("#priceQuality");
  qs.innerHTML = [1, 2, 3, 4, 5].map(q => `<option value="${q}">${QUALITY_RU[q]}</option>`).join("");
  qs.addEventListener("change", () => currentItem && openItem(currentItem, +qs.value));
  $$(".chart-head .pill").forEach(b => b.addEventListener("click", () => {
    $$(".chart-head .pill").forEach(x => x.classList.toggle("active", x === b));
    historyRange = +b.dataset.range;
    currentItem && loadHistory(currentItem, +qs.value);
  }));
}

async function openItem(id, quality, navigate = true, sharedDeal = null) {
  const q = [1, 2, 3, 4, 5].includes(quality) ? quality : +$("#priceQuality").value || 1;
  currentSharedDeal = sharedDeal;
  $("#sharedDeal").hidden = !sharedDeal;
  $("#priceQuality").value = q;
  currentItem = id;
  if (navigate && location.hash !== "#prices") location.hash = "#prices";
  $("#itemSearch").value = `${nameOf(id)} ${tierLabel(id)}`;
  $("#priceResult").hidden = false;
  $("#itemIcon").src = icon(id, q, 128);
  $("#itemName").textContent = `${nameOf(id)} ${tierLabel(id)}`;
  const guide = $("#marketGuide");
  guide.hidden = !!window.Capacitor || !marketGuides.has(id);
  if (!guide.hidden) guide.href = `/market/${id.toLowerCase()}/`;
  $("#itemId").textContent = `${id} · ${QUALITY_RU[q]}`;
  document.dispatchEvent(new CustomEvent("itemopened", { detail: { id, q } }));
  loadHistory(id, q);
  await loadItemQuotes(id, q);
}

// Only the route identity comes from a link; both prices come from this request.
function showSharedDeal(raw, failed = false) {
  const panel = $("#sharedDeal"), route = currentSharedDeal;
  panel.hidden = !route;
  if (!route) return;
  const en = LANG === "en";
  const { id, q, from, to, mode, server } = route;
  const ageLimit = Math.max(0, Number(settings.maxAge) || 0);
  const number = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });
  const serverName = trText($("#server").selectedOptions[0]?.textContent || server);
  const title = `${serverName}: ${trText(CITY_RU[from])} → ${trText(CITY_RU[to])} · ${mode === "instant"
    ? en ? "Sell to order" : "Продажа в заявку"
    : en ? "List for sale" : "Продажа своим лотом"}`;
  panel.setAttribute("role", "status");
  panel.setAttribute("aria-live", "polite");
  let message = failed
    ? en ? "Could not load prices. Try refreshing." : "Не удалось загрузить цены. Попробуй обновить."
    : en ? "Checking prices for this route…" : "Проверяю цены по маршруту…";
  if (raw) {
    const rows = raw.filter(row => row?.item_id === id);
    const deal = findDeals(rows, {
      from: [from], to: [to], modes: [mode], qualities: [q], blackMarketOnly: true,
      safeOnly: false, maxBuy: 0, maxAge: ageLimit, premium: settings.premium,
      minProfit: -Infinity, minRoi: -Infinity, maxRoi: Infinity,
    }).find(row => row.quality === q);
    if (!deal || deal.sell <= 0) {
      message = en ? `No fresh prices for this route (limit: ${number.format(ageLimit)} h).`
        : `Нет свежих цен по маршруту (лимит: ${number.format(ageLimit)} ч).`;
    } else {
      const age = hours => en
        ? hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min ago` : `${number.format(Math.round(hours * 10) / 10)} h ago`
        : `${ago(hours)} назад`;
      const premium = settings.premium ? en ? "with Premium" : "с премиумом" : en ? "without Premium" : "без премиума";
      const sale = deal.bmQ ? ` · ${en ? "Order quality" : "Качество заявки"}: ${trText(QUALITY_RU[deal.bmQ])}` : "";
      const risk = deal.risky ? en ? " Check the route risk before transporting." : " Проверь риск маршрута перед рейсом." : "";
      message = en
        ? `Buy ${fmt(deal.buy)} (${age(deal.buyAge)}) · Sell ${fmt(deal.sell)} (${age(deal.sellAge)})${sale} · Estimated profit per item: ${fmt(deal.profit)} (${premium}, before transport).${risk}`
        : `Покупка ${fmt(deal.buy)} (${age(deal.buyAge)}) · Продажа ${fmt(deal.sell)} (${age(deal.sellAge)})${sale} · Расчётная прибыль за штуку: ${fmt(deal.profit)} (${premium}, без перевозки).${risk}`;
    }
  }
  const text = `${title}. ${message}`;
  if (panel.textContent !== text) panel.textContent = text;
}

async function loadItemQuotes(id, q) {
  const request = ++priceRequest, server = settings.server, en = LANG === "en";
  const tb = $("#pricesTable tbody"), status = $("#price-quick-status");
  quoteSnapshot = null;
  showSharedDeal(null);
  $("#price-refresh").disabled = true;
  $("#price-quick-grid").hidden = true;
  $("#price-quick-note").hidden = true;
  $("#price-quick").setAttribute("aria-busy", "true");
  status.textContent = en ? "Loading quotes…" : "Загружаю котировки…";
  tb.innerHTML = `<tr><td colspan="3" class="muted">${en ? "Loading quotes…" : "Загружаю котировки…"}</td></tr>`;
  try {
    const qualities = currentSharedDeal?.to === "Black Market" ? Array.from({ length: q }, (_, i) => i + 1) : [q];
    const raw = await fetchPrices([id], qualities);
    if (request !== priceRequest || server !== settings.server) return;
    quoteSnapshot = { raw, id, q, server };
    renderItemQuotes(quoteSnapshot);
  } catch {
    if (request !== priceRequest || server !== settings.server) return;
    showSharedDeal(null, true);
    const message = en ? "Could not load quotes. Try refreshing." : "Не удалось загрузить котировки. Попробуй обновить.";
    status.textContent = message;
    tb.innerHTML = `<tr><td colspan="3" class="muted">${message}</td></tr>`;
  } finally {
    if (request === priceRequest) {
      $("#price-refresh").disabled = false;
      $("#price-quick").removeAttribute("aria-busy");
    }
  }
}

function renderItemQuotes({ raw, id, q, server }) {
  if (server !== settings.server || id !== currentItem || q !== +$("#priceQuality").value) return;
  const en = LANG === "en";
  showSharedDeal(raw);
  const { rows, buy, sell, ageLimit } = summarizeItemQuotes(raw, {
    id, quality: q, cities: CITIES, now: Date.now(), maxAge: settings.maxAge,
  });
  const locale = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });
  const age = quote => {
    if (quote.age === null) return en ? "Time unknown" : "Время неизвестно";
    const minutes = Math.floor(quote.age * 60);
    if (minutes < 1) return en ? "Less than a minute ago" : "Меньше минуты назад";
    const [value, unit] = minutes < 60 ? [minutes, "minute"] : quote.age < 48
      ? [Math.floor(quote.age), "hour"] : [Math.floor(quote.age / 24), "day"];
    return new Intl.RelativeTimeFormat(LOCALE, { style: "short" }).format(-value, unit);
  };
  const time = quote => {
    if (quote.at === null) return esc(age(quote));
    const date = new Date(quote.at);
    return `<time datetime="${date.toISOString()}" title="${esc(date.toLocaleString(LOCALE))}">${esc(age(quote))}</time>`;
  };
  const card = (side, quote, heading, explanation) => `<article class="price-quote-card" data-side="${side}" data-state="${quote ? "fresh" : "unavailable"}">
    <h4>${heading}</h4>
    ${quote ? `<div class="price-quote-city">${esc(CITY_RU[quote.city])}</div>
      <strong class="price-quote-value">${fmt(quote.quote.price)} <small>${en ? "silver" : "серебра"}</small></strong>
      <span class="price-quote-time">${time(quote.quote)} <small>${esc(new Date(quote.quote.at).toLocaleString(LOCALE, { dateStyle: "short", timeStyle: "short" }))}</small></span>
      ${RISKY.has(quote.city) ? `<small class="price-quote-risk">${en ? "Check route risk" : "Проверь риск маршрута"}</small>` : ""}`
    : `<strong class="price-quote-empty">${en ? "No recent data" : "Нет свежих данных"}</strong>`}
    <small class="muted">${explanation}</small>
  </article>`;
  const status = $("#price-quick-status");
  const rule = en ? `Quote age limit: ${locale.format(ageLimit)} h. Same limit as the market scan.`
    : `Лимит свежести: ${locale.format(ageLimit)} ч, как в настройках сканера.`;
  if (status.textContent !== rule) status.textContent = rule;
  const grid = $("#price-quick-grid");
  grid.innerHTML = card("buy", buy, en ? "Buy now" : "Купить сразу", en ? "Lowest sell listing" : "Самый дешёвый лот") +
    card("sell", sell, en ? "Sell now" : "Продать сразу", en ? "Highest buy order" : "Лучшая заявка на покупку");
  grid.hidden = false;
  $("#price-quick-note").hidden = !sell;
  const cell = (quote, best) => {
    if (!quote) return '<td class="num muted">—</td>';
    const warning = quote.age === null ? "" : !quote.fresh ? (en ? " · stale" : " · устарела") : "";
    return `<td class="num ${best ? "best" : ""}">${fmt(quote.price)}<div class="sub ${!quote.fresh ? "old" : ""}">${time(quote)}${warning}</div></td>`;
  };
  $("#pricesTable tbody").innerHTML = rows.length ? rows.map(row => `<tr>
    <td><span class="price-city-dot" style="--city-color:${CITY_COLOR[row.city]}" aria-hidden="true"></span>${esc(CITY_RU[row.city])}${RISKY.has(row.city) ? ' <span class="risk">⚠️</span>' : ""}</td>
    ${cell(row.ask, buy?.city === row.city)}${cell(row.bid, sell?.city === row.city)}</tr>`).join("")
    : `<tr><td colspan="3" class="muted">${en ? "No quotes for this item." : "Нет данных о ценах на этот предмет."}</td></tr>`;
}

/* ---------------------------------------------------------------- график истории */

let historyData = [];

async function loadHistory(id, q) {
  const request = ++historyRequest;
  const chart = $("#chart");
  chart.innerHTML = `<div class="chart-empty">Загружаю историю…</div>`;
  const scale = historyRange <= 7 ? 6 : 24;
  const from = new Date(Date.now() - historyRange * 864e5).toISOString().slice(0, 10);
  const url = `${API[settings.server]}/api/v2/stats/charts/${encodeURIComponent(id)}.json?locations=${encodeURIComponent(CITIES.join(","))}&qualities=${q}&time-scale=${scale}&date=${from}`;
  try {
    const raw = await getJSON(url);
    if (request !== historyRequest) return;
    const since = Date.now() - historyRange * 864e5;
    historyData = raw.filter(s => CITY_RU[s.location]).map(s => ({
      city: s.location,
      points: s.data.timestamps.map((t, i) => ({ t: parseDate(t).getTime(), v: s.data.prices_avg[i], n: s.data.item_count[i] }))
        .filter(p => p.t >= since && p.v > 0),
    })).filter(s => s.points.length);
    historyData.sort((a, b) => CITIES.indexOf(a.city) - CITIES.indexOf(b.city));
  } catch {
    if (request !== historyRequest) return;
    historyData = [];
  }
  drawLegend(); drawChart(); drawHistoryTable();
}

function drawLegend() {
  $("#legend").innerHTML = historyData.map(s =>
    `<button type="button" data-city="${esc(s.city)}" aria-pressed="${!hiddenCities.has(s.city)}"><span class="sw" style="background:${CITY_COLOR[s.city]}"></span>${CITY_RU[s.city]}</button>`).join("");
}

$("#legend").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const c = b.dataset.city;
  hiddenCities.has(c) ? hiddenCities.delete(c) : hiddenCities.add(c);
  store.set("hiddenCities", [...hiddenCities]);
  drawLegend(); drawChart();
});

function niceTicks(min, max, count = 4) {
  const span = max - min || max || 1;
  const step0 = span / count, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0);
  const lo = Math.floor(min / step) * step, ticks = [];
  for (let v = lo; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

function drawChart() {
  const el = $("#chart"), tip = $("#tooltip");
  const series = historyData.filter(s => !hiddenCities.has(s.city));
  if (!series.length) {
    el.innerHTML = `<div class="chart-empty">${historyData.length ? "Выбери хотя бы один город в легенде" : "Нет истории цен для этого предмета"}</div>`;
    return;
  }
  const W = el.clientWidth || 600, H = el.clientHeight || 300;
  const m = { l: 62, r: 14, t: 10, b: 26 };
  const all = series.flatMap(s => s.points);
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t));
  const vmin = Math.min(...all.map(p => p.v)), vmax = Math.max(...all.map(p => p.v));
  const ticks = niceTicks(Math.max(0, vmin - (vmax - vmin) * 0.1), vmax);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = t => m.l + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - m.l - m.r);
  const y = v => H - m.b - (v - y0) / (y1 - y0 || 1) * (H - m.t - m.b);

  const days = Math.max(1, Math.round((t1 - t0) / 864e5));
  const xticks = [];
  const stepDays = days <= 8 ? 1 : days <= 16 ? 2 : 5;
  const start = new Date(t0); start.setUTCHours(0, 0, 0, 0);
  for (let d = start.getTime() + 864e5; d <= t1; d += stepDays * 864e5) xticks.push(d);

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График средней цены по городам">`;
  for (const v of ticks) svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  for (const t of xticks) svg += `<text x="${x(t)}" y="${H - 6}" text-anchor="middle">${new Date(t).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })}</text>`;
  for (const s of series) {
    const d = s.points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    svg += `<path d="${d}" fill="none" stroke="${CITY_COLOR[s.city]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (s.points.length <= 3)  // одиночные точки без линии иначе не видны
      svg += s.points.map(p => `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="4" fill="${CITY_COLOR[s.city]}" stroke="var(--surface)" stroke-width="2"/>`).join("");
  }
  svg += `<line class="crosshair" id="xh" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/><g id="dots"></g>`;
  svg += `<rect id="hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/></svg>`;
  el.innerHTML = svg;

  const times = [...new Set(all.map(p => p.t))].sort((a, b) => a - b);
  const hit = $("#hit", el), xh = $("#xh", el), dots = $("#dots", el);
  const hide = () => { tip.hidden = true; xh.setAttribute("visibility", "hidden"); dots.innerHTML = ""; };
  const move = ev => {
    const rect = el.getBoundingClientRect();
    const px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    const tx = t0 + (px - m.l) / (W - m.l - m.r) * (t1 - t0);
    const t = times.reduce((a, b) => Math.abs(b - tx) < Math.abs(a - tx) ? b : a);
    const rows = series.map(s => ({ s, p: s.points.find(p => p.t === t) })).filter(r => r.p).sort((a, b) => b.p.v - a.p.v);
    if (!rows.length) return hide();
    xh.setAttribute("x1", x(t)); xh.setAttribute("x2", x(t)); xh.setAttribute("visibility", "visible");
    dots.innerHTML = rows.map(r => `<circle cx="${x(t)}" cy="${y(r.p.v)}" r="4.5" fill="${CITY_COLOR[r.s.city]}" stroke="var(--surface)" stroke-width="2"/>`).join("");
    const dt = new Date(t);
    tip.innerHTML = `<div class="t-date">${dt.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}${historyRange <= 7 ? ", " + dt.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : ""}</div>` +
      rows.map(r => `<div class="t-row"><span class="sw" style="background:${CITY_COLOR[r.s.city]}"></span>${CITY_RU[r.s.city]}<b>${fmt(r.p.v)}</b></div>`).join("");
    tip.hidden = false;
    const panel = el.parentElement.getBoundingClientRect();
    let left = rect.left - panel.left + x(t) + 14;
    if (left + tip.offsetWidth > panel.width - 8) left = rect.left - panel.left + x(t) - tip.offsetWidth - 14;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = (rect.top - panel.top + 10) + "px";
  };
  hit.addEventListener("mousemove", move);
  hit.addEventListener("touchmove", e => { move(e); e.preventDefault(); }, { passive: false });
  hit.addEventListener("touchstart", move, { passive: true });
  hit.addEventListener("mouseleave", hide);
}

function drawHistoryTable() {
  const t = $("#historyTable");
  if (!historyData.length) { t.innerHTML = ""; return; }
  const times = [...new Set(historyData.flatMap(s => s.points.map(p => p.t)))].sort((a, b) => b - a);
  const samples = historyData.map(series => new Map(series.points.map(p => [p.t, p.v])));
  const spread = historyData.map(series => {
    const prices = series.points.map(p => p.v).filter(v => Number.isFinite(v) && v > 0);
    if (prices.length < 2) return "—";
    const mean = prices.reduce((a,b) => a+b, 0) / prices.length;
    return (100 * Math.sqrt(prices.reduce((a,v) => a + (v - mean) ** 2, 0) / prices.length) / mean).toFixed(1) + "%";
  });
  const body = times.map(tm => {
    const prices = samples.map(city => city.get(tm));
    const valid = prices.filter(v => Number.isFinite(v) && v > 0);
    const low = Math.min(...valid), high = Math.max(...valid);
    const date = new Date(tm).toLocaleString(LOCALE, {day:"2-digit", month:"2-digit", hour: historyRange <= 7 ? "2-digit" : undefined, minute: historyRange <= 7 ? "2-digit" : undefined});
    return `<tr><td>${date}</td>${prices.map(v => {
      const color = high > low && v > 0 ? `background:rgba(190,147,48,${(0.08 + 0.32 * (v-low)/(high-low)).toFixed(2)})` : "";
      return `<td class="num" style="${color}">${v > 0 ? fmt(v) : "—"}</td>`;
    }).join("")}</tr>`;
  });
  t.innerHTML = `<caption>${LANG === "en" ? "Darker gold indicates a higher city price at the same time. CV is price dispersion relative to the mean." : "Чем насыщеннее золотой фон, тем выше цена города в этот момент. CV — разброс цен относительно среднего за период."}</caption><thead><tr><th>Дата</th>${historyData.map(s => `<th class="num">${CITY_RU[s.city]}</th>`).join("")}</tr></thead><tbody><tr><th>CV</th>${spread.map(v => `<td class="num">${v}</td>`).join("")}</tr>${body.join("")}</tbody>`;

}

let resizeT;
window.addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => historyData.length && drawChart(), 150); });

/* ---------------------------------------------------------------- навигация, тема */

function updateDealScope(scoped, favorite) {
  if (blackMarketScope === scoped && favoriteRouteScope?.from === favorite?.from && favoriteRouteScope?.to === favorite?.to) return;
  blackMarketScope = scoped;
  favoriteRouteScope = favorite;
  $("#favorite-route-active").hidden = !favorite;
  if (favorite) {
    const city = id => LANG === "en" ? id : CITY_RU[id];
    $("#favorite-route-active-title").textContent = city(favorite.from) + " → " + city(favorite.to);
    $("#favorite-route-risk").hidden = !RISKY.has(favorite.from) && !RISKY.has(favorite.to);
  }
  scanScopeVersion++;
  $("#black-market-mode").hidden = !scoped;
  $("#buyIdeasBtn").hidden = scoped || Boolean(favorite);
  $("#buyIdeas").hidden = true;
  $$("[data-standard-scan]").forEach(el => { el.hidden = scoped; });
  incompleteScan = scanDiagnostic = manualDeals = lastScanTime = null;
  deals = [];
  view.search = $("#dealSearch").value = "";
  view.shown = 100;
  view.preset = scoped ? "bm" : "all";
  $$(".results-head .pill").forEach(button => button.classList.toggle("active", button.dataset.preset === view.preset));
  $("#scanRetry").hidden = true;
  $("#scanDetails").textContent = "";
  $("#summary").textContent = "";
  $("#freshPanel").hidden = true;
  $("#progress").hidden = true;
  renderDeals();
}

function route() {
  const tab = (location.hash || "#dashboard").slice(1).split("/")[0];
  if (tab === "main-content") { document.getElementById("main-content")?.focus(); return; }
  const valid = tab === "deal" ? "prices" : document.getElementById("tab-" + tab) ? tab : "deals";
  $$(".page").forEach(p => p.hidden = p.id !== "tab-" + valid);
  updateDealScope(valid === "deals" && location.hash === "#deals/black-market",
    valid === "deals" ? favoriteRouteFromHash(location.hash, CITIES) : null);
  document.querySelectorAll(".tab").forEach(a => {
    const active = a.dataset.tab === valid;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const more = $("#mobile-more");
  const moreCurrent = Boolean(more.querySelector(".tab.active"));
  more.classList.toggle("current", moreCurrent);
  $("summary", more).setAttribute("aria-label", moreCurrent
    ? (LANG === "en" ? "More, contains current section" : "Ещё, здесь текущий раздел")
    : (LANG === "en" ? "More" : "Ещё"));
  if (valid === "deals") scanFunnel("opened");
  if (valid === "prices" && historyData.length) requestAnimationFrame(drawChart);
  document.dispatchEvent(new CustomEvent("tabshown", { detail: valid }));
  const anchor = (location.hash.split("/")[1] || "");
  if (valid === "my" && (anchor === "favorites" || anchor === "gold")) {
    requestAnimationFrame(() => { if (location.hash === "#my/" + anchor) focusScanSection($("#my-" + anchor)); });
  }
}

function initCompactNavigation() {
  const menu = $("#mobile-more"), summary = $("summary", menu);
  document.addEventListener("click", event => {
    const link = event.target.closest("header .tabs a, header a.brand, .mobile-terminal-nav a, .dashboard-shortcuts a");
    if (link && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
        /^#[a-z]+$/.test(link.getAttribute("href") || "")) window.scrollTo(0, 0);
    if (!menu.open) return;
    if (menu.contains(event.target) && !event.target.closest(".terminal-more-links a")) return;
    menu.open = false;
    if (menu.contains(event.target)) summary.focus({preventScroll:true});
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    if (menu.contains(document.activeElement)) summary.focus({preventScroll:true});
  });
  matchMedia("(max-width: 720px)").addEventListener("change", event => {
    if (!event.matches) menu.open = false;
  });
}

function initTheme() {
  const saved = store.get("theme", null);
  if (saved) document.documentElement.dataset.theme = saved;
  $("#themeBtn").addEventListener("click", () => {
    const cur = document.documentElement.dataset.theme ||
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.set("theme", next);
  });
}

function focusScanSection(target) {
  target.focus({preventScroll: true});
  target.scrollIntoView({block: "start"});
}

function initDealsUI() {
  if (matchMedia("(max-width: 720px)").matches) $("#settingsPanel").open = false;
  const lm = $("#liveMode");
  lm.addEventListener("change", () => setLive(lm.checked));
  initHelpBanner();
  $("#buyIdeasBtn").addEventListener("click", recommendPurchases);
  $("#scanBtn").addEventListener("click", () => scan(false, true));
  $("#autoScan").addEventListener("change", () => { setAuto(); if ($("#autoScan").checked && !deals.length) scan(); });
  const nb = $("#notifyBtn");
  if (!("Notification" in window)) nb.hidden = true;
  else {
    const upd = () => { nb.textContent = Notification.permission === "granted" ? "🔔 Уведомления включены" : "🔔 Включить уведомления"; nb.disabled = Notification.permission === "granted"; };
    upd();
    nb.addEventListener("click", async () => { await Notification.requestPermission(); upd(); });
  }
  $$(".results-head .pill").forEach(b => b.addEventListener("click", () => {
    $$(".results-head .pill").forEach(x => x.classList.toggle("active", x === b));
    view.preset = b.dataset.preset; view.shown = 100; renderDeals();
  }));
  $("#dealSearch").addEventListener("input", e => { view.search = e.target.value; view.shown = 100; renderDeals(); });
  $$("#dealsTable th[data-sort]").forEach(th => th.addEventListener("click", () => {
    const k = th.dataset.sort;
    if (view.sort === k) view.asc = !view.asc; else { view.sort = k; view.asc = ["name", "from", "to", "age"].includes(k); }
    renderDeals();
  }));
  $("#moreBtn").addEventListener("click", () => { view.shown += 100; renderDeals(); });
  $("#dealsTable").addEventListener("load", event => {
    if (event.target.matches(".deal-icon img")) event.target.parentElement.classList.add("image-ready");
  }, true);
  $("#dealsTable tbody").addEventListener("click", e => {
    const recheck = e.target.closest("[data-recheck-deal]");
    if (recheck) {
      const deal = deals.find(row => row.key === recheck.dataset.recheckDeal);
      if (deal) recheckDeal(deal, recheck);
      return;
    }
    const shoppingButton = e.target.closest("[data-shopping-deal]");
    if (shoppingButton) {
      const deal = deals.find(row => row.key === shoppingButton.dataset.shoppingDeal);
      if (!deal) return;
      addShoppingDeal(deal);
      if (manualDeals?.server === settings.server && manualDeals.rows.has(deal)) {
        const saved = shoppingRows().some(row => row.item === deal.item && row.quality === deal.quality &&
          row.from === deal.from && row.to === deal.to);
        if (saved) scanFunnel("added", manualDeals.session);
      }
      const shopping = $("#shopping");
      shopping.open = true;
      $("#shopping-status").textContent = LANG === "en"
        ? nameOf(deal.item) + " is in your shopping list."
        : nameOf(deal.item) + ": в списке закупки.";
      focusScanSection($("summary", shopping));
      return;
    }
    const transfer = e.target.closest("[data-route-deal]");
    if (transfer) {
      const deal = deals.find(row => row.key === transfer.dataset.routeDeal);
      if (!deal) return;
      if (rs.from !== deal.from || rs.to !== deal.to) selectPair(deal.from, deal.to);
      routeDeals = [deal, ...routeDeals.filter(row => pkey(row) !== pkey(deal))];
      routeExcluded.delete(pkey(deal));
      drawRoute();
      location.hash = "#route";
      return;
    }
    const share = e.target.closest("[data-share-deal]");
    if (share) {
      share.dataset.label ||= share.textContent;
      copyLink(sharedUrl("deal", share.dataset.shareDeal), share);
      return;
    }
    if (e.target.closest(".deal-confidence")) return;
    const tr = e.target.closest("tr[data-item]"); if (tr) openItem(tr.dataset.item, +tr.dataset.q);
  });
}

/* Установка как приложение (PWA) */
function initPwa() {
  if (window.Capacitor) return;  // внутри Android-приложения всё и так лежит на телефоне
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => { /* без офлайна тоже работает */ });
  }
  let deferred = null;
  const btn = $("#installBtn");
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; btn.hidden = false; });
  btn.addEventListener("click", async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null; btn.hidden = true;
  });
  window.addEventListener("appinstalled", () => { btn.hidden = true; });
}

(async function init() {
  initTheme();
  initCompactNavigation();
  initPwa();
  window.addEventListener("hashchange", route);
  route();
  initSettings();
  initDealsUI();
  renderScanEmpty([]);
  try {
    await loadItems();
  } catch {
    $("#summary").textContent = "Не удалось загрузить список предметов (items.json). Открой сайт через веб-сервер, а не как файл.";
    return;
  }
  initPriceSearch();
  document.dispatchEvent(new Event("itemsready"));
})();

document.getElementById("scanRetry").addEventListener("click", () => scan(true, true));
