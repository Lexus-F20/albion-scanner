"use strict";
/* Вкладка PvP: игроки, гильдии, килборд, битвы, регир. Официальный API игры — через прокси (см. proxy/README.md) */

const SLOTS_RU = { MainHand: "Оружие", OffHand: "Вторая рука", Head: "Голова", Armor: "Броня", Shoes: "Обувь",
                   Cape: "Плащ", Bag: "Сумка", Mount: "Маунт", Potion: "Зелье", Food: "Еда" };
const SLOT_ORDER = ["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape", "Bag", "Mount", "Potion", "Food"];
const KB_URL = { europe: "https://europe.albiononline.com/en/killboard/kill/", west: "https://albiononline.com/en/killboard/kill/", east: "https://east.albiononline.com/en/killboard/kill/" };
const VALUE_CITIES = CITIES.filter(c => c !== "Black Market");

let pvp = { proxy: store.get("pvpProxy", ""), myGuild: store.get("myGuild", null), regearSlots: store.get("regearSlots", ["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape"]) };
const valueCache = new Map();  // "id|q" -> silver

/* ---------------------------------------------------------------- API */

// В Android-приложении запросы идут через систему, без ограничений браузера — прокси не нужен
const IS_NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const GAMEINFO = { europe: "https://gameinfo-ams.albiononline.com/api/gameinfo", west: "https://gameinfo.albiononline.com/api/gameinfo", east: "https://gameinfo-sgp.albiononline.com/api/gameinfo" };

async function gi(path, params = {}) {
  const qs = new URLSearchParams(params).toString();
  if (IS_NATIVE) return getJSON(`${GAMEINFO[settings.server]}/${path}${qs ? "?" + qs : ""}`, 3);
  const base = pvp.proxy || pvp.autoProxy;
  if (!base) throw new Error("Не указан адрес прокси");
  return getJSON(`${base.replace(/\/+$/, "")}/${settings.server}/${path}${qs ? "?" + qs : ""}`, 3);
}

/* Оценка снаряжения: нижняя четверть свежих цен на рынках, иначе средняя цена продаж за неделю */
async function valueItems(pairs) {
  const need = [...new Set(pairs.map(([i, q]) => `${i}|${q || 1}`))].filter(k => !valueCache.has(k));
  if (need.length) {
    const byQ = {};
    need.forEach(k => { const [i, q] = k.split("|"); (byQ[q] = byQ[q] || new Set()).add(i); });
    const now = new Date(), found = {};
    for (const [q, items] of Object.entries(byQ)) {
      try {
        for (const p of await fetchPrices([...items], [+q])) {
          const d = parseDate(p.sell_price_min_date);
          if (VALUE_CITIES.includes(p.city) && p.sell_price_min && d && (now - d) / 36e5 < 48)
            (found[`${p.item_id}|${q}`] = found[`${p.item_id}|${q}`] || []).push(p.sell_price_min);
        }
      } catch { /* нет цен — попробуем историю */ }
    }
    for (const [k, v] of Object.entries(found)) { v.sort((a, b) => a - b); valueCache.set(k, v[Math.floor(v.length / 4)]); }
    const missing = need.filter(k => !valueCache.has(k));
    if (missing.length) {
      const items = [...new Set(missing.map(k => k.split("|")[0]))], quals = [...new Set(missing.map(k => +k.split("|")[1]))];
      try {
        const st = await fetchHistoryStats(items, quals, 7);
        const best = {};
        for (const [key, s] of st) { const [i, q] = key.split("|"); const k = `${i}|${q}`; if (s.avg && (!best[k] || s.perDay > best[k].perDay)) best[k] = s; }
        for (const k of missing) valueCache.set(k, best[k] ? best[k].avg : 0);
      } catch { missing.forEach(k => valueCache.set(k, 0)); }
    }
  }
  const out = {};
  pairs.forEach(([i, q]) => { out[`${i}|${q || 1}`] = valueCache.get(`${i}|${q || 1}`) || 0; });
  return out;
}

function eqItems(eq, slots) {
  return SLOT_ORDER.filter(s => eq && eq[s] && (!slots || slots.includes(s))).map(s => ({ slot: s, id: eq[s].Type, q: eq[s].Quality || 1, n: eq[s].Count || 1 }));
}
async function valueEvents(events, slots) {
  const pairs = events.flatMap(e => eqItems(e.Victim.Equipment, slots).map(x => [x.id, x.q]));
  const vals = await valueItems(pairs);
  for (const e of events) {
    e._items = eqItems(e.Victim.Equipment, slots).map(x => ({ ...x, v: (vals[`${x.id}|${x.q}`] || 0) * x.n }));
    e._value = e._items.reduce((a, x) => a + x.v, 0);
    e._unknown = e._items.some(x => !x.v);
  }
}

/* ---------------------------------------------------------------- вид */

const short2 = n => n >= 1e9 ? (typeof LANG !== "undefined" && LANG === "en" ? (n / 1e9).toFixed(1) + "B" : (n / 1e9).toFixed(1).replace(".", ",") + " млрд") : short(n);
const pvpBox = () => $("#pvpView");
const loading = (t = "Загружаю…") => { pvpBox().innerHTML = `<div class="panel"><p class="muted">${t}</p></div>`; };
const fail = e => { pvpBox().innerHTML = `<div class="panel"><p>Не удалось загрузить: ${esc(e.message)}</p><p class="muted">Проверь адрес прокси. API игры иногда отвечает медленно — попробуй ещё раз.</p></div>`; };
const kbLink = id => KB_URL[settings.server] + id;
const timeStr = s => new Date(s.slice(0, 19) + "Z").toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
const playerLink = (id, name) => `<a href="#pvp/player/${esc(id)}">${esc(name)}</a>`;
const guildLink = (id, name) => id ? `<a href="#pvp/guild/${esc(id)}">${esc(name)}</a>` : esc(name || "—");

