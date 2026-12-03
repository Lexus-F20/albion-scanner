"use strict";
/* Журналы, цена према, цель по серебру, популярные билды, стоимость билда, активность гильдии, общий поиск, ссылки. */

/* ================================================================ 📒 Журналы и работники */
const JOURNAL_RES = { wood: "WOOD", stone: "ROCK", ore: "ORE", hide: "HIDE", fiber: "FIBER" };
const JOURNAL_RU = { wood: "Дровосек", stone: "Каменотёс", ore: "Рудокоп", hide: "Охотник (шкуры)", fiber: "Сборщик волокна",
  warrior: "Кузнец", hunter: "Скорняк", mage: "Портной", toolmaker: "Инструментальщик", mercenary: "Наёмник", fish: "Рыбак" };

async function journalScan() {
  const btn = $("#jrBtn"), prog = $("#jrProgress");
  btn.disabled = true; btn.textContent = "Считаю…";
  try {
    await loadExtra();
    const js = EXTRA.journals;
    const ids = new Set();
    js.forEach(j => { ids.add(j.empty); ids.add(j.full); if (JOURNAL_RES[j.kind]) ids.add(`T${j.tier}_${JOURNAL_RES[j.kind]}`); });
    const pm = enPriceMap(await fetchPrices([...ids], [1], (d, n) => progress(prog, "Загружаю цены…", d, n)));
    const maxAge = 48;
    const rows = js.map(j => {
      const empty = (enBuy(pm, j.empty, "cheapest", maxAge) || {}).price || j.npc;
      const fullBuy = (enBuy(pm, j.full, "cheapest", maxAge) || {}).price || 0;
      const fullSell = enSell(pm, j.full, "best", "order", maxAge);
      const fill = fullSell ? fullSell.net - empty : null;
      const res = JOURNAL_RES[j.kind] ? `T${j.tier}_${JOURNAL_RES[j.kind]}` : null;
      const resSell = res ? enSell(pm, res, "best", "order", maxAge) : null;
      const labour = resSell ? resSell.net * j.loot : null;
      return { ...j, empty, fullBuy, fullSell, fill, perK: fill != null ? fill / j.fame * 1000 : null, res, labour,
               labourProfit: labour != null && fullBuy ? labour - fullBuy : null };
    }).sort((a, b) => (b.perK ?? -1e9) - (a.perK ?? -1e9));
    $("#jrTable tbody").innerHTML = rows.map(r => `<tr>
      <td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(r.full, 1, 48)}" alt="" style="width:36px;height:36px">
        <div>${esc(JOURNAL_RU[r.kind] || r.kind)} T${r.tier}<div class="sub">${fmt(r.fame)} славы</div></div></div></td>
      <td data-label="Пустой" class="num">${fmt(r.empty)}</td>
      <td data-label="Полный" class="num">${r.fullSell ? `${fmt(r.fullSell.gross)}<div class="sub">${CITY_RU[r.fullSell.city]}</div>` : "—"}</td>
      <td data-label="Заполнить и продать" class="num">${r.fill != null ? `<span class="${r.fill > 0 ? "profit" : "risk"}">${r.fill > 0 ? "+" : ""}${fmt(r.fill)}</span>` : "—"}</td>
      <td data-label="Серебро за 1000 славы" class="num">${r.perK != null ? `<b>${fmt(r.perK)}</b>` : "—"}</td>
      <td data-label="Работник вернёт" class="num">${r.labour != null ? `${fmt(r.labour)}<div class="sub">${r.loot} × ${esc(nameOf(r.res))}</div>` : '<span class="muted">—</span>'}</td>
      <td data-label="Купить полный → работнику" class="num">${r.labourProfit != null ? `<span class="${r.labourProfit > 0 ? "profit" : "risk"}">${r.labourProfit > 0 ? "+" : ""}${fmt(r.labourProfit)}</span>` : "—"}</td></tr>`).join("");
    $("#jrResult").hidden = false;
  } catch (e) {
    $("#jrSummary").textContent = "Ошибка: " + e.message;
  } finally {
    btn.disabled = false; btn.textContent = "Посчитать журналы"; prog.hidden = true;
  }
}

