"use strict";
/* Журнал «Мои сделки»: что купил, где и почём, и что в итоге выручил после продажи. Хранится в браузере. */

let journal = store.get("journal", []);   // [{id, date, item, quality, qty, buy, from, to, planSell, mode, sales: [{qty, price, mode, prem, date}]}]
let journalView = "active";

const saveJournal = () => store.set("journal", journal);
const soldQty = e => e.sales.reduce((a, s) => a + s.qty, 0);
const saleNet = s => netSell(s.price, s.mode, s.prem) * s.qty - (s.expense || 0);

/* Добавить покупку. Вызывается из «Рейса» (и может вызываться из других вкладок). */
function addToJournal(entry) {
  journal.unshift({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    date: new Date().toISOString(), sales: [], ...entry,
  });
  saveJournal();
  renderJournal();
}

function removeJournalEntry(id) {
  journal = journal.filter(x => x.id !== id);
  saveJournal(); renderJournal();
}

function updateJournalEntry(id, patch) {
  const e = journal.find(x => x.id === id);
  if (!e) return;
  Object.assign(e, patch);
  if (e.qty < soldQty(e)) e.qty = soldQty(e);
  saveJournal(); renderJournal();
}

/* Ожидание против реальности: какие маршруты и предметы реально приносят серебро */
function renderInsights() {
  const box = $("#journalInsights");
  if (!box) return;
  const routes = {}, items = {};
  let exp = 0, act = 0;
  for (const e of journal) {
    const sold = soldQty(e);
    if (!sold) continue;
    const s = entryStats(e);
    const expected = e.planSell ? (netSell(e.planSell, e.mode, settings.premium) - e.buy) * sold : null;
    const rk = `${CITY_RU[e.from] || "?"} → ${CITY_RU[e.to] || "?"}`, ik = e.item + "|" + e.quality;
    for (const [map, k] of [[routes, rk], [items, ik]]) {
      const r = map[k] = map[k] || { profit: 0, expected: 0, hasExp: false, n: 0, spent: 0 };
      r.profit += s.profit; r.n++; r.spent += sold * e.buy;
      if (expected != null) { r.expected += expected; r.hasExp = true; }
    }
    if (expected != null) { exp += expected; act += s.profit; }
  }
  const rows = (map, label) => Object.entries(map).sort((a, b) => b[1].profit - a[1].profit).map(([k, r]) =>
    `<tr><td>${label(k)}</td><td class="num"><b class="${r.profit >= 0 ? "profit" : "risk"}">${r.profit >= 0 ? "+" : ""}${fmt(r.profit)}</b></td>
     <td class="num">${r.hasExp ? fmt(r.expected) : "—"}</td><td class="num">${r.hasExp && r.expected ? Math.round(r.profit / r.expected * 100) + "%" : "—"}</td>
     <td class="num">${r.spent ? Math.round(r.profit / r.spent * 100) + "%" : "—"}</td></tr>`).join("");
  if (!Object.keys(routes).length) { box.innerHTML = ""; return; }
  const head = `<thead><tr><th></th><th class="num">Реальная прибыль</th><th class="num">Ожидалось</th><th class="num">Совпало</th><th class="num">Доходность</th></tr></thead>`;
  box.innerHTML = `<h4>📊 Что реально работает</h4>
    <p class="muted small-note">По проданному. «Совпало» — сколько процентов от ожидаемой прибыли получилось на деле${exp ? `; в среднем <b>${Math.round(act / exp * 100)}%</b>` : ""}.</p>
    <div class="pvp-cols">
      <div class="table-wrap flat"><table class="prices">${head.replace("<th></th>", "<th>Маршрут</th>")}<tbody>${rows(routes, k => esc(k))}</tbody></table></div>
      <div class="table-wrap flat"><table class="prices">${head.replace("<th></th>", "<th>Предмет</th>")}<tbody>${rows(items, k => { const [id] = k.split("|"); return `${esc(nameOf(id))} <span class="muted">${tierLabel(id)}</span>`; })}</tbody></table></div>
    </div>`;
}

function entryStats(e) {
  const sold = soldQty(e), left = e.qty - sold;
  const revenue = e.sales.reduce((a, s) => a + saleNet(s), 0);
  const costSold = sold * e.buy;
  return { sold, left, revenue, costSold, profit: revenue - costSold, costLeft: left * e.buy };
}

