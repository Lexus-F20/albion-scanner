"use strict";

function renderDashboard() {
  if ($("#tab-dashboard").hidden) return;
  const empty = "Нет расчёта";
  const trade = deals.reduce((best, deal) => !best || deal.profit > best.profit ? deal : best, null);
  const production = (craftMarket?.server === settings.server ? craftRows : []).reduce((best, row) =>
    row.calc.profit > 0 && !row.unreal && (!best || row.calc.profit > best.calc.profit) ? row : best, null);
  const trip = routeData?.key === dataKey() ? bestRoutes()[0] : null;
  const gold = goldData.at(-1);
  const trend = $("#dashboard-gold-trend");
  const series = goldData.slice(-336);
  trend.toggleAttribute("hidden", series.length < 2);
  if (series.length >= 2) {
    const min = Math.min(...series.map(point => point.v)), max = Math.max(...series.map(point => point.v));
    const start = series[0].t, span = series.at(-1).t - start;
    const coordinates = series.map((point, index) => {
      const x = (span ? (point.t - start) / span : index / (series.length - 1)) * 320;
      const y = max === min ? 33 : 60 - (point.v - min) / (max - min) * 54;
      return (index ? "L" : "M") + x.toFixed(1) + "," + y.toFixed(1);
    });
    $(".dashboard-trend-line", trend).setAttribute("d", coordinates.join(" "));
  }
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
  $("#dashboard-scan").addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    location.hash = "#deals";
    route();
    window.scrollTo(0, 0);
    void scan(false, true);
  });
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
    const budget = Number($("#advisor-budget").value);
    const craft = craftMarket?.server === settings.server && Date.now() - craftMarket.at < 600000
      ? craftRows.filter(row => row.sell.city === city.value && row.calc.cost <= budget &&
          row.calc.profit > 0 && !row.unreal && row.vol > 0).sort((a,b) => b.calc.profit - a.calc.profit)[0] : null;
    const history = store.get("gatherHistory", []).filter(entry => entry.server === settings.server &&
      entry.city === city.value && entry.minutes > 0 && entry.at >= Date.now() - 30 * 86400000);
    if (craft) {
      const row = document.createElement("p");
      row.textContent = (LANG === "en" ? "Crafting, per batch: " : "Крафт, за партию: ") +
        nameOf(craft.id) + " · +" + fmt(craft.calc.profit);
      $("#advisor-output").append(document.createElement("br"), row.textContent);
    }
    if (islandEstimate && islandEstimate.minutes > 0 && islandEstimate.profit > 0 &&
        islandEstimate.server === settings.server && islandEstimate.city === city.value &&
        Date.now() - islandEstimate.at < 600000 && islandEstimate.capital <= budget &&
        islandEstimate.minutes <= Number($("#advisor-minutes").value)) {
      $("#advisor-output").append(document.createElement("br"),
        (LANG === "en" ? "Island, per cycle: " : "Остров, за цикл: ") + nameOf(islandEstimate.id) + " · +" +
        fmt(islandEstimate.profit) + " · " + islandEstimate.hours.toFixed(1) + " h · " +
        fmt(islandEstimate.profit / islandEstimate.minutes) + (LANG === "en" ? "/active min" : "/активную мин"));
    }
    if (history.length) {
      const hours = history.reduce((sum, entry) => sum + entry.minutes / 60, 0);
      const silver = history.reduce((sum, entry) => sum + entry.net - entry.cost, 0);
      $("#advisor-output").append(document.createElement("br"),
        (LANG === "en" ? "Gathering journal, 30 days: " : "Дневник добычи, 30 дней: ") + fmt(silver / hours) + "/h");
    }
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
