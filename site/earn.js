"use strict";
/* Вкладка «Крафт» → Зачарование, Трансмутация, Ферма. Данные — extra.json (собирается из файлов игры). */

let EXTRA = null;
let islandEstimate = null;
const EN_DEFAULTS = {
  groups: ["weapons", "armor"], tiers: [4, 5, 6], buyCity: "cheapest", sellCity: "best", sellMode: "order", maxAge: 24,
  tBuyCity: "cheapest", tSellCity: "best", fBuyCity: "cheapest", fSellCity: "best", fFocus: false, fMult: 1,
};
let en = { ...EN_DEFAULTS, ...store.get("earnSettings", {}) };
const saveEn = () => store.set("earnSettings", en);
const ENCH_MAT = { RUNE: "руны", SOUL: "души", RELIC: "реликвии", SHARD_AVALONIAN: "авал. осколки" };

async function loadExtra() {
  if (!EXTRA) EXTRA = await (await fetch("extra.json")).json();
  return EXTRA;
}

/* ---------------------------------------------------------------- цены */
function enPriceMap(rows) {
  const pm = {};
  for (const p of rows) (pm[p.item_id] = pm[p.item_id] || {})[p.city] = p;
  return pm;
}
function enFresh(p, key, dk, maxAge) {
  if (!p || !p[key]) return null;
  const d = parseDate(p[dk]);
  return d && (Date.now() - d) / 36e5 <= maxAge ? p[key] : null;
}
/* Купить дешевле всего: в выбранном городе или там, где дешевле */
function enBuy(pm, id, city, maxAge) {
  let best = null;
  for (const c of city === "cheapest" ? MARKET_CITIES : [city]) {
    const v = enFresh(pm[id] && pm[id][c], "sell_price_min", "sell_price_min_date", maxAge);
    if (v && (!best || v < best.price)) best = { price: v, city: c };
  }
  return best;
}
/* Продать дороже всего (чистыми, после налога) */
function enSell(pm, id, city, mode, maxAge) {
  let best = null;
  for (const c of city === "best" ? CITIES : [city]) {
    const p = pm[id] && pm[id][c];
    const m = c === "Black Market" ? "instant" : mode;
    const gross = m === "instant" ? enFresh(p, "buy_price_max", "buy_price_max_date", maxAge)
      : (v => v && v - 1)(enFresh(p, "sell_price_min", "sell_price_min_date", maxAge));
    if (!gross) continue;
    const net = netSell(gross, m, settings.premium);
    if (!best || net > best.net) best = { gross, net, city: c, mode: m };
  }
  return best;
}
const volCell = v => v == null ? '<span class="muted">—</span>' : v >= 10 ? Math.round(v) : v.toFixed(1).replace(".", ",");
function progress(box, text, d, n) {
  box.hidden = false;
  $(".progress-bar", box).style.width = (n ? d / n * 100 : 0) + "%";
  $(".progress-text", box).textContent = n ? `${text} ${d} из ${n}` : text;
}