function renderJournal() {
  const box = $("#journalBox");
  if (!box) return;
  renderInsights();
  const all = journal.map(e => ({ e, s: entryStats(e) }));
  const inGoods = all.reduce((a, x) => a + x.s.costLeft, 0);
  const revenue = all.reduce((a, x) => a + x.s.revenue, 0);
  const profit = all.reduce((a, x) => a + x.s.profit, 0);
  const spent = all.reduce((a, x) => a + x.e.qty * x.e.buy, 0);
  $("#journalStats").innerHTML = journal.length ? `
    <div class="stat"><div class="k">Всего потрачено</div><div class="v">${fmt(spent)}</div></div>
    <div class="stat"><div class="k">Сейчас в товаре</div><div class="v">${fmt(inGoods)}</div></div>
    <div class="stat"><div class="k">Выручка с продаж</div><div class="v">${fmt(revenue)}</div><div class="sub">уже за вычетом налогов</div></div>
    <div class="stat"><div class="k">Реальная прибыль</div><div class="v ${profit >= 0 ? "good" : "bad"}">${profit >= 0 ? "+" : ""}${fmt(profit)}</div><div class="sub">по проданному</div></div>` : "";
  const list = all.filter(x => journalView === "all" || (journalView === "active" ? x.s.left > 0 : x.s.left === 0));
  if (!journal.length) {
    box.innerHTML = `<p class="muted">Пока пусто. Во вкладке «Рейс» нажми «＋» у позиции или «Записать весь рейс» — покупки появятся здесь.</p>`;
    return;
  }
  if (!list.length) { box.innerHTML = `<p class="muted">${journalView === "active" ? "Всё продано 🎉" : "Пока ничего не продано."}</p>`; return; }
  box.innerHTML = `<div class="table-wrap flat"><table class="prices journal">
    <thead><tr><th>Предмет</th><th class="num">Куплено</th><th class="num">План продажи</th><th class="num">Продано</th><th class="num">Прибыль</th><th></th></tr></thead><tbody>
    ${list.map(({ e, s }) => `<tr data-id="${e.id}">
      <td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(e.item, e.quality, 48)}" alt="" style="width:36px;height:36px">
        <div>${esc(nameOf(e.item))}<div class="sub">${tierLabel(e.item)} · ${QUALITY_RU[e.quality] || ""} · ${new Date(e.date).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })}</div></div></div></td>
      <td class="num" data-label="Куплено"><b>${e.qty} шт.</b> по ${fmt(e.buy)}<div class="sub">${CITY_RU[e.from] || ""} · всего ${fmt(e.qty * e.buy)}</div></td>
      <td class="num" data-label="План продажи">${e.planSell ? fmt(e.planSell) : "—"}<div class="sub">${CITY_RU[e.to] || ""}${e.planSell ? ` · ожидалось +${fmt((netSell(e.planSell, e.mode, settings.premium) - e.buy) * e.qty)}` : ""}</div></td>
      <td class="num" data-label="Продано">${s.sold ? `${s.sold} из ${e.qty}` : "—"}${s.sold ? `<div class="sub">${e.sales.map(x => `${x.qty}×${fmt(x.price)}`).join(", ")}</div>` : ""}</td>
      <td class="num" data-label="Прибыль">${s.sold ? `<b class="${s.profit >= 0 ? "profit" : "risk"}">${s.profit >= 0 ? "+" : ""}${fmt(s.profit)}</b>` : '<span class="muted">в пути</span>'}${s.left && s.sold ? `<div class="sub">осталось ${s.left} шт.</div>` : ""}</td>
      <td class="num nowrap">${s.left ? `<button class="btn primary small" data-sell="${e.id}">Продал</button>` : "✅"}
        <button class="icon-del" data-del="${e.id}" title="Удалить запись" aria-label="Удалить запись">✕</button></td>
    </tr>
    <tr class="sell-row" id="sell-${e.id}" hidden><td colspan="6">
      <form class="sell-form" data-form="${e.id}">
        <label class="inline-field">Сколько <input type="number" name="qty" min="1" max="${s.left}" value="${s.left}" required></label>
        <label class="inline-field">По цене <input type="number" name="price" min="1" value="${e.planSell || ""}" required></label>
        <label class="inline-field">${LANG === "en" ? "Expenses for this sale" : "Расходы на эту продажу"} <input type="number" name="expense" min="0" value="0" required></label>
        <output class="break-even"></output>
        <select name="mode"><option value="instant" ${e.mode === "instant" ? "selected" : ""}>Сразу в заказ</option><option value="order" ${e.mode !== "instant" ? "selected" : ""}>Своим лотом</option></select>
        <span class="muted small">налог ${settings.premium ? "с премом 4%" : "без према 8%"}${" "}— переключается кнопкой «Прем» вверху</span>
        <button class="btn primary small" type="submit">Записать продажу</button>
      </form></td></tr>`).join("")}
    </tbody></table></div>`;
}

