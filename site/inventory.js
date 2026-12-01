"use strict";

function valueInventory(lines, quotes, now, maxAgeHours, premium) {
  const maxAge = maxAgeHours * 3600000;
  const book = new Map();
  for (const quote of quotes) {
    const timestamp = typeof quote.buy_price_max_date === "string" ? parseDate(quote.buy_price_max_date)?.getTime() : NaN;
    if (!Number.isFinite(timestamp) || timestamp > now || now - timestamp > maxAge ||
        !Number.isSafeInteger(quote.buy_price_max) || quote.buy_price_max <= 0) continue;
    const key = JSON.stringify([quote.item_id, quote.quality, quote.city]);
    if ((book.get(key)?.timestamp ?? -Infinity) < timestamp) {
      book.set(key, { timestamp, price: quote.buy_price_max });
    }
  }

  return CITIES.filter(city => city !== "Black Market").map(city => {
    let count = 0, gross = 0, oldest = Infinity;
    for (const { id, quality, quantity } of lines) {
      const quote = book.get(JSON.stringify([id, quality, city]));
      if (!quote) continue;
      count++;
      gross += quote.price * quantity;
      oldest = Math.min(oldest, quote.timestamp);
    }
    return { city, count, net: netSell(gross, "instant", premium), oldest };
  }).sort((a, b) => b.count - a.count || b.net - a.net);
}

document.addEventListener("itemsready", () => {
  const saved = store.get("inventoryLines", []);
  let lines = Array.isArray(saved) ? saved.filter(line =>
    line && Object.hasOwn(ITEMS, line.id) && Object.hasOwn(QUALITY_RU, line.quality) &&
    Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 1000000) : [];
  const input = $("#inventory-search");
  const quality = $("#inventory-quality");
  const quantity = $("#inventory-quantity");
  const status = $("#inventory-status");
  const summary = $("#inventory-summary");
  const form = $("#inventory-value-form");
  const submit = form.querySelector("button");
  let session = null;
  const saveButton = $("#gather-save");
  function showHistory() {
    const history = store.get("gatherHistory", []);
    $("#gather-history").replaceChildren(...history.slice().reverse().map(entry => {
      const row = document.createElement("li");
      row.textContent = [new Date(entry.at).toLocaleString(LOCALE), entry.server, CITY_RU[entry.city], fmt(entry.net) + " − " + fmt(entry.cost) + " = " + fmt(entry.net - entry.cost), entry.minutes + " min", entry.lines.map(line => nameOf(line.id) + " × " + line.quantity).join(", ")].join(" · ");
      return row;
    }));
  }
  saveButton.addEventListener("click", () => {
    if (!session) return;
    store.set("gatherHistory", [...store.get("gatherHistory", []), session]);
    session = null;
    saveButton.disabled = true;
    showHistory();
  });
  showHistory();
  let generation = 0;
  quality.innerHTML = Object.entries(QUALITY_RU).map(([q, name]) =>
    `<option value="${q}">${name}</option>`).join("");
  attachCombo(input, $("#inventory-options"), query => searchItems(query), id => {
    input.value = `${nameOf(id)} ${tierLabel(id)}`;
    quantity.focus();
  });
  const invalidate = () => {
    generation++;
    session = null;
    saveButton.disabled = true;
    summary.hidden = true;
    status.textContent = "";
    submit.disabled = false;
  };
  function renderLines() {
    $("#inventory-lines").innerHTML = lines.length ? lines.map(({ id, quality, quantity }, index) =>
      `<tr><td>${esc(nameOf(id))} ${tierLabel(id)}</td><td>${QUALITY_RU[quality]}</td><td class="num">${fmt(quantity)}</td>
      <td><button class="btn ghost small" type="button" data-inventory-remove="${index}">Убрать</button></td></tr>`).join("")
      : '<tr><td colspan="4" class="muted">Список пуст.</td></tr>';
  }
  function save() {
    store.set("inventoryLines", lines);
    invalidate();
    renderLines();
  }
  $("#inventory-form").addEventListener("submit", event => {
    event.preventDefault();
    const id = input.dataset.id;
    if (!Object.hasOwn(ITEMS, id)) {
      status.textContent = "Выбери предмет из списка.";
      input.focus();
      return;
    }
    const q = Number(quality.value);
    const existing = lines.find(line => line.id === id && line.quality === q);
    const amount = Number(quantity.value) + (existing?.quantity || 0);
    if (amount > 1000000 || (!existing && lines.length >= 100)) {
      status.textContent = "Максимум 100 позиций и 1 000 000 единиц на позицию.";
      return;
    }
    if (existing) existing.quantity = amount;
    else lines.push({ id, quality: q, quantity: amount });
    input.value = "";
    delete input.dataset.id;
    save();
  });
  $("#inventory-lines").addEventListener("click", event => {
    const button = event.target.closest("[data-inventory-remove]");
    if (!button) return;
    lines.splice(Number(button.dataset.inventoryRemove), 1);
    save();
  });
  $("#server").addEventListener("change", invalidate);
  document.addEventListener("premiumchange", invalidate);
  form.addEventListener("input", invalidate);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!lines.length) { status.textContent = "Добавь хотя бы один предмет."; return; }
    invalidate();
    const request = generation;
    const snapshot = lines.map(line => ({ ...line }));
    const ids = [...new Set(snapshot.map(line => line.id))];
    const qualities = [...new Set(snapshot.map(line => line.quality))];
    const maxAge = Number($("#inventory-age").value);
    const minutes = Number($("#inventory-minutes").value);
    const cost = Number($("#inventory-cost").value);
    submit.disabled = true;
    summary.hidden = true;
    status.textContent = "Загружаю цены…";
    try {
      const quotes = await fetchPrices(ids, qualities);
      if (request !== generation) return;
      const cities = valueInventory(snapshot, quotes, Date.now(), maxAge, settings.premium);
      const complete = cities.find(city => city.count === snapshot.length);
      if (complete) {
        session = { at: Date.now(), server: settings.server, city: complete.city, net: complete.net, minutes, cost, lines: snapshot };
        saveButton.disabled = false;
      }
      status.textContent = complete ? `Лучшая полная оценка: ${CITY_RU[complete.city]}` : "Нет города с ценами для всех позиций.";
      $("#inventory-results").innerHTML = cities.map(city => `<tr>
        <td>${CITY_RU[city.city]}</td><td>${city.count}/${snapshot.length}</td>
        <td>${city.count ? new Date(city.oldest).toLocaleString(LOCALE) : "—"}</td>
        <td class="num">${city.count ? fmt(city.net) : "—"}</td>
        <td class="num">${minutes && city.count === snapshot.length ? fmt((city.net - cost) * 60 / minutes) : "—"}</td>
      </tr>`).join("");
      summary.hidden = false;
    } catch {
      if (request === generation) status.textContent = "Не удалось загрузить цены. Попробуй ещё раз.";
    } finally {
      if (request === generation) submit.disabled = false;
    }
  });
  renderLines();
});
