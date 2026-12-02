"use strict";
/* Калькулятор крафта и рефайна. Использует общие функции из app.js */

let RECIPES = null, WEIGHTS = {};
const CRAFT_GROUPS = {
  weapons: ["Оружие", ["weapons"]],
  armor: ["Броня", ["head", "armors", "shoes"]],
  offhands: ["Вторая рука", ["offhands"]],
  bags: ["Сумки и плащи", ["bags", "capes"]],
  refining: ["Рефайн", ["crafting"]],
  consumables: ["Зелья и еда", ["consumables"]],
  gathering: ["Инструменты и снаряжение сборщика", ["gathering"]],
  mounts: ["Маунты", ["mounts"]],
};
// Бонусы городов (по данным на конец 2026; разработчики иногда их меняют — проверь в игре)
const REFINE_CITY = { wood: "Fort Sterling", fiber: "Lymhurst", rock: "Bridgewatch", hide: "Martlock", ore: "Thetford" };
const CRAFT_CITY = {
  axe: "Martlock", quarterstaff: "Martlock", froststaff: "Martlock", plate_shoes: "Martlock", offhand: "Martlock",
  crossbow: "Bridgewatch", dagger: "Bridgewatch", cursestaff: "Bridgewatch", plate_armor: "Bridgewatch", cloth_shoes: "Bridgewatch",
  sword: "Lymhurst", bow: "Lymhurst", arcanestaff: "Lymhurst", leather_helmet: "Lymhurst", leather_shoes: "Lymhurst",
  hammer: "Fort Sterling", spear: "Fort Sterling", holystaff: "Fort Sterling", plate_helmet: "Fort Sterling", cloth_armor: "Fort Sterling",
  mace: "Thetford", naturestaff: "Thetford", firestaff: "Thetford", leather_armor: "Thetford", cloth_helmet: "Thetford",
  knuckles: "Caerleon", gatherergear: "Caerleon", tools: "Caerleon", food: "Caerleon",
  shapeshifterstaff: "Brecilien", potion: "Brecilien", cape: "Brecilien", bag: "Brecilien",
};
const MARKET_CITIES = CITIES.filter(c => c !== "Black Market");

const CRAFT_DEFAULTS = {
  groups: ["weapons", "armor"], tiers: [4, 5, 6], enchants: [0, 1],
  resCity: "cheapest", resBuy: "instant", sellCity: "best", sellMode: "order",
  fee: 300, daily: 0, focusRed: 0, maxAge: 24, craftCity: "bonus", focus: false, minVol: 1, realistic: true,
};
let cs = { ...CRAFT_DEFAULTS, ...store.get("craftSettings", {}) };
let craftStats = new Map(), craftChecked = new Set();
let craftMarket = null;
let craftRows = [], craftPrices = null, craftLastProducts = [], craftView = { sort: "profit", search: "", shown: 100 };

const saveCs = () => { store.set("craftSettings", cs); updateRrrNote(); document.dispatchEvent(new Event("craftsettings")); };

async function loadRecipes() {
  if (RECIPES) return;
  const r = await fetch("recipes.json");
  const d = await r.json();
  RECIPES = d.recipes; WEIGHTS = d.weights;
}

/* ---------------------------------------------------------------- формулы */

function bestCity(rec) {
  return rec.g === "crafting" ? REFINE_CITY[rec.c] : CRAFT_CITY[rec.c];
}
/* Бонус есть, если крафтишь в городе, который специализируется на этом предмете */
function hasBonus(rec, s) {
  const c = s.craftCity || "bonus";
  return c === "bonus" ? !!bestCity(rec) : c === bestCity(rec);
}
function returnRate(rec, s, focus) {
  const bonus = 18 + (hasBonus(rec, s) ? (rec.g === "crafting" ? 40 : 15) : 0) + (focus ? 59 : 0) + (+s.daily || 0);
  return 1 - 1 / (1 + bonus / 100);
}
function stationFee(rec, s) { return rec.v * 0.1125 * s.fee / 100 + (rec.s || 0); }
function focusCost(rec, s) { return rec.f * (1 - (s.focusRed || 0) / 100); }

