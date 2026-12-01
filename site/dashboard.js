"use strict";

function renderDashboard() {
  if ($("#tab-dashboard").hidden) return;
  const empty = "Нет расчёта";
  const trade = deals.reduce((best, deal) => !best || deal.profit > best.profit ? deal : best, null);
  const production = (craftMarket?.server === settings.server ? craftRows : []).reduce((best, row) =>
    row.calc.profit > 0 && !row.unreal && (!best || row.calc.profit > best.calc.profit) ? row : best, null);
  const trip = routeData?.key === dataKey() ? bestRoutes()[0] : null;
  const gold = goldData.at(-1);
  const date = value => new Date(value).toLocaleString(LOCALE, { dateStyle: "short", timeStyle: "short" });
  const result = {
    deals: trade ? `${nameOf(trade.item)} · +${fmt(trade.profit)} · ${date(lastScanTime || Date.now())}` : empty,
    craft: production ? `${nameOf(production.id)} · +${fmt(production.calc.profit)} · ${date(craftMarket.at)}` : empty,
    gold: gold ? `${fmt(gold.v)} · ${date(gold.t)}` : "Нет данных о золоте",
    route: trip ? `${CITY_RU[trip.from]} → ${CITY_RU[trip.to]} · +${fmt(trip.profit)} · ${date(routeData.at)}` : empty,
    favorites: fmt(favorites.length),
    goal: `${fmt(goalCfg.have)} / ${fmt(goalCfg.target)}`,
    watches: `${fmt(watches.filter(watch => watch.hit).length)} / ${fmt(watches.length)}`,
  };
  for (const [key, value] of Object.entries(result)) {
    const element = $("#dashboard-" + key);
    if (element.textContent !== value) element.textContent = value;
  }
}

document.addEventListener("itemsready", () => {
  const city = $("#advisor-city");
  city.replaceChildren(...CITIES.filter(c => c !== "Black Market").map(c => new Option(CITY_RU[c], c)));
  $("#advisor-form").addEventListener("submit", event => {
    event.preventDefault();
    const available = routeData?.key === dataKey() && Date.now() - routeData.at < 600000;
    const candidates = available ? bestRoutes(city.value).filter(row =>
      row.cost <= Number($("#advisor-budget").value) && row.min <= Number($("#advisor-minutes").value) &&
      (!$("#advisor-safe").checked || !row.risky)) : [];
    candidates.sort((a,b) => b.hour - a.hour);
    const top = candidates[0];
    $("#advisor-output").textContent = top
      ? `${CITY_RU[top.from]} → ${CITY_RU[top.to]} · +${fmt(top.profit)} · ${top.min} min · ${fmt(top.hour)}/h`
      : available ? "Нет подходящего рейса." : "Рассчитай свежие маршруты в планировщике.";
  });
  const saved = store.get("dashboardWidgets", []);
  const hidden = new Set(Array.isArray(saved) ? saved : []);
  for (const card of $$(".dashboard-card")) {
    const key = card.dataset.widget;
    const label = document.createElement("label");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = !hidden.has(key);
    card.hidden = !toggle.checked;
    label.append(toggle, card.querySelector("h2").textContent);
    $("#dashboard-controls").append(label);
    toggle.addEventListener("change", () => {
      card.hidden = !toggle.checked;
      if (toggle.checked) hidden.delete(key);
      else hidden.add(key);
      store.set("dashboardWidgets", [...hidden]);
    });
  }
  document.addEventListener("tabshown", renderDashboard);
  document.addEventListener("dashboardchange", renderDashboard);
  renderDashboard();
});
