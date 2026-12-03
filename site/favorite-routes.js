"use strict";

const favoriteRouteLimit = 12;
const validFavoriteRoute = (from, to, cities) =>
  cities.includes(from) && from !== "Black Market" && cities.includes(to) && from !== to;

function favoriteRouteFromHash(hash, cities) {
  const match = /^#deals\/route\/([^/]+)\/([^/]+)$/.exec(hash);
  if (!match) return null;
  try {
    const [from, to] = match.slice(1).map(decodeURIComponent);
    return validFavoriteRoute(from, to, cities) ? { from, to } : null;
  } catch { return null; }
}

function normalizeFavoriteRoutes(value, cities) {
  if (!Array.isArray(value)) return [];
  const unique = new Map();
  for (const pair of value) {
    if (!pair || !validFavoriteRoute(pair.from, pair.to, cities)) continue;
    const key = pair.from + "|" + pair.to;
    if (!unique.has(key)) unique.set(key, { from: pair.from, to: pair.to });
    if (unique.size === favoriteRouteLimit) break;
  }
  return [...unique.values()];
}

const favoriteRouteHash = (from, to) => "#deals/route/" + [from, to].map(encodeURIComponent).join("/");

function initFavoriteRoutes() {
  const form = $("#favorite-route-form"), from = $("#favorite-route-from"), to = $("#favorite-route-to");
  const list = $("#favorite-route-list"), message = $("#favorite-route-status");
  const source = () => "favoriteRoutes:" + settings.server;
  const rows = () => normalizeFavoriteRoutes(store.get(source(), []), CITIES);
  const city = id => LANG === "en" ? id : CITY_RU[id];
  const tr = (ru, en) => LANG === "en" ? en : ru;
  const say = s => { message.textContent = s; };
  const button = (text, fn) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn ghost small"; b.textContent = text; b.onclick = fn;
    return b;
  };
  const makeOptions = (select, cities) => {
    select.replaceChildren(...cities.map(id => new Option(city(id), id)));
  };
  function render() {
    const current = rows();
    list.replaceChildren();
    if (!current.length) {
      const empty = document.createElement("li");
      empty.className = "muted";
      empty.textContent = tr("На этом сервере ещё нет избранных маршрутов.", "No favorite routes on this server yet.");
      list.append(empty);
    }
    for (const { from: a, to: b } of current) {
      const li = document.createElement("li");
      const title = city(a) + " → " + city(b);
      const run = button(title, () => {
        if (scanning) { say(tr("Дождись окончания текущего скана.", "Wait for the current scan to finish.")); return; }
        location.hash = favoriteRouteHash(a, b);
        route();
        say(tr("Сканирую: ", "Scanning: ") + title);
        scan(false, true).finally(() => {
          if (message.textContent.endsWith(title)) say("");
        });
      });
      run.setAttribute("aria-label", tr("Сканировать: ", "Scan: ") + title);
      run.dataset.favoriteRun = "";
      const remove = button(tr("Убрать", "Remove"), () => {
        store.set(source(), rows().filter(r => r.from !== a || r.to !== b));
        render();
        say(tr("Маршрут убран: ", "Route removed: ") + title);
        (list.querySelector("button") || form.querySelector("button")).focus();
      });
      remove.setAttribute("aria-label", tr("Убрать: ", "Remove: ") + title);
      li.append(run, remove); list.append(li);
    }
  }
  makeOptions(from, CITIES.filter(c => c !== "Black Market"));
  makeOptions(to, CITIES);
  if (validFavoriteRoute(settings.from?.[0], settings.to?.find(c => c !== settings.from[0]), CITIES)) {
    from.value = settings.from[0];
    to.value = settings.to.find(c => c !== from.value);
  } else to.value = CITIES[1];
  form.addEventListener("submit", e => {
    e.preventDefault();
    const a = from.value, b = to.value, current = rows();
    if (!validFavoriteRoute(a, b, CITIES)) {
      say(tr("Выбери разные города.", "Choose two different markets."));
      to.focus();
      return;
    }
    if (current.some(r => r.from === a && r.to === b)) {
      say(tr("Маршрут уже в избранном.", "This route is already a favorite."));
      return;
    }
    if (current.length >= favoriteRouteLimit) {
      say(tr("Лимит: 12 маршрутов на сервер. Убери один, чтобы добавить новый.", "Limit: 12 routes per server. Remove one to add another."));
      return;
    }
    store.set(source(), [...current, { from: a, to: b }]);
    if (rows().length === current.length) {
      say(tr("Браузер не сохранил маршрут.", "The browser could not save this route."));
      return;
    }
    render();
    say(tr("Маршрут добавлен.", "Route saved."));
  });
  $("#server").addEventListener("change", () => { say(""); render(); });
  render();
}

if (typeof document !== "undefined") document.addEventListener("itemsready", initFavoriteRoutes);