function gearIcons(items) {
  return `<div class="gear">${items.map(x => `<span class="gear-item" title="${esc(`${SLOTS_RU[x.slot]}: ${nameOf(x.id)} ${tierLabel(x.id)} · ${QUALITY_RU[x.q] || ""}${x.n > 1 ? " ×" + x.n : ""} — ${x.v ? fmt(x.v) : "нет цены"}`)}">
    <img loading="lazy" src="${icon(x.id, x.q, 64)}" alt="${esc(nameOf(x.id))}">${x.n > 1 ? `<b>${x.n}</b>` : ""}</span>`).join("")}</div>`;
}

function eventRow(e, perspective) {
  const k = e.Killer, v = e.Victim;
  const isDeath = perspective ? v.Id === perspective || v.GuildId === perspective : false;
  return `<tr>
    <td class="nowrap">${timeStr(e.TimeStamp)}</td>
    <td>${isDeath ? "💀" : "⚔️"} ${playerLink(k.Id, k.Name)} <span class="sub">${esc(k.GuildName || "")} · IP ${Math.round(k.AverageItemPower || 0)}</span>
      <div>→ ${playerLink(v.Id, v.Name)} <span class="sub">${esc(v.GuildName || "")} · IP ${Math.round(v.AverageItemPower || 0)}</span></div></td>
    <td>${gearIcons(e._items || [])}</td>
    <td class="num"><b>${fmt(e._value || 0)}</b>${e._unknown ? '<div class="sub">не всё оценено</div>' : ""}<div class="sub">${fmt(e.TotalVictimKillFame || 0)} славы</div></td>
    <td class="num"><a href="${kbLink(e.EventId)}" target="_blank" rel="noopener" title="Открыть на килборде игры">↗</a></td></tr>`;
}
function eventsTable(events, perspective) {
  if (!events.length) return `<p class="muted">Пусто.</p>`;
  return `<div class="table-wrap flat"><table class="prices events"><thead><tr><th>Время</th><th>Кто кого</th><th>Снаряжение жертвы</th><th class="num">Стоимость</th><th></th></tr></thead>
    <tbody>${events.map(e => eventRow(e, perspective)).join("")}</tbody></table></div>`;
}

/* ---------------------------------------------------------------- поиск */

async function pvpSearch(q) {
  if (!q.trim()) return;
  const box = $("#pvpResults");
  box.innerHTML = `<p class="muted">Ищу…</p>`;
  try {
    const r = await gi("search", { q });
    const pl = (r.players || []).slice(0, 10), gl = (r.guilds || []).slice(0, 10);
    if (!pl.length && !gl.length) { box.innerHTML = `<p class="muted">Ничего не найдено.</p>`; return; }
    box.innerHTML = `<div class="result-cols">
      ${pl.length ? `<div><div class="label">Игроки</div>${pl.map(p => `<a class="result" href="#pvp/player/${esc(p.Id)}">👤 <b>${esc(p.Name)}</b> <span class="sub">${esc(p.GuildName || "без гильдии")} · ${short2(p.KillFame || 0)} славы</span></a>`).join("")}</div>` : ""}
      ${gl.length ? `<div><div class="label">Гильдии</div>${gl.map(g => `<a class="result" href="#pvp/guild/${esc(g.Id)}">🏰 <b>${esc(g.Name)}</b> <span class="sub">${esc(g.AllianceName || "")}${g.KillFame ? " · " + short2(g.KillFame) + " славы" : ""}</span></a>`).join("")}</div>` : ""}
    </div>`;
  } catch (e) { box.innerHTML = `<p>Ошибка: ${esc(e.message)}</p>`; }
}

/* ---------------------------------------------------------------- игрок */

async function showPlayer(id) {
  loading();
  try {
    const [p, kills, deaths] = await Promise.all([gi(`players/${id}`), gi(`players/${id}/kills`), gi(`players/${id}/deaths`)]);
    const ls = p.LifetimeStatistics || {};
    pvpBox().innerHTML = `<div class="panel">
      <div class="pvp-head"><div><h2>👤 ${esc(p.Name)}</h2><div class="muted">${guildLink(p.GuildId, p.GuildName || "без гильдии")}${p.AllianceName ? " · " + esc(p.AllianceName) : ""}</div></div>${watchButton("player", p.Id, p.Name)}</div>
      <div class="calc-result">
        ${stat("Слава за убийства", short2(p.KillFame || 0))}${stat("Слава за смерти", short2(p.DeathFame || 0))}${stat("Соотношение", p.FameRatio ?? "—")}
        ${stat("PvE", short2((ls.PvE || {}).Total || 0))}${stat("Сбор", short2(((ls.Gathering || {}).All || {}).Total || 0))}${stat("Крафт", short2((ls.Crafting || {}).Total || 0))}
      </div></div>
      <div class="panel"><div class="chart-head"><h3>Последние бои</h3>
        <div class="presets"><button class="pill active" data-ev="all">Все</button><button class="pill" data-ev="kills">Убийства</button><button class="pill" data-ev="deaths">Смерти</button></div></div>
        <div id="evBox"><p class="muted">Оцениваю снаряжение…</p></div></div>`;
    const all = [...kills, ...deaths].sort((a, b) => b.EventId - a.EventId);
    await valueEvents(all);
    const lost = deaths.reduce((a, e) => a + (e._value || 0), 0), won = kills.reduce((a, e) => a + (e._value || 0), 0);
    const draw = f => { $("#evBox").innerHTML = `<p class="muted small-note">Уничтожено снаряжения врагов: <b>${fmt(won)}</b> · потеряно своего: <b>${fmt(lost)}</b> (по последним ${kills.length} убийствам и ${deaths.length} смертям)</p>` + eventsTable(f === "kills" ? kills : f === "deaths" ? deaths : all, id); };
    draw("all");
    $$("[data-ev]").forEach(b => b.addEventListener("click", () => { $$("[data-ev]").forEach(x => x.classList.toggle("active", x === b)); draw(b.dataset.ev); }));
  } catch (e) { fail(e); }
}

