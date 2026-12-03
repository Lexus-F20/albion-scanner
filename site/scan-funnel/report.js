"use strict";

const byId = id => document.getElementById(id);
const form = byId("funnel-form"), statusLine = byId("funnel-status"), report = byId("funnel-report");
const keyInput = byId("funnel-key"), submit = form.querySelector("button");
const format = new Intl.NumberFormat("ru");
const ratio = new Intl.NumberFormat("ru", { style: "percent", maximumFractionDigits: 1 });
const stages = ["opened", "started", "found", "added"];
let sessionKey = ""; // Never persisted or put into the URL.

form.addEventListener("submit", async event => {
  event.preventDefault();
  const key = keyInput.value || sessionKey;
  if (!key) return;
  const days = byId("funnel-days").value;
  submit.disabled = true;
  report.hidden = true;
  statusLine.textContent = "Загружаю…";
  try {
    const response = await fetch("/api/scan-funnel/report?days=" + encodeURIComponent(days), {
      headers: { "X-Admin-Key": key }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
    });
    if (response.status === 403 || response.status === 503) {
      sessionKey = "";
      keyInput.value = "";
      keyInput.required = true;
      statusLine.textContent = response.status === 403 ? "Ключ не подошёл." : "Отчёт ещё не настроен или временно недоступен.";
      return;
    }
    if (!response.ok) throw new Error("Report unavailable");
    const { from, to, totals } = await response.json();
    let previous = null;
    for (const stage of stages) {
      const current = totals[stage];
      byId("stage-" + stage).textContent = format.format(current) +
        (previous && current <= previous ? " · " + ratio.format(current / previous) + " от прошлого шага" : "");
      previous = current;
    }
    byId("funnel-period").textContent = from + " – " + to + " (UTC)";
    byId("funnel-diagnostics").textContent = "Без сделок: " + format.format(totals.empty) +
      " · Ошибка загрузки или нет данных: " + format.format(totals.failed);
    sessionKey = key;
    keyInput.value = "";
    keyInput.required = false;
    keyInput.placeholder = "Ключ принят в этой вкладке";
    statusLine.textContent = totals.opened ? "Отчёт загружен." : "За этот период событий нет.";
    report.hidden = false;
  } catch {
    statusLine.textContent = "Не удалось получить отчёт. Попробуй ещё раз.";
  } finally { submit.disabled = false; }
});
