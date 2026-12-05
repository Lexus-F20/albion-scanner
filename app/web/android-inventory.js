"use strict";
document.addEventListener("itemsready", () => {
  const bridge = window.Capacitor?.getPlatform?.() === "android" && window.Capacitor.Plugins?.AlbionInventory;
  if (!bridge) return;
  const en = LANG === "en";
  const t = (ru, english) => en ? english : ru;
  const old = document.getElementById("ocr-file").closest("details");
  old.hidden = true;
  const panel = document.createElement("details");
  panel.className = "tool-details";
  panel.setAttribute("data-no-i18n", "");
  // Only compile-time translations are interpolated here; OCR/user content uses textContent/value.
  panel.innerHTML = `
    <summary>${t("Импорт скриншота", "Import screenshot")}</summary>
    <p class="muted">${t("В галерее нажми «Поделиться» → Albion Scanner или выбери файл здесь. Снимок обрабатывается на телефоне. Открой описание предмета до снимка: по одной иконке название не определяется.",
      "From your gallery, tap Share → Albion Scanner, or pick a file here. Processing stays on this phone. Open an item’s details before taking the shot: icons alone cannot identify items.")}</p>
    <label>${t("Выбрать скриншот", "Choose screenshot")} <input type="file" accept="image/png,image/jpeg,image/webp"></label>
    <img hidden alt="" style="max-width:100%;max-height:40vh;object-fit:contain">
    <p role="status" aria-live="polite"></p>
    <button class="btn ghost" type="button" data-action="scan" disabled>${t("Распознать текст", "Read text")}</button>
    <button class="btn ghost" type="button" data-action="clear">${t("Очистить снимок", "Clear screenshot")}</button>
    <details hidden data-raw><summary>${t("Прочитанный текст", "Recognized text")}</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></details>
    <label>${t("Предмет или ID | количество | качество (1–5, обычное — 1)", "Item or ID | quantity | quality (1–5, normal is 1)")}
      <textarea rows="4" spellcheck="false"></textarea>
    </label>
    <button class="btn primary" type="button" data-action="review">${t("Проверить позиции", "Review items")}</button>`;
  old.after(panel);
  const shortcut = document.createElement("p");
  shortcut.setAttribute("data-no-i18n", "");
  const switcher = document.createElement("button"), shortcutHint = document.createElement("span");
  switcher.type = "button";
  switcher.className = "btn ghost";
  shortcutHint.setAttribute("role", "status");
  shortcut.append(switcher, document.createTextNode(" "), shortcutHint);
  panel.before(shortcut);
  const fileInput = panel.querySelector("input"), preview = panel.querySelector("img"),
    state = panel.querySelector("[role=status]"), draft = panel.querySelector("textarea"),
    raw = panel.querySelector("[data-raw]"), scan = panel.querySelector('[data-action="scan"]');
  let file, previewURL, revision = 0, running = false, shown = false;

  function select(image) {
    ++revision;
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = null;
    preview.removeAttribute("src");
    raw.hidden = true;
    raw.querySelector("pre").textContent = "";
    draft.value = "";
    const valid = image && ["image/png", "image/jpeg", "image/webp"].includes(image.type) &&
      image.size > 0 && image.size <= 12 * 1024 * 1024;
    file = valid ? image : null;
    preview.hidden = !file;
    scan.disabled = running || !file;
    if (file) preview.src = previewURL = URL.createObjectURL(file);
    state.textContent = file
      ? t("Снимок готов к распознаванию.", "Screenshot ready to read.")
      : image ? t("Нужен PNG, JPEG или WebP до 12 МБ.", "Use PNG, JPEG or WebP up to 12 MB.") : "";
  }
  fileInput.addEventListener("change", () => select(fileInput.files[0]));
  panel.querySelector('[data-action="clear"]').onclick = () => { fileInput.value = ""; select(null); };
  let loader;
  const loadOCR = () => loader ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "./android-ocr/tesseract.min.js";
    s.onload = resolve;
    s.onerror = () => { loader = undefined; reject(new Error("OCR assets unavailable")); s.remove(); };
    document.head.append(s);
  });
  async function boundBitmap(image) {
    const bitmap = await createImageBitmap(image);
    try {
      if (bitmap.width * bitmap.height > 30000000) throw new Error("Image dimensions");
      const factor = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * factor));
      canvas.height = Math.max(1, Math.round(bitmap.height * factor));
      const ctx = canvas.getContext("2d", {alpha:false});
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally { bitmap.close(); }
  }
  scan.onclick = async () => {
    if (!file || running) return;
    const shot = file, current = revision;
    running = true;
    scan.disabled = true;
    draft.disabled = true;
    state.textContent = t("Распознаю на телефоне…", "Reading on your phone…");
    let worker, timer, timedOut = false;
    try {
      await Promise.race([new Promise((_, reject) => {
        timer = setTimeout(() => { timedOut = true; reject(new Error("OCR timed out")); }, 90000);
      }), (async () => {
        const image = await boundBitmap(shot);
        await loadOCR();
        if (timedOut || current !== revision) return;
        const path = new URL("./android-ocr/", document.baseURI).href;
        worker = await Tesseract.createWorker(["eng", "rus"], 1, {
          workerPath: path + "worker.min.js", corePath: path + "tesseract-core-lstm.wasm.js",
          langPath: path, gzip: false, workerBlobURL: false, cacheMethod: "none"
        });
        if (timedOut || current !== revision) { void worker.terminate(); return; }
        await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT });
        const { data } = await worker.recognize(image);
        if (current !== revision || timedOut) return;
        const { rows } = recognizeInventoryRows(data.text, ITEMS);
        draft.value = rows.join("\n");
        const visible = data.text.trim().slice(0, 12000);
        raw.hidden = !visible;
        raw.querySelector("pre").textContent = visible;
        state.textContent = rows.length
          ? t("Проверь предмет, количество и качество. Заполни пропуски.", "Check item, quantity and quality. Fill in any gaps.")
          : t("Названия из каталога не распознаны. Открой описание предмета в игре и сделай новый снимок или введи предмет вручную.",
            "No catalog names were recognized. Take a new screenshot with the item details open, or enter the item manually.");
      })()]);
    } catch {
      if (current === revision) state.textContent = t("Не удалось прочитать снимок. Попробуй более чёткий или заполни строки вручную.",
        "Could not read the screenshot. Try a clearer image or fill in the rows manually.");
    } finally {
      clearTimeout(timer);
      if (worker) void worker.terminate().catch(() => {});
      running = false;
      scan.disabled = !file;
      draft.disabled = false;
    }
  };
  panel.querySelector('[data-action="review"]').onclick = () => {
    if (running) return;
    const parsed = readReviewedInventory(draft.value, ITEMS);
    if (parsed.error) {
      state.textContent = parsed.error === "empty" ? t("Добавь хотя бы один предмет.", "Add at least one item.")
        : t("Проверь строку ", "Check row ") + parsed.error + t(": название, количество, качество и дубли.", ": name, quantity, quality and duplicates.");
      draft.focus();
      return;
    }
    const transfer = document.getElementById("inventory-transfer");
    const input = document.getElementById("inventory-transfer-file");
    const payload = JSON.stringify({ type: "albion-scanner-inventory", version: 1, items: parsed.items });
    const data = new DataTransfer();
    data.items.add(new File([payload], "screenshot-inventory.json", {type:"application/json"}));
    input.files = data.files;
    transfer.open = true;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    transfer.scrollIntoView({ block: "start" });
    state.textContent = t("Подтверди обновление позиций в блоке ниже.", "Confirm the update in the section below.");
  };

  function updateShortcut() {
    switcher.textContent = shown ? t("Убрать ярлык из уведомлений", "Remove notification shortcut")
      : t("Добавить ярлык в уведомления", "Add notification shortcut");
    switcher.setAttribute("aria-pressed", String(shown));
  }
  async function shortcutStatus() {
    try { shown = (await bridge.shortcutStatus()).shown; updateShortcut(); } catch { /* optional */ }
  }
  switcher.onclick = async () => {
    switcher.disabled = true;
    shortcutHint.textContent = "";
    try {
      if (shown) await bridge.removeShortcut();
      else await bridge.showShortcut({lang: en ? "en" : "ru"});
      await shortcutStatus();
    } catch {
      shortcutHint.textContent = t("Разреши уведомления Albion Scanner в настройках Android.",
        "Allow Albion Scanner notifications in Android settings.");
    } finally { switcher.disabled = false; }
  };
  updateShortcut();
  void shortcutStatus();
  async function take() {
    try {
      const data = await bridge.take();
      if (!data.open) return;
      location.hash = "#inventory";
      if (!data.image && !data.invalid) return;
      panel.open = true;
      fileInput.value = "";
      if (data.image) {
        const bytes = Uint8Array.from(atob(data.image), ch => ch.charCodeAt(0));
        select(new File([bytes], "albion-screenshot.jpg", {type: "image/jpeg"}));
      } else {
        select(null);
        state.textContent = t("Не удалось открыть снимок. Выбери PNG, JPEG или WebP до 12 МБ.",
          "Could not open the screenshot. Choose PNG, JPEG or WebP up to 12 MB.");
      }
      requestAnimationFrame(() => panel.scrollIntoView({ block: "start" }));
    } catch { /* the manual picker is still available */ }
  }
  void bridge.addListener("inventoryIntent", take);
  void take();
  window.addEventListener("focus", () => { void take(); void shortcutStatus(); });
});