/* ---------------------------------------------------------------- гильдия */

async function showGuild(id) {
  loading();
  try {
    const [g, members, battles] = await Promise.all([gi(`guilds/${id}`), gi(`guilds/${id}/members`), gi("battles", { range: "week", limit: 20, offset: 0, sort: "recent", guildId: id }).catch(() => [])]);
    const isMine = pvp.myGuild && pvp.myGuild.id === id;
    const top = [...members].sort((a, b) => (b.KillFame || 0) - (a.KillFame || 0));
    pvpBox().innerHTML = `<div class="panel">
      <div class="pvp-head"><div><h2>🏰 ${esc(g.Name)}${g.AllianceTag ? ` <span class="muted">[${esc(g.AllianceTag)}]</span>` : ""}</h2>
        <div class="muted">Основатель: ${esc(g.FounderName || "—")} · основана ${(g.Founded || "").slice(0, 10)}</div></div>
        <div class="pvp-links"><button class="btn ghost small" id="myGuildBtn" aria-pressed="${isMine}">${isMine ? "★ Моя гильдия" : "☆ Сделать моей гильдией"}</button>${watchButton("guild", id, g.Name)}</div></div>
      ${compareBox(id)}
      <div class="calc-result">${stat("Участников", g.MemberCount || members.length)}${stat("Слава за убийства", short2(g.killFame || 0))}${stat("Слава за смерти", short2(g.DeathFame || 0))}${stat("Битв за неделю", battles.length)}</div></div>
      <div class="pvp-cols">
        <div class="panel"><h3>⚔️ Лента гильдии</h3><div id="feedBox"><p class="muted">Загружаю…</p></div></div>
        <div class="panel"><h3>📜 Битвы за неделю</h3>${battles.length ? `<div class="table-wrap flat"><table class="prices"><thead><tr><th>Когда</th><th class="num">Игроков</th><th class="num">Наши ⚔️/💀</th></tr></thead><tbody>${battles.map(b => {
          const ours = Object.values(b.players || {}).filter(p => p.guildId === id);
          return `<tr class="click" data-href="#pvp/battle/${b.id}"><td><a href="#pvp/battle/${b.id}">${timeStr(b.startTime)}</a></td><td class="num">${Object.keys(b.players || {}).length}</td><td class="num">${ours.reduce((a, p) => a + p.kills, 0)} / ${ours.reduce((a, p) => a + p.deaths, 0)}</td></tr>`;
        }).join("")}</tbody></table></div>` : `<p class="muted">За неделю битв нет.</p>`}</div>
      </div>
      <div class="panel" id="topsPanel">
        <div class="chart-head"><h3>🏆 Топы гильдии</h3>
          <div class="presets" role="group" aria-label="Период"><button class="pill active" data-period="week">За неделю</button><button class="pill" data-period="all">За всё время</button></div></div>
        <div class="chips tops-boards" id="topBoards"></div>
        <div id="topsBox"><p class="muted">Считаю…</p></div>
      </div>
      <div class="panel"><h3>🕒 Когда гильдия воюет</h3><p class="muted small-note">Убийства и смерти за 7 дней по дням недели и часам (твоё время).</p><div id="heatBox"><p class="muted">Считаю…</p></div></div>
      <div class="panel"><h3>👥 Участники</h3><div class="table-wrap flat"><table class="prices"><thead><tr><th>#</th><th>Игрок</th><th class="num">Слава PvP</th><th class="num">Смерти</th><th class="num">Соотн.</th><th class="num">PvE</th></tr></thead><tbody>
        ${top.map((m, i) => `<tr><td>${i + 1}</td><td>${playerLink(m.Id, m.Name)}</td><td class="num">${short2(m.KillFame || 0)}</td><td class="num">${short2(m.DeathFame || 0)}</td><td class="num">${m.FameRatio ?? "—"}</td><td class="num">${short2(((m.LifetimeStatistics || {}).PvE || {}).Total || 0)}</td></tr>`).join("")}
      </tbody></table></div></div>`;
    $("#myGuildBtn").addEventListener("click", () => {
      pvp.myGuild = isMine ? null : { id, name: g.Name };
      store.set("myGuild", pvp.myGuild); renderMyGuildBtn(); showGuild(id);
    });
    initTops(id, members);
    guildWeek(id).then(() => { const c = weekCache.get(id); if ($("#heatBox")) $("#heatBox").innerHTML = c && c.times.length ? activityHeatmap(c.times) : `<p class="muted">За неделю боёв нет.</p>`; }).catch(() => {});
    const feed = await gi("events", { guildId: id, limit: 30, offset: 0 });
    await valueEvents(feed);
    $("#feedBox").innerHTML = eventsTable(feed, id);
  } catch (e) { fail(e); }
}

/* ---------------------------------------------------------------- топы */

const WEEK_BOARDS = { kills: "Убийства", assists: "Участие", fame: "Слава ≈", damage: "Урон", heal: "Лечение", deaths: "Смерти" };
const ALL_BOARDS = {
  pvp: ["Слава PvP", m => m.KillFame || 0], ratio: ["Соотношение", m => m.FameRatio || 0],
  pve: ["PvE", m => ((m.LifetimeStatistics || {}).PvE || {}).Total || 0],
  gathering: ["Сбор", m => (((m.LifetimeStatistics || {}).Gathering || {}).All || {}).Total || 0],
  crafting: ["Крафт", m => ((m.LifetimeStatistics || {}).Crafting || {}).Total || 0],
  fishing: ["Рыбалка", m => (m.LifetimeStatistics || {}).FishingFame || 0],
};
const MEDALS = ["🥇", "🥈", "🥉"];
const weekCache = new Map();
const tsOf = s => new Date(s.slice(0, 19) + "Z").getTime();

