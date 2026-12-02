"use strict";
/* Синхронизация между устройствами по коду, банк гильдии (очередь регира и казна), отзывы. Хранилище — /api на Cloudflare. */

// В Android-приложении у страницы нет своего сервера — ходим на сайт. Поменяй адрес, если подключишь свой домен.
const SITE_ORIGIN = "https://albion-scanner.alexromanov432.workers.dev";
const API_BASE = (window.Capacitor || !/^https?:$/.test(location.protocol)) ? SITE_ORIGIN : "";
const DONATE_URL = "";   // ссылка на донат (Boosty и т.п.) — пусто, кнопка скрыта

async function api(path, opts = {}) {
  const r = await fetch(API_BASE + "/api/" + path, { ...opts, cache: "no-store", headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  let data = null;
  try { data = await r.json(); } catch { /* нет тела */ }
  if (!r.ok) throw Object.assign(new Error((data && data.error) || `Ошибка ${r.status}`), { status: r.status });
  return data;
}
function newCode(groups = 5) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", b = crypto.getRandomValues(new Uint8Array(groups * 4));
  return [...b].map(x => abc[x % abc.length]).join("").match(/.{4}/g).join("-");
}

/* ================================================================ ☁️ Синхронизация */
const SYNC_KEYS = ["journal", "favorites", "watches", "settings", "craftSettings", "routeSettings", "earnSettings", "marketSettings",
  "analyticsSettings", "myGuild", "pvpWatch", "buildState", "premCfg", "goalCfg", "regearSlots", "hiddenCities", "pvpProxy", "theme", "myBanks", "inventoryLines", "gatherHistory", "dashboardWidgets"];
let syncCode = store.get("syncCode", "");
let syncTimer = null, syncApplying = false, syncState = "";
let syncBusy = false, syncDirty = false, syncConflict = false;
let syncVersion = store.get("syncVersion", null);
const syncApi = (code, opts = {}) => api("sync", { ...opts, headers: { "X-Sync-Code": code, ...(opts.headers || {}) } });

const _storeSet = store.set.bind(store);
store.set = (k, v) => {
  _storeSet(k, v);
  if (syncCode && !syncApplying && SYNC_KEYS.includes(k)) { syncDirty = true; clearTimeout(syncTimer); syncTimer = setTimeout(syncPush, 3000); }
};

function syncSnapshot() {
  const data = {};
  for (const k of SYNC_KEYS) { try { const v = localStorage.getItem(k); if (v != null) data[k] = v; } catch { /* приватный режим */ } }
  return data;
}

async function syncPush() {
  if (!syncCode || syncBusy || syncConflict) return;
  const code = syncCode;
  syncBusy = true;
  try {
    if (syncVersion === null) {
      const remote = await syncApi(code);
      if (syncCode !== code) return;
      if (remote && remote.updated !== store.get("syncUpdated", 0)) {
        syncConflict = true;
        syncState = "⚠️ На сервере другая версия. Локальные данные сохранены. Выбери загрузку с сервера или отключи синхронизацию.";
        return;
      }
      syncVersion = remote?.version || 0;
    }
    syncDirty = false;
    const r = await syncApi(code, { method: "PUT", body: JSON.stringify({ data: syncSnapshot(), baseVersion: syncVersion }) });
    if (syncCode !== code) return;
    syncVersion = r.version;
    store.set("syncVersion", syncVersion);
    store.set("syncUpdated", r.updated);
    syncState = "✅ Данные сохранены";
  } catch (e) {
    if (syncCode !== code) return;
    syncDirty = true;
    if (e.status === 409) {
      syncConflict = true;
      syncState = "⚠️ Данные изменены на другом устройстве. Локальные изменения сохранены.";
    } else syncState = "⚠️ Не удалось сохранить: " + e.message;
  } finally {
    syncBusy = false;
    if (syncDirty && !syncConflict && syncCode === code && syncState.startsWith("✅")) {
      clearTimeout(syncTimer); syncTimer = setTimeout(syncPush, 3000);
    }
    drawSync();
  }
}

async function syncPull(first = false, force = false) {
  if (!syncCode || syncBusy || (!force && (syncDirty || syncConflict))) return;
  const code = syncCode;
  syncBusy = true;
  let create = false;
  try {
    const remote = await syncApi(code);
    if (syncCode !== code) return;
    if (!force && syncDirty) return;
    if (!remote) {
      syncVersion = 0; store.set("syncVersion", 0);
      create = first; return;
    }
    const local = store.get("syncUpdated", 0);
    if (force || remote.updated > local) {
      if (!force && ["inventoryLines", "gatherHistory", "dashboardWidgets"].some(key => {
        const value = localStorage.getItem(key);
        return (first || syncVersion === null) && value && value !== "[]" && remote.data?.[key] != null && remote.data[key] !== value;
      })) {
        syncConflict = true;
        syncState = "На устройствах разные записи. Локальная версия сохранена.";
        return;
      }
      syncApplying = true;
      for (const [k, v] of Object.entries(remote.data || {})) {
        if (!SYNC_KEYS.includes(k) || typeof v !== "string") continue;
        try { JSON.parse(v); localStorage.setItem(k, v); } catch { /* неверные данные или нет места */ }
      }
      syncApplying = false;
      syncDirty = false; syncConflict = false;
      store.set("syncUpdated", remote.updated);
      syncVersion = remote.version; store.set("syncVersion", syncVersion);
      location.reload(); return;
    }
    syncVersion = remote.version; store.set("syncVersion", syncVersion);
    syncState = "✅ Синхронизировано";
  } catch (e) { if (syncCode === code) syncState = "⚠️ Нет связи с хранилищем: " + e.message; }
  finally { syncBusy = false; drawSync(); if (create && syncCode === code) await syncPush(); }
}

async function mergeMarketRecords() {
  if (!syncConflict || syncBusy || !syncCode) return;
  syncBusy = true;
  try {
    const remote = await syncApi(syncCode);
    if (!remote?.data) return;
    const local = syncSnapshot();
    const marketKeys = ["inventoryLines", "gatherHistory", "dashboardWidgets"];
    if (Object.keys(local).some(key => !marketKeys.includes(key) && remote.data[key] != null && local[key] !== remote.data[key])) {
      syncState = "Различаются также другие данные. Выбери версию для синхронизации.";
      return;
    }
    const data = {...local, ...remote.data};
    for (const key of ["inventoryLines", "gatherHistory", "dashboardWidgets"]) {
      const both = [...JSON.parse(data[key] || "[]"), ...store.get(key, [])];
      if (key === "inventoryLines") {
        const merged = new Map();
        for (const line of both) {
          const id = JSON.stringify([line.id, line.quality]);
          if (!merged.has(id) || merged.get(id).quantity < line.quantity) merged.set(id, line);
        }
        data[key] = JSON.stringify([...merged.values()]);
      } else {
        data[key] = JSON.stringify([...new Map(both.map(value => [JSON.stringify(value), value])).values()]);
      }
    }
    const result = await syncApi(syncCode, {method:"PUT", body:JSON.stringify({data, baseVersion:remote.version})});
    for (const key of SYNC_KEYS) if (typeof data[key] === "string") localStorage.setItem(key, data[key]);
    store.set("syncVersion", result.version);
    store.set("syncUpdated", result.updated);
    location.reload();
  } catch (error) { syncState = error.message; }
  finally { syncBusy = false; drawSync(); }
}

function drawSync() {
  const box = $("#syncBox"); if (!box) return;
  if (!syncCode) {
    box.innerHTML = `<p class="muted small-note">Журнал, избранное, настройки и слежка хранятся только в этом браузере. Включи синхронизацию — получишь код, введи его на телефоне или другом компьютере, и данные будут одинаковыми.</p>
      <div class="watch-form"><button class="btn primary small" id="syncNew">Включить синхронизацию</button>
        <input type="text" id="syncCodeInput" placeholder="Уже есть код? XXXX-XXXX-…" autocomplete="off" style="flex:1 1 220px">
        <button class="btn ghost small" id="syncJoin">Подключить</button></div>`;
    return;
  }
  box.innerHTML = `<p class="small-note">Твой код синхронизации — он же пароль. <b>Никому его не показывай</b>: с ним можно увидеть и изменить твой журнал.</p>
    <div class="watch-form"><code class="sync-code" id="syncCodeShow">${esc(syncCode.replace(/.(?=.{5})/g, "•"))}</code>
      <button class="btn ghost small" id="syncReveal">Показать</button><button class="btn ghost small" id="syncCopy">Скопировать</button>
      <button class="btn ghost small" id="syncNow">Синхронизировать сейчас</button><button class="btn ghost small" id="syncOff">Отключить на этом устройстве</button></div>
    <p class="muted small">${esc(syncState || "…")}</p>
    ${syncConflict ? '<button class="btn ghost small" id="syncMerge">Объединить инвентарь и дневник</button> <button class="btn ghost small" id="syncResolve">Загрузить версию с сервера</button>' : ''}`;
}

function initSync() {
  $("#syncBox").addEventListener("click", async e => {
    const id = e.target.id;
    if (syncBusy && ["syncNew", "syncJoin", "syncOff", "syncNow", "syncResolve"].includes(id)) return;
    if (id === "syncMerge" && confirm("Сохранить обе истории и большее количество каждого одинакового предмета?")) await mergeMarketRecords();
    if (id === "syncResolve" && confirm("Заменить локальные данные версией с сервера?")) await syncPull(false, true);
    if (id === "syncNew") { syncCode = newCode(); syncVersion = 0; syncDirty = false; syncConflict = false; store.set("syncVersion", 0); store.set("syncCode", syncCode); store.set("syncUpdated", 0); await syncPush(); }
    if (id === "syncJoin") {
      const c = $("#syncCodeInput").value.trim().toUpperCase();
      if (c.replace(/[^A-Z0-9]/g, "").length < 16) { syncState = "Код слишком короткий"; drawSync(); return; }
      syncCode = c; syncVersion = null; syncDirty = false; syncConflict = false; store.set("syncVersion", null); store.set("syncCode", c); store.set("syncUpdated", 0);
      try { sessionStorage.removeItem("syncReloaded"); } catch { /* ок */ }
      await syncPull(true);
    }
    if (id === "syncReveal") $("#syncCodeShow").textContent = syncCode;
    if (id === "syncCopy") { try { await navigator.clipboard.writeText(syncCode); e.target.textContent = "✓ Скопировано"; } catch { prompt("Твой код:", syncCode); } }
    if (id === "syncNow") { await syncPush(); }
    if (id === "syncOff") { clearTimeout(syncTimer); syncCode = ""; syncVersion = null; syncDirty = false; syncConflict = false; store.set("syncVersion", null); store.set("syncCode", ""); syncState = ""; drawSync(); }
  });
  drawSync();
  if (syncCode) syncPull();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && syncCode) syncPull(); });
}

