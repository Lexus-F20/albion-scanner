"use strict";
/* Аналитика: что дорожает и дешевеет, когда лучше продавать */

const AN_DEFAULTS = { categories: ["resources"], tiers: [4, 5, 6], enchants: [0, 1], city: "all", minVol: 5 };
let an = { ...AN_DEFAULTS, ...store.get("analyticsSettings", {}) };
const saveAn = () => store.set("analyticsSettings", an);
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

/* Дневная история: item -> [{t, price, count}] (сумма по выбранным городам) */
async function dailySeries(items, locations, days, onProgress) {
  const base = API[settings.server], loc = encodeURIComponent(locations.join(","));
  const since = Date.now() - days * 864e5, date = new Date(since).toISOString().slice(0, 10);
  const acc = {}, list = batches(items, 2500);
  let n = 0;
  for (const b of list) {
    try {
      const data = await getJSON(`${base}/api/v2/stats/history/${b.map(encodeURIComponent).join(",")}.json?locations=${loc}&qualities=1&time-scale=24&date=${date}`, 2);
      for (const s of data) for (const p of s.data || []) {
        const t = parseDate(p.timestamp).getTime(); if (t < since) continue;
        const m = acc[s.item_id] = acc[s.item_id] || {};
        const c = m[t] = m[t] || { t, sum: 0, count: 0 };
        c.sum += p.avg_price * p.item_count; c.count += p.item_count;
      }
    } catch { /* пропускаем пачку */ }
    onProgress && onProgress(++n, list.length);
    await sleep(300);
  }
  const out = {};
  for (const [id, m] of Object.entries(acc))
    out[id] = Object.values(m).filter(c => c.count).sort((a, b) => a.t - b.t).map(c => ({ t: c.t, price: c.sum / c.count, count: c.count }));
  return out;
}