/* Неделя гильдии: убийства из ленты событий (она содержит только убийства гильдии), смерти — из битв */
async function guildWeek(gid) {
  const c = weekCache.get(gid);
  if (c && Date.now() - c.t < 10 * 60000) return c.st;
  const since = Date.now() - 7 * 864e5, st = {}, times = [];
  const P = x => st[x.Id] = st[x.Id] || { id: x.Id, name: x.Name, kills: 0, assists: 0, deaths: 0, damage: 0, heal: 0, fame: 0, best: null };
  const seen = new Set();
  for (let off = 0; off <= 1000; off += 51) {
    const page = await gi("events", { guildId: gid, limit: 51, offset: off });
    let old = false;
    for (const e of page) {
      if (tsOf(e.TimeStamp) < since) { old = true; continue; }
      if (seen.has(e.EventId)) continue;
      seen.add(e.EventId);
      const k = e.Killer, fame = e.TotalVictimKillFame || 0;
      const parts = (e.Participants || []).filter(x => x.GuildId === gid);
      const n = Math.max(1, e.numberOfParticipants || (e.Participants || []).length || 1);
      if (k.GuildId === gid) {
        const s = P(k);
        s.kills++;
        times.push(tsOf(e.TimeStamp));
        if (!s.best || fame > s.best.fame) s.best = { fame, victim: e.Victim.Name, event: e.EventId };
        if (!parts.length) s.fame += fame;
      }
      for (const x of parts) {
        const s = P(x);
        if (x.Id !== k.Id) s.assists++;
        s.damage += x.DamageDone || 0;
        s.heal += x.SupportHealingDone || 0;
        s.fame += fame / n;
      }
    }
    if (old || page.length < 51) break;
  }
  for (let off = 0; off <= 1000; off += 51) {
    const page = await gi("battles", { range: "week", limit: 51, offset: off, sort: "recent", guildId: gid });
    let old = false;
    for (const b of page) {
      if (tsOf(b.startTime) < since) { old = true; continue; }
      for (const [pid, p] of Object.entries(b.players || {}))
        if (p.guildId === gid && p.deaths) { P({ Id: pid, Name: p.name }).deaths += p.deaths; for (let i = 0; i < p.deaths; i++) times.push(tsOf(b.startTime)); }
    }
    if (old || page.length < 51) break;
  }
  weekCache.set(gid, { t: Date.now(), st, times });
  return st;
}

function initTops(gid, members) {
  let period = "week", board = "kills";
  const draw = async () => {
    const boards = period === "week" ? Object.entries(WEEK_BOARDS) : Object.entries(ALL_BOARDS).map(([k, v]) => [k, v[0]]);
    if (!boards.some(([k]) => k === board)) board = boards[0][0];
    $("#topBoards").innerHTML = boards.map(([k, t]) => `<button type="button" class="chip" data-board="${k}" aria-pressed="${k === board}">${t}</button>`).join("");
    const box = $("#topsBox");
    let rows;
    if (period === "week") {
      box.innerHTML = `<p class="muted">Считаю статистику за неделю…</p>`;
      let st;
      try { st = await guildWeek(gid); } catch (e) { box.innerHTML = `<p>Ошибка: ${esc(e.message)}</p>`; return; }
      if (period !== "week") return;
      rows = Object.values(st).filter(r => r[board]).sort((a, b) => b[board] - a[board]).slice(0, 20)
        .map(r => ({ id: r.id, name: r.name, v: ["kills", "assists", "deaths"].includes(board) ? fmt(r[board]) : short2(r[board]),
                     extra: board === "kills" && r.best ? `лучшее: ${esc(r.best.victim)}, ${short2(r.best.fame)} славы` : "" }));
    } else {
      const fn = ALL_BOARDS[board][1];
      rows = members.filter(m => fn(m) && (board !== "ratio" || (m.KillFame || 0) >= 1e6)).sort((a, b) => fn(b) - fn(a)).slice(0, 20)
        .map(m => ({ id: m.Id, name: m.Name, v: board === "ratio" ? fn(m) : short2(fn(m)), extra: "" }));
    }
    const medal = i => MEDALS[i] || `${i + 1}.`;
    const note = period === "week"
      ? "По килборду за 7 дней (до ~1000 последних событий). Слава ≈ — доля славы за убийства, в которых игрок участвовал."
      : board === "ratio" ? "Только игроки со славой в PvP от 1 млн." : "За всё время игры.";
    box.innerHTML = rows.length
      ? `<ol class="leaderboard">${rows.map((r, i) => `<li><span class="lb-place">${medal(i)}</span>
          <span class="lb-name">${playerLink(r.id, r.name)}${r.extra ? `<span class="sub">${r.extra}</span>` : ""}</span><b>${r.v}</b></li>`).join("")}</ol>
         <p class="muted small-note">${note}</p>`
      : `<p class="muted">Пока пусто.</p>`;
  };
  $("#topsPanel").addEventListener("click", e => {
    const pb = e.target.closest("[data-period]"), bb = e.target.closest("[data-board]");
    if (pb) { period = pb.dataset.period; $$("#topsPanel [data-period]").forEach(x => x.classList.toggle("active", x === pb)); draw(); }
    if (bb) { board = bb.dataset.board; draw(); }
  });
  draw();
}

