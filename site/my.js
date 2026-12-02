"use strict";
/* Мой рынок: избранное, отслеживание цен, курс золота */

let favorites = store.get("favorites", []);      // [{id, q}]
let watches = store.get("watches", []);          // [{id, city, cond, price, hit, notified}]
let myPrices = {};                               // "id|q" -> [записи API]
let goldData = [];

const favKey = (id, q) => `${id}|${q}`;
const isFav = (id, q) => favorites.some(f => f.id === id && f.q === q);

/* ---------------------------------------------------------------- избранное */

function updateFavBtn() {
  document.dispatchEvent(new Event("dashboardchange"));
  const b = $("#favBtn");
  if (!currentItem) return;
  const q = +$("#priceQuality").value || 1, on = isFav(currentItem, q);
  b.setAttribute("aria-pressed", on);
  b.textContent = on ? "★ В избранном" : "☆ В избранное";
}

async function loadMyPrices() {
  const need = [...favorites.map(f => [f.id, f.q]), ...watches.map(w => [w.id, w.q || 1])];
  if (!need.length) return;
  const byQ = {};
  need.forEach(([id, q]) => (byQ[q] = byQ[q] || new Set()).add(id));
  for (const [q, ids] of Object.entries(byQ)) {
    const list = await fetchPrices([...ids], [+q]);
    ids.forEach(id => { myPrices[favKey(id, q)] = []; });
    list.forEach(p => { (myPrices[favKey(p.item_id, p.quality)] = myPrices[favKey(p.item_id, p.quality)] || []).push(p); });
  }
}

function bestOf(rows, maxAge = 24) {
  const now = new Date();
  let buy = null, sell = null;  // buy — где дешевле купить, sell — где дороже скупают
  for (const p of rows || []) {
    const sd = parseDate(p.sell_price_min_date), bd = parseDate(p.buy_price_max_date);
    if (p.city !== "Black Market" && p.sell_price_min && sd && (now - sd) / 36e5 <= maxAge && (!buy || p.sell_price_min < buy.price))
      buy = { price: p.sell_price_min, city: p.city, age: (now - sd) / 36e5 };
    if (p.buy_price_max && bd && (now - bd) / 36e5 <= maxAge && (!sell || p.buy_price_max > sell.price))
      sell = { price: p.buy_price_max, city: p.city, age: (now - bd) / 36e5 };
  }
  return { buy, sell };
}

function renderFavs() {
  document.dispatchEvent(new Event("dashboardchange"));
  const t = $("#favTable");
  if (!favorites.length) { t.innerHTML = `<tbody><tr><td class="muted">Пока пусто. Открой предмет на вкладке «Цены» и нажми «☆ В избранное».</td></tr></tbody>`; return; }
  t.innerHTML = `<thead><tr><th>Предмет</th><th class="num">Дешевле всего</th><th class="num">Дороже всего скупают</th><th></th></tr></thead><tbody>` +
    favorites.map(f => {
      const { buy, sell } = bestOf(myPrices[favKey(f.id, f.q)]);
      const cell = x => x ? `${fmt(x.price)}<div class="sub">${CITY_RU[x.city]} · ${ago(x.age)}</div>` : '<span class="muted">—</span>';
      return `<tr data-id="${esc(f.id)}" data-q="${f.q}" style="cursor:pointer">
        <td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(f.id, f.q, 48)}" alt="" style="width:36px;height:36px">
          <div>${esc(nameOf(f.id))}<div class="sub">${tierLabel(f.id)} · ${QUALITY_RU[f.q]}</div></div></div></td>
        <td class="num">${cell(buy)}</td><td class="num">${cell(sell)}</td>
        <td class="num"><button class="icon-del" data-del-fav="${esc(favKey(f.id, f.q))}" title="Убрать" aria-label="Убрать">✕</button></td></tr>`;
    }).join("") + "</tbody>";
}

/* ---------------------------------------------------------------- отслеживание */