/* Цена из таблицы: price map id -> city -> запись API */
function freshPrice(p, key, dateKey, maxAge, now) {
  if (!p || !p[key]) return null;
  const d = parseDate(p[dateKey]);
  if (!d || (now - d) / 36e5 > maxAge) return null;
  return p[key];
}
function resourcePrice(id, pm, s, now = new Date()) {
  const cities = s.resCity === "cheapest" ? MARKET_CITIES : [s.resCity];
  let best = null;
  for (const c of cities) {
    const p = pm[id] && pm[id][c];
    let v = s.resBuy === "order" ? freshPrice(p, "buy_price_max", "buy_price_max_date", s.maxAge, now) : freshPrice(p, "sell_price_min", "sell_price_min_date", s.maxAge, now);
    if (v && s.resBuy === "order") v += 1;
    if (v && (!best || v < best.price)) best = { price: v, city: c };
  }
  return best;
}
function sellPrice(id, pm, s, now = new Date()) {
  const tax = settings.premium ? 0.04 : 0.08;
  const cities = s.sellCity === "best" ? CITIES : [s.sellCity];
  let best = null;
  for (const c of cities) {
    const p = pm[id] && pm[id][c];
    let gross = null, net = null;
    if (s.sellMode === "instant" || c === "Black Market") {
      gross = freshPrice(p, "buy_price_max", "buy_price_max_date", s.maxAge, now);
      net = gross && gross * (1 - tax);
    } else {
      const so = freshPrice(p, "sell_price_min", "sell_price_min_date", s.maxAge, now);
      gross = so && so - 1;
      net = gross && gross * (1 - tax - SETUP_FEE);
    }
    if (net && (!best || net > best.net)) best = { gross, net, city: c };
  }
  return best;
}

/* Цепочка «сырьё → рефайн»: если отрефайнить ресурс самому дешевле, чем купить, берём свою себестоимость.
   Возвращает {price, city} — city === "own", если выгоднее рефайнить самому. */
function chainCost(rid, pm, s, now = new Date(), depth = 0) {
  const market = resourcePrice(rid, pm, s, now);
  const rec = RECIPES[rid];
  if (!s.chain || !rec || rec.g !== "crafting" || depth > 4) return market;
  const rrr = returnRate(rec, s, s.focus);
  let sum = 0;
  for (const [cid, cnt, ret] of rec.r) {
    const c = chainCost(cid, pm, s, now, depth + 1);
    if (!c) return market;
    sum += c.price * cnt * (ret ? 1 - rrr : 1);
  }
  const own = (sum + stationFee(rec, s)) / (rec.a || 1);
  return !market || own < market.price ? { price: own, city: "own" } : market;
}
/* Все ресурсы, нужные для цепочки рефайна (сырьё и ресурсы тиром ниже) */
function chainInputs(ids, depth = 0) {
  const out = new Set(ids);
  if (depth > 4) return out;
  for (const id of ids) {
    const rec = RECIPES[id];
    if (rec && rec.g === "crafting") chainInputs(rec.r.map(x => x[0]), depth + 1).forEach(x => out.add(x));
  }
  return out;
}
const cityLabel = c => c === "own" ? "рефайн сам" : CITY_RU[c];

/* Полный расчёт одного рецепта. prices: id -> цена за штуку (уже выбранная) */
function craftCalc(rec, resPrices, sell, s) {
  const rrrNow = returnRate(rec, s, s.focus), rrr0 = returnRate(rec, s, false), rrrF = returnRate(rec, s, true);
  let raw = 0, returnable = 0;
  for (const [id, cnt, ret] of rec.r) {
    const v = resPrices[id] * cnt;
    raw += v; if (ret) returnable += v;
  }
  const fee = stationFee(rec, s);
  const cost = raw - returnable * rrrNow + fee;
  const revenue = sell * rec.a;
  const profit = revenue - cost;
  const fc = focusCost(rec, s);
  const spf = fc > 0 ? returnable * (rrrF - rrr0) / fc : 0;
  return { raw, returned: returnable * rrrNow, fee, cost, revenue, profit, roi: cost > 0 ? profit / cost * 100 : 0, spf, rrr: rrrNow, focus: fc };
}