/* Топ недели по всему серверу */
async function showServerTop() {
  loading();
  try {
    const since = Date.now() - 7 * 864e5;
    const [kills, battles] = await Promise.all([
      gi("events/killfame", { range: "week", limit: 15, offset: 0 }),
      gi("battles", { range: "week", limit: 40, offset: 0, sort: "totalfame" }),
    ]);
    const bl = battles.filter(b => tsOf(b.startTime) >= since).slice(0, 10);
    const battleRows = bl.map(b => {
      const g = {};
      Object.values(b.players || {}).forEach(p => { if (p.guildName) g[p.guildName] = (g[p.guildName] || 0) + 1; });
      const top = Object.entries(g).sort((a, c) => c[1] - a[1]).slice(0, 3).map(x => esc(x[0])).join(", ");
      return `<tr class="click" data-href="#pvp/battle/${b.id}"><td class="nowrap"><a href="#pvp/battle/${b.id}">${timeStr(b.startTime)}</a></td><td>${top}</td>
        <td class="num">${Object.keys(b.players || {}).length}</td><td class="num">${b.totalKills}</td><td class="num">${short2(b.totalFame || 0)}</td></tr>`;
    }).join("");
    pvpBox().innerHTML = `<div class="panel"><div class="pvp-head"><div><h2>🏆 Топ недели на сервере</h2>
      <div class="muted">Самые крупные убийства и битвы за 7 дней</div></div></div></div>
      <div class="panel"><h3>💥 Самые крупные убийства</h3><div id="topKillsBox"><p class="muted">Оцениваю снаряжение…</p></div></div>
      <div class="panel"><h3>⚔️ Крупнейшие битвы</h3><div class="table-wrap flat"><table class="prices">
        <thead><tr><th>Когда</th><th>Гильдии</th><th class="num">Игроков</th><th class="num">Убийств</th><th class="num">Слава</th></tr></thead>
        <tbody>${battleRows}</tbody></table></div></div>`;
    await valueEvents(kills);
    $("#topKillsBox").innerHTML = eventsTable(kills);
  } catch (e) { fail(e); }
}

/* ---------------------------------------------------------------- сравнение гильдий */

async function guildSnapshot(id) {
  const [g, members, battles] = await Promise.all([
    gi(`guilds/${id}`), gi(`guilds/${id}/members`),
    gi("battles", { range: "week", limit: 51, offset: 0, sort: "recent", guildId: id }).catch(() => []),
  ]);
  const since = Date.now() - 7 * 864e5;
  const week = await guildWeek(id).catch(() => ({}));
  const rows = Object.values(week);
  const pvp = m => m.KillFame || 0;
  return {
    id, name: g.Name, tag: g.AllianceTag, members: g.MemberCount || members.length,
    killFame: g.killFame || 0, deathFame: g.DeathFame || 0,
    ratio: g.DeathFame ? (g.killFame || 0) / g.DeathFame : 0,
    battles: battles.filter(b => tsOf(b.startTime) >= since).length,
    kills: rows.reduce((a, r) => a + r.kills, 0), deaths: rows.reduce((a, r) => a + r.deaths, 0),
    active: rows.filter(r => r.kills || r.deaths || r.assists).length,
    avgPvp: members.length ? members.reduce((a, m) => a + pvp(m), 0) / members.length : 0,
    top: [...members].sort((a, b) => pvp(b) - pvp(a)).slice(0, 5),
  };
}

async function showCompare(a, b) {
  loading("Собираю статистику обеих гильдий…");
  try {
    const [A, B] = await Promise.all([guildSnapshot(a), guildSnapshot(b)]);
    const metric = (label, ka, fmtv = short2, higherBetter = true) => {
      const va = A[ka], vb = B[ka];
      const win = va === vb ? 0 : (va > vb) === higherBetter ? 1 : 2;
      return `<tr><td>${label}</td><td class="num ${win === 1 ? "best" : ""}">${fmtv(va)}</td><td class="num ${win === 2 ? "best" : ""}">${fmtv(vb)}</td></tr>`;
    };
    const int = v => fmt(v), ratio = v => v ? v.toFixed(2).replace(".", ",") : "—";
    const tops = (G) => G.top.map((m, i) => `<li><span class="lb-place">${["🥇", "🥈", "🥉"][i] || i + 1 + "."}</span><span class="lb-name">${playerLink(m.Id, m.Name)}</span><b>${short2(m.KillFame || 0)}</b></li>`).join("");
    pvpBox().innerHTML = `<div class="panel"><div class="pvp-head"><div><h2>⚖️ ${esc(A.name)} против ${esc(B.name)}</h2>
        <div class="muted">Зелёным — у кого лучше. Неделя — по килборду за 7 дней.</div></div></div>
      <div class="table-wrap flat"><table class="prices compare"><thead><tr><th></th><th class="num">${guildLink(A.id, A.name)}</th><th class="num">${guildLink(B.id, B.name)}</th></tr></thead><tbody>
        ${metric("Участников", "members", int)}
        ${metric("Активных в PvP за неделю", "active", int)}
        ${metric("Убийств за неделю", "kills", int)}
        ${metric("Смертей за неделю", "deaths", int, false)}
        ${metric("Битв за неделю", "battles", int)}
        ${metric("Слава за убийства (всего)", "killFame")}
        ${metric("Слава за смерти (всего)", "deathFame", short2, false)}
        ${metric("Соотношение убийств/смертей", "ratio", ratio)}
        ${metric("Средняя слава PvP на участника", "avgPvp")}
      </tbody></table></div></div>
      <div class="pvp-cols"><div class="panel"><h3>Лучшие бойцы ${esc(A.name)}</h3><ol class="leaderboard">${tops(A)}</ol></div>
        <div class="panel"><h3>Лучшие бойцы ${esc(B.name)}</h3><ol class="leaderboard">${tops(B)}</ol></div></div>`;
  } catch (e) { fail(e); }
}

function compareBox(id) {
  return `<form class="watch-form compare-form" data-compare="${esc(id)}">
    <input type="search" placeholder="С какой гильдией сравнить?" required aria-label="Гильдия для сравнения">
    <button class="btn ghost small" type="submit">⚖️ Сравнить</button><span class="muted small compare-status"></span></form>`;
}

async function startCompare(form) {
  const q = form.querySelector("input").value.trim(), st = form.querySelector(".compare-status");
  if (!q) return;
  st.textContent = "Ищу…";
  try {
    const r = await gi("search", { q });
    const g = (r.guilds || []).find(x => x.Name.toLowerCase() === q.toLowerCase()) || (r.guilds || [])[0];
    if (!g) { st.textContent = "Гильдия не найдена"; return; }
    location.hash = `#pvp/compare/${form.dataset.compare}/${g.Id}`;
  } catch (e) { st.textContent = "Ошибка: " + e.message; }
}

