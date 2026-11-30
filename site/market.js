"use strict";
/* Аналитика → Флиппинг в городе, «Дёшево сейчас», Дефицит. Одна загрузка цен и истории города на все три раздела. */

const MK_DEFAULTS = { city: "Martlock", categories: ["resources", "accessories"], tiers: [4, 5, 6], enchants: [0, 1], minVol: 5 };
let mk = { ...MK_DEFAULTS, ...store.get("marketSettings", {}) };
let mkData = null;   // {city, rows: [{id, buy, sell, ageB, ageS, vol, avg}]}
const saveMk = () => store.set("marketSettings", mk);

async function loadCityMarket() {
  const btn = $("#mkBtn"), prog = $("#mkProgress");
  btn.disabled = true; btn.textContent = "Загружаю…";
  const setP = (t, d, n) => { prog.hidden = false; $(".progress-bar", prog).style.width = (d / n * 100) + "%"; $(".progress-text", prog).textContent = `${t} ${d} из ${n}`; };
  try {
    const ids = selectItems({ ...settings, categories: mk.categories, tiers: mk.tiers, enchants: mk.enchants });
    if (!ids.length) throw new Error("не выбрано ни одного предмета");
    const prices = await fetchPrices(ids, [1], (d, n) => setP("Загружаю цены…", d, n), [mk.city]);
    const stats = await fetchHistoryStats(ids, [1], 7, (d, n) => setP("Загружаю историю продаж…", d, n));
    const now = Date.now(), rows = [];
    for (const p of prices) {
      const st = stats.get(`${p.item_id}|1|${mk.city}`);
      const ds = parseDate(p.sell_price_min_date), db = parseDate(p.buy_price_max_date);
      rows.push({
        id: p.item_id,
        sell: p.sell_price_min || 0, ageS: ds ? (now - ds) / 36e5 : null,
        buy: p.buy_price_max || 0, ageB: db ? (now - db) / 36e5 : null,
        vol: st ? st.perDay : 0, avg: st ? st.avg : 0,
      });
    }
    mkData = { city: mk.city, rows, at: new Date() };
    $("#mkSummary").textContent = `${CITY_RU[mk.city]}: загружено ${rows.length} предметов · ${mkData.at.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
    drawMarket();
  } catch (e) {
    $("#mkSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Загрузить рынок города"; prog.hidden = true;
  }
}

const ageTxt = a => a == null ? "—" : ago(a) + " назад";
const itemCell = id => `<div class="item-cell"><img loading="lazy" src="${icon(id)}" alt=""><div><div class="item-name">${esc(nameOf(id))}</div><div class="sub">${tierLabel(id)}</div></div></div>`;

function drawMarket() {
  if (!mkData) return;
  const fresh = (a, h = 12) => a != null && a <= h;
  const minVol = mk.minVol;

  /* Флиппинг: ставим заказ на покупку на 1 дороже лучшего, продаём своим лотом на 1 дешевле лучшего.
     За выставление заказа на покупку и лота берётся по 2.5%, при продаже — налог рынка. */
  const flips = mkData.rows.filter(r => r.buy && r.sell && fresh(r.ageB) && fresh(r.ageS) && r.vol >= minVol && r.sell > r.buy).map(r => {
    const cost = (r.buy + 1) * (1 + SETUP_FEE);
    const net = netSell(r.sell - 1, "order", settings.premium);
    const profit = net - cost, roi = profit / cost * 100;
    const qty = Math.max(1, Math.min(500, Math.floor(r.vol * 0.2)));   // реально перехватить ~20% продаж, но не больше 500 шт.
    const perDay = profit * qty;
    const unreal = r.avg && r.sell > r.avg * 1.5;
    return { ...r, cost, net, profit, roi, perDay, qty, unreal };
  }).filter(r => r.profit > 0 && r.roi <= 300 && !r.unreal).sort((a, b) => b.perDay - a.perDay);

  /* Дёшево сейчас: лот дешевле средней цены продаж за неделю */
  const cheap = mkData.rows.filter(r => r.sell && r.avg && fresh(r.ageS, 6) && r.vol >= minVol && r.sell < r.avg * 0.85).map(r => ({
    ...r, discount: (1 - r.sell / r.avg) * 100, resale: netSell(r.avg, "order", settings.premium) - r.sell,
  })).sort((a, b) => b.discount - a.discount);

  /* Дефицит: хорошо продаётся, но лотов нет или лот заметно дороже обычного */
  const deficit = mkData.rows.filter(r => r.avg && r.vol >= Math.max(minVol, 3) && (!r.sell || !fresh(r.ageS, 24) || r.sell > r.avg * 1.2)).map(r => ({
    ...r, over: r.sell && fresh(r.ageS, 24) ? (r.sell / r.avg - 1) * 100 : null, stale: !!r.sell && !fresh(r.ageS, 24),
  })).sort((a, b) => b.vol * b.avg - a.vol * a.avg);

  $("#flipTable tbody").innerHTML = flips.slice(0, 80).map(r => `<tr data-item="${esc(r.id)}">
    <td>${itemCell(r.id)}</td>
    <td data-label="Заказ на покупку" class="num">${fmt(r.buy + 1)}<div class="sub">лучший ${fmt(r.buy)} · ${ageTxt(r.ageB)}</div></td>
    <td data-label="Свой лот" class="num">${fmt(r.sell - 1)}<div class="sub">лучший ${fmt(r.sell)} · ${ageTxt(r.ageS)}</div></td>
    <td data-label="С одной штуки" class="num"><span class="profit">+${fmt(r.profit)}</span><div class="sub">${Math.round(r.roi)}%</div></td>
    <td data-label="Продаж/день" class="num">${volCell(r.vol)}</td>
    <td data-label="В день ≈" class="num"><b>+${fmt(r.perDay)}</b><div class="sub">≈${fmt(r.qty)} шт. в день</div></td></tr>`).join("");
  $("#flipEmpty").hidden = flips.length > 0;

  $("#cheapTable tbody").innerHTML = cheap.slice(0, 80).map(r => `<tr data-item="${esc(r.id)}">
    <td>${itemCell(r.id)}</td>
    <td data-label="Сейчас" class="num"><b>${fmt(r.sell)}</b><div class="sub">${ageTxt(r.ageS)}</div></td>
    <td data-label="Средняя за неделю" class="num">${fmt(r.avg)}</td>
    <td data-label="Скидка" class="num"><span class="profit">−${Math.round(r.discount)}%</span></td>
    <td data-label="Если продать по средней" class="num"><span class="${r.resale > 0 ? "profit" : "risk"}">${r.resale > 0 ? "+" : ""}${fmt(r.resale)}</span><div class="sub">после налогов</div></td>
    <td data-label="Продаж/день" class="num">${volCell(r.vol)}</td></tr>`).join("");
  $("#cheapEmpty").hidden = cheap.length > 0;

  $("#defTable tbody").innerHTML = deficit.slice(0, 80).map(r => `<tr data-item="${esc(r.id)}">
    <td>${itemCell(r.id)}</td>
    <td data-label="Продаж/день" class="num"><b>${volCell(r.vol)}</b></td>
    <td data-label="Обычная цена" class="num">${fmt(r.avg)}</td>
    <td data-label="Сейчас" class="num">${r.over == null ? (r.stale ? `<span class="muted">цена устарела</span><div class="sub">${ageTxt(r.ageS)}</div>` : '<span class="risk">лотов нет</span>') : `${fmt(r.sell)}<div class="sub risk">+${Math.round(r.over)}% к обычной</div>`}</td>
    <td data-label="Оборот в день" class="num">${short(r.vol * r.avg)}</td></tr>`).join("");
  $("#defEmpty").hidden = deficit.length > 0;

  $$("[data-mtab]").forEach(b => {
    const n = { flip: flips.length, cheap: cheap.length, deficit: deficit.length }[b.dataset.mtab];
    if (n != null) b.querySelector(".cnt").textContent = mkData ? ` ${n}` : "";
  });
}

function initMarket() {
  const show = t => {
    $$("[data-mtab]").forEach(b => b.classList.toggle("active", b.dataset.mtab === t));
    $$(".mtab").forEach(s => { s.hidden = s.id !== "mtab-" + t; });
    $("#mkControls").hidden = t === "trends";
    store.set("analyticsSubtab", t);
  };
  $$("[data-mtab]").forEach(b => b.addEventListener("click", () => show(b.dataset.mtab)));
  show(store.get("analyticsSubtab", "trends"));

  $("#mkCity").innerHTML = CITIES.filter(c => c !== "Black Market").map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  $("#mkCity").value = mk.city;
  $("#mkCity").addEventListener("change", e => { mk.city = e.target.value; saveMk(); });
  $("#mkMinVol").value = mk.minVol;
  $("#mkMinVol").addEventListener("change", e => { mk.minVol = Math.max(0, +e.target.value || 0); saveMk(); drawMarket(); });
  const chips = (el, options, key) => {
    el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${mk[key].includes(v)}">${esc(l)}</button>`).join("");
    el.addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
      const set = new Set(mk[key]); set.has(v) ? set.delete(v) : set.add(v);
      mk[key] = options.map(o => o[0]).filter(o => set.has(o)); b.setAttribute("aria-pressed", set.has(v)); saveMk();
    });
  };
  chips($("#mkCats"), Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]]), "categories");
  chips($("#mkTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  chips($("#mkEnch"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants");
  $("#mkBtn").addEventListener("click", loadCityMarket);
  for (const id of ["flipTable", "cheapTable", "defTable"])
    $(`#${id} tbody`).addEventListener("click", e => { const tr = e.target.closest("tr"); if (tr) openItem(tr.dataset.item, 1); });
  document.addEventListener("premiumchange", drawMarket);
}

document.addEventListener("itemsready", initMarket);