/* ================================================================ 🏦 Банк гильдии */
let myBanks = store.get("myBanks", []);   // [{id, name, key?}]
let bank = null;                          // текущий открытый банк
const saveBanks = () => store.set("myBanks", myBanks);
const bankKey = id => (myBanks.find(b => b.id === id) || {}).key || "";
const sumBy = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function loadBank(id) {
  const key = bankKey(id);
  bank = await api("guild/" + id, { headers: key ? { "X-Officer-Key": key } : {} });
  bank.id = id;
  const known = myBanks.find(b => b.id === id);
  if (!known) { myBanks.push({ id, name: bank.name }); saveBanks(); }
  else if (known.name !== bank.name) { known.name = bank.name; saveBanks(); }
  return bank;
}

async function saveBank(mutate) {
  const key = bankKey(bank.id);
  const doc = { name: bank.name, regear: [...bank.regear], ledger: [...bank.ledger] };
  mutate(doc);
  try {
    const r = await api("guild/" + bank.id, { method: "PUT", headers: { "X-Officer-Key": key }, body: JSON.stringify({ doc, baseVersion: bank.version }) });
    Object.assign(bank, doc, { version: r.version });
  } catch (e) {
    if (e.status === 409) { await loadBank(bank.id); alert("Другой офицер только что изменил банк — данные обновлены, повтори действие."); }
    else alert("Не удалось сохранить: " + e.message);
  }
  drawBank();
}