/* ---------------------------------------------------------------- слежка за врагами */

let watchList = store.get("pvpWatch", []);         // [{type: "player"|"guild", id, name}]
let watchSeen = new Set(store.get("pvpWatchSeen", []));
let watchFeed = store.get("pvpWatchFeed", []);     // последние события по слежке
let watchTimer = null;
const isWatched = id => watchList.some(w => w.id === id);

function watchButton(type, id, name) {
  const on = isWatched(id);
  return `<button class="btn ghost small" data-watch-type="${type}" data-watch-id="${esc(id)}" data-watch-name="${esc(name)}" aria-pressed="${on}">${on ? "👁 Слежу" : "👁 Следить"}</button>`;
}

function toggleWatch(btn) {
  const { watchType: type, watchId: id, watchName: name } = btn.dataset;
  if (isWatched(id)) watchList = watchList.filter(w => w.id !== id);
  else {
    watchList.push({ type, id, name });
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
  }
  store.set("pvpWatch", watchList);
  btn.setAttribute("aria-pressed", isWatched(id));
  btn.textContent = isWatched(id) ? "👁 Слежу" : "👁 Следить";
  startWatch();
}

async function pollWatch(first = false) {
  if (!watchList.length || !(IS_NATIVE || pvp.proxy || pvp.autoProxy)) return;
  const fresh = [];
  for (const w of watchList) {
    try {
      const evs = w.type === "player"
        ? [...await gi(`players/${w.id}/kills`), ...await gi(`players/${w.id}/deaths`)]
        : await gi("events", { guildId: w.id, limit: 20, offset: 0 });
      for (const e of evs) {
        if (watchSeen.has(e.EventId)) continue;
        watchSeen.add(e.EventId);
        if (Date.now() - tsOf(e.TimeStamp) > 24 * 36e5) continue;   // старое не показываем
        fresh.push({ w: w.name, id: e.EventId, t: e.TimeStamp, k: e.Killer.Name, kid: e.Killer.Id, kg: e.Killer.GuildName || "",
                     v: e.Victim.Name, vid: e.Victim.Id, vg: e.Victim.GuildName || "", fame: e.TotalVictimKillFame || 0 });
      }
    } catch { /* сеть — попробуем в следующий раз */ }
  }
  store.set("pvpWatchSeen", [...watchSeen].slice(-3000));
  if (!fresh.length) return;
  fresh.sort((a, b) => tsOf(b.t) - tsOf(a.t));
  watchFeed = [...fresh, ...watchFeed].slice(0, 60);
  store.set("pvpWatchFeed", watchFeed);
  if (!first && "Notification" in window && Notification.permission === "granted") {
    const e = fresh[0];
    new Notification(`👁 ${e.w}: ${fresh.length > 1 ? fresh.length + " новых боя" : "новый бой"}`, {
      body: `${e.k}${e.kg ? " [" + e.kg + "]" : ""} убил ${e.v}${e.vg ? " [" + e.vg + "]" : ""} · ${fmt(e.fame)} славы`, tag: "pvp-watch",
    });
  }
  if (location.hash === "#pvp/watch") showWatch();
}

function startWatch() {
  clearInterval(watchTimer);
  if (!watchList.length) return;
  watchTimer = setInterval(() => { if (!document.hidden) pollWatch(); }, 2 * 60000);
}