/* ================================================================ 👑 Цена према и 🎯 цель по серебру */
let premCfg = { gold: 3750, turnover: 50000000, ...store.get("premCfg", {}) };
let goalCfg = { target: 50000000, have: 0, days: 7, perTrip: 0, tripsPerDay: 3, ...store.get("goalCfg", {}) };

function drawPremium() {
  const box = $("#premBox"); if (!box) return;
  const gold = goldData.length ? goldData[goldData.length - 1].v : 0;
  const cost = gold * premCfg.gold, saved = premCfg.turnover * 0.04;
  box.innerHTML = gold ? `<div class="calc-result">
      <div class="stat"><div class="k">Прем на 30 дней</div><div class="v">${fmt(cost)}</div><div class="sub">${fmt(premCfg.gold)} золота × ${fmt(gold)}</div></div>
      <div class="stat"><div class="k">Экономия на налоге</div><div class="v ${saved >= cost ? "good" : ""}">${fmt(saved)}</div><div class="sub">4% вместо 8% с оборота</div></div>
      <div class="stat"><div class="k">${saved >= cost ? "Окупается" : "Не окупается налогом"}</div><div class="v ${saved >= cost ? "good" : "bad"}">${saved >= cost ? "+" : ""}${fmt(saved - cost)}</div><div class="sub">окупается с оборота ${short(cost / 0.04)} в месяц</div></div>
    </div><p class="muted small-note">Считается только экономия на налоге рынка. Прем даёт и другое (быстрее фокус, больше урожай и т.д.) — это сверху. Цена в золоте — поправь, если в игре другая.</p>`
    : `<p class="muted">Нет данных о курсе золота.</p>`;
}

function drawGoal() {
  const box = $("#goalBox"); if (!box) return;
  const need = Math.max(0, goalCfg.target - goalCfg.have), perDay = need / Math.max(1, goalCfg.days);
  const best = typeof routeData !== "undefined" && routeData ? bestRoutes()[0] : null;
  const perTrip = goalCfg.perTrip || (best ? best.profit : 0);
  const trips = perTrip ? Math.ceil(need / perTrip) : null;
  box.innerHTML = `<div class="calc-result">
    <div class="stat"><div class="k">Осталось заработать</div><div class="v">${fmt(need)}</div></div>
    <div class="stat"><div class="k">В день</div><div class="v">${fmt(perDay)}</div><div class="sub">за ${goalCfg.days} дн.</div></div>
    <div class="stat"><div class="k">Рейсов нужно</div><div class="v">${trips != null ? fmt(trips) : "—"}</div><div class="sub">${perTrip ? `по +${short(perTrip)} за рейс${best && !goalCfg.perTrip ? ` (${CITY_RU[best.from]} → ${CITY_RU[best.to]})` : ""}` : "нажми «🔍 Лучшие маршруты» во вкладке «Рейс»"}</div></div>
    <div class="stat"><div class="k">Рейсов в день</div><div class="v">${trips != null ? (trips / Math.max(1, goalCfg.days)).toFixed(1).replace(".", ",") : "—"}</div><div class="sub">при ~${short(perTrip ? perHour(perTrip, best ? best.from : rs.from, best ? best.to : rs.to) : 0)}/час</div></div>
  </div>`;
}

/* ================================================================ 🧰 Стоимость билда */
const BUILD_SLOTS = ["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape", "Bag", "Mount", "Potion", "Food"];
let buildState = { q: 1, items: {}, ...store.get("buildState", {}) };
const saveBuild = () => store.set("buildState", buildState);

