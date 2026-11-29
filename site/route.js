"use strict";
/* Планировщик рейса: что купить в городе А и отвезти в город Б с учётом бюджета, веса и спроса */

const ROUTE_DEFAULTS = {
  from: "Martlock", to: "Black Market", budget: 1000000, capacity: 1500, days: 2,
  categories: ["weapons", "armor", "accessories"], tiers: [4, 5, 6], enchants: [0, 1, 2], modes: ["instant", "order"],
  minVol: 1,
};
let rs = { ...ROUTE_DEFAULTS, ...store.get("routeSettings", {}) };
let routeDeals = [];
let routeExcluded = new Set();   // убранные из рейса позиции (предмет|качество) — вместо них подбираются следующие
let routePlan = [];

const saveRs = () => store.set("routeSettings", rs);
const kg = n => (n >= 100 ? Math.round(n) : n.toFixed(1).replace(".", ",")) + " кг";

/* Сколько штук разумно везти: доля продаж за срок продажи (мы не единственный продавец) */
function routeCap(d) {
  if (d.vol == null) return 3;
  // заказы на покупку быстро заканчиваются: при продаже «сразу» берём не больше 20% дневного спроса и до 100 шт.
  if (d.mode === "instant") return Math.max(1, Math.min(100, Math.floor(d.vol * 0.2)));
  return Math.max(1, Math.floor(d.vol * rs.days * 0.5));
}

/* Жадная укладка: берём сделки с лучшей прибылью на «самый дефицитный» ресурс — серебро или вес */
function planLoad(list, budget, capacity) {
  const cand = list.map(d => {
    const w = WEIGHTS[d.item] || 0;
    const use = Math.max(w / capacity, d.buy / budget);
    return { d, w, score: use > 0 ? d.profit / use : 0 };
  }).sort((a, b) => b.score - a.score);
  let money = budget, load = capacity;
  const picked = [], used = new Set();
  for (const c of cand) {
    const key = c.d.item + "|" + c.d.quality;
    if (used.has(key)) continue;  // одну вещь везём одним способом продажи — лучшим
    const byMoney = Math.floor(money / c.d.buy), byWeight = c.w > 0 ? Math.floor(load / c.w) : Infinity;
    const qty = Math.min(routeCap(c.d), byMoney, byWeight);
    if (qty < 1) continue;
    used.add(key);
    picked.push({ ...c.d, qty, weight: c.w });
    money -= qty * c.d.buy; load -= qty * c.w;
    if (money < 1000 || load < 0.5) break;
  }
  return picked;
}

function addRouteToJournal(p, qty) {
  addToJournal({ item: p.item, quality: p.quality, qty, buy: p.buy, from: p.from, to: p.to, planSell: p.sell, mode: p.mode });
}