function showWatch() {
  pvpBox().innerHTML = `<div class="panel"><div class="pvp-head"><div><h2>👁 Слежка</h2>
      <div class="muted">Сайт проверяет килборд каждые 2 минуты, пока он открыт, и присылает уведомление, когда игрок или гильдия из списка кого-то убивает или погибает.</div></div>
      <button class="btn ghost small" id="watchNow">Проверить сейчас</button></div>
    ${watchList.length ? `<div class="chips watch-chips">${watchList.map(w => `<span class="chip" aria-pressed="true">${w.type === "guild" ? "🏰" : "👤"}
        <a href="#pvp/${w.type}/${esc(w.id)}">${esc(w.name)}</a> <button class="icon-del" data-unwatch="${esc(w.id)}" aria-label="Перестать следить">✕</button></span>`).join("")}</div>`
      : `<p class="muted">Список пуст. Открой игрока или гильдию и нажми «👁 Следить».</p>`}</div>
    <div class="panel"><h3>Последние события</h3>${watchFeed.length ? `<div class="table-wrap flat"><table class="prices"><thead><tr><th>Время</th><th>За кем</th><th>Кто кого</th><th class="num">Слава</th><th></th></tr></thead><tbody>
      ${watchFeed.map(e => `<tr><td class="nowrap">${timeStr(e.t)}</td><td>${esc(e.w)}</td>
        <td>${playerLink(e.kid, e.k)} <span class="sub">${esc(e.kg)}</span> → ${playerLink(e.vid, e.v)} <span class="sub">${esc(e.vg)}</span></td>
        <td class="num">${fmt(e.fame)}</td><td class="num"><a href="${kbLink(e.id)}" target="_blank" rel="noopener">↗</a></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Новых событий пока нет. Показываются бои не старше суток.</p>`}</div>`;
}

/* ---------------------------------------------------------------- битва и регир */

async function showBattle(id) {
  loading();
  try {
    const b = await gi(`battles/${id}`);
    const players = Object.values(b.players || {});
    const guilds = {};
    for (const p of players) {
      const k = p.guildId || "-";
      const g = guilds[k] = guilds[k] || { id: p.guildId, name: p.guildName || "Без гильдии", alliance: p.allianceName, players: 0, kills: 0, deaths: 0, fame: 0 };
      g.players++; g.kills += p.kills; g.deaths += p.deaths; g.fame += p.killFame;
    }
    const gl = Object.values(guilds).sort((a, b) => b.players - a.players || b.fame - a.fame);
    const top = [...players].sort((a, b) => b.kills - a.kills || b.killFame - a.killFame).slice(0, 15);
    const def = gl.find(g => pvp.myGuild && g.id === pvp.myGuild.id) || gl.find(g => g.deaths) || gl[0];
    pvpBox().innerHTML = `<div class="panel">
      <div class="pvp-head"><div><h2>⚔️ Битва ${esc(String(b.id))}</h2><div class="muted">${timeStr(b.startTime)} · игроков: ${players.length} · убийств: ${b.totalKills} · слава: ${short2(b.totalFame || 0)}</div></div>
      <a class="btn ghost small" href="https://${settings.server === "west" ? "" : settings.server + "."}albiononline.com/en/killboard/battles/${b.id}" target="_blank" rel="noopener">На сайте игры ↗</a></div></div>
      <div class="pvp-cols">
        <div class="panel"><h3>Гильдии</h3><div class="table-wrap flat"><table class="prices"><thead><tr><th>Гильдия</th><th class="num">Игроков</th><th class="num">⚔️</th><th class="num">💀</th><th class="num">Слава</th></tr></thead><tbody>
          ${gl.map(g => `<tr><td>${guildLink(g.id, g.name)}${g.alliance ? ` <span class="sub">${esc(g.alliance)}</span>` : ""}</td><td class="num">${g.players}</td><td class="num">${g.kills}</td><td class="num">${g.deaths}</td><td class="num">${short2(g.fame)}</td></tr>`).join("")}
        </tbody></table></div></div>
        <div class="panel"><h3>Лучшие игроки</h3><div class="table-wrap flat"><table class="prices"><thead><tr><th>Игрок</th><th class="num">⚔️</th><th class="num">💀</th><th class="num">Слава</th></tr></thead><tbody>
          ${top.map(p => `<tr><td>${playerLink(p.id, p.name)} <span class="sub">${esc(p.guildName || "")}</span></td><td class="num">${p.kills}</td><td class="num">${p.deaths}</td><td class="num">${short2(p.killFame)}</td></tr>`).join("")}
        </tbody></table></div></div>
      </div>
      <div class="panel" id="regearPanel">
        <h3>🛡️ Регир</h3>
        <p class="muted small-note">Сколько стоило снаряжение, потерянное участниками гильдии в этой битве. Цены — по текущему рынку.</p>
        <div class="regear-controls">
          <label class="inline-field">Гильдия <select id="rgGuild">${gl.filter(g => g.deaths).map(g => `<option value="${esc(g.id || "-")}" ${g === def ? "selected" : ""}>${esc(g.name)} (💀 ${g.deaths})</option>`).join("")}</select></label>
          <div class="chips" id="rgSlots">${SLOT_ORDER.map(s => `<button type="button" class="chip" data-v="${s}" aria-pressed="${pvp.regearSlots.includes(s)}">${SLOTS_RU[s]}</button>`).join("")}</div>
          <button class="btn primary small" id="rgBtn">Посчитать</button>
        </div>
        <div id="rgBox"></div>
      </div>`;
    $("#rgSlots").addEventListener("click", e => {
      const c = e.target.closest(".chip"); if (!c) return;
      const on = c.getAttribute("aria-pressed") !== "true"; c.setAttribute("aria-pressed", on);
      pvp.regearSlots = SLOT_ORDER.filter(s => $(`#rgSlots [data-v="${s}"]`).getAttribute("aria-pressed") === "true");
      store.set("regearSlots", pvp.regearSlots);
    });
    let events = null;
    $("#rgBtn").addEventListener("click", async () => {
      const box = $("#rgBox"); box.innerHTML = `<p class="muted">Загружаю смерти и оцениваю снаряжение…</p>`;
      try {
        if (!events) {
          events = [];
          for (let off = 0; off < 1000; off += 51) {
            const page = await gi(`events/battle/${id}`, { offset: off, limit: 51 });
            events.push(...page); if (page.length < 51) break;
          }
        }
        const gid = $("#rgGuild").value;
        const deaths = events.filter(e => (e.Victim.GuildId || "-") === gid);
        await valueEvents(deaths, pvp.regearSlots);
        deaths.sort((a, b) => b._value - a._value);
        drawRegear(deaths, $("#rgGuild").selectedOptions[0].textContent.replace(/ \(💀.*/, ""), id);
      } catch (e) { box.innerHTML = `<p>Ошибка: ${esc(e.message)}</p>`; }
    });
    if (def && def.deaths) $("#rgBtn").click();
  } catch (e) { fail(e); }
}