async function showBank(id, key) {
  if (!id) return drawBankList();
  if (key) {   // открыли ссылку офицера: запоминаем ключ и убираем его из адреса
    const b = myBanks.find(x => x.id === id);
    if (b) b.key = key; else myBanks.push({ id, name: "", key });
    saveBanks(); history.replaceState(null, "", `#pvp/bank/${id}`);
  }
  loading("Открываю банк гильдии…");
  try { await loadBank(id); drawBank(); }
  catch (e) { pvpBox().innerHTML = `<div class="panel"><p>Не удалось открыть банк: ${esc(e.message)}</p><p class="muted">Проверь ссылку. На сайте не на Cloudflare банк гильдии недоступен.</p></div>`; }
}

function drawBankList() {
  pvpBox().innerHTML = `<div class="panel"><h2>🏦 Банк гильдии</h2>
    <p class="muted small-note">Общая для гильдии очередь регира и учёт казны. Участники видят всё по ссылке, менять могут только офицеры с ключом.</p>
    ${myBanks.length ? `<div class="chips watch-chips">${myBanks.map(b => `<a class="chip" href="#pvp/bank/${esc(b.id)}" aria-pressed="true">🏦 ${esc(b.name || b.id)}${b.key ? " · офицер" : ""}</a>`).join("")}</div>` : ""}
    <form class="watch-form" id="bankCreate" style="margin-top:12px"><input type="text" id="bankName" placeholder="Название гильдии" required maxlength="60" style="flex:1 1 240px">
      <button class="btn primary small" type="submit">Создать банк</button></form></div>`;
  $("#bankCreate").addEventListener("submit", async e => {
    e.preventDefault();
    try {
      const r = await api("guild", { method: "POST", body: JSON.stringify({ name: $("#bankName").value.trim() }) });
      myBanks.push({ id: r.id, name: $("#bankName").value.trim(), key: r.key }); saveBanks();
      location.hash = `#pvp/bank/${r.id}`;
    } catch (err) { alert("Не удалось создать: " + err.message); }
  });
}