function showBuild() {
  pvpBox().innerHTML = `<div class="panel"><div class="pvp-head"><div><h2>🧰 Стоимость билда</h2>
      <div class="muted">Собери комплект — сайт покажет его цену, где дешевле каждая вещь и сколько выйдет, если брать всё в одном городе.</div></div>
      <label class="inline-field">Качество <select id="bdQ">${[1, 2, 3, 4, 5].map(q => `<option value="${q}" ${q === buildState.q ? "selected" : ""}>${QUALITY_RU[q]}</option>`).join("")}</select></label></div>
    <div class="build-grid">${BUILD_SLOTS.map(s => `<div class="build-slot"><span class="label">${SLOTS_RU[s]}</span>
      <div class="combo"><input type="search" data-slot="${s}" placeholder="Начни вводить…" autocomplete="off" value="${buildState.items[s] ? esc(nameOf(buildState.items[s]) + " " + tierLabel(buildState.items[s])) : ""}"><ul class="combo-list" hidden></ul></div>
      ${buildState.items[s] ? `<button class="icon-del" data-clear="${s}" aria-label="Убрать">✕</button>` : ""}</div>`).join("")}</div>
    <div id="bdResult"></div></div>`;
  $$(".build-slot input").forEach(inp => attachCombo(inp, inp.nextElementSibling, q => searchItems(q, 10), id => { buildState.items[inp.dataset.slot] = id; saveBuild(); showBuild(); }));
  $("#bdQ").addEventListener("change", e => { buildState.q = +e.target.value; saveBuild(); priceBuild(); });
  pvpBox().querySelectorAll("[data-clear]").forEach(b => b.addEventListener("click", () => { delete buildState.items[b.dataset.clear]; saveBuild(); showBuild(); }));
  priceBuild();
}