function exportJournal() {
  const rows = [["Дата", "Предмет", "ID", "Качество", "Кол-во", "Цена покупки", "Город покупки", "Потрачено", "Продано шт.", "Выручка (после налогов)", "Прибыль", "Осталось шт."]];
  for (const e of journal) {
    const s = entryStats(e);
    rows.push([new Date(e.date).toLocaleString("ru-RU"), `${nameOf(e.item)} ${tierLabel(e.item)}`, e.item, QUALITY_RU[e.quality] || "", e.qty, e.buy,
               CITY_RU[e.from] || "", e.qty * e.buy, s.sold, Math.round(s.revenue), Math.round(s.profit), s.left]);
  }
  const text = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const ta = $("#journalCsv");
  ta.hidden = false; ta.value = text; ta.select();
  navigator.clipboard && navigator.clipboard.writeText("﻿" + text).then(() => { $("#journalCopied").textContent = "Скопировано — вставь в Excel или Google Таблицы"; }, () => {});
}

function initJournal() {
  const box = $("#journalBox");
  box.addEventListener("click", e => {
    const sell = e.target.closest("[data-sell]"), del = e.target.closest("[data-del]");
    if (sell) { const r = $(`#sell-${sell.dataset.sell}`); r.hidden = !r.hidden; if (!r.hidden) r.querySelector("[name=price]").focus(); }
    if (del) {
      const id = del.dataset.del;
      if (del.dataset.confirm !== "1") { del.dataset.confirm = "1"; del.textContent = "Точно?"; setTimeout(() => { del.dataset.confirm = ""; del.textContent = "✕"; }, 3000); return; }
      journal = journal.filter(x => x.id !== id); saveJournal(); renderJournal();
    }
  });
  function quote(form) {
    const entry = journal.find(row => row.id === form.dataset.form);
    if (!entry || !form.checkValidity()) { form.querySelector("output").textContent = "—"; return; }
    const qty = Number(form.qty.value), expense = Number(form.expense.value);
    const threshold = Math.ceil((entry.buy + expense / qty) / netSell(1, form.mode.value, settings.premium));
    const profit = saleNet({ price: Number(form.price.value), qty, expense, mode: form.mode.value, prem: settings.premium }) - qty * entry.buy;
    form.querySelector("output").textContent = (LANG === "en" ? "Break-even" : "Безубыточность") + ": " + fmt(threshold) + " · Δ " + fmt(profit);
  }
  box.addEventListener("input", event => { if (event.target.form) quote(event.target.form); });
  box.addEventListener("click", event => {
    const button = event.target.closest("[data-sell]");
    if (button) quote(document.getElementById("sell-" + button.dataset.sell).querySelector("form"));
  });
  box.addEventListener("submit", e => {
    const f = e.target.closest("[data-form]"); if (!f) return;
    e.preventDefault();
    const entry = journal.find(x => x.id === f.dataset.form);
    const left = entry.qty - soldQty(entry);
    const qty = Math.min(left, Math.max(1, +f.qty.value || 0)), price = Math.max(1, +f.price.value || 0);
    entry.sales.push({ qty, price, expense: Number(f.expense.value), mode: f.mode.value, prem: settings.premium, date: new Date().toISOString() });
    saveJournal(); renderJournal();
  });
  $$("[data-jview]").forEach(b => b.addEventListener("click", () => {
    $$("[data-jview]").forEach(x => x.classList.toggle("active", x === b)); journalView = b.dataset.jview; renderJournal();
  }));
  $("#journalExport").addEventListener("click", exportJournal);
  document.addEventListener("premiumchange", renderJournal);
  renderJournal();
}

document.addEventListener("itemsready", initJournal);
document.addEventListener("tabshown", e => { if (e.detail === "my") renderJournal(); });
