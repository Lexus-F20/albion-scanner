"use strict";

(() => {
  const panel = document.querySelector("#market-preview");
  if (!panel) return;
  const en = document.documentElement.lang === "en";
  const locale = en ? "en-US" : "ru-RU";
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  const cities = ["Bridgewatch", "Caerleon", "Fort Sterling", "Lymhurst", "Martlock", "Thetford", "Brecilien"];
  const items = new Set(["T4_BAG", "T4_METALBAR", "T4_MOUNT_HORSE"]);
  const servers = new Set(["europe", "west", "east"]);
  const maxAge = 6;
  const $ = id => panel.querySelector("#" + id);
  const form = $("market-preview-form");
  const server = $("market-preview-server");
  const item = $("market-preview-item");
  const button = $("market-preview-load");
  const status = $("market-preview-status");
  const results = $("market-preview-results");
  const table = results.querySelector("tbody");
  const details = $("market-preview-details");
  const t = (ru, english) => en ? english : ru;
  let active;
  function reset() {
    active?.abort();
    active = undefined;
    button.disabled = false;
    results.hidden = true;
    table.replaceChildren();
    status.textContent = "";
    details.href = `/?lang=${en ? "en" : "ru"}#prices/${item.value}/1/${server.value}`;
  }
  function quoteCell(value) {
    const cell = document.createElement("td");
    if (!value) {
      cell.textContent = "—";
      return cell;
    }
    const price = document.createElement("strong");
    price.textContent = number.format(value.price);
    const time = document.createElement("small");
    time.className = "market-preview-time";
    const timestamp = value.at === null ? "" : `${date.format(value.at)} UTC`;
    time.textContent = value.fresh ? timestamp : value.at === null
      ? t("Нет даты", "No date")
      : t("Устарела · ", "Stale · ") + timestamp;
    if (!value.fresh) cell.classList.add("old");
    cell.append(price, time);
    return cell;
  }
  form.addEventListener("change", reset);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    reset();
    const id = item.value, region = server.value;
    if (!items.has(id) || !servers.has(region)) return;
    const controller = new AbortController();
    active = controller;
    button.disabled = true;
    status.textContent = t("Загружаю цены…", "Loading prices…");
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const url = new URL(`https://${region}.albion-online-data.com/api/v2/stats/prices/${id}.json`);
      url.search = new URLSearchParams({ locations: cities.join(","), qualities: "1" });
      const response = await fetch(url, { signal: controller.signal, credentials: "omit" });
      if (!response.ok) throw new Error("Price service");
      const raw = await response.json();
      if (active !== controller) return;
      if (!Array.isArray(raw)) throw new Error("Unexpected quotes");
      const summary = summarizeItemQuotes(raw, { id, quality: 1, cities, now: Date.now(), maxAge });
      if (!summary.rows.some(row => row.ask || row.bid)) {
        status.textContent = t("По этому предмету пока нет наблюдений. Это не значит, что товара нет в игре.", "No observations for this item yet. That doesn’t mean the market is out of stock.");
        return;
      }
      const byCity = new Map(summary.rows.map(row => [row.city, row]));
      table.replaceChildren(...cities.map(city => {
        const row = document.createElement("tr");
        const name = document.createElement("th");
        name.scope = "row";
        name.textContent = city;
        const quote = byCity.get(city);
        row.append(name, quoteCell(quote?.ask), quoteCell(quote?.bid));
        return row;
      }));
      results.hidden = false;
      status.textContent = summary.buy || summary.sell
        ? t("Цены загружены. Проверь обе даты перед сделкой.", "Prices loaded. Check both timestamps before trading.")
        : t("Свежих цен нет. Не принимай старые наблюдения за текущие.", "No fresh prices. Don’t treat old observations as current.");
    } catch {
      if (active !== controller) return;
      status.textContent = t("Не удалось загрузить цены. Попробуй ещё раз.", "Couldn’t load prices. Try again.");
    } finally {
      clearTimeout(timeout);
      if (active === controller) button.disabled = false;
    }
  });
  form.hidden = false;
})();