function drawBank() {
  if (!bank) return;
  const off = bank.officer;
  const pending = bank.regear.filter(r => !r.paid), paid = bank.regear.filter(r => r.paid);
  const balance = sumBy(bank.ledger, l => l.type === "in" ? l.amount : -l.amount);
  const month = bank.ledger.filter(entry => entry.date >= Date.now() - 30 * 86400000);
  const memberLink = `${location.origin}${location.pathname}#pvp/bank/${bank.id}`;
  pvpBox().innerHTML = `<div class="panel"><div class="pvp-head"><div><h2>🏦 ${esc(bank.name)}</h2>
      <div class="muted">${off ? "Ты офицер — можешь менять данные." : "Режим просмотра. Менять могут офицеры."} Обновлено ${new Date(bank.updated).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.</div></div>
      <div class="pvp-links"><button class="btn ghost small" data-copy="${esc(memberLink)}">🔗 Ссылка для участников</button>
        ${off ? `<button class="btn ghost small" data-copy="${esc(memberLink + "/" + bankKey(bank.id))}">🔑 Ссылка для офицеров</button>` : ""}
        <button class="btn ghost small" id="bankReload">Обновить</button></div></div>
    <div class="calc-result">
      <div class="stat"><div class="k">Казна</div><div class="sub">30 дн. · +${fmt(sumBy(month.filter(e => e.type === "in"), e => e.amount))} / −${fmt(sumBy(month.filter(e => e.type === "out"), e => e.amount))}</div><div class="v ${balance >= 0 ? "good" : "bad"}">${fmt(balance)}</div></div>
      <div class="stat"><div class="k">Ждут регира</div><div class="v">${fmt(sumBy(pending, r => r.amount))}</div><div class="sub">${pending.length} заявок</div></div>
      <div class="stat"><div class="k">Выдано регира</div><div class="v">${fmt(sumBy(paid, r => r.amount))}</div><div class="sub">${paid.length} заявок</div></div>
    </div></div>
    <div class="panel"><h3>🛡️ Очередь регира</h3>
      ${off ? `<form class="watch-form" id="regearAdd"><input name="player" placeholder="Игрок" required style="flex:1 1 140px"><input name="amount" type="number" min="1" placeholder="Сумма" required style="width:130px">
        <input name="reason" placeholder="За что (битва, ссылка)" style="flex:2 1 200px"><button class="btn primary small" type="submit">Добавить</button></form>` : ""}
      ${bank.regear.length ? `<div class="table-wrap flat"><table class="prices"><thead><tr><th>Игрок</th><th class="num">Сумма</th><th>За что</th><th>Дата</th><th>Статус</th>${off ? "<th></th>" : ""}</tr></thead><tbody>
        ${[...pending, ...paid.slice(-50)].map(r => `<tr class="${r.paid ? "muted" : ""}"><td><b>${esc(r.player)}</b></td><td class="num">${fmt(r.amount)}</td>
          <td>${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.reason || "килборд")}</a>` : esc(r.reason || "")}</td>
          <td class="nowrap">${new Date(r.date).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })}</td>
          <td>${r.paid ? "✅ выдано" : r.declined ? esc((LANG === "en" ? "Declined: " : "Отклонено: ") + r.declined) : "⏳ ждёт"}</td>
          ${off ? `<td class="num nowrap">${r.paid || r.declined ? "" : `<button class="btn primary small" data-pay="${esc(r.id)}">Выдать</button> <button class="btn ghost small" data-decline="${esc(r.id)}">${LANG === "en" ? "Decline" : "Отклонить"}</button>`} <button class="icon-del" data-delr="${r.id}" aria-label="Удалить">✕</button></td>` : ""}</tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Очередь пуста. Офицер может добавить заявку вручную или из расчёта регира битвы («🏦 В очередь регира»).</p>`}</div>
    <div class="panel"><h3>💰 Казна</h3>
      ${off ? `<form class="watch-form" id="ledgerAdd"><select name="type"><option value="in">Пополнение</option><option value="out">Расход</option></select>
        <input name="amount" type="number" min="1" placeholder="Сумма" required style="width:130px"><input name="who" placeholder="Кто" style="flex:1 1 120px">
        <input name="note" placeholder="Комментарий" style="flex:2 1 200px"><button class="btn primary small" type="submit">Записать</button></form>` : ""}
      ${bank.ledger.length ? `<div class="table-wrap flat"><table class="prices"><thead><tr><th>Дата</th><th class="num">Сумма</th><th>Кто</th><th>Комментарий</th>${off ? "<th></th>" : ""}</tr></thead><tbody>
        ${[...bank.ledger].reverse().slice(0, 200).map(l => `<tr><td class="nowrap">${new Date(l.date).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })}</td>
          <td class="num"><b class="${l.type === "in" ? "profit" : "risk"}">${l.type === "in" ? "+" : "−"}${fmt(l.amount)}</b></td><td>${esc(l.who || "")}</td><td>${esc(l.note || "")}</td>
          ${off ? `<td class="num"><button class="icon-del" data-dell="${l.id}" aria-label="Удалить">✕</button></td>` : ""}</tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Записей пока нет.</p>`}</div>`;
}

function initBank() {
  pvpBox().addEventListener("click", async e => {
    const t = e.target;
    if (t.dataset.copy) { try { await navigator.clipboard.writeText(t.dataset.copy); t.textContent = "✓ Скопировано"; } catch { prompt("Ссылка:", t.dataset.copy); } return; }
    if (!bank) return;
    if (t.id === "bankReload") { await loadBank(bank.id); drawBank(); }
    if (t.dataset.decline && bank.officer) {
      const reason = prompt(LANG === "en" ? "Reason for declining this claim" : "Причина отклонения заявки")?.trim();
      if (reason) saveBank(d => {
        d.regear = d.regear.map(r => r.id === t.dataset.decline && !r.paid && !r.declined
          ? { ...r, declined: reason.slice(0, 250) } : r);
      });
    }
    if (t.dataset.pay) saveBank(d => {
      const r = d.regear.find(x => x.id === t.dataset.pay); if (!r || r.paid || r.declined) return;
      d.regear = d.regear.map(x => x.id === r.id ? { ...x, paid: true, paidAt: Date.now() } : x);
      d.ledger.push({ id: r.id, type: "out", amount: r.amount, who: r.player, note: "Регир" + (r.reason ? ": " + r.reason : ""), date: Date.now() });
    });
    if (t.dataset.delr) saveBank(d => { d.regear = d.regear.filter(x => x.id !== t.dataset.delr); });
    if (t.dataset.dell) saveBank(d => { d.ledger = d.ledger.filter(x => x.id !== t.dataset.dell); });
  });
  pvpBox().addEventListener("submit", e => {
    const f = e.target;
    if (f.id === "regearAdd") { e.preventDefault(); saveBank(d => { d.regear.push({ id: rid(), player: f.player.value.trim(), amount: +f.amount.value, reason: f.reason.value.trim(), date: Date.now(), paid: false }); }); }
    if (f.id === "ledgerAdd") { e.preventDefault(); saveBank(d => { d.ledger.push({ id: rid(), type: f.type.value, amount: +f.amount.value, who: f.who.value.trim(), note: f.note.value.trim(), date: Date.now() }); }); }
  });
}

/* Из расчёта регира битвы — в очередь банка гильдии (вызывается из pvp.js) */
async function regearToBank(deaths, battleId) {
  const own = myBanks.filter(b => b.key);
  if (!own.length) { alert("Сначала создай банк гильдии (PvP → 🏦 Банк) или открой ссылку офицера."); return; }
  const target = own.length === 1 ? own[0] : own.find(b => b.name === (pvp.myGuild || {}).name) || own[0];
  await loadBank(target.id);
  await saveBank(d => {
    for (const e of deaths) d.regear.push({ id: rid(), player: e.Victim.Name, amount: Math.round(e._value), reason: `Битва ${battleId}`, link: kbLink(e.EventId), date: Date.now(), paid: false });
  });
  location.hash = `#pvp/bank/${target.id}`;
}