/* ---------------------------------------------------------------- зачарование */
async function enchantScan() {
  const btn = $("#enBtn"), prog = $("#enProgress");
  btn.disabled = true; btn.textContent = "Считаю…";
  try {
    await Promise.all([loadExtra(), loadRecipes()]);
    const groups = new Set(en.groups.flatMap(g => CRAFT_GROUPS[g][1]));
    const bases = Object.keys(EXTRA.enchant).filter(id => RECIPES[id] && groups.has(RECIPES[id].g) && en.tiers.includes(tierOf(id)));
    if (!bases.length) throw new Error("ничего не выбрано");
    const ids = new Set();
    for (const b of bases) {
      ids.add(b);
      EXTRA.enchant[b].forEach((st, i) => { if (st) { ids.add(`${b}@${i + 1}`); ids.add(st[0]); } });
    }
    const pm = enPriceMap(await fetchPrices([...ids], [1], (d, n) => progress(prog, "Загружаю цены…", d, n)));
    const rows = [];
    for (const b of bases) {
      const steps = EXTRA.enchant[b];
      const vid = l => l ? `${b}@${l}` : b;
      let best = null;
      for (let from = 0; from < 3; from++) {
        const buy = enBuy(pm, vid(from), en.buyCity, en.maxAge);
        if (!buy) continue;
        let mats = 0, matList = [], ok = true;
        for (let to = from + 1; to <= 4; to++) {
          const st = steps[to - 1];
          if (!st) break;
          const mp = enBuy(pm, st[0], en.buyCity, en.maxAge);
          if (!mp) { ok = false; break; }
          mats += st[1] * mp.price;
          matList = [...matList, { id: st[0], n: st[1], price: mp.price }];
          const sell = enSell(pm, vid(to), en.sellCity, en.sellMode, en.maxAge);
          if (!ok || !sell) continue;
          const cost = buy.price + mats, profit = sell.net - cost;
          if (!best || profit > best.profit) best = { id: b, from, to, buy, mats, matList: [...matList], sell, cost, profit, roi: profit / cost * 100 };
        }
      }
      if (best && best.profit > 0) rows.push(best);
    }
    rows.sort((a, b) => b.profit - a.profit);
    const top = rows.slice(0, 300);
    const stats = await fetchHistoryStats([...new Set(top.map(r => `${r.id}@${r.to}`))], [1], 7, (d, n) => progress(prog, "Проверяю спрос…", d, n));
    for (const r of top) {
      const st = stats.get(`${r.id}@${r.to}|1|${r.sell.city}`);
      r.vol = st ? st.perDay : 0;
      r.unreal = !!(st && st.avg && r.sell.gross > st.avg * 1.5);
    }
    const good = top.filter(r => r.vol >= 1 && !r.unreal);
    $("#enSummary").textContent = `Проверено ${bases.length} предметов, выгодных вариантов: ${good.length}${top.length - good.length ? ` (скрыто ненадёжных: ${top.length - good.length} — редко продаются или цена завышена)` : ""}.`;
    $("#enTable tbody").innerHTML = good.slice(0, 100).map(r => `<tr data-item="${esc(r.id)}">
      <td><div class="item-cell"><img loading="lazy" src="${icon(`${r.id}@${r.to}`)}" alt="">
        <div><div class="item-name">${esc(nameOf(r.id))}</div><div class="sub">T${tierOf(r.id)}: .${r.from} → .${r.to}</div></div></div></td>
      <td data-label="Купить" class="num">${fmt(r.buy.price)}<div class="sub">.${r.from} · ${CITY_RU[r.buy.city]}</div></td>
      <td data-label="Материалы" class="num">${fmt(r.mats)}<div class="sub">${r.matList.map(m => `${m.n} ${ENCH_MAT[m.id.replace(/^T\d_/, "")] || nameOf(m.id)} × ${fmt(m.price)}`).join("<br>")}</div></td>
      <td data-label="Продать" class="num">${fmt(r.sell.gross)}<div class="sub">.${r.to} · ${CITY_RU[r.sell.city]}${r.sell.mode === "instant" ? ", сразу" : ", лотом"}</div></td>
      <td data-label="Прибыль" class="num"><span class="profit">+${fmt(r.profit)}</span><div class="sub">${Math.round(r.roi)}%</div></td>
      <td data-label="Продаж/день" class="num">${volCell(r.vol)}</td></tr>`).join("");
    $("#enEmpty").hidden = good.length > 0;
    if (!good.length) $("#enEmpty").innerHTML = "<p>Выгодного зачарования сейчас не нашлось. Попробуй другие тиры или категории.</p>";
  } catch (e) {
    $("#enSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Найти выгодное зачарование"; prog.hidden = true;
  }
}

/* ---------------------------------------------------------------- трансмутация */
async function transmuteScan() {
  const btn = $("#tmBtn"), prog = $("#tmProgress");
  btn.disabled = true; btn.textContent = "Считаю…";
  try {
    await loadExtra();
    const list = EXTRA.transmute;
    const ids = [...new Set(list.flatMap(t => [t[0], t[1]]))];
    const pm = enPriceMap(await fetchPrices(ids, [1], (d, n) => progress(prog, "Загружаю цены…", d, n)));
    const rows = [];
    for (const [prod, src, n, silver] of list) {
      const buy = enBuy(pm, src, en.tBuyCity, en.maxAge);
      if (!buy) continue;
      const cost = buy.price * n + silver;
      const sell = enSell(pm, prod, en.tSellCity, en.sellMode, en.maxAge);
      const direct = enBuy(pm, prod, en.tBuyCity, en.maxAge);
      rows.push({ prod, src, n, silver, buy, cost, sell, profit: sell ? sell.net - cost : null, save: direct ? direct.price - cost : null, direct });
    }
    rows.sort((a, b) => (b.profit ?? -1e12) - (a.profit ?? -1e12));
    const profitable = rows.filter(r => r.profit > 0).length, cheaper = rows.filter(r => r.save > 0).length;
    $("#tmSummary").textContent = `Проверено ${rows.length} трансмутаций: выгодно продать — ${profitable}, дешевле, чем купить готовый ресурс, — ${cheaper}.`;
    $("#tmTable tbody").innerHTML = rows.filter(r => r.profit > 0 || r.save > 0).slice(0, 150).map(r => `<tr>
      <td><div class="item-cell"><img loading="lazy" src="${icon(r.prod, 1, 48)}" alt="" style="width:36px;height:36px">
        <div><div class="item-name">${esc(nameOf(r.prod))}</div><div class="sub">${tierLabel(r.prod)} ← ${r.n > 1 ? r.n + " × " : ""}${tierLabel(r.src)}</div></div></div></td>
      <td data-label="Исходник" class="num">${fmt(r.buy.price * r.n)}<div class="sub">${CITY_RU[r.buy.city]}</div></td>
      <td data-label="Серебро" class="num">${fmt(r.silver)}</td>
      <td data-label="Итого" class="num"><b>${fmt(r.cost)}</b></td>
      <td data-label="Продать" class="num">${r.sell ? `${fmt(r.sell.gross)}<div class="sub">${CITY_RU[r.sell.city]}</div>` : "—"}</td>
      <td data-label="Прибыль" class="num">${r.profit != null ? `<span class="${r.profit > 0 ? "profit" : "risk"}">${r.profit > 0 ? "+" : ""}${fmt(r.profit)}</span>` : "—"}</td>
      <td data-label="Экономия" class="num">${r.save > 0 ? `<span class="profit">−${fmt(r.save)}</span><div class="sub">чем купить за ${fmt(r.direct.price)}</div>` : "—"}</td></tr>`).join("");
    $("#tmEmpty").hidden = rows.some(r => r.profit > 0 || r.save > 0);
  } catch (e) {
    $("#tmSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Посчитать трансмутацию"; prog.hidden = true;
  }
}

/* ---------------------------------------------------------------- ферма */
async function farmScan() {
  const btn = $("#fmBtn"), prog = $("#fmProgress");
  btn.disabled = true; btn.textContent = "Считаю…";
  try {
    await loadExtra();
    const ids = new Set();
    EXTRA.plants.forEach(p => { ids.add(p.seed); p.yield.forEach(y => ids.add(y[0])); });
    EXTRA.animals.forEach(a => { ids.add(a.baby); ids.add(a.grown); if (a.food) ids.add(a.food); a.product.forEach(y => ids.add(y[0])); });
    const pm = enPriceMap(await fetchPrices([...ids], [1], (d, n) => progress(prog, "Загружаю цены…", d, n)));
    const mult = Math.max(0.1, +en.fMult || 1), maxAge = Math.max(en.maxAge, 48);
    const sellNet = id => { const s = enSell(pm, id, en.fSellCity, en.sellMode, maxAge); return s ? s.net : 0; };
    const buyP = id => { const b = enBuy(pm, id, en.fBuyCity, maxAge); return b ? b.price : 0; };

    const plants = EXTRA.plants.map(p => {
      const seed = buyP(p.seed) || p.npc;
      const crop = p.yield.reduce((a, [id, n]) => a + n * mult * sellNet(id), 0);
      const ret = Math.min(1, p.seedChance + (en.fFocus ? p.focusBonus : 0));
      const profit = crop + ret * seed - seed;
      const noFocus = crop + Math.min(1, p.seedChance) * seed - seed;
      return { ...p, seedPrice: seed, crop, ret, profit, spf: p.focus ? (Math.min(1, p.seedChance + p.focusBonus) - Math.min(1, p.seedChance)) * seed / p.focus : 0, noFocus };
    }).sort((a, b) => b.profit - a.profit);

    const animals = EXTRA.animals.map(a => {
      const baby = buyP(a.baby) || a.npc, grown = sellNet(a.grown), foodPrice = a.food ? buyP(a.food) : 0;
      // без цены детёныша или корма расчёт был бы фантастикой — такие строки не считаем
      if (!baby || (a.growNutrition && (!a.food || !foodPrice))) return null;
      const perFood = a.foodNutrition * (1 + a.favBonus);
      const growFood = perFood ? a.growNutrition / perFood : 0, dayFood = perFood ? a.dailyNutrition / perFood : 0;
      const offspring = Math.min(1, a.offspring + (en.fFocus ? a.focusBonus : 0));
      const raise = grown ? grown + offspring * baby - baby - growFood * foodPrice : null;
      const daily = a.product.length ? a.product.reduce((s, [id, n]) => s + n * mult * sellNet(id), 0) - dayFood * foodPrice : null;
      return { ...a, babyPrice: baby, grownPrice: grown, foodPrice, growFood, dayFood, offspring, raise, daily, days: a.grow / 79200 };
    }).filter(a => a && (a.raise != null || a.daily != null)).sort((a, b) => (b.raise ?? b.daily ?? 0) - (a.raise ?? a.daily ?? 0));

    $("#fmPlants tbody").innerHTML = plants.map(p => `<tr>
      <td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(p.yield[0] ? p.yield[0][0] : p.seed, 1, 48)}" alt="" style="width:36px;height:36px">
        <div>${esc(nameOf(p.yield[0] ? p.yield[0][0] : p.seed))}<div class="sub">T${p.tier} · ${Math.round(p.grow / 3600)} ч</div></div></div></td>
      <td data-label="Семя" class="num">${fmt(p.seedPrice)}</td>
      <td data-label="Урожай" class="num">${p.yield.filter(y => !y[0].startsWith("T1_")).map(y => `${(y[1] * mult).toFixed(1).replace(".", ",")} шт.`).join(", ")}<div class="sub">на ${fmt(p.crop)}</div></td>
      <td data-label="Возврат семени" class="num">${Math.round(p.ret * 100)}%</td>
      <td data-label="С семени" class="num"><span class="${p.profit > 0 ? "profit" : "risk"}">${p.profit > 0 ? "+" : ""}${fmt(p.profit)}</span></td>
      <td data-label="С участка (9)" class="num"><b>${p.profit > 0 ? "+" : ""}${fmt(p.profit * 9)}</b></td></tr>`).join("");
    $("#fmAnimals tbody").innerHTML = animals.map(a => `<tr>
      <td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(a.baby, 1, 48)}" alt="" style="width:36px;height:36px">
        <div>${esc(nameOf(a.baby))}<div class="sub">T${a.tier} · растёт ${a.days.toFixed(1).replace(".", ",")} дн.</div></div></div></td>
      <td data-label="Детёныш" class="num">${fmt(a.babyPrice)}</td>
      <td data-label="Корм на рост" class="num">${a.food ? `${Math.ceil(a.growFood)} × ${esc(nameOf(a.food))}<div class="sub">${fmt(a.growFood * a.foodPrice)}</div>` : "—"}</td>
      <td data-label="Взрослый" class="num">${a.grownPrice ? fmt(a.grownPrice) : "—"}<div class="sub">потомство ${Math.round(a.offspring * 100)}%</div></td>
      <td data-label="Вырастить и продать" class="num">${a.raise != null ? `<span class="${a.raise > 0 ? "profit" : "risk"}">${a.raise > 0 ? "+" : ""}${fmt(a.raise)}</span>` : "—"}</td>
      <td data-label="Продукция в день" class="num">${a.daily != null ? `<span class="${a.daily > 0 ? "profit" : "risk"}">${a.daily > 0 ? "+" : ""}${fmt(a.daily)}</span><div class="sub">${a.product.map(y => `${(y[1] * mult).toFixed(0)} ${esc(nameOf(y[0]))}`).join(", ")}</div>` : "—"}</td></tr>`).join("");
    const market = { server: settings.server, city: en.fSellCity, at: Date.now() };
    const plans = [
      ...plants.filter(p => p.seedPrice > 0 && p.crop > 0).map(p => ({id:p.seed, profit:p.profit, hours:p.grow / 3600})),
      ...animals.filter(a => a.raise != null).map(a => ({id:a.baby, profit:a.raise, hours:a.grow / 3600})),
    ];
    const select = $("#island-product"), planForm = $("#island-plan");
    select.replaceChildren(...plans.map((p, index) => new Option(nameOf(p.id), index)));
    function updatePlan() {
      const plan = plans[Number(select.value)], seats = Number($("#island-count").value);
      const capital = Number($("#island-capital").value), output = $("#island-output");
      islandEstimate = null;
      if (!plan || !planForm.checkValidity()) { output.textContent = "—"; return; }
      const profit = plan.profit * seats;
      const days = profit > 0 ? Math.ceil(capital / profit) * plan.hours / 24 : null;
      output.textContent = LANG === "en"
        ? `Profit per cycle: ${fmt(profit)} · Payback (days): ${days == null ? "—" : days.toFixed(1)}`
        : `Прибыль за цикл: ${fmt(profit)} · Окупаемость, дн.: ${days == null ? "—" : days.toFixed(1)}`;
      const minutes = Number($("#island-active").value);
      islandEstimate = { ...market, profit, minutes, hours: plan.hours, capital, id: plan.id };
      if (minutes > 0) output.textContent += " · " + fmt(profit / minutes) + (LANG === "en" ? " silver/active minute" : " серебра/мин активной работы");
    }
    planForm.oninput = updatePlan;
    planForm.onsubmit = event => event.preventDefault();
    updatePlan();
    $("#fmResult").hidden = false;
    $("#fmSummary").textContent = `Цены продажи — после налога рынка. Возврат семени и потомство ${en.fFocus ? "с фокусом" : "без фокуса"}.`;
  } catch (e) {
    $("#fmSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Посчитать ферму"; prog.hidden = true;
  }
}

/* ---------------------------------------------------------------- интерфейс */
function initEarn() {
  // подвкладки внутри «Крафта»
  const tabs = $$("[data-ctab]");
  const valid = new Set(tabs.map(b => b.dataset.ctab));
  const getLinkedTab = () => /^#craft\/([a-z]+)$/.exec(location.hash)?.[1];
  const show = tab => {
    const t = valid.has(tab) ? tab : "craft";
    tabs.forEach(b => {
      const active = b.dataset.ctab === t;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    $$(".ctab").forEach(s => { s.hidden = s.id !== "ctab-" + t; });
    $("#craftScanBtn").hidden = t !== "craft";
  };
  const showFromLocation = () => {
    const linked = getLinkedTab();
    show(valid.has(linked) ? linked : store.get("craftSubtab", "craft"));
  };
  tabs.forEach(b => b.addEventListener("click", () => {
    const t = b.dataset.ctab;
    store.set("craftSubtab", t);
    if (valid.has(getLinkedTab()) && location.hash !== "#craft/" + t) location.hash = "#craft/" + t;
    show(t);
  }));
  document.addEventListener("tabshown", e => { if (e.detail === "craft") showFromLocation(); });
  showFromLocation();

  const chips = (el, options, key) => {
    el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${en[key].includes(v)}">${esc(l)}</button>`).join("");
    el.addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
      const set = new Set(en[key]); set.has(v) ? set.delete(v) : set.add(v);
      en[key] = options.map(o => o[0]).filter(o => set.has(o)); b.setAttribute("aria-pressed", set.has(v)); saveEn();
    });
  };
  chips($("#enGroups"), ["weapons", "armor", "offhands", "bags"].map(k => [k, CRAFT_GROUPS[k][0]]), "groups");
  chips($("#enTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  const buyOpts = `<option value="cheapest">Где дешевле</option>` + MARKET_CITIES.map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  const sellOpts = `<option value="best">Где дороже</option>` + CITIES.map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  for (const [id, k, html] of [["enBuyCity", "buyCity", buyOpts], ["enSellCity", "sellCity", sellOpts], ["tmBuyCity", "tBuyCity", buyOpts],
                               ["tmSellCity", "tSellCity", sellOpts], ["fmBuyCity", "fBuyCity", buyOpts], ["fmSellCity", "fSellCity", sellOpts]]) {
    const el = $("#" + id); el.innerHTML = html; el.value = en[k];
    el.addEventListener("change", () => { en[k] = el.value; saveEn(); });
  }
  for (const id of ["enSellMode", "tmSellMode", "fmSellMode"]) {
    const el = $("#" + id); el.value = en.sellMode;
    el.addEventListener("change", () => { en.sellMode = el.value; saveEn(); $$("#enSellMode, #tmSellMode, #fmSellMode").forEach(x => { x.value = en.sellMode; }); });
  }
  const ff = $("#fmFocus"); ff.checked = en.fFocus; ff.addEventListener("change", () => { en.fFocus = ff.checked; saveEn(); });
  const fmu = $("#fmMult"); fmu.value = en.fMult; fmu.addEventListener("change", () => { en.fMult = Math.max(0.1, +fmu.value || 1); saveEn(); });
  $("#enBtn").addEventListener("click", enchantScan);
  $("#tmBtn").addEventListener("click", transmuteScan);
  $("#fmBtn").addEventListener("click", farmScan);
  $("#enTable tbody").addEventListener("click", e => { const tr = e.target.closest("tr"); if (tr) openItem(tr.dataset.item, 1); });
  document.addEventListener("premiumchange", () => {
    if (!$("#ctab-farm").hidden && !$("#fmResult").hidden) farmScan();
  });
}

document.addEventListener("itemsready", initEarn);