function checkWatches(notify = true) {
  const now = new Date();
  for (const w of watches) {
    const rows = (myPrices[favKey(w.id, w.q || 1)] || []).filter(p => w.city === "any" ? p.city !== "Black Market" || w.cond === "above" : p.city === w.city);
    let hit = null;
    for (const p of rows) {
      if (w.cond === "below") {
        const d = parseDate(p.sell_price_min_date);
        if (p.sell_price_min && d && (now - d) / 36e5 <= 6 && p.sell_price_min <= w.price && (!hit || p.sell_price_min < hit.price)) hit = { price: p.sell_price_min, city: p.city };
      } else {
        const d = parseDate(p.buy_price_max_date);
        if (p.buy_price_max && d && (now - d) / 36e5 <= 6 && p.buy_price_max >= w.price && (!hit || p.buy_price_max > hit.price)) hit = { price: p.buy_price_max, city: p.city };
      }
    }
    w.hit = hit;
    const sig = hit ? `${hit.price}|${hit.city}` : null;
    if (hit && notify && w.notified !== sig && "Notification" in window && Notification.permission === "granted") {
      new Notification(`🔔 ${nameOf(w.id)} ${tierLabel(w.id)}`, {
        body: `${w.cond === "below" ? "Продают за" : "Скупают за"} ${fmt(hit.price)} в городе ${CITY_RU[hit.city]}`,
        icon: icon(w.id, w.q || 1, 128), tag: "watch-" + w.id,
      });
    }
    if (notify) w.notified = sig;
  }
  store.set("watches", watches);
}

function renderWatches() {
  const select = $("#background-watch");
  select.replaceChildren(...watches.map((w, index) => new Option(nameOf(w.id) + " · " + fmt(w.price), index)));
  document.dispatchEvent(new Event("dashboardchange"));
  const t = $("#watchTable");
  if (!watches.length) { t.innerHTML = `<tbody><tr><td class="muted">Добавь предмет и цену — сайт сообщит, когда условие выполнится.</td></tr></tbody>`; return; }
  t.innerHTML = `<thead><tr><th>Предмет</th><th>Условие</th><th class="num">Сейчас</th><th></th></tr></thead><tbody>` +
    watches.map((w, i) => `<tr>
      <td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(w.id, w.q || 1, 48)}" alt="" style="width:36px;height:36px">
        <div>${esc(nameOf(w.id))}<div class="sub">${tierLabel(w.id)} · ${QUALITY_RU[w.q || 1]}</div></div></div></td>
      <td>${w.cond === "below" ? "продают ≤" : "скупают ≥"} ${fmt(w.price)}<div class="sub">${w.city === "any" ? "в любом городе" : CITY_RU[w.city]}</div></td>
      <td class="num">${w.hit ? `<span class="hit">✅ ${fmt(w.hit.price)}</span><div class="sub">${CITY_RU[w.hit.city]}</div>` : '<span class="muted">ждём</span>'}</td>
      <td class="num"><button class="icon-del" data-del-watch="${i}" title="Удалить" aria-label="Удалить">✕</button></td></tr>`).join("") + "</tbody>";
}

async function refreshMy(notify = true) {
  const b = $("#myRefresh");
  b.disabled = true; b.textContent = "Обновляю…";
  try {
    await loadMyPrices();
    checkWatches(notify);
  } catch { /* сеть — попробуем в следующий раз */ }
  b.disabled = false; b.textContent = "Обновить цены";
  renderFavs(); renderWatches();
}

/* ---------------------------------------------------------------- золото */

let goldRequest = 0;
async function loadGold() {
  const request = ++goldRequest;
  goldData = [];
  $("#goldBadge").hidden = true;
  $("#goldNow").textContent = "";
  drawGold();
  document.dispatchEvent(new Event("dashboardchange"));
  try {
    const data = await getJSON(`${API[settings.server]}/api/v2/stats/gold.json?count=336`, 2);
    if (request !== goldRequest) return;
    goldData = data.map(g => ({ t: parseDate(g.timestamp)?.getTime(), v: g.price }))
      .filter(g => Number.isFinite(g.t) && Number.isFinite(g.v) && g.v > 0).sort((a, b) => a.t - b.t);
  } catch {
    if (request !== goldRequest) return;
  }
  const badge = $("#goldBadge");
  if (goldData.length) {
    const last = goldData[goldData.length - 1], dayAgo = goldData.find(g => g.t >= last.t - 864e5) || goldData[0];
    const ch = (last.v - dayAgo.v) / dayAgo.v * 100;
    badge.hidden = false;
    badge.textContent = `🪙 ${fmt(last.v)}`;
    $("#goldNow").textContent = `Сейчас: ${fmt(last.v)} серебра за 1 золото · за сутки ${ch >= 0 ? "+" : ""}${ch.toFixed(1).replace(".", ",")}%`;
  } else badge.hidden = true;
  drawGold();
  document.dispatchEvent(new Event("dashboardchange"));
}