/* ================================================================ 💬 Отзывы и поддержка */
function initFeedback() {
  const modal = $("#fbModal");
  $("#fbOpen").addEventListener("click", e => { e.preventDefault(); modal.hidden = false; $("#fbText").focus(); });
  modal.addEventListener("click", e => { if (e.target === modal || e.target.id === "fbClose") modal.hidden = true; });
  $("#fbForm").addEventListener("submit", async e => {
    e.preventDefault();
    const st = $("#fbStatus"); st.textContent = "Отправляю…";
    try {
      await api("feedback", { method: "POST", body: JSON.stringify({ text: $("#fbText").value, contact: $("#fbContact").value, page: location.hash }) });
      st.textContent = "✅ Спасибо! Отзыв отправлен."; $("#fbText").value = "";
      setTimeout(() => { modal.hidden = true; st.textContent = ""; }, 1800);
    } catch (err) { st.textContent = "Не удалось отправить: " + err.message; }
  });
  if (DONATE_URL) { const d = $("#donateLink"); d.href = DONATE_URL; d.hidden = false; }
  // чтение отзывов владельцем: адрес …#feedback-admin, ключ — переменная ADMIN_KEY в Cloudflare
  const showAdmin = async () => {
    if (location.hash !== "#feedback-admin") return;
    const key = prompt("Ключ администратора (ADMIN_KEY):"); if (!key) return;
    try {
      const list = await api("feedback", { headers: { "X-Admin-Key": key } });
      document.body.insertAdjacentHTML("beforeend", `<div class="gs-modal" id="fbAdmin"><div class="gs-box" style="max-height:80vh;overflow:auto"><h3>Отзывы (${list.length})</h3>
        ${list.slice().reverse().map(f => `<div class="panel" style="margin:8px 0"><div class="muted small">${new Date(f.at).toLocaleString("ru-RU")} · ${esc(f.contact || "без контакта")} · ${esc(f.page || "")}</div><div>${esc(f.text)}</div></div>`).join("")}
        <button class="btn ghost small" onclick="document.getElementById('fbAdmin').remove()">Закрыть</button></div></div>`);
    } catch (err) { alert(err.message); }
  };
  window.addEventListener("hashchange", showAdmin); showAdmin();
}

document.addEventListener("itemsready", () => { initSync(); initBank(); initFeedback(); });