async function routeScan() {
  const btn = $("#routeBtn"), prog = $("#routeProgress");
  if (rs.from === rs.to) { $("#routeSummary").textContent = "Выбери разные города."; return; }
  btn.disabled = true; btn.textContent = "Считаю…"; prog.hidden = false;
  const setProg = (t, d, n) => { $(".progress-bar", prog).style.width = (d / n * 100) + "%"; $(".progress-text", prog).textContent = `${t} ${d} из ${n}`; };
  try {
    await loadRecipes();
    const ids = selectItems({ ...settings, categories: rs.categories, tiers: rs.tiers, enchants: rs.enchants });
    const prices = await fetchPrices(ids, settings.qualities, (d, n) => setProg("Загружаю цены…", d, n), [rs.from, rs.to]);
    const s = { ...settings, from: [rs.from], to: [rs.to], modes: rs.modes, safeOnly: false, minProfit: 1, minRoi: 3, maxBuy: rs.budget };
    routeDeals = findDeals(prices, s);
    routeExcluded = new Set();
    await enrichDeals(routeDeals, (d, n) => setProg("Проверяю спрос…", d, n), 800);
    routeDeals = routeDeals.filter(d => d.vol != null && d.vol >= rs.minVol && !(d.warn || []).some(w => w.startsWith("Цена продажи")));
    drawRoute();
  } catch (e) {
    $("#routeSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Собрать рейс"; prog.hidden = true;
  }
}

function drawRoute() {
  const plan = planLoad(routeDeals.filter(d => !routeExcluded.has(d.item + "|" + d.quality)), rs.budget, rs.capacity);
  routePlan = plan;
  const cost = plan.reduce((a, p) => a + p.qty * p.buy, 0);
  const profit = plan.reduce((a, p) => a + p.qty * p.profit, 0);
  const weight = plan.reduce((a, p) => a + p.qty * p.weight, 0);
  const risky = RISKY.has(rs.from) || RISKY.has(rs.to);
  $("#routeEmpty").hidden = plan.length > 0;
  if (!plan.length) $("#routeEmpty").innerHTML = routeDeals.length
    ? "<p>Под этот бюджет и вес ничего не подошло. Увеличь бюджет или грузоподъёмность.</p>"
    : "<p>Выгодных сделок на этом маршруте сейчас нет. Попробуй другие города или категории.</p>";
  $("#routeStats").innerHTML = plan.length ? `
    <div class="stat"><div class="k">Потратишь</div><div class="v">${fmt(cost)}</div></div>
    <div class="stat"><div class="k">Чистая прибыль ${settings.premium ? "с премом" : "без према"}</div><div class="v good">+${fmt(profit)}</div><div class="sub">${settings.premium ? "без према" : "с премом"}: +${fmt(plan.reduce((a, p) => a + p.qty * p.profitAlt, 0))}</div></div>
    <div class="stat"><div class="k">Доходность</div><div class="v good">${Math.round(profit / cost * 100)}%</div></div>
    <div class="stat"><div class="k">Вес груза</div><div class="v">${kg(weight)} <span class="sub">из ${fmt(rs.capacity)}</span></div></div>
    <div class="stat"><div class="k">Позиций</div><div class="v">${plan.length}</div></div>
    ${risky ? `<div class="stat warn-stat"><div class="k">⚠️ Опасный маршрут</div><div class="v small">Рискуешь грузом на ${fmt(cost)}</div></div>` : ""}` : "";
  $("#routeTable tbody").innerHTML = plan.map(p => `<tr data-item="${esc(p.item)}" data-q="${p.quality}">
    <td><div class="item-cell"><img loading="lazy" src="${icon(p.item, p.quality)}" alt="">
      <div><div class="item-name">${esc(nameOf(p.item))}</div><div class="sub">${tierLabel(p.item)} · ${QUALITY_RU[p.quality]}</div></div></div></td>
    <td data-label="Купить" class="num"><b>${p.qty} шт.</b><div class="sub">по ${fmt(p.buy)}</div></td>
    <td data-label="Продать" class="num">${fmt(p.sell)}<div class="sub">${p.mode === "instant" ? "сразу в заказ" : "своим лотом"}</div></td>
    <td data-label="Вес" class="num">${kg(p.qty * p.weight)}</td>
    <td data-label="Продаж/день" class="num">${p.vol >= 10 ? Math.round(p.vol) : p.vol.toFixed(1).replace(".", ",")}</td>
    <td data-label="Прибыль" class="num"><span class="profit">+${fmt(p.qty * p.profit)}</span>${altProfitLine(p.qty * p.profitAlt)}<div class="sub">${Math.round(p.roi)}%</div></td>
    <td data-label="Действия" class="num route-actions">
      <input type="number" class="qty-input" min="1" value="${p.qty}" aria-label="Сколько купил" title="Сколько штук реально купил">
      <button class="btn ghost small" data-add title="Записать покупку в «Мои сделки»">＋</button>
      <button class="icon-del" data-remove title="Убрать из рейса — подберётся замена" aria-label="Убрать из рейса">✕</button>
    </td>
  </tr>`).join("");
  $("#routeTools").hidden = !plan.length && !routeExcluded.size;
  $("#routeRestore").hidden = !routeExcluded.size;
  $("#routeRestore").textContent = `Вернуть убранные (${routeExcluded.size})`;
  $("#routeSummary").textContent = routeDeals.length
    ? `${CITY_RU[rs.from]} → ${CITY_RU[rs.to]}: выгодных сделок ${routeDeals.length}, в рейс взято ${plan.length}. Количество ограничено спросом: своим лотом — не больше половины продаж за ${rs.days} дн., сразу в заказ — до 20% дневных продаж.`
    : "";
}

function initRoute() {
  const opts = (list, val) => list.map(c => `<option value="${esc(c)}" ${c === val ? "selected" : ""}>${CITY_RU[c]}</option>`).join("");
  $("#rFrom").innerHTML = opts(CITIES.filter(c => c !== "Black Market"), rs.from);
  $("#rTo").innerHTML = opts(CITIES, rs.to);
  for (const [id, k] of Object.entries({ rFrom: "from", rTo: "to" })) $("#" + id).addEventListener("change", e => { rs[k] = e.target.value; saveRs(); });
  for (const [id, k] of Object.entries({ rBudget: "budget", rCap: "capacity", rDays: "days", rMinVol: "minVol" })) {
    const el = $("#" + id); el.value = rs[k];
    el.addEventListener("change", () => { rs[k] = Math.max(k === "minVol" ? 0 : 1, +el.value || 0); saveRs(); if (routeDeals.length) drawRoute(); });
  }
  const chips = (el, options, key) => {
    el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${rs[key].includes(v)}">${esc(l)}</button>`).join("");
    el.addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
      const set = new Set(rs[key]); set.has(v) ? set.delete(v) : set.add(v);
      rs[key] = options.map(o => o[0]).filter(o => set.has(o)); b.setAttribute("aria-pressed", set.has(v)); saveRs();
    });
  };
  chips($("#rCats"), Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]]), "categories");
  chips($("#rTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  chips($("#rEnch"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants");
  chips($("#rModes"), [["instant", "Сразу в заказ"], ["order", "Своим лотом"]], "modes");
  $("#rSwap").addEventListener("click", () => {
    if (rs.to === "Black Market") return;
    [rs.from, rs.to] = [rs.to, rs.from]; $("#rFrom").value = rs.from; $("#rTo").value = rs.to; saveRs();
  });
  $("#routeBtn").addEventListener("click", routeScan);
  $("#routeTable tbody").addEventListener("click", e => {
    const tr = e.target.closest("tr"); if (!tr) return;
    const key = tr.dataset.item + "|" + tr.dataset.q;
    if (e.target.closest("[data-remove]")) { routeExcluded.add(key); drawRoute(); return; }
    if (e.target.closest("[data-add]")) {
      const p = routePlan.find(x => x.item === tr.dataset.item && x.quality === +tr.dataset.q);
      const qty = Math.max(1, +tr.querySelector(".qty-input").value || p.qty);
      addRouteToJournal(p, qty);
      const b = e.target.closest("[data-add]"); b.textContent = "✓"; b.disabled = true;
      return;
    }
    if (e.target.closest("input, button")) return;
    openItem(tr.dataset.item, +tr.dataset.q);
  });
  $("#routeRestore").addEventListener("click", () => { routeExcluded.clear(); drawRoute(); });
  $("#routeAddAll").addEventListener("click", () => {
    $$("#routeTable tbody tr").forEach(tr => {
      const b = tr.querySelector("[data-add]"); if (!b || b.disabled) return;
      const p = routePlan.find(x => x.item === tr.dataset.item && x.quality === +tr.dataset.q);
      addRouteToJournal(p, Math.max(1, +tr.querySelector(".qty-input").value || p.qty));
      b.textContent = "✓"; b.disabled = true;
    });
    $("#routeAddAll").textContent = "✓ Записано в «Мои сделки»";
    setTimeout(() => { $("#routeAddAll").textContent = "Записать весь рейс в «Мои сделки»"; }, 3000);
  });
  if (window.innerWidth < 720) $("#routePanel").open = false;
}

document.addEventListener("itemsready", initRoute);
document.addEventListener("premiumchange", () => { if (routeDeals.length) { applyPremium(routeDeals); drawRoute(); } });