function drawGold() {
  const el = $("#goldChart"), tip = $("#goldTip");
  if (!el || el.offsetParent === null) return;
  if (!goldData.length) { el.innerHTML = `<div class="chart-empty">Нет данных о золоте</div>`; return; }
  const W = el.clientWidth || 600, H = el.clientHeight || 220, m = { l: 62, r: 14, t: 10, b: 26 };
  const t0 = goldData[0].t, t1 = goldData[goldData.length - 1].t;
  const vs = goldData.map(g => g.v), lo = Math.min(...vs), hi = Math.max(...vs);
  const ticks = niceTicks(lo - (hi - lo) * 0.15, hi + (hi - lo) * 0.05);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = t => m.l + (t - t0) / (t1 - t0 || 1) * (W - m.l - m.r);
  const y = v => H - m.b - (v - y0) / (y1 - y0 || 1) * (H - m.t - m.b);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График курса золота">`;
  for (const v of ticks) svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  const start = new Date(t0); start.setUTCHours(0, 0, 0, 0);
  const step = (t1 - t0) / 864e5 > 8 ? 2 : 1;
  for (let d = start.getTime() + 864e5; d <= t1; d += step * 864e5)
    svg += `<text x="${x(d)}" y="${H - 6}" text-anchor="middle">${new Date(d).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })}</text>`;
  svg += `<path d="${goldData.map((g, i) => `${i ? "L" : "M"}${x(g.t).toFixed(1)},${y(g.v).toFixed(1)}`).join("")}" fill="none" stroke="var(--s4)" stroke-width="2" stroke-linejoin="round"/>`;
  svg += `<line class="crosshair" id="gxh" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/><circle id="gdot" r="4.5" fill="var(--s4)" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`;
  svg += `<rect id="ghit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/></svg>`;
  el.innerHTML = svg;
  const hit = $("#ghit", el), xh = $("#gxh", el), dot = $("#gdot", el);
  const move = ev => {
    const rect = el.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    const tx = t0 + (px - m.l) / (W - m.l - m.r) * (t1 - t0);
    const g = goldData.reduce((a, b) => Math.abs(b.t - tx) < Math.abs(a.t - tx) ? b : a);
    xh.setAttribute("x1", x(g.t)); xh.setAttribute("x2", x(g.t)); xh.setAttribute("visibility", "visible");
    dot.setAttribute("cx", x(g.t)); dot.setAttribute("cy", y(g.v)); dot.setAttribute("visibility", "visible");
    tip.innerHTML = `<div class="t-date">${new Date(g.t).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</div><div class="t-row">1 золото<b>${fmt(g.v)}</b></div>`;
    tip.hidden = false;
    const panel = el.parentElement.getBoundingClientRect();
    let left = rect.left - panel.left + x(g.t) + 14;
    if (left + tip.offsetWidth > panel.width - 8) left -= tip.offsetWidth + 28;
    tip.style.left = Math.max(8, left) + "px"; tip.style.top = (rect.top - panel.top + 10) + "px";
  };
  const hide = () => { tip.hidden = true; xh.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); };
  hit.addEventListener("mousemove", move);
  hit.addEventListener("touchstart", move, { passive: true });
  hit.addEventListener("touchmove", e => { move(e); e.preventDefault(); }, { passive: false });
  hit.addEventListener("mouseleave", hide);
}

/* ---------------------------------------------------------------- запуск */

