"use strict";

const bankSalesKey = line => JSON.stringify([line.id, line.quality]);
const bankSalesTradable = (id, catalog) => typeof id === "string" &&
  Object.hasOwn(catalog, id) && !id.includes("_NONTRADABLE");

// City-only estimates share the same fresh, exact-quality bid rules as Prices.
// The Black Market is a separate market, not a city in this comparison.
function compareBankSales(quotes, { line, cities, now, maxAge, premium, origin, transport, catalog }) {
  const empty = { rows: [], best: null, baseline: null, extra: null };
  if (!line || !bankSalesTradable(line.id, catalog) || !Number.isInteger(line.quality) || line.quality < 1 ||
      line.quality > 5 || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 1e6 ||
      !Number.isFinite(now) || !Number.isFinite(maxAge) || maxAge <= 0 || !Array.isArray(quotes)) return empty;
  const markets = cities.filter(city => city !== "Black Market");
  const { rows } = summarizeItemQuotes(quotes, { id: line.id, quality: line.quality, cities: markets, now, maxAge });
  const bids = rows.flatMap(({city, bid}) => {
    if (!bid?.fresh || !Number.isSafeInteger(bid.price) || !Number.isSafeInteger(bid.price * line.quantity)) return [];
    return [{ city, perItem: bid.price, at: bid.at, net: netSell(bid.price * line.quantity, "instant", premium) }];
  }).sort((a, b) => b.net - a.net || Number(b.city === origin) - Number(a.city === origin) || b.at - a.at);
  const [best = null] = bids;
  const baseline = bids.find(row => row.city === origin) ?? null;
  const extra = !best || !baseline ? null : best.city === origin ? 0
    : Number.isSafeInteger(transport) && transport >= 0 ? best.net - baseline.net - transport : null;
  return { rows: bids, best, baseline, extra };
}

// Mixed-quality requests can return several qualities for one item; each comparison matches its bank line exactly.
function summarizeBankSaleOverview(quotes, lines, opts) {
  const unique = new Map((Array.isArray(lines) ? lines : []).filter(Boolean).map(line => [bankSalesKey(line), line]));
  const rows = [...unique.values()].flatMap(line => {
    const data = compareBankSales(quotes, {...opts, line});
    return data.best ? [{line, ...data}] : [];
  });
  const payouts = rows.filter(row => !(row.extra > 0)).sort((a, b) => b.best.net - a.best.net);
  const transfers = rows.filter(row => row.extra > 0).sort((a, b) => b.extra - a.extra || b.best.net - a.best.net);
  return { payouts, transfers, covered:rows.length, total:unique.size };
}