/* ---------------------------------------------------------------- массовый расчёт */

function craftProducts() {
  const groups = new Set(cs.groups.flatMap(g => CRAFT_GROUPS[g][1]));
  const tiers = new Set(cs.tiers), ench = new Set(cs.enchants);
  return Object.keys(RECIPES).filter(id => {
    const r = RECIPES[id];
    return groups.has(r.g) && tiers.has(tierOf(id)) && ench.has(enchOf(id));
  });
}

function toPriceMap(list) {
  const pm = {};
  for (const p of list) {
    if (p.quality !== 1 && p.quality !== undefined) continue;
    (pm[p.item_id] = pm[p.item_id] || {})[p.city] = p;
  }
  return pm;
}

async function craftScan() {
  const server = settings.server;
  const btn = $("#craftScanBtn"), prog = $("#craftProgress");
  if (!cs.groups.length || !cs.tiers.length || !cs.enchants.length) { alert("Выбери, что крафтим, тир и зачарование."); return; }
  btn.disabled = true; btn.textContent = "Считаю…"; prog.hidden = false;
  const setProg = (txt, d, t) => { $(".progress-bar", prog).style.width = (d / t * 100) + "%"; $(".progress-text", prog).textContent = `${txt} ${d} из ${t}`; };
  try {
    await loadRecipes();
    const products = craftProducts();
    let resources = [...new Set(products.flatMap(id => RECIPES[id].r.map(x => x[0])))];
    if (cs.chain) resources = [...chainInputs(resources)];
    const all = [...new Set([...products, ...resources])];
    const prices = await fetchPrices(all, [1], (d, t) => setProg("Загружаю цены…", d, t));
    if (server !== settings.server) return;
    craftMarket = { server, at: Date.now() };
    craftPrices = toPriceMap(prices);
    craftLastProducts = products;
    craftRows = computeCraftRows(products);
    const check = craftRows.filter(r => r.calc.profit > 0).sort((a, b) => b.calc.profit - a.calc.profit).slice(0, 1500);
    craftStats = await fetchHistoryStats([...new Set(check.map(r => r.id))], [1], 7, (d, t) => setProg("Проверяю объёмы продаж…", d, t));
    craftChecked = new Set(check.map(r => r.id));
    applyStats(craftRows);
    craftView.shown = 100;
    renderCraft();
  } catch (e) {
    $("#craftSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Посчитать"; prog.hidden = true;
  }
}

function computeCraftRows(products) {
  const now = new Date(), rows = [];
  let missing = 0;
  for (const id of products) {
    const rec = RECIPES[id];
    const rp = {}, rc = {};
    let ok = true;
    for (const [rid] of rec.r) {
      const p = chainCost(rid, craftPrices, cs, now);
      if (!p) { ok = false; break; }
      rp[rid] = p.price; rc[rid] = p.city;
    }
    const sell = ok && sellPrice(id, craftPrices, cs, now);
    if (!ok || !sell) { missing++; continue; }
    const calc = craftCalc(rec, rp, sell.net, cs);
    const mode = sell.city === "Black Market" ? "instant" : cs.sellMode;
    const alt = craftCalc(rec, rp, netSell(sell.gross, mode, !settings.premium), cs);
    rows.push({ id, rec, rp, rc, sell, calc, alt });
  }
  rows.missing = missing;
  return rows;
}

/* объём продаж и проверка «реальности» цены продажи по истории за неделю */
function applyStats(rows) {
  for (const r of rows) {
    const st = craftStats.get(`${r.id}|1|${r.sell.city}`);
    r.vol = st ? st.perDay : (craftChecked.has(r.id) ? 0 : null);
    r.avg = st ? st.avg : 0;
    r.unreal = !!(r.avg && r.sell.gross > r.avg * 1.5);
  }
}

function renderCraft() {
  const q = craftView.search.trim().toLowerCase();
  const key = { profit: r => r.calc.profit, roi: r => r.calc.roi, spf: r => r.calc.spf, vol: r => r.vol ?? -1 }[craftView.sort];
  let hidden = 0;
  let list = craftRows.filter(r => {
    if (!(r.calc.profit > 0 || craftView.sort === "spf")) return false;
    if ((cs.realistic && r.unreal) || (cs.minVol > 0 && r.vol != null && r.vol < cs.minVol)) { hidden++; return false; }
    return true;
  });
  if (q) list = list.filter(r => `${nameOf(r.id)} ${(ITEMS[r.id] || [])[1] || ""} ${r.id}`.toLowerCase().includes(q));
  list.sort((a, b) => key(b) - key(a));
  $("#craftEmpty").hidden = list.length > 0;
  if (!list.length) $("#craftEmpty").innerHTML = craftRows.length || craftRows.missing
    ? "<p>Прибыльного крафта с такими настройками не нашлось. Попробуй включить фокус, бонус города или увеличить срок свежести цен.</p>"
    : "<p>Выбери, что крафтишь, и нажми <b>«Посчитать»</b>.</p>";
  $("#craftTable tbody").innerHTML = list.slice(0, craftView.shown).map(r => {
    const c = r.calc, city = bestCity(r.rec);
    const resCities = [...new Set(Object.values(r.rc))].map(cityLabel).join(", ");
    return `<tr data-id="${esc(r.id)}">
      <td><div class="item-cell"><img loading="lazy" src="${icon(r.id)}" alt="">
        <div><div class="item-name">${esc(nameOf(r.id))}${r.rec.a > 1 ? ` <span class="tag">×${r.rec.a}</span>` : ""}</div>
        <div class="sub">${tierLabel(r.id)}${city ? ` · бонус: ${CITY_RU[city]}` : ""}${hasBonus(r.rec, cs) ? "" : " · без бонуса"}</div></div></div></td>
      <td data-label="Себестоимость" class="num">${fmt(c.cost)}<div class="sub">ресурсы: ${esc(resCities)}</div></td>
      <td data-label="Продажа" class="num">${fmt(r.sell.gross * r.rec.a)}<div class="sub">${CITY_RU[r.sell.city]}</div></td>
      <td data-label="Прибыль" class="num"><span class="${c.profit > 0 ? "profit" : "risk"}">${c.profit > 0 ? "+" : ""}${fmt(c.profit)}</span>${altProfitLine(r.alt.profit)}${r.unreal ? `<div class="risk" title="Средняя цена продажи за неделю: ${fmt(r.avg)}">❗ цена выше обычной</div>` : ""}</td>
      <td data-label="Доходность" class="num">${Math.round(c.roi)}%</td>
      <td data-label="Серебро/фокус" class="num">${c.spf ? c.spf.toFixed(1).replace(".", ",") : "—"}</td>
      <td data-label="Продаж в день" class="num">${r.vol == null ? '<span class="muted">—</span>' : r.vol >= 10 ? Math.round(r.vol) : r.vol.toFixed(1).replace(".", ",")}</td>
    </tr>`;
  }).join("");
  $("#craftMore").hidden = list.length <= craftView.shown;
  const prof = craftRows.filter(r => r.calc.profit > 0).length;
  $("#craftSummary").textContent = craftRows.length || craftRows.missing
    ? `Посчитано ${craftRows.length} рецептов, прибыльных: ${prof}${hidden ? ` · скрыто ненадёжных: ${hidden} (редко продаются или цена завышена)` : ""}${craftRows.missing ? ` · без свежих цен: ${craftRows.missing}` : ""}. Цены — для обычного качества.`
    : "";
}

/* ---------------------------------------------------------------- подробный расчёт */

let calcState = null;

async function openCalc(id) {
  await loadRecipes();
  const rec = RECIPES[id]; if (!rec) return;
  $("#calcSearch").value = `${nameOf(id)} ${tierLabel(id)}`;
  $("#calcBody").hidden = false;
  $("#calcIcon").src = icon(id, 1, 128);
  $("#calcName").textContent = `${nameOf(id)} ${tierLabel(id)}`;
  const city = bestCity(rec);
  $("#calcHint").textContent = (city ? `Бонус крафта: ${CITY_RU[city]}` : "Без городского бонуса") + (rec.a > 1 ? ` · за один крафт получаешь ${rec.a} шт.` : "");
  calcState = { id, rec, res: {}, sell: 0, sellCity: "" };
  $("#calcTable").innerHTML = `<tbody><tr><td class="muted">Загружаю цены…</td></tr></tbody>`;
  $("#calcPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  let pm = craftPrices;
  const need = [id, ...(cs.chain ? chainInputs(rec.r.map(x => x[0])) : rec.r.map(x => x[0]))];
  if (!pm || need.some(x => !pm[x])) {
    try { pm = { ...(pm || {}), ...toPriceMap(await fetchPrices(need, [1])) }; } catch { pm = pm || {}; }
  }
  calcState.pm = pm;
  calcPrices();
  drawCalc();
}

/* Подставить цены под выбранные города (пользовательские правки цен сбрасываются) */
function calcPrices() {
  const { rec, id, pm } = calcState;
  calcState.resCity = {};
  for (const [rid] of rec.r) {
    const p = chainCost(rid, pm, { ...cs, maxAge: 168 });
    calcState.res[rid] = p ? p.price : 0;
    calcState.resCity[rid] = p ? p.city : "";
  }
  const sp = sellPrice(id, pm, { ...cs, maxAge: 168 });
  calcState.sell = sp ? Math.round(sp.gross) : 0;
  calcState.sellCity = sp ? sp.city : "";
  const city = bestCity(rec);
  $("#calcHint").textContent = (city ? `Бонус крафта: ${CITY_RU[city]}` : "Без городского бонуса") +
    (hasBonus(rec, cs) ? " · ✅ бонус учтён" : city ? " · ❌ ты крафтишь не там — бонуса нет" : "") +
    (rec.a > 1 ? ` · за один крафт получаешь ${rec.a} шт.` : "");
}

function drawCalc() {
  const { rec, res } = calcState;
  const qty = Math.max(1, +$("#calcQty").value || 1);
  const rrr = returnRate(rec, cs, cs.focus);
  $("#calcTable").innerHTML = `<thead><tr><th>Ресурс</th><th class="num">Нужно</th><th class="num">Вернётся ≈</th><th class="num">Цена за шт.</th><th class="num">Сумма</th></tr></thead><tbody>` +
    rec.r.map(([rid, cnt, ret]) => {
      const total = cnt * qty, back = ret ? Math.floor(total * rrr) : 0;
      return `<tr><td><div class="item-cell"><img loading="lazy" src="${icon(rid, 1, 48)}" alt="" style="width:32px;height:32px">
        <div>${esc(nameOf(rid))} <span class="muted">${tierLabel(rid)}</span><div class="sub">${calcState.resCity && calcState.resCity[rid] ? cityLabel(calcState.resCity[rid]) : "нет цены — впиши"}${ret ? "" : " · не возвращается"}</div></div></div></td>
        <td class="num">${fmt(total)}</td><td class="num">${back ? fmt(back) : "—"}</td>
        <td class="num"><input class="price-input" type="number" min="0" data-res="${esc(rid)}" value="${res[rid] || ""}" placeholder="нет цены"></td>
        <td class="num">${fmt((res[rid] || 0) * total)}</td></tr>`;
    }).join("") +
    `<tr><td colspan="3"><b>Цена продажи за шт.</b> <span class="muted">${calcState.sellCity ? CITY_RU[calcState.sellCity] + ", " : ""}${cs.sellMode === "instant" ? "сразу в заказ" : "своим лотом"}</span></td>
      <td class="num"><input class="price-input" type="number" min="0" id="calcSell" value="${calcState.sell || ""}" placeholder="нет цены"></td><td></td></tr></tbody>`;
  calcResult();
}

function calcResult() {
  const { rec, res } = calcState;
  const qty = Math.max(1, +$("#calcQty").value || 1);
  const mode = calcState.sellCity === "Black Market" ? "instant" : cs.sellMode;
  const c = craftCalc(rec, res, netSell(calcState.sell, mode, settings.premium), cs);
  const alt = craftCalc(rec, res, netSell(calcState.sell, mode, !settings.premium), cs);
  const missing = rec.r.some(([rid]) => !res[rid]) || !calcState.sell;
  const st = (k, v, cls = "") => `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div></div>`;
  const stock = store.get("inventoryLines", []);
  let cash = c.fee * qty, ownedNet = 0, replacement = 0, cashKnown = true, saleKnown = true;
  const en = LANG === "en";
  const shopping = rec.r.map(([id, count, returns]) => {
    const need = count * qty;
    const have = Math.min(need, (Array.isArray(stock) ? stock : []).reduce((n,line) =>
      n + (line?.id === id && line.quality === 1 && Number.isSafeInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0), 0));
    const gap = need - have;
    const used = have * (returns ? 1 - c.rrr : 1);
    const offer = sellPrice(id, calcState.pm || {}, {...cs, sellMode:"instant", maxAge:cs.maxAge});
    const purchase = calcState.resCity?.[id] === "own"
      ? resourcePrice(id, calcState.pm || {}, cs)?.price : res[id];
    if (gap && !purchase) cashKnown = false;
    if (used && !offer) saleKnown = false;
    cash += gap * (purchase || 0);
    replacement += used * (res[id] || 0);
    if (offer) ownedNet += used * offer.net;
    return `<li>${esc(nameOf(id))} · ${en ? "need / owned / short" : "нужно / есть / докупить"}: ${need} / ${have} / ${gap}</li>`;
  }).join("");
  $("#inventoryCraft").innerHTML = `<h3>${en ? "Inventory shopping list" : "Дозакупка из инвентаря"}</h3><ul>${shopping}</ul>
    <p>${en ? "Upfront cost including station" : "Нужно серебра до возврата ресурсов, включая станцию"}: ${cashKnown ? fmt(cash) : "—"}</p>
    <p>${en ? "Crafting gain over selling consumed stock" : "Выгода крафта относительно продажи расходуемых запасов"}: ${!missing && saleKnown ? fmt(c.profit * qty + replacement - ownedNet) : "—"}</p>`;
  $("#calcResult").innerHTML =
    (missing ? `<div class="stat" style="grid-column:1/-1"><div class="k">⚠️ Для некоторых позиций нет свежей цены — впиши её вручную.</div></div>` : "") +
    st("Ресурсы", fmt(c.raw * qty)) +
    st(`Вернётся (${(c.rrr * 100).toFixed(1).replace(".", ",")}%)`, "−" + fmt(c.returned * qty)) +
    st("Налог станции", fmt(c.fee * qty)) +
    st("Себестоимость", fmt(c.cost * qty)) +
    st(`Выручка (${fmt(rec.a * qty)} шт.)`, fmt(c.revenue * qty)) +
    st(settings.premium ? "Прибыль с премом" : "Прибыль без према", (c.profit >= 0 ? "+" : "") + fmt(c.profit * qty), c.profit >= 0 ? "good" : "bad") +
    st(settings.premium ? "Без према было бы" : "С премом было бы", (alt.profit >= 0 ? "+" : "") + fmt(alt.profit * qty), alt.profit >= 0 ? "good" : "bad") +
    st("Доходность", Math.round(c.roi) + "%", c.profit >= 0 ? "good" : "bad") +
    st(cs.focus ? "Нужно фокуса" : "Фокус (если включить)", fmt(c.focus * qty)) +
    st("Серебро за 1 фокус", c.spf ? c.spf.toFixed(1).replace(".", ",") : "—");
}

/* ---------------------------------------------------------------- интерфейс */

function csChips(el, options, key) {
  el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${cs[key].includes(v)}">${esc(l)}</button>`).join("");
  el.addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
    const set = new Set(cs[key]); set.has(v) ? set.delete(v) : set.add(v);
    cs[key] = options.map(o => o[0]).filter(o => set.has(o));
    b.setAttribute("aria-pressed", set.has(v)); saveCs();
  });
}