async function priceBuild() {
  const box = $("#bdResult"); if (!box) return;
  const items = Object.entries(buildState.items);
  if (!items.length) { box.innerHTML = `<p class="muted small-note">Выбери хотя бы одну вещь. Можно открыть билд из «🔥 Популярные билды».</p>`; return; }
  box.innerHTML = `<p class="muted">Загружаю цены…</p>`;
  const ids = [...new Set(items.map(([, id]) => id))];
  const alternatives = new Map(ids.map(id => [id, id.replace(/^T([5-8])_/, (_, tier) => "T" + (Number(tier) - 1) + "_")])
    .filter(([id, alt]) => alt !== id && Object.hasOwn(ITEMS, alt)));
  let prices;
  try { prices = await fetchPrices([...new Set([...ids, ...alternatives.values()])], [buildState.q]); }
  catch { box.textContent = "Не удалось загрузить цены."; return; }
  const now = Date.now(), byCity = {};
  const rows = items.map(([slot, id]) => {
    let best = null;
    for (const p of prices.filter(p => p.item_id === id && p.city !== "Black Market")) {
      const d = parseDate(p.sell_price_min_date);
      if (!p.sell_price_min || !d || (now - d) / 36e5 > 48) continue;
      (byCity[p.city] = byCity[p.city] || {})[slot] = p.sell_price_min;
      if (!best || p.sell_price_min < best.price) best = { price: p.sell_price_min, city: p.city };
    }
    const alt = alternatives.get(id);
    const cheaper = best && alt && prices.filter(p => p.item_id === alt && p.city !== "Black Market" &&
      p.sell_price_min > 0 && p.sell_price_min < best.price && now - parseDate(p.sell_price_min_date) <= 48 * 36e5)
      .sort((a,b) => a.sell_price_min - b.sell_price_min)[0];
    return { slot, id, best, alt, cheaper };
  });
  const total = rows.reduce((a, r) => a + (r.best ? r.best.price : 0), 0);
  const cities = Object.entries(byCity).filter(([, m]) => Object.keys(m).length === rows.length)
    .map(([c, m]) => ({ c, sum: Object.values(m).reduce((a, v) => a + v, 0) })).sort((a, b) => a.sum - b.sum);
  box.innerHTML = `<div class="calc-result" style="margin-top:14px">
      <div class="stat"><div class="k">Комплект, если брать где дешевле</div><div class="v">${rows.every(r => r.best) ? fmt(total) : "—"}</div></div>
      ${cities[0] ? `<div class="stat"><div class="k">Всё в одном городе</div><div class="v">${fmt(cities[0].sum)}</div><div class="sub">${CITY_RU[cities[0].c]}</div></div>` : ""}
    </div>
    <div class="table-wrap flat"><table class="prices"><thead><tr><th>Слот</th><th>Вещь</th><th class="num">Дешевле всего</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${SLOTS_RU[r.slot]}</td><td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(r.id, buildState.q, 48)}" alt="" style="width:32px;height:32px"><span>${esc(nameOf(r.id))} <span class="muted">${tierLabel(r.id)}</span>${r.cheaper ? `<small class="sub">${esc(nameOf(r.alt))} · ${fmt(r.cheaper.sell_price_min)} · ${CITY_RU[r.cheaper.city]}</small>` : ""}</span></div></td>
        <td class="num">${r.best ? `${fmt(r.best.price)}<div class="sub">${CITY_RU[r.best.city]}</div>` : '<span class="muted">нет свежей цены</span>'}</td></tr>`).join("")}
    </tbody></table></div>
    ${cities.length > 1 ? `<p class="muted small-note">По городам: ${cities.map(x => `${CITY_RU[x.c]} — ${short(x.sum)}`).join(" · ")}</p>` : ""}`;
}

/* ================================================================ 🔥 Популярные билды */
const baseType = id => id.replace(/^T\d_/, "").replace(/@\d$/, "");

async function showPopularBuilds() {
  loading("Собираю снаряжение лучших бойцов…");
  try {
    const pages = await Promise.all([gi("events/killfame", { range: "week", limit: 50, offset: 0 }),
      ...[0, 51, 102, 153].map(o => gi("events", { limit: 51, offset: o }))]);
    const events = [...new Map(pages.flat().map(e => [e.EventId, e])).values()];
    const weapons = {}, builds = {};
    for (const e of events) {
      const eq = e.Killer.Equipment || {};
      if (!eq.MainHand) continue;
      const w = baseType(eq.MainHand.Type);
      const W = weapons[w] = weapons[w] || { n: 0, fame: 0, sample: eq.MainHand.Type };
      W.n++; W.fame += e.TotalVictimKillFame || 0;
      const parts = ["MainHand", "Head", "Armor", "Shoes"].map(s => eq[s] ? baseType(eq[s].Type) : "-");
      const key = parts.join("|");
      const B = builds[key] = builds[key] || { n: 0, fame: 0, eq: {} };
      B.n++; B.fame += e.TotalVictimKillFame || 0;
      if (!B.eq.MainHand) for (const s of ["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape"]) if (eq[s]) B.eq[s] = eq[s].Type;
    }
    const topW = Object.entries(weapons).sort((a, b) => b[1].n - a[1].n).slice(0, 12);
    const topB = Object.entries(builds).filter(([, b]) => b.n >= 2).sort((a, b) => b[1].n - a[1].n || b[1].fame - a[1].fame).slice(0, 10);
    pvpBox().innerHTML = `<div class="panel"><div class="pvp-head"><div><h2>🔥 Популярные билды</h2>
        <div class="muted">Что носят убийцы в последних ${events.length} боях на сервере, включая самые крупные убийства недели.</div></div>
        <a class="btn ghost small" href="#pvp/build">🧰 Свой билд</a></div></div>
      <div class="pvp-cols">
        <div class="panel"><h3>Оружие</h3><ol class="leaderboard">${topW.map(([w, x], i) => `<li><span class="lb-place">${i + 1}.</span>
          <span class="lb-name"><span><img loading="lazy" src="${icon(x.sample, 1, 48)}" alt="" style="width:28px;height:28px;vertical-align:middle"> ${esc(nameOf(x.sample).replace(/\s*\(.*\)$/, ""))}</span><span class="sub">${short(x.fame)} славы</span></span><b>${x.n}</b></li>`).join("")}</ol></div>
        <div class="panel"><h3>Комплекты</h3>${topB.length ? topB.map(([k, b], i) => `<div class="pop-build">
          <div class="gear">${["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape"].filter(s => b.eq[s]).map(s => `<span class="gear-item" title="${esc(SLOTS_RU[s] + ": " + nameOf(b.eq[s]))}"><img loading="lazy" src="${icon(b.eq[s], 1, 64)}" alt=""></span>`).join("")}</div>
          <div class="sub">${b.n} убийств · ${short(b.fame)} славы</div>
          <button class="btn ghost small" data-use-build="${i}">Посчитать стоимость</button></div>`).join("") : `<p class="muted">Повторяющихся комплектов пока мало.</p>`}</div>
      </div>`;
    pvpBox().querySelectorAll("[data-use-build]").forEach(btn => btn.addEventListener("click", () => {
      buildState.items = { ...topB[+btn.dataset.useBuild][1].eq }; saveBuild(); location.hash = "#pvp/build";
    }));
  } catch (e) { fail(e); }
}

/* ================================================================ 🕒 Активность гильдии (день недели × час) */
function activityHeatmap(times) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const t of times) { const d = new Date(t); grid[(d.getDay() + 6) % 7][d.getHours()]++; }
  const max = Math.max(1, ...grid.flat());
  const ramp = ["var(--hm0)", "var(--hm1)", "var(--hm2)", "var(--hm3)", "var(--hm4)", "var(--hm5)"];
  const cell = v => ramp[v ? Math.min(5, 1 + Math.floor(v / max * 4.999)) : 0];
  let peak = { v: 0 };
  grid.forEach((row, d) => row.forEach((v, h) => { if (v > peak.v) peak = { v, d, h }; }));
  return `<div class="heatmap" role="img" aria-label="Активность по дням недели и часам">
      <div class="hm-row hm-head"><span></span>${Array.from({ length: 24 }, (_, h) => `<span>${h % 3 === 0 ? h : ""}</span>`).join("")}</div>
      ${grid.map((row, d) => `<div class="hm-row"><span class="hm-day">${WEEKDAYS[d]}</span>${row.map((v, h) => `<span class="hm-cell" style="background:${cell(v)}" title="${WEEKDAYS[d]}, ${String(h).padStart(2, "0")}:00 — ${v} ${v === 1 ? "бой" : "боёв"}"></span>`).join("")}</div>`).join("")}
    </div>
    <div class="hm-legend"><span class="muted small">меньше</span>${ramp.map(c => `<span class="hm-cell" style="background:${c}"></span>`).join("")}<span class="muted small">больше</span>
      ${peak.v ? `<span class="muted small" style="margin-left:auto">Пик: ${WEEKDAYS[peak.d]} около ${String(peak.h).padStart(2, "0")}:00</span>` : ""}</div>`;
}

/* ================================================================ 🔎 Общий поиск (Ctrl+K) */
const QUICK = [["Инвентарь", "#inventory"], ["Обзор", "#dashboard"], ["Сделки", "#deals"], ["Цены", "#prices"], ["Рейс", "#route"], ["Крафт", "#craft"], ["Аналитика", "#analytics"],
  ["Мой рынок", "#my"], ["PvP", "#pvp"], ["Топ недели", "#pvp/top"], ["Популярные билды", "#pvp/builds"], ["Стоимость билда", "#pvp/build"], ["Слежка", "#pvp/watch"]];
let gsTimer = null;

function openSearch() {
  const m = $("#gsModal"); m.hidden = false;
  const inp = $("#gsInput"); inp.value = ""; inp.focus(); drawSearch("");
}
function closeSearch() { $("#gsModal").hidden = true; }

function drawSearch(q) {
  const list = $("#gsList"), ql = q.trim().toLowerCase();
  const pages = QUICK.filter(([t]) => !ql || t.toLowerCase().includes(ql)).slice(0, ql ? 4 : 11)
    .map(([t, h]) => `<li data-href="${h}"><span class="gs-kind">раздел</span>${esc(t)}</li>`);
  const items = ql.length >= 2 ? searchItems(q, 8).map(id => `<li data-item="${esc(id)}"><img loading="lazy" src="${icon(id, 1, 48)}" alt=""><span>${esc(nameOf(id))} <span class="muted">${tierLabel(id)}</span></span><span class="gs-kind">предмет</span></li>`) : [];
  list.innerHTML = [...pages, ...items].join("") + `<li class="gs-people" hidden></li>`;
  list.querySelector("li:not([hidden])")?.setAttribute("aria-selected", "true");
  clearTimeout(gsTimer);
  if (ql.length >= 3 && (IS_NATIVE || pvp.proxy || pvp.autoProxy)) gsTimer = setTimeout(async () => {
    try {
      const r = await gi("search", { q });
      const ppl = [...(r.players || []).slice(0, 4).map(p => `<li data-href="#pvp/player/${esc(p.Id)}"><span>👤 ${esc(p.Name)} <span class="muted">${esc(p.GuildName || "")}</span></span><span class="gs-kind">игрок</span></li>`),
                   ...(r.guilds || []).slice(0, 3).map(g => `<li data-href="#pvp/guild/${esc(g.Id)}"><span>🏰 ${esc(g.Name)}</span><span class="gs-kind">гильдия</span></li>`)];
      if ($("#gsInput").value === q && ppl.length) $("#gsList").insertAdjacentHTML("beforeend", ppl.join(""));
    } catch { /* без прокси — только предметы и разделы */ }
  }, 350);
}

function pickSearch(li) {
  if (!li) return;
  closeSearch();
  if (li.dataset.item) openItem(li.dataset.item);
  else if (li.dataset.href) location.hash = li.dataset.href;
}

/* ================================================================ 🔗 Ссылки «поделиться» */
async function copyLink(url, btn) {
  try { await navigator.clipboard.writeText(url); btn.textContent = "✓ Ссылка скопирована"; }
  catch { prompt("Скопируй ссылку:", url); }
  setTimeout(() => { btn.textContent = btn.dataset.label; }, 2500);
}

function sharedUrl(kind, details) {
  const base = window.Capacitor ? "https://albion-scanner.alexromanov432.workers.dev/" : location.origin + location.pathname;
  return `${base}#${kind}/${details}`;
}