function initMy() {
  $("#favBtn").addEventListener("click", () => {
    const q = +$("#priceQuality").value || 1;
    if (isFav(currentItem, q)) favorites = favorites.filter(f => !(f.id === currentItem && f.q === q));
    else favorites.push({ id: currentItem, q });
    store.set("favorites", favorites); updateFavBtn();
  });
  document.addEventListener("itemopened", updateFavBtn);

  $("#favTable").addEventListener("click", e => {
    const del = e.target.closest("[data-del-fav]");
    if (del) { favorites = favorites.filter(f => favKey(f.id, f.q) !== del.dataset.delFav); store.set("favorites", favorites); renderFavs(); return; }
    const tr = e.target.closest("tr[data-id]"); if (tr) openItem(tr.dataset.id, +tr.dataset.q);
  });
  $("#watchTable").addEventListener("click", e => {
    const del = e.target.closest("[data-del-watch]");
    if (del) { watches.splice(+del.dataset.delWatch, 1); store.set("watches", watches); renderWatches(); }
  });

  $("#watchCity").innerHTML = `<option value="any">в любом городе</option>` + CITIES.map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  const ws = $("#watchSearch"), quality = $("#watchQuality");
  quality.innerHTML = Object.entries(QUALITY_RU).map(([q, name]) => `<option value="${q}">${name}</option>`).join("");
  $("#watchItem").addEventListener("click", () => {
    ws.dataset.id = currentItem;
    ws.value = `${nameOf(currentItem)} ${tierLabel(currentItem)}`;
    quality.value = $("#priceQuality").value;
    location.hash = "#my";
    requestAnimationFrame(() => $("#watchPrice").focus());
  });
  attachCombo(ws, $("#watchList"), q => searchItems(q, 12), () => $("#watchPrice").focus());
  $("#watchForm").addEventListener("submit", async e => {
    e.preventDefault();
    const id = ws.dataset.id || searchItems(ws.value, 1)[0];
    if (!id) { ws.setCustomValidity("Выбери предмет из списка"); ws.reportValidity(); ws.setCustomValidity(""); return; }
    watches.push({ id, q: +quality.value, city: $("#watchCity").value, cond: $("#watchCond").value, price: +$("#watchPrice").value });
    store.set("watches", watches);
    ws.value = ""; ws.dataset.id = ""; $("#watchPrice").value = "";
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    renderWatches(); refreshMy(false);
  });
  $("#myRefresh").addEventListener("click", () => refreshMy(true));

  renderFavs(); renderWatches();
  loadGold();
  $("#server").addEventListener("change", () => { myPrices = {}; loadGold(); });
  setInterval(() => { if (watches.length) refreshMy(true); }, 5 * 60000);
  setInterval(loadGold, 30 * 60000);
  if (watches.length) refreshMy(true);
}

document.addEventListener("itemsready", initMy);
document.addEventListener("tabshown", e => {
  if (e.detail === "my") { renderFavs(); renderWatches(); requestAnimationFrame(drawGold); if (favorites.length) refreshMy(false); }
});
let goldResize;
window.addEventListener("resize", () => { clearTimeout(goldResize); goldResize = setTimeout(drawGold, 150); });

document.addEventListener("itemsready", async () => {
  if (!navigator.serviceWorker || !("Notification" in window) || window.Capacitor) return;
  const registration = await navigator.serviceWorker.ready;
  if (!registration.periodicSync) return;
  $("#background-panel").hidden = false;
  const status = $("#background-status");
  $("#background-on").onclick = async () => {
    const watch = watches[Number($("#background-watch").value)];
    if (!watch || !$("#background-limit").checkValidity() || !$("#quiet-start").checkValidity() || !$("#quiet-end").checkValidity()) return;
    try {
      if (await Notification.requestPermission() !== "granted") { status.textContent = "Нет разрешения на уведомления."; return; }
      const cache = await caches.open("albion-background-alert");
      const config = {...watch, q: watch.q || 1, label: nameOf(watch.id), server: settings.server,
        limit: Number($("#background-limit").value), start: Number($("#quiet-start").value), end: Number($("#quiet-end").value), hit:false, revision:crypto.randomUUID()};
      await registration.periodicSync.register("albion-price-alert", {minInterval: 3600000});
      const ruleKey = "background-rule/" + encodeURIComponent(JSON.stringify([config.server, config.id, config.q, config.city, config.cond]));
      await cache.put(ruleKey, new Response(JSON.stringify(config)));
      status.textContent = "Фоновая проверка включена.";
    } catch { status.textContent = "Браузер не разрешил фоновую проверку."; }
  };
  $("#background-off").onclick = async () => {
    try {
      await registration.periodicSync.unregister("albion-price-alert");
      await caches.delete("albion-background-alert");
      status.textContent = "Фоновая проверка отключена.";
    } catch { status.textContent = "Не удалось изменить настройку."; }
  };
});
