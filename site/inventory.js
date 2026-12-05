"use strict";

// Owned items that have no market order book. Keep them out of the market catalog.
const INVENTORY_BOUND_BOOKS = Object.freeze({
  "T1_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции начинающего",
    "Beginner's Tome of Insight"
  ],
  "T2_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (новичок)",
    "Novice's Tome of Insight"
  ],
  "T3_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (странник)",
    "Journeyman's Tome of Insight"
  ],
  "T4_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (знаток)",
    "Adept's Tome of Insight"
  ],
  "T5_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (эксперт)",
    "Expert's Tome of Insight"
  ],
  "T6_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (мастер)",
    "Master's Tome of Insight"
  ],
  "T7_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (магистр)",
    "Grandmaster's Tome of Insight"
  ],
  "T8_SKILLBOOK_NONTRADABLE": [
    "Книга интуиции (старейшина)",
    "Elder's Tome of Insight"
  ]
});
let inventoryCatalog = null;
const inventoryName = id => INVENTORY_BOUND_BOOKS[id]?.[LANG === "en" ? 1 : 0] || nameOf(id);
// Native screenshot import submits one confirmed snapshot through the same
// validation and storage path as the bank's JSON import.
let inventoryBank = null;

function validateBankSnapshot(rows, catalog) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) return null;
  const result = new Map();
  for (const row of rows) {
    const {id, quality, quantity} = row || {};
    const key = id + "|" + quality;
    if (typeof id !== "string" || !Object.hasOwn(catalog, id) || !Number.isInteger(quality) ||
        quality < 1 || quality > 5 || !Number.isSafeInteger(quantity) || quantity < 1 ||
        quantity > 1000000 || result.has(key)) return null;
    result.set(key, {id, quality, quantity});
  }
  return result;
}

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