function handleSharedHash() {
  // Clear the previous route before decoding: malformed or ordinary links must
  // not reuse that route, even when its quote request is still in flight.
  if (currentSharedDeal) {
    currentSharedDeal = null;
    $("#sharedDeal").hidden = true;
    $("#sharedDeal").textContent = "";
  }
  let parts;
  try { parts = location.hash.slice(1).split("/").map(decodeURIComponent); }
  catch { return; }
  if (parts[0] === "route" && parts.length >= 3 && CITY_RU[parts[1]] && CITY_RU[parts[2]]) {
    rs.from = parts[1]; rs.to = parts[2];
    if (+parts[3]) rs.budget = +parts[3];
    if (+parts[4]) rs.capacity = +parts[4];
    saveRs();
    $("#rFrom").value = rs.from; $("#rTo").value = rs.to; $("#rBudget").value = rs.budget; $("#rCap").value = rs.capacity;
    history.replaceState(null, "", "#route");
    $("#routeBtn").click();
  }
  if (parts[0] !== "prices" && parts[0] !== "deal") return;
  const [kind, id, quality, server, from, to, mode] = parts;
  if (!Object.hasOwn(ITEMS, id)) return;
  const q = /^[1-5]$/.test(quality) ? Number(quality) : 1;
  let sharedDeal = null;
  if (kind === "deal") {
    // Older links append buy/sell/profit. Accept them, but never trust or display their prices.
    if (![7, 10].includes(parts.length) || !/^[1-5]$/.test(quality) || !Object.hasOwn(API, server) ||
        !CITIES.includes(from) || from === "Black Market" || !CITIES.includes(to) || from === to ||
        !["instant", "order"].includes(mode) || (to === "Black Market" && mode !== "instant")) return;
    sharedDeal = { id, q, server, from, to, mode };
  }
  if (Object.hasOwn(API, server) && server !== settings.server) {
    const select = $("#server");
    select.value = server;
    select.dispatchEvent(new CustomEvent("change", { detail: { sharedItem: true } }));
  }
  openItem(id, q, false, sharedDeal);
}