function createBankSales(container, { readLines }) {
  if (!container) return { invalidate() {} };
  const en = LANG === "en";
  const l = (ru, english) => en ? english : ru;
  const cities = CITIES.filter(city => city !== "Black Market");
  const serverName = server => ({
    europe: l("Европа", "Europe"), west: l("Америка", "Americas"), east: l("Азия", "Asia")
  })[server] ?? "";
  const money = n => fmt(n) + l(" серебра", " silver");
  const signed = n => (Math.round(n) > 0 ? "+" : "") + money(n);
  container.hidden = false;
  container.setAttribute("aria-labelledby", "bank-sales-title");
  container.innerHTML = `
    <h2 id="bank-sales-title">${l("Где продать предмет", "Where to sell an item")}</h2>
    <p class="muted small-note">${l("Сравниваем только заявки на покупку в городах. Объём заявок неизвестен: проверь в игре, сколько штук купят по этой цене. Чёрный рынок в эту оценку не входит.", "This compares city buy orders only. Order sizes are unknown: check how many units will sell at that price in-game. The Black Market is not included.")}</p>
    <form class="settings" id="bank-sales-form">
      <label class="field"><span class="label">${l("Предмет из банка", "Bank item")}</span><select id="bank-sales-item" required></select></label>
      <label class="field"><span class="label">${l("Количество для продажи", "Quantity to sell")}</span><input id="bank-sales-quantity" type="number" min="1" step="1" inputmode="numeric" required></label>
      <label class="field"><span class="label">${l("Цены не старше, часов", "Quotes no older than, hours")}</span><input id="bank-sales-age" type="number" min="1" max="168" step="1" inputmode="numeric" value="3" required></label>
      <label class="field"><span class="label">${l("Город отправления", "Starting city")}</span><select id="bank-sales-origin"></select></label>
      <label class="field"><span class="label">${l("Расходы на перевозку партии, серебро", "Transport cost for the batch, silver")}</span><input id="bank-sales-transport" type="number" min="0" max="9007199254740991" step="1" inputmode="numeric" placeholder="${l("Укажи 0, если расходов нет", "Enter 0 if travel is free")}"></label>
      <div class="field"><button class="btn primary" type="submit">${l("Сравнить продажу", "Compare sales")}</button></div>
      <div class="field"><button id="bank-sales-all" class="btn ghost" type="button">${l("Сравнить предметы банка", "Compare bank items")}</button></div>
    </form>
    <p id="bank-sales-server" class="muted small-note"></p>
    <p id="bank-sales-status" role="status" aria-live="polite"></p>
    <div id="bank-sales-result"></div>`;
  const field = id => container.querySelector("#bank-sales-" + id);
  const form = field("form"), item = field("item"), quantity = field("quantity"), age = field("age"),
    origin = field("origin"), transport = field("transport"), server = field("server"),
    status = field("status"), result = field("result"), submit = form.querySelector("button[type=submit]"), allBtn = field("all");
  origin.replaceChildren(new Option(l("Не выбран", "Not selected"), ""),
    ...cities.map(city => new Option(city, city)));
  if (Number.isInteger(settings.maxAge) && settings.maxAge > 0 && settings.maxAge <= 168) age.value = settings.maxAge;
  let request = 0, snapshot = null, expiry = null, offered = new Map(), currentKey = "";

  function selected() {
    return offered.get(item.value);
  }
  function quantityFor(line) {
    const n = Number(quantity.value);
    return Number.isSafeInteger(n) && n >= 1 && n <= line.quantity ? n : null;
  }
  function invalidate() {
    request++;
    snapshot = null;
    clearTimeout(expiry);
    result.replaceChildren();
    status.textContent = "";
    const old = item.value;
    const all = readLines();
    const filtered = (Array.isArray(all) ? all : []).filter(line => line && bankSalesTradable(line.id, ITEMS) &&
      Number.isInteger(line.quality) && line.quality >= 1 && line.quality <= 5 &&
      Number.isSafeInteger(line.quantity) && line.quantity >= 1 && line.quantity <= 1e6);
    offered = new Map(filtered.map(line => [bankSalesKey(line), {...line}]));
    item.replaceChildren(...Array.from(offered, ([key, line]) => new Option(
      [nameOf(line.id), tierLabel(line.id), trText(QUALITY_RU[line.quality]), "×" + fmt(line.quantity)].filter(Boolean).join(" · "), key)));
    if (offered.has(old)) item.value = old;
    const line = selected();
    item.disabled = quantity.disabled = submit.disabled = allBtn.disabled = !line;
    currentKey = item.value;
    if (line) {
      quantity.max = line.quantity;
      if (item.value !== old || quantityFor(line) == null) quantity.value = line.quantity;
    } else {
      quantity.value = "";
      status.textContent = l("Добавь в банк предмет, который можно продать.", "Add a tradable item to your bank.");
    }
    server.textContent = l("Сервер: ", "Server: ") + serverName(settings.server) + " · " +
      (settings.premium ? l("С премиумом", "With Premium") : l("Без премиума", "Without Premium"));
  }

  function resultLine(label, value) {
    const p = document.createElement("p"), strong = document.createElement("strong");
    strong.textContent = label;
    p.append(strong, " " + value);
    return p;
  }
  function showResult() {
    clearTimeout(expiry);
    result.replaceChildren();
    if (!snapshot) return;
    if (snapshot.server !== settings.server || (snapshot.key !== null && snapshot.key !== item.value)) { invalidate(); return; }
    if (snapshot.key === null) { showOverview(); return; }
    const line = selected(), n = line && quantityFor(line);
    if (!n || !age.validity.valid) {
      status.textContent = l("Проверь количество и возраст котировок.", "Check the quantity and quote age.");
      return;
    }
    const maxAge = Number(age.value), now = Date.now();
    const cost = transport.value !== "" && transport.validity.valid ? Number(transport.value) : null;
    const {rows, best, baseline, extra} = compareBankSales(snapshot.raw, {
      line: {...line, quantity:n}, cities, now, maxAge, premium:settings.premium,
      origin:origin.value, transport:cost, catalog:ITEMS
    });
    if (!best) {
      status.textContent = l("Нет свежих заявок на покупку этого качества. Проверь рынок в игре.", "No fresh buy orders for this quality. Check the market in-game.");
      return;
    }
    status.textContent = l("Сравнение готово. Города со свежей котировкой: ", "Comparison ready. Cities with a fresh quote: ") + rows.length + "/" + cities.length;
    const title = document.createElement("h4");
    title.textContent = l("Лучшая чистая выручка: ", "Highest net proceeds: ") + best.city + " · " + money(best.net);
    result.append(title);
    if (typeof RISKY !== "undefined" && (RISKY.has(best.city) || RISKY.has(origin.value)) && best.city !== origin.value) {
      result.append(resultLine(l("Проверь маршрут.", "Check route risk."), l("Риск потери груза в расчёт не входит.", "The estimate excludes cargo loss risk.")));
    }
    if (!origin.value) {
      result.append(resultLine(l("Сравнение с твоим городом:", "Comparison with your city:"), l("выбери город отправления.", "choose a starting city.")));
    } else if (!baseline) {
      result.append(resultLine(origin.value + ":", l("нет свежей заявки. Доплату за перевозку посчитать нельзя.", "no fresh bid. Extra proceeds from hauling cannot be estimated.")));
    } else {
      result.append(resultLine(origin.value + ":", money(baseline.net) + l(" после налога.", " after tax.")));
      if (best.city === origin.value) {
        result.append(resultLine(l("Перевозка не нужна:", "No need to haul:"), l("лучшая заявка уже в городе отправления.", "the highest bid is already in your starting city.")));
      } else if (extra === null) {
        result.append(resultLine(l("Разница после дороги:", "Difference after transport:"), l("укажи расходы или введи 0, если их нет.", "enter your transport costs, or 0 if there are none.")));
      } else {
        const label = l("Разница после дороги:", "Difference after transport:");
        const hint = extra > 0 ? "" : l(" По этим данным перевозка не даёт больше, чем продажа на месте.", " These quotes suggest hauling won't pay more than selling locally.");
        result.append(resultLine(label, signed(extra) + "." + hint));
      }
    }

    const wrap = document.createElement("div"), table = document.createElement("table"), head = table.createTHead().insertRow(), body = table.createTBody();
    wrap.className = "table-wrap"; table.className = "prices";
    table.setAttribute("aria-label", l("Свежие заявки по городам", "Fresh buy orders by city"));
    for (const label of [l("Город", "City"), l("Заявка за шт.", "Bid per unit"), l("Чистая выручка", "Net proceeds"), l("Время цены", "Quote time")]) {
      const th = document.createElement("th");
      th.scope = "col"; th.textContent = label; head.append(th);
    }
    for (const row of rows) {
      const tr = body.insertRow(), city = document.createElement("th"), time = document.createElement("time");
      city.scope = "row"; city.textContent = row.city; tr.append(city);
      tr.insertCell().textContent = fmt(row.perItem);
      tr.insertCell().textContent = fmt(row.net);
      const date = new Date(row.at);
      time.dateTime = date.toISOString();
      time.textContent = date.toLocaleString(LOCALE, { dateStyle: "short", timeStyle: "short" });
      tr.insertCell().append(time);
    }
    wrap.append(table); result.append(wrap);
    const expiresIn = Math.min(...rows.map(row => row.at + maxAge * 3600000 - now));
    expiry = setTimeout(showResult, Math.max(50, expiresIn + 1));
  }

  function showOverview() {
    if (!age.validity.valid) {
      status.textContent = l("Проверь допустимый возраст котировок.", "Check the maximum quote age.");
      return;
    }
    const now = Date.now(), maxAge = Number(age.value);
    const cost = transport.value !== "" && transport.validity.valid ? Number(transport.value) : null;
    const {payouts, transfers, covered, total} = summarizeBankSaleOverview(snapshot.raw, [...offered.values()], {
      cities, now, maxAge, premium:settings.premium, origin:origin.value, transport:cost, catalog:ITEMS
    });
    const tail = snapshot.failed.length ? l(" Часть котировок не загрузилась.", " Some quotes failed to load.") : "";
    if (!covered) {
      status.textContent = l("Для предметов банка нет свежих заявок.", "No fresh buy orders for your bank items.") + tail;
      return;
    }
    status.textContent = l("Предметы со свежими заявками: ", "Items with fresh bids: ") + covered + "/" + total + "." + tail;
    if (!origin.value || cost === null) {
      result.append(resultLine(l("Доплата за перевозку:", "Extra proceeds from hauling:"), l(
        "для оценки выбери город отправления и введи расходы (0, если их нет).",
        "select a starting city and enter costs (0 if there are none).")));
    }
    const take = 8;
    function group(titleText, rows, recommends) {
      if (!rows.length) return;
      const sub = document.createElement("h4"), list = document.createElement("ul");
      sub.textContent = titleText;
      for (const {line, best, extra} of rows.slice(0, take)) {
        const li = document.createElement("li"), itemName = document.createElement("strong");
        itemName.textContent = [nameOf(line.id), tierLabel(line.id), trText(QUALITY_RU[line.quality]), "×" + fmt(line.quantity)].filter(Boolean).join(" · ");
        const transportHint = extra === null ? l(" · доплата неизвестна", " · extra unknown") : extra <= 0
          ? l(" · перевозка не увеличит выручку", " · hauling won't pay more") : "";
        const routeRisk = recommends && typeof RISKY !== "undefined" && (RISKY.has(best.city) || RISKY.has(origin.value))
          ? l(" · проверь риск маршрута", " · check route risk") : "";
        const estimate = best.city + " · " + money(best.net) +
          (recommends ? l(" · доплата после дороги ", " · extra after transport ") + signed(extra) : transportHint) + routeRisk;
        li.append(itemName, document.createElement("br"), estimate);
        list.append(li);
      }
      result.append(sub, list);
      if (rows.length > take) result.append(resultLine(l("Показано:", "Showing:"), take + "/" + rows.length));
    }
    group(l("Что выгоднее везти по одному виду товара", "Which items could pay more if hauled separately"), transfers, true);
    if (transfers.length) result.append(resultLine(l("Расходы:", "Transport:"), l(
      "указанная сумма вычитается для каждой самостоятельной поездки. Не складывай доплаты для общего груза.",
      "the entered cost is deducted for each separate trip. Do not add these differences for a combined load.")));
    group(l("Лучшая чистая выручка по остальным предметам", "Highest net proceeds for other items"), payouts, false);
    const expiresIn = Math.min(...[...payouts, ...transfers].flatMap(row => row.rows.map(value => value.at + maxAge * 3600000 - now)));
    expiry = setTimeout(showResult, Math.max(50, expiresIn + 1));
  }

  item.addEventListener("change", () => {
    if (currentKey === item.value) return;
    const line = selected();
    if (line) quantity.value = line.quantity;
    invalidate();
  });
  form.addEventListener("input", event => {
    if (event.target !== item) showResult();
  });
  async function load(overview) {
    const line = selected();
    if (!line || (!overview && (!quantityFor(line) || !form.reportValidity())) ||
        (overview && !age.reportValidity()) || !Object.hasOwn(API, settings.server)) return;
    clearTimeout(expiry);
    snapshot = null;
    result.replaceChildren();
    const active = ++request, server = settings.server, key = overview ? null : item.value;
    const targets = overview ? [...offered.values()] : [line];
    const ids = [...new Set(targets.map(row => row.id))], qualities = [...new Set(targets.map(row => row.quality))];
    submit.disabled = allBtn.disabled = true;
    status.textContent = l("Загружаю заявки…", "Loading buy orders…");
    try {
      const failed = [];
      const raw = await fetchPrices(ids, qualities, null, cities, overview ? failed : null);
      if (active !== request || server !== settings.server || (key !== null && key !== item.value)) return;
      if (!Array.isArray(raw) || (overview && failed.length === ids.length)) throw new Error("Invalid quotes");
      snapshot = { raw, server, key, failed };
      showResult();
    } catch {
      if (active === request) status.textContent = l("Не удалось загрузить котировки. Попробуй ещё раз.", "Could not load quotes. Try again.");
    } finally {
      if (active === request) submit.disabled = allBtn.disabled = !selected();
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); load(false); });
  allBtn.addEventListener("click", () => load(true));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && snapshot) showResult(); });
  invalidate();
  return { invalidate };
}