function fishComparison(lines, quotes, recipes, maxAgeHours, fee, choices = []) {
  const fish = lines.filter(line => Object.hasOwn(recipes.chops, line.id));
  const pieces = fish.reduce((total, line) => total + line.quantity * recipes.chops[line.id], 0);
  if (!pieces) return "";
  const now = Date.now();
  const raw = valueInventory(fish, quotes, now, maxAgeHours, settings.premium);
  const title = LANG === "en" ? ["City", "Whole catch", "Chopped fish", "Sauce"] : ["Город", "Целая рыба", "Нарезка", "Соус"];
  const rows = raw.map(({city, count, net}) => {
    function price(id, field) {
      const row = quotes.find(row => row.item_id === id && row.quality === 1 && row.city === city);
      const time = parseDate(row?.[field + "_date"])?.getTime();
      return row?.[field] > 0 && time <= now && now - time <= maxAgeHours * 3600000 ? row[field] : NaN;
    }
    const chop = price("T1_FISHCHOPS", "buy_price_max");
    const weed = price("T1_SEAWEED", "sell_price_min");
    const values = [count === fish.length ? net : NaN, netSell(chop * pieces, "instant", settings.premium) - fee];
    for (const [id, recipe] of Object.entries(recipes.sauces)) {
      const batches = Math.floor(pieces / recipe.T1_FISHCHOPS);
      const rest = pieces % recipe.T1_FISHCHOPS;
      const gross = batches * price(id, "buy_price_max") + (rest ? rest * chop : 0);
      values.push(batches ? netSell(gross, "instant", settings.premium) - batches * recipe.T1_SEAWEED * weed - fee : NaN);
    }
    return `<tr><td>${CITY_RU[city]}</td>${values.map((v, index) => {
      if (!Number.isFinite(v)) return '<td class="num">—</td>';
      const label = index < 2 ? title[index + 1] : nameOf(Object.keys(recipes.sauces)[index - 2]);
      const choice = choices.push({city, net:v, label, fish, raw, at:now, server:settings.server}) - 1;
      return `<td class="num">${fmt(v)} <button type="button" class="btn ghost small" data-catch="${choice}">${LANG === "en" ? "Plan trip" : "В рейс"}</button></td>`;
    }).join("")}</tr>`;
  });
  return `<div class="table-wrap"><table class="prices"><thead><tr>${[...title.slice(0, 3), ...[1, 2, 3].map(n => title[3] + " " + n)].map(v => `<th>${v}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

// Public guide links open the right tool, without loading quotes or changing stock.
function openInventoryShortcut() {
  const hash = location.hash;
  const section = document.getElementById("tab-inventory");
  if (!section || section.hidden) return;
  let focus;
  if (hash === "#inventory/import") {
    const details = document.getElementById("inventory-image-import")
      || document.getElementById("ocr-file")?.closest("details");
    if (!details) return;
    details.open = true;
    focus = details.querySelector("summary");
  } else if (hash === "#inventory/sell") {
    focus = document.getElementById("bank-sales-title");
  } else if (hash === "#inventory/fishing") {
    document.getElementById("fish-panel").open = true;
    focus = document.getElementById("inventory-value-form");
  }
  if (!focus) return;
  if (!focus.matches("summary")) focus.tabIndex = -1;
  requestAnimationFrame(() => { if (location.hash === hash && focus.isConnected) focusScanSection(focus); });
}

document.addEventListener("itemsready", () => {
  inventoryCatalog = { ...ITEMS, ...INVENTORY_BOUND_BOOKS };
  const saved = store.get("inventoryLines", []);
  let lines = Array.isArray(saved) ? saved.filter(line =>
    line && Object.hasOwn(inventoryCatalog, line.id) && Object.hasOwn(QUALITY_RU, line.quality) &&
    Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 1000000) : [];
  const input = $("#inventory-search");
  const quality = $("#inventory-quality");
  const quantity = $("#inventory-quantity");
  const status = $("#inventory-status");
  const summary = $("#inventory-summary");
  const form = $("#inventory-value-form");
  const submit = form.querySelector("button");
  const bankSales = typeof createBankSales === "function" ? createBankSales($("#bank-sales"), {
    readLines: () => lines.map(row => ({...row})),
  }) : null;
  let session = null;
  const saveButton = $("#gather-save");
  function showHistory() {
    const history = store.get("gatherHistory", []);
    $("#gather-history").replaceChildren(...history.slice().reverse().map(entry => {
      const row = document.createElement("li");
      row.textContent = [new Date(entry.at).toLocaleString(LOCALE), entry.server, CITY_RU[entry.city], fmt(entry.net) + " − " + fmt(entry.cost) + " = " + fmt(entry.net - entry.cost), entry.minutes + " min", entry.lines.map(line => inventoryName(line.id) + " × " + line.quantity).join(", ")].join(" · ");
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
  let choices = [];
  const cargo = $("#catchRoute");
  $("#fish-results").addEventListener("click", event => {
    const button = event.target.closest("[data-catch]");
    const trip = button && choices[Number(button.dataset.catch)];
    if (!trip || trip.server !== settings.server) return;
    const en = LANG === "en";
    cargo.innerHTML = `<h3>${en ? "Catch delivery" : "Перевозка улова"} · ${CITY_RU[trip.city]}</h3>
      <p>${esc(trip.label)} · ${fmt(trip.net)} · ${new Date(trip.at).toLocaleTimeString(LOCALE)}</p>
      <ul>${trip.fish.map(f => `<li>${esc(inventoryName(f.id))} × ${f.quantity}</li>`).join("")}</ul>
      <label>${en ? "Starting city" : "Город отправления"} <select class="catch-origin"></select></label>
      <label>${en ? "Trip expenses" : "Расходы на дорогу"} <input class="catch-cost" type="number" value="0" min="0" required></label>
      <p role="status"></p><button class="btn ghost small" type="button">${en ? "Remove catch plan" : "Убрать план улова"}</button>`;
    const origin = cargo.querySelector("select"), cost = cargo.querySelector("input");
    const origins = trip.raw.filter(row => row.city !== trip.city);
    origin.replaceChildren(...origins.map(row => new Option(CITY_RU[row.city], row.city)));
    if (origins.some(row => row.city === rs.from)) origin.value = rs.from;
    function update() {
      const row = origins.find(row => row.city === origin.value);
      const comparable = row && row.count === trip.fish.length && cost.checkValidity();
      cargo.querySelector('[role=status]').textContent = (en ? "Additional proceeds versus selling whole fish at origin: " : "Разница с продажей целой рыбы на месте: ") +
        (comparable ? fmt(trip.net - row.net - Number(cost.value)) : "—");
    }
    origin.onchange = update; cost.oninput = update; update();
    cargo.querySelector("button").onclick = () => { cargo.hidden = true; };
    cargo.hidden = false;
    location.hash = "#route";
    requestAnimationFrame(() => cargo.scrollIntoView({block:"center"}));
  });
  quality.innerHTML = Object.entries(QUALITY_RU).map(([q, name]) =>
    `<option value="${q}">${name}</option>`).join("");
  attachCombo(input, $("#inventory-options"), query => {
    const ordinary = searchItems(query);
    const needle = query.trim().toLowerCase();
    return needle ? [...ordinary, ...Object.keys(INVENTORY_BOUND_BOOKS).filter(id =>
      inventoryName(id).toLowerCase().includes(needle) || id.toLowerCase().includes(needle))].slice(0,20) : ordinary;
  }, id => {
    input.value = `${inventoryName(id)} ${tierLabel(id)}`;
    quantity.focus();
  });
  const invalidate = () => {
    generation++;
    choices = [];
    cargo.hidden = true;
    $("#fish-results").textContent = "";
    session = null;
    saveButton.disabled = true;
    summary.hidden = true;
    status.textContent = "";
    submit.disabled = false;
  };
  function renderLines() {
    $("#inventory-lines").innerHTML = lines.length ? lines.map(({ id, quality, quantity }, index) =>
      `<tr><td><span class="stock-item"><img src="${icon(id, quality, 48)}" loading="lazy" width="36" height="36" alt=""><span>${esc(inventoryName(id))}<small>${tierLabel(id)}${Object.hasOwn(INVENTORY_BOUND_BOOKS,id) ? (LANG === "en" ? " · Not tradable" : " · Нельзя продать") : ""}</small></span></span></td><td>${QUALITY_RU[quality]}</td><td class="num">${fmt(quantity)}</td>
      <td><button class="btn ghost small" type="button" data-inventory-remove="${index}" aria-label="${esc((LANG === "en" ? "Remove " : "Удалить ") + inventoryName(id))}">${LANG === "en" ? "Remove" : "Удалить"}</button></td></tr>`).join("")
      : `<tr><td colspan="4" class="muted">${LANG === "en" ? "The bank is empty." : "Банк пуст."}</td></tr>`;
  }
  const bankNotice = $("#bank-notice"), bankUndo = $("#bank-undo");
  let lastRemoved;
  function clearBankNotice() {
    lastRemoved = null;
    bankNotice.textContent = "";
    bankUndo.hidden = true;
  }
  function save() {
    clearBankNotice();
    store.set("inventoryLines", lines);
    bankSales?.invalidate();
    $("#inventory-transfer-save").disabled = lines.length === 0;
    invalidate();
    renderLines();
  }
  const transferFile = $("#inventory-transfer-file"), applyImport = $("#inventory-transfer-apply");
  const exportStock = $("#inventory-transfer-save"), importStatus = $("#inventory-transfer-status");
  const importPreview = $("#inventory-transfer-preview");
  const pick = (ru, en) => LANG === "en" ? en : ru;
  bankUndo.textContent = pick("Вернуть предмет", "Undo removal");
  function saveSnapshot(updated) {
    const validated = validateBankSnapshot(updated, inventoryCatalog);
    if (!validated) return {error:"invalid"};
    const merged = new Map(lines.map(row => [row.id + "|" + row.quality, row]));
    for (const [key, row] of validated) merged.set(key, row);
    if (merged.size > 100) return {error:"capacity"};
    lines = [...merged.values()];
    save();
    bankNotice.textContent = pick("Позиции сохранены в личном банке.", "Items saved in the personal bank.");
    return {ok:true,count:validated.size};
  }
  inventoryBank = Object.freeze({ saveSnapshot });
  $("#inventory-transfer-title").textContent = pick("Перенос инвентаря (JSON)", "Transfer inventory (JSON)");
  $("#inventory-transfer-hint").textContent = pick(
    "Подходит файл из Albion Scanner для Windows или другого устройства. Количество совпавших позиций обновится, остальные останутся. Файл не отправляется на сервер.",
    "Use a file from Albion Scanner for Windows or another device. Matching quantities are updated and other items are kept. The file stays on this device.");
  $("#inventory-transfer-label").textContent = pick("Открыть файл инвентаря", "Open inventory file");
  applyImport.textContent = pick("Обновить позиции из файла", "Update items from file");
  exportStock.textContent = pick("Скачать мой инвентарь", "Download my inventory");
  exportStock.disabled = lines.length === 0;
  let importPending, readGeneration = 0;
  const clearImport = () => {
    importPending = null;
    applyImport.disabled = true;
    importPreview.hidden = true;
    importPreview.replaceChildren();
    importStatus.textContent = "";
  };
  transferFile.addEventListener("change", async () => {
    const read = ++readGeneration;
    clearImport();
    const file = transferFile.files[0];
    if (!file) return;
    try {
      if (file.size > 32768) throw new Error("Too large");
      const data = JSON.parse(await file.text());
      if (read !== readGeneration) return;
      if (data?.type !== "albion-scanner-inventory" || data.version !== 1 ||
          !Array.isArray(data.items) || !data.items.length || data.items.length > 100) throw new Error("Invalid snapshot");
      const validated = validateBankSnapshot(data.items, inventoryCatalog);
      if (!validated) throw new Error("Invalid inventory line");
      importPending = validated;
      importPreview.replaceChildren(...[...validated.values()].map(({id, quality, quantity}) => {
        const li = document.createElement("li");
        li.textContent = `${inventoryName(id)} · ${trText(QUALITY_RU[quality])} · × ${fmt(quantity)}`;
        return li;
      }));
      importPreview.hidden = false;
      importStatus.textContent = pick("Проверь позиции перед импортом.", "Review the items before importing.");
      applyImport.disabled = false;
    } catch {
      if (read !== readGeneration) return;
      importStatus.textContent = pick("Не удалось прочитать файл инвентаря Albion Scanner.", "Could not read the Albion Scanner inventory file.");
    }
  });
  applyImport.addEventListener("click", () => {
    if (!importPending) return;
    if (!saveSnapshot([...importPending.values()]).ok) {
      importStatus.textContent = pick("В банке не может быть больше 100 позиций.", "A bank can contain up to 100 items.");
      return;
    }
    transferFile.value = "";
    clearImport();
    importStatus.textContent = pick("Инвентарь обновлён.", "Inventory updated.");
  });
  exportStock.addEventListener("click", () => {
    if (!lines.length) return;
    const payload = JSON.stringify({type:"albion-scanner-inventory", version:1, items:lines}, null, 2);
    const url = URL.createObjectURL(new Blob([payload], {type:"application/json"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = "albion-inventory.json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  const review = $("#ocr-review"), message = $("#ocr-status");
  const preview = $("#ocr-preview");
  $("#ocr-file").addEventListener("change", event => {
    URL.revokeObjectURL(preview.src);
    preview.removeAttribute("src");
    const file = event.target.files[0];
    preview.hidden = !(file && file.size <= 12 * 1024 * 1024 && ["image/jpeg", "image/png", "image/webp"].includes(file.type));
    if (!preview.hidden) preview.src = URL.createObjectURL(file);
  });
  $("#ocr-read").addEventListener("click", async event => {
    const file = $("#ocr-file").files[0];
    if (!file || file.size > 12 * 1024 * 1024) { message.textContent = "Выбери изображение до 12 МБ."; return; }
    const button = event.currentTarget;
    button.disabled = true;
    let worker;
    try {
      message.textContent = "Загружаю модуль распознавания…";
      if (!window.Tesseract) await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";
        script.integrity = "sha384-r1ru3tcf6FhnCFR4B7pIFG+BhFF9LlFtz/P1y4pblWn3AGs9y3lBx5SKLNf4+rED";
        script.crossOrigin = "anonymous";
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      worker = await Tesseract.createWorker("rus+eng");
      const { data } = await worker.recognize(file);
      const names = new Map();
      for (const [id, labels] of Object.entries(inventoryCatalog)) {
        for (const label of new Set([id, ...labels].filter(Boolean))) {
          const key = label.trim().toLowerCase();
          if (!names.has(key)) names.set(key, id);
          else if (names.get(key) !== id) names.set(key, null);
        }
      }
      review.value = data.text.trim().split(/\r?\n/).filter(line => line.trim()).map(line => {
        const match = line.trim().match(/^(.+?)\s+[x×х]?\s*(\d+)$/i);
        const recognized = (match ? match[1] : line).trim();
        const candidate = recognized.toUpperCase().replace(/\s+/g, "_");
        const id = Object.hasOwn(inventoryCatalog, candidate) ? candidate : names.get(recognized.toLowerCase());
        return id ? [id, match ? match[2] : "", Object.hasOwn(INVENTORY_BOUND_BOOKS, id) ? 1 : ""].join(" | ") : line.trim();
      }).join("\n");
      message.textContent = "Проверь названия, количество и качество.";
    } catch { message.textContent = "Распознавание недоступно. Строки можно ввести вручную."; }
    finally { button.disabled = false; if (worker) await worker.terminate(); }
  });
  $("#ocr-import").addEventListener("click", () => {
    const next = new Map();
    const rows = review.value.trim().split(/\r?\n/);
    const names = new Map();
    for (const [id, labels] of Object.entries(inventoryCatalog)) {
      for (const label of labels.filter(Boolean)) {
        const key = label.toLowerCase();
        if (!names.has(key)) names.set(key, id);
        else if (names.get(key) !== id) names.set(key, null);
      }
    }
    for (const [i, row] of rows.entries()) {
      const fields = row.split("|").map(field => field.trim());
      const name = fields[0];
      const id = Object.hasOwn(inventoryCatalog, name.toUpperCase()) ? name.toUpperCase() : names.get(name.toLowerCase());
      const quantity = Number(fields[1]), quality = Number(fields[2]);
      if (!id || fields.length !== 3 || !Number.isSafeInteger(quantity) || quantity <= 0 ||
          !Number.isInteger(quality) || quality < 1 || quality > 5) {
        message.textContent = (LANG === "en" ? "Check row " : "Проверь строку ") + (i + 1);
        return;
      }
      const key = id + "|" + quality;
      next.set(key, {id, quality, quantity: quantity + (next.get(key)?.quantity || 0)});
    }
    if (!saveSnapshot([...next.values()]).ok) {
      message.textContent = pick("Проверь количества и лимит банка в 100 позиций.", "Check quantities and the 100-item bank limit."); return;
    }
    review.value = "";
    message.textContent = LANG === "en" ? "Imported" : "Импорт завершён";
  });
  $("#inventory-form").addEventListener("submit", event => {
    event.preventDefault();
    const id = input.dataset.id;
    if (!Object.hasOwn(inventoryCatalog, id)) {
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
    const index = Number(button.dataset.inventoryRemove);
    const [item] = lines.splice(index, 1);
    if (!item) return;
    save();
    lastRemoved = {item,index};
    bankNotice.textContent = pick("Удалён предмет: ", "Item removed: ") + inventoryName(item.id);
    bankUndo.hidden = false;
    bankUndo.focus({preventScroll:true});
  });
  bankUndo.addEventListener("click", () => {
    if (!lastRemoved) return;
    const {item,index} = lastRemoved;
    lines.splice(index, 0, item);
    save();
    bankNotice.textContent = pick("Предмет возвращён в банк.", "Item restored to the bank.");
    $("#bank-items").focus({preventScroll:true});
  });
  function invalidatePrices() {
    invalidate();
    bankSales?.invalidate();
  }
  $("#server").addEventListener("change", invalidatePrices);
  document.addEventListener("premiumchange", invalidatePrices);
  form.addEventListener("input", invalidate);
  $("#fish-fee").addEventListener("input", invalidate);
  $("#fish-panel").addEventListener("toggle", invalidate);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!lines.length) { status.textContent = "Добавь хотя бы один предмет."; return; }
    invalidate();
    const request = generation;
    const snapshot = lines.filter(line => !Object.hasOwn(INVENTORY_BOUND_BOOKS, line.id)).map(line => ({ ...line }));
    const boundHint = snapshot.length < lines.length
      ? (LANG === "en" ? " Bound items are excluded." : " Привязанные предметы не включены.") : "";
    if (!snapshot.length) {
      status.textContent = LANG === "en" ? "These items cannot be sold." : "Эти предметы нельзя продать.";
      return;
    }
    const ids = [...new Set(snapshot.map(line => line.id))];
    const qualities = [...new Set(snapshot.map(line => line.quality))];
    const maxAge = Number($("#inventory-age").value);
    const minutes = Number($("#inventory-minutes").value);
    const cost = Number($("#inventory-cost").value);
    submit.disabled = true;
    summary.hidden = true;
    status.textContent = "Загружаю цены…";
    try {
      const compare = $("#fish-panel").open && snapshot.some(line => line.id.includes("_FISH_"));
      let recipes;
      if (compare) {
        recipes = await getJSON("fishing.json");
        ids.push("T1_FISHCHOPS", "T1_SEAWEED", ...Object.keys(recipes.sauces));
        if (!qualities.includes(1)) qualities.push(1);
      }
      const quotes = await fetchPrices([...new Set(ids)], qualities);
      if (request !== generation) return;
      if (recipes) $("#fish-results").innerHTML = fishComparison(snapshot, quotes, recipes, maxAge, Math.max(0, Number($("#fish-fee").value)), choices);
      const cities = valueInventory(snapshot, quotes, Date.now(), maxAge, settings.premium);
      const complete = cities.find(city => city.count === snapshot.length);
      if (complete) {
        session = { at: Date.now(), server: settings.server, city: complete.city, net: complete.net, minutes, cost, lines: snapshot };
        saveButton.disabled = false;
      }
      status.textContent = (complete ? `Лучшая полная оценка: ${CITY_RU[complete.city]}` : "Нет города с ценами для всех позиций.") + boundHint;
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
  document.addEventListener("tabshown", event => {
    if (event.detail === "inventory") openInventoryShortcut();
  });
  document.addEventListener("inventoryimportready", openInventoryShortcut);
  openInventoryShortcut();
});