function updateRrrNote() {
  const pct = (g, b) => (returnRate({ g, c: b ? "sword" : "" , _b: b }, { ...cs, craftCity: b ? "bonus" : "none" }, cs.focus) * 100).toFixed(1).replace(".", ",");
  const where = cs.craftCity === "bonus" ? "в городе с бонусом" : `в городе ${CITY_RU[cs.craftCity] || ""} (бонус только для его специализации)`;
  $("#cRrr").textContent = `${where}: крафт ${pct("weapons", true)}% с бонусом / ${pct("weapons", false)}% без, рефайн ${(returnRate({ g: "crafting", c: "wood" }, { ...cs, craftCity: "bonus" }, cs.focus) * 100).toFixed(1).replace(".", ",")}% с бонусом`;
}

function recomputeCraft() {
  if (craftPrices && craftLastProducts.length) {  // пересчёт без новой загрузки цен
    craftRows = computeCraftRows(craftLastProducts);
    applyStats(craftRows);
    renderCraft();
  }
  if (calcState && calcState.pm) calcPrices();
  if (calcState) drawCalc();
}

function initCraft() {
  csChips($("#cGroups"), Object.entries(CRAFT_GROUPS).map(([k, v]) => [k, v[0]]), "groups");
  csChips($("#cTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  csChips($("#cEnch"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants");
  $("#cResCity").innerHTML = `<option value="cheapest">Где дешевле</option>` + MARKET_CITIES.map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  $("#cSellCity").innerHTML = `<option value="best">Где дороже</option>` + CITIES.map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  const craftOpts = `<option value="bonus">В городе с бонусом для каждого предмета</option>` + MARKET_CITIES.map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  $("#cCraftCity").innerHTML = craftOpts;
  $("#calcCraftCity").innerHTML = craftOpts.replace("В городе с бонусом для каждого предмета", "В городе с бонусом");
  $("#calcResCity").innerHTML = $("#cResCity").innerHTML;
  $("#calcSellCity").innerHTML = $("#cSellCity").innerHTML;
  const binds = { cResCity: "resCity", cResBuy: "resBuy", cSellCity: "sellCity", cSellMode: "sellMode", cDaily: "daily", cCraftCity: "craftCity" };
  /* Селекты в подробном расчёте — те же настройки, что и в панели: меняешь в одном месте, меняется везде */
  const calcBinds = { calcResCity: ["resCity", "cResCity"], calcCraftCity: ["craftCity", "cCraftCity"], calcSellCity: ["sellCity", "cSellCity"], calcSellMode: ["sellMode", "cSellMode"], calcFocus: ["focus", "cFocus"], calcChain: ["chain", "cChain"] };
  const syncCalcSelects = () => {
    for (const [elId, [k]] of Object.entries(calcBinds)) $("#" + elId).value = (k === "focus" || k === "chain") ? (cs[k] ? "1" : "0") : cs[k];
  };
  for (const [elId, [k, panelId]] of Object.entries(calcBinds)) {
    $("#" + elId).addEventListener("change", e => {
      cs[k] = (k === "focus" || k === "chain") ? e.target.value === "1" : e.target.value;
      const pe = $("#" + panelId);
      if (k === "focus" || k === "chain") pe.checked = cs[k]; else pe.value = cs[k];
      saveCs();
      if (calcState && k === "chain") openCalc(calcState.id);   // для цепочки нужны цены сырья — подгрузим
      else if (calcState && calcState.pm) { calcPrices(); drawCalc(); }
      recomputeCraft();
    });
  }
  syncCalcSelects();
  document.addEventListener("craftsettings", syncCalcSelects);
  document.addEventListener("premiumchange", () => recomputeCraft());
  for (const [elId, k] of Object.entries(binds)) {
    const el = $("#" + elId); el.value = cs[k];
    el.addEventListener("change", () => { cs[k] = k === "daily" ? +el.value : el.value; saveCs(); recomputeCraft(); });
  }
  for (const [elId, k] of Object.entries({ cFee: "fee", cFocusRed: "focusRed", cMaxAge: "maxAge", cMinVol: "minVol" })) {
    const el = $("#" + elId); el.value = cs[k];
    el.addEventListener("change", () => { cs[k] = Math.max(0, +el.value || 0); saveCs(); recomputeCraft(); });
  }
  for (const [elId, k] of Object.entries({ cFocus: "focus", cRealistic: "realistic", cChain: "chain" })) {
    const el = $("#" + elId); el.checked = cs[k];
    el.addEventListener("change", () => { cs[k] = el.checked; saveCs(); recomputeCraft(); });
  }
  updateRrrNote();
  if (window.innerWidth < 720) $("#craftPanel").open = false;

  $("#craftScanBtn").addEventListener("click", craftScan);
  $$("[data-csort]").forEach(b => b.addEventListener("click", () => {
    $$("[data-csort]").forEach(x => x.classList.toggle("active", x === b));
    craftView.sort = b.dataset.csort; craftView.shown = 100; renderCraft();
  }));
  $("#craftSearch").addEventListener("input", e => { craftView.search = e.target.value; craftView.shown = 100; renderCraft(); });
  $("#craftMore").addEventListener("click", () => { craftView.shown += 100; renderCraft(); });
  $("#craftTable tbody").addEventListener("click", e => { const tr = e.target.closest("tr"); if (tr) openCalc(tr.dataset.id); });

  $("#calcQty").addEventListener("input", () => calcState && drawCalc());
  $("#calcTable").addEventListener("input", e => {
    const t = e.target; if (!calcState || !t.matches("input")) return;
    if (t.id === "calcSell") calcState.sell = +t.value || 0; else calcState.res[t.dataset.res] = +t.value || 0;
    const row = t.closest("tr");
    if (t.dataset.res) {
      const cnt = calcState.rec.r.find(x => x[0] === t.dataset.res)[1] * Math.max(1, +$("#calcQty").value || 1);
      row.lastElementChild.textContent = fmt((+t.value || 0) * cnt);
    }
    calcResult();
  });
  loadRecipes().catch(() => {});   // база рецептов нужна подсказкам калькулятора сразу
  attachCombo($("#calcSearch"), $("#calcList"), q => { if (!RECIPES) return []; return searchItems(q, 60).filter(id => RECIPES[id]).slice(0, 12); }, openCalc);
}

/* Выпадающий поиск — общий для калькулятора и отслеживания */
function attachCombo(input, list, finder, onPick) {
  let active = -1, results = [];
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; };
  const draw = () => {
    list.innerHTML = results.map((id, i) => `<li role="option" data-id="${esc(id)}" aria-selected="${i === active}"><img loading="lazy" src="${icon(id, 1, 48)}" alt=""><span>${esc(nameOf(id))} <span class="muted">${tierLabel(id)}</span></span></li>`).join("");
    list.hidden = !results.length; input.setAttribute("aria-expanded", String(!!results.length));
  };
  input.addEventListener("focus", () => { if (input.dataset.id) input.select(); });
  input.addEventListener("input", () => { input.dataset.id = ""; results = finder(input.value); active = -1; draw(); });
  input.addEventListener("keydown", e => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { active = Math.min(results.length - 1, active + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter") { const id = results[Math.max(0, active)]; if (id) { close(); input.dataset.id = id; onPick(id); } e.preventDefault(); }
    else if (e.key === "Escape") close();
  });
  list.addEventListener("mousedown", e => { const li = e.target.closest("li"); if (li) { e.preventDefault(); close(); input.dataset.id = li.dataset.id; onPick(li.dataset.id); } });
  input.addEventListener("blur", () => setTimeout(close, 100));
}

document.addEventListener("itemsready", initCraft);
document.addEventListener("tabshown", e => { if (e.detail === "craft") loadRecipes().catch(() => {}); });
