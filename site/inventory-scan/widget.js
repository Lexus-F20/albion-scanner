import { recognizeInventoryRows, readReviewedInventory } from "./inventory-screenshot.js?v=1";

function mountInventoryImport() {
  const bridge = window.Capacitor?.getPlatform?.() === "android" ? window.Capacitor.Plugins?.AlbionInventory : null;
  if (typeof Worker !== "function" || typeof createImageBitmap !== "function") return;
  const bundle = Boolean(bridge);
  const localOCR = new URL("../android-ocr/", import.meta.url).href;
  const browserOCR = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/";
  function ocrOptions() {
    return bundle ? {
      workerPath: localOCR + "worker.min.js", corePath: localOCR + "tesseract-core-lstm.wasm.js",
      langPath: localOCR, gzip: false, workerBlobURL: false, cacheMethod: "none"
    } : {
      workerPath: browserOCR + "worker.min.js", corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@6.1.2",
      // The pinned worker selects the corresponding language data. Only the
      // static engine/models are downloaded; canvas data stays in this tab.
      workerBlobURL: true, cacheMethod: "write"
    };
  }
  const en = LANG === "en";
  const t = (ru, english) => en ? english : ru;
  const old = document.getElementById("ocr-file").closest("details");

  const panel = document.createElement("details");
  panel.id = "inventory-image-import";
  panel.className = "tool-details";
  panel.setAttribute("data-no-i18n", "");
  // Only compile-time translations are interpolated here; OCR/user content uses textContent/value.
  panel.innerHTML = `
    <summary>${t("Импорт скриншота", "Import screenshot")}</summary>
    <p class="muted">${bundle ? t(
      "В галерее нажми «Поделиться» → Albion Scanner или выбери файл здесь. Снимок остаётся на устройстве.",
      "Tap Share → Albion Scanner in the gallery, or choose a file here. The screenshot stays on this device."
    ) : t(
      "Выбери снимок сумки из галереи или файлов. Распознавание работает прямо в браузере: снимок не загружается на сервер.",
      "Choose a bag screenshot from your gallery or files. Recognition runs in your browser: the image is not uploaded."
    )}</p>
    <label>${t("Выбрать скриншот", "Choose screenshot")} <input type="file" accept="image/png,image/jpeg,image/webp"></label>
    <img hidden alt="" style="max-width:100%;max-height:40vh;object-fit:contain">
    <p role="status" aria-live="polite"></p>
    <button class="btn primary" type="button" data-action="icons" disabled>${t("Распознать иконки", "Recognize icons")}</button>
    <button class="btn ghost" type="button" data-action="scan" disabled>${t("Распознать текст", "Read text")}</button>
    <button class="btn ghost" type="button" data-action="manual">${t("Ввести строки вручную", "Enter rows manually")}</button>
    <button class="btn ghost" type="button" data-action="clear">${t("Очистить снимок", "Clear screenshot")}</button>
    <section hidden data-icon-review aria-label="${t("Проверка предметов по иконкам", "Review icon matches")}">
      <p class="muted">${t("Проверь предмет, количество и качество. Совпадающие позиции обновятся в личном банке; остальные останутся.",
        "Check item, quantity and quality. Matching rows in the personal bank are updated; others are kept.")}</p>
      <div data-icon-cards></div>
      <button class="btn ghost" type="button" data-action="save-icons">${t("Сохранить выбранные в личный банк", "Save selected items to personal bank")}</button>
    </section>
    <section hidden data-text-review>
    <details hidden data-raw><summary>${t("Прочитанный текст", "Recognized text")}</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></details>
    <label>${t("Предмет или ID | количество | качество (1–5, обычное — 1)", "Item or ID | quantity | quality (1–5, normal is 1)")}
      <textarea rows="4" spellcheck="false"></textarea>
    </label>
    <button class="btn primary" type="button" data-action="review">${t("Сохранить текстовые строки в банк", "Save text rows to bank")}</button>
    </section>`;
  old.replaceWith(panel);
  document.dispatchEvent(new Event("inventoryimportready"));
  const shortcut = document.createElement("p");
  shortcut.setAttribute("data-no-i18n", "");
  const switcher = document.createElement("button"), shortcutHint = document.createElement("span");
  switcher.type = "button";
  switcher.className = "btn ghost";
  shortcutHint.setAttribute("role", "status");
  shortcut.append(switcher, document.createTextNode(" "), shortcutHint);
  if (bridge) panel.before(shortcut);
  const fileInput = panel.querySelector("input"), preview = panel.querySelector("img"),
    state = panel.querySelector("[role=status]"), draft = panel.querySelector("textarea"),
    raw = panel.querySelector("[data-raw]"), scan = panel.querySelector('[data-action="scan"]');
  const iconButton = panel.querySelector('[data-action="icons"]');
  const iconReview = panel.querySelector("[data-icon-review]"), textReview = panel.querySelector("[data-text-review]");
  const saveIcons = panel.querySelector('[data-action="save-icons"]');
  const saveText = panel.querySelector('[data-action="review"]');
  let file, previewURL, revision = 0, running = false, shown = false;
  function refreshButtons() {
    scan.disabled = iconButton.disabled = running || !file;
    draft.disabled = saveIcons.disabled = saveText.disabled = running;
  }

  function select(image) {
    ++revision;
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = null;
    preview.removeAttribute("src");
    raw.hidden = true;
    raw.querySelector("pre").textContent = "";
    draft.value = "";
    iconReview.hidden = textReview.hidden = true;
    iconReview.querySelector("[data-icon-cards]").replaceChildren();
    const valid = image && ["image/png", "image/jpeg", "image/webp"].includes(image.type) &&
      image.size > 0 && image.size <= 12 * 1024 * 1024;
    file = valid ? image : null;
    preview.hidden = !file;
    refreshButtons();
    if (file) preview.src = previewURL = URL.createObjectURL(file);
    state.textContent = file
      ? t("Снимок готов к распознаванию.", "Screenshot ready to read.")
      : image ? t("Нужен PNG, JPEG или WebP до 12 МБ.", "Use PNG, JPEG or WebP up to 12 MB.") : "";
  }
  fileInput.addEventListener("change", () => select(fileInput.files[0]));
  panel.querySelector('[data-action="clear"]').onclick = () => { fileInput.value = ""; select(null); };
  panel.querySelector('[data-action="manual"]').onclick = () => {
    if (running) return;
    textReview.hidden = false;
    iconReview.hidden = true;
    draft.focus();
  };
  let loader;
  const loadOCR = () => loader ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = (bundle ? localOCR : browserOCR) + "tesseract.min.js";
    if (!bundle) {
      s.integrity = "sha384-r1ru3tcf6FhnCFR4B7pIFG+BhFF9LlFtz/P1y4pblWn3AGs9y3lBx5SKLNf4+rED";
      s.crossOrigin = "anonymous";
    }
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
    textReview.hidden = false;
    iconReview.hidden = true;
    refreshButtons();
    state.textContent = t("Распознаю на телефоне…", "Reading on your phone…");
    let worker, timer, timedOut = false;
    try {
      await Promise.race([new Promise((_, reject) => {
        timer = setTimeout(() => { timedOut = true; reject(new Error("OCR timed out")); }, 90000);
      }), (async () => {
        const image = await boundBitmap(shot);
        await loadOCR();
        if (timedOut || current !== revision) return;
        worker = await Tesseract.createWorker(["eng", "rus"], 1, ocrOptions());
        if (timedOut || current !== revision) { void worker.terminate(); return; }
        await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT });
        const { data } = await worker.recognize(image);
        if (current !== revision || timedOut) return;
        const { rows } = recognizeInventoryRows(data.text, inventoryCatalog);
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
      refreshButtons();
    }
  };
  function crop(image, slot, x, y, w, h, outW, outH) {
    const canvas = document.createElement("canvas");
    canvas.width = outW; canvas.height = outH;
    const ctx = canvas.getContext("2d", {alpha:false});
    ctx.drawImage(image, slot.x+x*slot.scale, slot.y+y*slot.scale,
      w*slot.scale, h*slot.scale, 0, 0, outW, outH);
    return canvas;
  }

  async function iconCropQuantity(image, slot, ocr) {
    // Whiten everything except the digits in the lower-right count bubble.
    const inner = crop(image, slot, 60, 59, 24, 14, 144, 84);
    const ctx = inner.getContext("2d");
    const pixels = ctx.getImageData(0,0,inner.width,inner.height);
    let dark = 0;
    for (let i=0; i<pixels.data.length; i+=4) {
      const [r,g,b] = [pixels.data[i],pixels.data[i+1],pixels.data[i+2]];
      const foreground = (r*2+g*5+b) / 8 > 150 && Math.max(r,g,b)-Math.min(r,g,b)<64;
      pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = foreground ? 0 : 255;
      dark += Number(foreground);
    }
    if (dark<60 || dark>3000) return "";
    ctx.putImageData(pixels,0,0);
    const input=document.createElement("canvas");
    input.width=168; input.height=108;
    const bg=input.getContext("2d");
    bg.fillStyle="#fff"; bg.fillRect(0,0,168,108); bg.drawImage(inner,12,12);
    const {data} = await ocr.recognize(input);
    const value=data.text.trim();
    return /^[1-9]\d{0,3}$/.test(value) && data.confidence >= 76 ? value : "";
  }

  function resultCard(image, slot) {
    const item = document.createElement("fieldset");
    item.className = "panel";
    const title = document.createElement("legend");
    title.textContent = slot.tier ? "T" + slot.tier +
      (Number.isInteger(slot.enchantment) && slot.enchantment >= 0 ? "." + slot.enchantment : "") :
      t("Тир не прочитан", "Tier unclear");
    const picture = crop(image,slot,-20,-20,110,110,76,76);
    picture.setAttribute("aria-label",t("Фрагмент исходного снимка", "Crop of the original screenshot"));
    const choice = document.createElement("select"), qty = document.createElement("input"), q = document.createElement("select");
    choice.add(new Option(slot.candidates.length ? t("Пропустить / выбрать", "Skip / choose") : t("Нет точного совпадения", "No reliable match"), ""));
    for (const cand of slot.candidates) {
      if (!Object.hasOwn(inventoryCatalog,cand.id)) continue;
      const bound = Object.hasOwn(INVENTORY_BOUND_BOOKS,cand.id);
      choice.add(new Option(inventoryName(cand.id) + " · " + tierLabel(cand.id)
        + (bound ? t(" · Нельзя продать", " · Not tradable") : ""), cand.id));
    }
    if (choice.options.length === 2 && slot.candidates[0].score <= 22) choice.selectedIndex = 1;
    choice.disabled = choice.options.length === 1;
    qty.type = "number"; qty.min = "1"; qty.max = "1000000"; qty.step = "1"; qty.inputMode = "numeric";
    q.add(new Option(t("Уточнить", "Choose"), ""));
    for(let n=1;n<6;n++) q.add(new Option(n+" · "+trText(QUALITY_RU[n]),String(n)));
    const setGrade = () => {
      q.disabled = choice.disabled;
      const guess = slot.candidates.find(c => c.id === choice.value)?.quality ||
        (Object.hasOwn(INVENTORY_BOUND_BOOKS, choice.value) ? 1 : slot.quality);
      q.value = choice.value && Number.isInteger(guess) && guess >= 1 && guess <= 5 ? String(guess) : "";
    };
    setGrade(); choice.onchange = setGrade;
    qty.disabled=choice.disabled;
    const label = (name, control) => {
      const row=document.createElement("label");
      row.style.display="block"; control.style.maxWidth="100%";
      row.append(document.createTextNode(name+" "), control);
      return row;
    };
    item.append(title,picture,label(t("Предмет", "Item"),choice),label(t("Количество", "Quantity"),qty),
      label(t("Качество", "Quality"),q));
    return {item,choice,qty,q};
  }

  function saveToPersonalBank(rows) {
    const result = inventoryBank?.saveSnapshot(rows);
    if (!result?.ok) {
      state.textContent = result?.error === "capacity"
        ? t("В личном банке не может быть больше 100 позиций.", "The personal bank can contain up to 100 items.")
        : t("Проверь выбранные предметы и количества.", "Check the selected items and quantities.");
      return false;
    }
    state.textContent = t("Позиции сохранены в личном банке.", "Items saved in the personal bank.");
    const bank = document.getElementById("bank-items");
    bank.scrollIntoView({block:"start"});
    bank.focus({preventScroll:true});
    return true;
  }
  iconButton.onclick = async () => {
    if (!file || running) return;
    const current=revision;
    running=true; refreshButtons();
    iconReview.hidden=true;
    textReview.hidden=true;
    state.textContent=t("Ищу ячейки и сравниваю иконки…","Finding slots and comparing icons…");
    let worker, ocr, timer, quantityTimedOut=false;
    try {
      const original=await boundBitmap(file);
      if (current!==revision) return;
      const s=Math.min(1,1100/Math.max(original.width,original.height));
      const image=document.createElement("canvas");
      image.width=Math.round(original.width*s); image.height=Math.round(original.height*s);
      const context=image.getContext("2d");
      context.drawImage(original,0,0,image.width,image.height);
      const data=context.getImageData(0,0,image.width,image.height);
      const slots=await new Promise((resolve,reject)=>{
        worker=new Worker(new URL("./icon-worker.js?v=1", import.meta.url), { type: "module" });
        timer=setTimeout(()=>reject(Error("Icon scan timed out")),22000);
        worker.onerror=reject;
        worker.onmessage=({data})=>data.error?reject(Error("Icon index unavailable")):resolve(data.results);
        worker.postMessage({image:data,ids:Object.keys(inventoryCatalog)},[data.data.buffer]);
      });
      clearTimeout(timer);
      if (current!==revision) return;
      if (!slots.length) {
        state.textContent=t("Не удалось найти целые ячейки. Обрежь снимок вокруг сумки или попробуй более чёткий снимок.",
          "No complete slots found. Crop around the bag or try a sharper screenshot.");
        return;
      }
      const cards=slots.map(slot=>resultCard(image,slot));
      iconReview.querySelector("[data-icon-cards]").replaceChildren(...cards.map(c=>c.item));
      iconReview.hidden=false;
      const matched=slots.filter(slot=>slot.candidates.length).length;
      state.textContent=matched
        ? t(`Найдено ячеек: ${slots.length}. Есть варианты: ${matched}. Проверь их перед сохранением.`,
          `Detected slots: ${slots.length}. Possible matches: ${matched}. Review them before saving.`)
        : t("Ячейки найдены, но уверенных совпадений нет.","Slots detected, but no reliable matches.");
      saveIcons.onclick=()=>{
        if (running) return;
        const merged=new Map();
        for (const c of cards) {
          if (!c.choice.value) continue;
          if (!c.qty.value || !c.qty.checkValidity() || !c.q.value) {
            state.textContent=t("Проверь количество и качество у выбранных предметов.","Check the quantity and quality for selected items.");
            (c.qty.value && c.qty.checkValidity() ? c.q : c.qty).focus(); return;
          }
          const key=c.choice.value+"|"+c.q.value;
          const amount=(merged.get(key)?.amount||0)+Number(c.qty.value);
          if(amount>1000000){
            state.textContent=t("Суммарное количество слишком большое.","The total quantity is too large.");return;
          }
          merged.set(key,{id:c.choice.value,quality:c.q.value,amount});
        }
        if(!merged.size) {
          state.textContent=t("Выбери хотя бы один предмет.", "Select at least one item.");
          return;
        }
        saveToPersonalBank([...merged.values()].map(({id,amount,quality})=>({id,quantity:amount,quality:Number(quality)})));
      };
      if (!matched) return;
      // Counts remain editable; a missing or low-confidence read stays blank.
      const ocrTask=(async()=>{
        await loadOCR();
        if (current!==revision) return;
        ocr=await Tesseract.createWorker(["eng"],1,ocrOptions());
        if (quantityTimedOut||current!==revision) { void ocr.terminate().catch(()=>{}); return; }
        await ocr.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SINGLE_LINE,tessedit_char_whitelist:"0123456789"});
        for (let i=0;i<Math.min(18,slots.length)&&current===revision;i++) {
          if (cards[i].qty.disabled) continue;
          const value=await iconCropQuantity(image,slots[i],ocr);
          if (current===revision && !cards[i].qty.value) cards[i].qty.value=value;
        }
      })();
      try { await Promise.race([ocrTask,new Promise((_,reject)=>{timer=setTimeout(()=>{quantityTimedOut=true; reject(Error("Quantity OCR timeout"));},26000);})]); }
      catch { /* the visual matches still work, and quantities stay editable */ }
    } catch {
      if (current===revision) state.textContent=t("Не удалось проверить иконки. Можно попробовать другой снимок или распознать текст.",
        "Could not check the icons. Try another screenshot or use text recognition.");
    } finally {
      clearTimeout(timer);
      if(worker) worker.terminate();
      if(ocr) void ocr.terminate().catch(()=>{});
      running=false;refreshButtons();
    }
  };

  saveText.onclick = () => {
    if (running) return;
    const parsed = readReviewedInventory(draft.value, inventoryCatalog);
    if (parsed.error) {
      state.textContent = parsed.error === "empty" ? t("Добавь хотя бы один предмет.", "Add at least one item.")
        : t("Проверь строку ", "Check row ") + parsed.error + t(": название, количество, качество и дубли.", ": name, quantity, quality and duplicates.");
      draft.focus();
      return;
    }
    if (saveToPersonalBank(parsed.items)) draft.value = "";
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
  if (bridge) {
    updateShortcut();
    void shortcutStatus();
  }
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
  if (bridge) {
    void bridge.addListener("inventoryIntent", take);
    void take();
    window.addEventListener("focus", () => { void take(); void shortcutStatus(); });
  }
}
if (typeof inventoryBank !== "undefined" && inventoryBank) mountInventoryImport();
else document.addEventListener("itemsready", mountInventoryImport, { once: true });