function sparkline(points, up) {
  if (points.length < 2) return "";
  const W = 96, H = 28, vs = points.map(p => p.price), lo = Math.min(...vs), hi = Math.max(...vs);
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const x = t => 2 + (t - t0) / (t1 - t0 || 1) * (W - 6), y = v => H - 3 - (v - lo) / (hi - lo || 1) * (H - 6);
  const last = points[points.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <path d="${points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.price).toFixed(1)}`).join("")}" fill="none" stroke="var(--s1)" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="${x(last.t)}" cy="${y(last.price)}" r="2.5" fill="${up ? "var(--good)" : "var(--warn)"}"/></svg>`;
}

async function loadTrends() {
  const btn = $("#trendBtn"), prog = $("#trendProgress");
  btn.disabled = true; btn.textContent = "Считаю…"; prog.hidden = false;
  try {
    const ids = selectItems({ ...settings, categories: an.categories, tiers: an.tiers, enchants: an.enchants });
    if (!ids.length) throw new Error("не выбрано ни одного предмета");
    const locs = an.city === "all" ? CITIES.filter(c => c !== "Black Market") : [an.city];
    const series = await dailySeries(ids, locs, 15, (d, n) => {
      $(".progress-bar", prog).style.width = (d / n * 100) + "%"; $(".progress-text", prog).textContent = `Загружаю историю… ${d} из ${n}`;
    });
    const now = Date.now(), rows = [];
    for (const [id, pts] of Object.entries(series)) {
      const cur = pts.filter(p => p.t >= now - 7 * 864e5), prev = pts.filter(p => p.t < now - 7 * 864e5);
      const w = arr => { const c = arr.reduce((a, p) => a + p.count, 0); return c ? arr.reduce((a, p) => a + p.price * p.count, 0) / c : 0; };
      const vol = cur.reduce((a, p) => a + p.count, 0) / 7;
      if (cur.length < 3 || prev.length < 3 || vol < an.minVol) continue;
      const a = w(cur), b = w(prev);
      rows.push({ id, now: a, before: b, change: (a - b) / b * 100, vol, pts });
    }
    const up = rows.filter(r => r.change > 0).sort((a, b) => b.change - a.change).slice(0, 15);
    const down = rows.filter(r => r.change < 0).sort((a, b) => a.change - b.change).slice(0, 15);
    const table = (list, isUp) => list.length ? `<div class="table-wrap flat"><table class="prices trend">
      <thead><tr><th>Предмет</th><th>14 дней</th><th class="num">Цена</th><th class="num">За неделю</th><th class="num">Продаж/день</th></tr></thead><tbody>
      ${list.map(r => `<tr class="click" data-item="${esc(r.id)}"><td><div class="item-cell" style="min-width:0"><img loading="lazy" src="${icon(r.id, 1, 48)}" alt="" style="width:32px;height:32px">
        <div>${esc(nameOf(r.id))}<div class="sub">${tierLabel(r.id)}</div></div></div></td>
        <td>${sparkline(r.pts, isUp)}</td><td class="num">${fmt(r.now)}<div class="sub">было ${fmt(r.before)}</div></td>
        <td class="num"><span class="${isUp ? "profit" : "risk"}">${isUp ? "▲ +" : "▼ "}${r.change.toFixed(1).replace(".", ",")}%</span></td>
        <td class="num">${r.vol >= 10 ? fmt(r.vol) : r.vol.toFixed(1).replace(".", ",")}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Нет предметов с заметным изменением.</p>`;
    $("#trendResult").innerHTML = `<p class="muted small-note">Средняя цена продаж за последние 7 дней против предыдущих 7 дней · ${an.city === "all" ? (LANG === "en" ? "all royal cities, Caerleon and Brecilien" : "все королевские города, Caerleon и Brecilien") : CITY_RU[an.city]} · проверено ${rows.length} ходовых предметов.</p>
      <div class="pvp-cols"><div><h3>📈 Дорожают</h3>${table(up, true)}</div><div><h3>📉 Дешевеют</h3>${table(down, false)}</div></div>`;
  } catch (e) {
    $("#trendResult").innerHTML = `<p>Ошибка: ${esc(e.message)}</p>`;
  } finally {
    btn.disabled = false; btn.textContent = "Показать тренды"; prog.hidden = true;
  }
}

/* ---------------------------------------------------------------- лучшее время */

async function loadBestTime(id) {
  const box = $("#timeResult");
  box.innerHTML = `<p class="muted">Загружаю историю продаж…</p>`;
  const city = $("#timeCity").value, q = +$("#timeQuality").value || 1;
  const locs = encodeURIComponent((city === "all" ? CITIES.filter(c => c !== "Black Market") : [city]).join(","));
  const base = API[settings.server];
  try {
    const [hourly, sixh] = await Promise.all([
      getJSON(`${base}/api/v2/stats/history/${encodeURIComponent(id)}.json?locations=${locs}&qualities=${q}&time-scale=1`, 2),
      getJSON(`${base}/api/v2/stats/history/${encodeURIComponent(id)}.json?locations=${locs}&qualities=${q}&time-scale=6&date=${new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10)}`, 2),
    ]);
    const hours = Array.from({ length: 24 }, (_, h) => ({ h, count: 0, sum: 0 }));
    for (const s of hourly) for (const p of s.data || []) {
      const h = parseDate(p.timestamp).getHours(); hours[h].count += p.item_count; hours[h].sum += p.avg_price * p.item_count;
    }
    const days = WEEKDAYS.map((d, i) => ({ d, i, count: 0, sum: 0 }));
    for (const s of sixh) for (const p of s.data || []) {
      const wd = (parseDate(p.timestamp).getDay() + 6) % 7; days[wd].count += p.item_count; days[wd].sum += p.avg_price * p.item_count;
    }
    const totalH = hours.reduce((a, x) => a + x.count, 0), totalD = days.reduce((a, x) => a + x.count, 0);
    if (!totalH && !totalD) { box.innerHTML = `<p class="muted">По этому предмету почти нет продаж — данных недостаточно.</p>`; return; }
    const avgAll = hours.reduce((a, x) => a + x.sum, 0) / (totalH || 1);
    // лучшее окно из 3 часов подряд по объёму
    let best = 0, bestH = 0;
    for (let h = 0; h < 24; h++) { const c = hours[h].count + hours[(h + 1) % 24].count + hours[(h + 2) % 24].count; if (c > best) { best = c; bestH = h; } }
    const winSum = [0, 1, 2].reduce((a, k) => a + hours[(bestH + k) % 24].sum, 0);
    const winPrice = best ? winSum / best : 0;
    const bestDay = [...days].sort((a, b) => b.count - a.count)[0];
    const pricedHours = hours.filter(x => x.count >= Math.max(3, totalH / 200));
    const dearest = pricedHours.length ? pricedHours.reduce((a, b) => (b.sum / b.count > a.sum / a.count ? b : a)) : null;
    const hh = h => String(h).padStart(2, "0") + ":00";
    box.innerHTML = `
      <div class="calc-result">
        <div class="stat"><div class="k">Больше всего покупают</div><div class="v">${hh(bestH)}–${hh((bestH + 3) % 24)}</div><div class="sub">${Math.round(best / (totalH || 1) * 100)}% продаж за 3 часа</div></div>
        <div class="stat"><div class="k">Самый активный день</div><div class="v">${bestDay.d}</div><div class="sub">${Math.round(bestDay.count / (totalD || 1) * 100)}% продаж недели</div></div>
        ${dearest ? `<div class="stat"><div class="k">Дороже всего продаётся</div><div class="v">около ${hh(dearest.h)}</div><div class="sub">${((dearest.sum / dearest.count / avgAll - 1) * 100).toFixed(1).replace(".", ",")}% к средней цене</div></div>` : ""}
        ${winPrice ? `<div class="stat"><div class="k">Средняя цена в активные часы</div><div class="v">${fmt(winPrice)}</div><div class="sub">средняя за неделю ${fmt(avgAll)}</div></div>` : ""}
      </div>
      <div class="pvp-cols">
        <div><h3>Продажи по часам <span class="muted small">(твоё время, 7 дней)</span></h3><div class="bars" id="hourBars"></div></div>
        <div><h3>Продажи по дням недели <span class="muted small">(4 недели)</span></h3><div class="bars" id="dayBars"></div></div>
      </div>
      <details class="chart-table"><summary>Показать данные таблицей</summary><div class="table-wrap"><table class="prices">
        <thead><tr><th>Час</th><th class="num">Продано</th><th class="num">Средняя цена</th></tr></thead>
        <tbody>${hours.map(x => `<tr><td>${hh(x.h)}</td><td class="num">${fmt(x.count)}</td><td class="num">${x.count ? fmt(x.sum / x.count) : "—"}</td></tr>`).join("")}</tbody></table></div></details>`;
    barChart($("#hourBars"), hours.map(x => ({ label: String(x.h), full: `${hh(x.h)}–${hh((x.h + 1) % 24)}`, v: x.count, price: x.count ? x.sum / x.count : 0 })), 3);
    barChart($("#dayBars"), days.map(x => ({ label: x.d, full: x.d, v: x.count, price: x.count ? x.sum / x.count : 0 })), 1);
  } catch (e) {
    box.innerHTML = `<p>Ошибка: ${esc(e.message)}</p>`;
  }
}

/* Столбики одной серии: ось Y — штук продано, подсказка с ценой */
function barChart(el, data, labelEvery) {
  const W = el.clientWidth || 500, H = 200, m = { l: 44, r: 6, t: 8, b: 22 };
  const max = Math.max(...data.map(d => d.v), 1), ticks = niceTicks(0, max, 3), top = ticks[ticks.length - 1];
  const bw = (W - m.l - m.r) / data.length, gap = Math.min(4, bw * 0.25);
  const y = v => H - m.b - v / top * (H - m.t - m.b);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Столбчатая диаграмма продаж">`;
  for (const t of ticks) svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${short(t)}</text>`;
  data.forEach((d, i) => {
    const x = m.l + i * bw + gap / 2, h = Math.max(0, H - m.b - y(d.v)), w = bw - gap;
    const r = Math.min(4, w / 2, h);
    svg += d.v ? `<path d="M${x},${H - m.b} V${y(d.v) + r} Q${x},${y(d.v)} ${x + r},${y(d.v)} H${x + w - r} Q${x + w},${y(d.v)} ${x + w},${y(d.v) + r} V${H - m.b} Z" fill="var(--s1)"/>` : "";
    svg += `<rect class="bar-hit" data-i="${i}" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t - m.b}" fill="transparent"/>`;
    if (i % labelEvery === 0) svg += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  svg += `</svg><div class="tooltip" hidden></div>`;
  el.innerHTML = svg;
  const tip = $(".tooltip", el);
  el.querySelectorAll(".bar-hit").forEach(r => {
    const show = () => {
      const d = data[+r.dataset.i];
      tip.innerHTML = `<div class="t-date">${esc(d.full)}</div><div class="t-row">Продано<b>${fmt(d.v)}</b></div><div class="t-row">Средняя цена<b>${d.price ? fmt(d.price) : "—"}</b></div>`;
      tip.hidden = false;
      const bx = +r.getAttribute("x") / W * el.clientWidth;
      tip.style.left = Math.min(el.clientWidth - tip.offsetWidth - 4, Math.max(0, bx - tip.offsetWidth / 2)) + "px"; tip.style.top = "0px";
      r.setAttribute("fill", "var(--grid)"); r.style.opacity = ".35";
    };
    r.addEventListener("mouseenter", show); r.addEventListener("touchstart", show, { passive: true });
    r.addEventListener("mouseleave", () => { tip.hidden = true; r.setAttribute("fill", "transparent"); });
  });
}

function initAnalytics() {
  const chips = (el, options, key) => {
    el.innerHTML = options.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${an[key].includes(v)}">${esc(l)}</button>`).join("");
    el.addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = typeof options[0][0] === "number" ? +b.dataset.v : b.dataset.v;
      const set = new Set(an[key]); set.has(v) ? set.delete(v) : set.add(v);
      an[key] = options.map(o => o[0]).filter(o => set.has(o)); b.setAttribute("aria-pressed", set.has(v)); saveAn();
    });
  };
  chips($("#tCats"), Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]]), "categories");
  chips($("#tTiers"), [4, 5, 6, 7, 8].map(t => [t, "T" + t]), "tiers");
  chips($("#tEnch"), [0, 1, 2, 3, 4].map(e => [e, "." + e]), "enchants");
  const cityOpts = `<option value="all">Все города</option>` + CITIES.filter(c => c !== "Black Market").map(c => `<option value="${esc(c)}">${CITY_RU[c]}</option>`).join("");
  $("#tCity").innerHTML = cityOpts; $("#tCity").value = an.city;
  $("#tCity").addEventListener("change", e => { an.city = e.target.value; saveAn(); });
  $("#tMinVol").value = an.minVol;
  $("#tMinVol").addEventListener("change", e => { an.minVol = Math.max(0, +e.target.value || 0); saveAn(); });
  $("#trendBtn").addEventListener("click", loadTrends);
  $("#trendResult").addEventListener("click", e => { const tr = e.target.closest("tr[data-item]"); if (tr) openItem(tr.dataset.item, 1); });

  $("#timeCity").innerHTML = cityOpts.replace("Все города", "Все города") + `<option value="Black Market">Чёрный рынок</option>`;
  $("#timeQuality").innerHTML = [1, 2, 3, 4, 5].map(q => `<option value="${q}">${QUALITY_RU[q]}</option>`).join("");
  let timeItem = null;
  attachCombo($("#timeSearch"), $("#timeList"), q => searchItems(q, 12), id => { timeItem = id; loadBestTime(id); });
  $("#timeCity").addEventListener("change", () => timeItem && loadBestTime(timeItem));
  $("#timeQuality").addEventListener("change", () => timeItem && loadBestTime(timeItem));
}

document.addEventListener("itemsready", initAnalytics);