/* ================================================================ запуск */
function initIdeas() {
  // журналы — подвкладка «Производства»
  $("#jrBtn").addEventListener("click", journalScan);

  // прем и цель
  for (const [id, obj, key, save, draw] of [["premGold", premCfg, "gold", "premCfg", drawPremium], ["premTurnover", premCfg, "turnover", "premCfg", drawPremium],
    ["goalTarget", goalCfg, "target", "goalCfg", drawGoal], ["goalHave", goalCfg, "have", "goalCfg", drawGoal], ["goalDays", goalCfg, "days", "goalCfg", drawGoal], ["goalPerTrip", goalCfg, "perTrip", "goalCfg", drawGoal]]) {
    const el = $("#" + id); el.value = obj[key] || "";
    el.addEventListener("change", () => { obj[key] = Math.max(0, +el.value || 0); store.set(save, obj); draw(); });
  }
  document.addEventListener("tabshown", e => { if (e.detail === "my") { drawPremium(); drawGoal(); } });
  setTimeout(() => { drawPremium(); drawGoal(); }, 3000);

  // общий поиск
  $("#gsOpen").addEventListener("click", openSearch);
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
    if (e.key === "Escape" && !$("#gsModal").hidden) closeSearch();
  });
  $("#gsModal").addEventListener("click", e => { if (e.target.id === "gsModal") closeSearch(); });
  $("#gsInput").addEventListener("input", e => drawSearch(e.target.value));
  $("#gsInput").addEventListener("keydown", e => {
    const lis = [...$$("#gsList li:not([hidden])")], i = lis.findIndex(l => l.getAttribute("aria-selected") === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); lis.forEach(l => l.removeAttribute("aria-selected"));
      const n = lis[Math.max(0, Math.min(lis.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]; n && n.setAttribute("aria-selected", "true"); n && n.scrollIntoView({ block: "nearest" });
    }
    if (e.key === "Enter") { e.preventDefault(); pickSearch(lis[Math.max(0, i)]); }
  });
  $("#gsList").addEventListener("click", e => pickSearch(e.target.closest("li")));

  // поделиться
  $("#routeShare").dataset.label = $("#routeShare").textContent;
  $("#routeShare").addEventListener("click", e => copyLink(`${location.origin}${location.pathname}#route/${encodeURIComponent(rs.from)}/${encodeURIComponent(rs.to)}/${rs.budget}/${rs.capacity}`, e.currentTarget));
  $("#itemShare").dataset.label = $("#itemShare").textContent;
  $("#itemShare").addEventListener("click", e => copyLink(sharedUrl("prices", `${encodeURIComponent(currentItem)}/${+$("#priceQuality").value || 1}/${settings.server}`), e.currentTarget));
  handleSharedHash();
  window.addEventListener("hashchange", handleSharedHash);   // ссылку вставили в уже открытую вкладку
}

document.addEventListener("itemsready", initIdeas);