function drawRegear(deaths, guildName, battleId) {
  const total = deaths.reduce((a, e) => a + e._value, 0);
  $("#rgBox").innerHTML = deaths.length ? `
    <div class="calc-result">${stat("Смертей", deaths.length)}${stat("Итого к региру", fmt(total))}${stat("В среднем", fmt(total / deaths.length))}</div>
    <div class="table-wrap flat"><table class="prices events"><thead><tr><th>Игрок</th><th>Снаряжение</th><th class="num">Стоимость</th><th></th></tr></thead><tbody>
      ${deaths.map(e => `<tr><td>${playerLink(e.Victim.Id, e.Victim.Name)}<div class="sub">IP ${Math.round(e.Victim.AverageItemPower || 0)} · убил ${esc(e.Killer.Name)}</div></td>
        <td>${gearIcons(e._items)}</td><td class="num"><b>${fmt(e._value)}</b>${e._unknown ? '<div class="sub">не всё оценено</div>' : ""}</td>
        <td class="num"><a href="${kbLink(e.EventId)}" target="_blank" rel="noopener">↗</a></td></tr>`).join("")}
    </tbody></table></div>
    <div class="more-row"><button class="btn ghost small" id="rgCsv">⬇ Скачать таблицу (CSV для Excel)</button> <button class="btn ghost small" id="rgBank">🏦 В очередь регира</button></div>` : `<p class="muted">У этой гильдии нет смертей в битве.</p>`;
  const bankBtn = $("#rgBank");
  if (bankBtn) bankBtn.addEventListener("click", () => regearToBank(deaths, battleId));
  const btn = $("#rgCsv");
  if (btn) btn.addEventListener("click", () => {
    const rows = [["Игрок", "IP", "Стоимость всего", "Слот", "Предмет", "ID", "Качество", "Кол-во", "Цена", "Убийца", "Ссылка"]];
    for (const e of deaths) for (const x of e._items)
      rows.push([e.Victim.Name, Math.round(e.Victim.AverageItemPower || 0), Math.round(e._value), SLOTS_RU[x.slot], `${nameOf(x.id)} ${tierLabel(x.id)}`, x.id, QUALITY_RU[x.q] || "", x.n, Math.round(x.v), e.Killer.Name, kbLink(e.EventId)]);
    const csv = "﻿" + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `regear-${guildName}-${battleId}.csv`.replace(/[^\wа-яё.-]+/gi, "_");
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/* ---------------------------------------------------------------- маршруты */

function renderMyGuildBtn() {
  const b = $("#myGuildLink");
  b.hidden = !pvp.myGuild;
  if (pvp.myGuild) { b.href = `#pvp/guild/${pvp.myGuild.id}`; b.textContent = `🏰 ${pvp.myGuild.name}`; }
}

function pvpRoute() {
  const parts = location.hash.slice(1).split("/");
  if (parts[0] !== "pvp") return;
  const ready = IS_NATIVE || !!pvp.proxy || !!pvp.autoProxy || parts[1] === "build" || parts[1] === "bank";   // билд и банк работают и без прокси
  $("#proxyPanel").hidden = IS_NATIVE || !!pvp.autoProxy;
  $("#proxyPanel").open = !ready;
  $("#pvpMain").hidden = !ready;
  if (!ready) return;
  const [, type, id] = parts;
  if (type && id) { $("#pvpResults").innerHTML = ""; window.scrollTo({ top: 0 }); }
  if (type === "player" && id) showPlayer(decodeURIComponent(id));
  else if (type === "guild" && id) showGuild(decodeURIComponent(id));
  else if (type === "battle" && id) showBattle(decodeURIComponent(id));
  else if (type === "top") { $("#pvpResults").innerHTML = ""; showServerTop(); }
  else if (type === "watch") { $("#pvpResults").innerHTML = ""; showWatch(); }
  else if (type === "builds") { $("#pvpResults").innerHTML = ""; showPopularBuilds(); }
  else if (type === "build") { $("#pvpResults").innerHTML = ""; showBuild(); }
  else if (type === "bank") { $("#pvpResults").innerHTML = ""; showBank(id ? decodeURIComponent(id) : "", parts[3] ? decodeURIComponent(parts[3]) : ""); }
  else if (type === "compare" && id && parts[3]) showCompare(decodeURIComponent(id), decodeURIComponent(parts[3]));
  else if (pvp.myGuild) location.replace(`#pvp/guild/${pvp.myGuild.id}`);
  else pvpBox().innerHTML = `<div class="panel"><p class="muted">Найди игрока или гильдию через поиск выше. Открой свою гильдию и нажми «☆ Сделать моей гильдией» — она будет открываться сразу.</p></div>`;
}

function initPvp() {
  const inp = $("#proxyUrl"); inp.value = pvp.proxy;
  $("#proxyForm").addEventListener("submit", async e => {
    e.preventDefault();
    const url = inp.value.trim().replace(/\/+$/, "");
    const st = $("#proxyStatus"); st.textContent = "Проверяю…";
    try {
      const r = await getJSON(`${url}/${settings.server}/search?q=a`, 1);
      if (!r || !("players" in r)) throw new Error("неожиданный ответ");
      pvp.proxy = url; store.set("pvpProxy", url);
      st.textContent = "✅ Прокси работает";
      pvpRoute();
    } catch (err) { st.textContent = "❌ Не отвечает: " + err.message + ". Проверь адрес."; }
  });
  $("#pvpSearchForm").addEventListener("submit", e => { e.preventDefault(); pvpSearch($("#pvpSearch").value); });
  pvpBox().addEventListener("click", e => { const tr = e.target.closest("tr[data-href]"); if (tr && !e.target.closest("a")) location.hash = tr.dataset.href; });
  renderMyGuildBtn();
  window.addEventListener("hashchange", pvpRoute);
  $("#server").addEventListener("change", () => { valueCache.clear(); pvpRoute(); });
  pvpRoute();
  detectSameOriginProxy();
  pvpBox().addEventListener("click", e => {
    const w = e.target.closest("[data-watch-id]"); if (w) { toggleWatch(w); return; }
    const u = e.target.closest("[data-unwatch]");
    if (u) { watchList = watchList.filter(x => x.id !== u.dataset.unwatch); store.set("pvpWatch", watchList); startWatch(); showWatch(); return; }
    if (e.target.id === "watchNow") { e.target.textContent = "Проверяю…"; pollWatch().then(showWatch); }
  });
  pvpBox().addEventListener("submit", e => { const f = e.target.closest("[data-compare]"); if (f) { e.preventDefault(); startCompare(f); } });
  startWatch();
  setTimeout(() => pollWatch(true), 5000);   // первый проход тихий: только запоминаем уже случившееся
}

/* Если сайт открыт с Cloudflare Worker из репозитория, прокси уже есть по адресу /gi — настраивать ничего не нужно */
async function detectSameOriginProxy() {
  if (IS_NATIVE || pvp.proxy || !/^https?:$/.test(location.protocol)) return;
  try {
    const r = await fetch(`${location.origin}/gi/${settings.server}/search?q=albion`);
    const ct = r.headers.get("content-type") || "";
    if (r.ok && ct.includes("json") && "players" in await r.json()) {
      pvp.autoProxy = `${location.origin}/gi`;
      pvpRoute();
    }
  } catch { /* прокси на этом адресе нет — останется ручная настройка */ }
}

document.addEventListener("itemsready", initPvp);
