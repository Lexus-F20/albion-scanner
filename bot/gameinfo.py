"""
Официальный API игры (килборд, игроки, гильдии, битвы) + оценка стоимости снаряжения
по рыночным ценам Albion Online Data Project.
"""
import json
import statistics
import time
import urllib.error
import urllib.parse
from datetime import datetime, timezone

import albion_scanner as core

GAMEINFO = {
    "europe": "https://gameinfo-ams.albiononline.com/api/gameinfo",
    "west": "https://gameinfo.albiononline.com/api/gameinfo",
    "east": "https://gameinfo-sgp.albiononline.com/api/gameinfo",
}
KILLBOARD_URL = {
    "europe": "https://europe.albiononline.com/en/killboard/kill/{}",
    "west": "https://albiononline.com/en/killboard/kill/{}",
    "east": "https://east.albiononline.com/en/killboard/kill/{}",
}
SLOTS_RU = {
    "MainHand": "Оружие", "OffHand": "Вторая рука", "Head": "Голова", "Armor": "Броня", "Shoes": "Обувь",
    "Cape": "Плащ", "Bag": "Сумка", "Mount": "Маунт", "Potion": "Зелье", "Food": "Еда",
}
DEFAULT_REGEAR_SLOTS = ["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape"]
VALUE_CITIES = ["Bridgewatch", "Martlock", "Lymhurst", "Fort Sterling", "Thetford", "Caerleon", "Brecilien"]


class GameInfo:
    def __init__(self, server="europe"):
        self.server = server
        self.base = GAMEINFO[server]

    def get(self, path, params=None, tries=4):
        url = f"{self.base}/{path}"
        if params:
            url += "?" + urllib.parse.urlencode(params)
        last = None
        for i in range(tries):
            try:
                return json.loads(core.http_get(url, timeout=40))
            except urllib.error.HTTPError as e:
                last = e
                if e.code == 404:
                    return None
            except Exception as e:  # API игры часто отвечает с задержкой или 5xx
                last = e
            time.sleep(2 * (i + 1))
        raise RuntimeError(f"API игры не отвечает: {last}")

    def kill_url(self, event_id):
        return KILLBOARD_URL[self.server].format(event_id)

    # --- поиск
    def search(self, q):
        return self.get("search", {"q": q}) or {"players": [], "guilds": []}

    def find_player(self, name):
        players = self.search(name)["players"]
        exact = [p for p in players if p["Name"].lower() == name.lower()]
        return (exact or players or [None])[0]

    def find_guild(self, name):
        guilds = self.search(name)["guilds"]
        exact = [g for g in guilds if g["Name"].lower() == name.lower()]
        return (exact or guilds or [None])[0]

    # --- данные
    def player(self, pid):
        return self.get(f"players/{pid}")

    def player_deaths(self, pid):
        return self.get(f"players/{pid}/deaths") or []

    def player_kills(self, pid):
        return self.get(f"players/{pid}/kills") or []

    def guild(self, gid):
        return self.get(f"guilds/{gid}")

    def guild_members(self, gid):
        return self.get(f"guilds/{gid}/members") or []

    def events(self, guild_id=None, limit=51, offset=0):
        params = {"limit": limit, "offset": offset}
        if guild_id:
            params["guildId"] = guild_id
        return self.get("events", params) or []

    def battle(self, bid):
        return self.get(f"battles/{bid}")

    def battle_events(self, bid, max_events=1000):
        out, offset = [], 0
        while offset < max_events:
            page = self.get(f"events/battle/{bid}", {"offset": offset, "limit": 51}) or []
            out += page
            if len(page) < 51:
                break
            offset += 51
        return out

    def recent_battles(self, guild_id=None, limit=20):
        params = {"range": "week", "limit": limit, "offset": 0, "sort": "recent"}
        if guild_id:
            params["guildId"] = guild_id
        return self.get("battles", params) or []


class GearValuer:
    """Оценка стоимости вещей: минимальная свежая цена на рынках, иначе средняя за неделю."""

    def __init__(self, cfg):
        self.cfg = cfg
        self.cache = {}  # (item, quality) -> (value, ts)

    def _fetch(self, pairs):
        cfg = {**self.cfg, "cities": VALUE_CITIES}
        by_q = {}
        for item, q in pairs:
            by_q.setdefault(q, set()).add(item)
        now = datetime.now(timezone.utc)
        found = {}
        for q, items in by_q.items():
            for p in core.fetch_prices(sorted(items), {**cfg, "qualities": [q]}):
                d = core.parse_date(p.get("sell_price_min_date"))
                if p.get("sell_price_min") and d and (now - d).total_seconds() < 48 * 3600:
                    k = (p["item_id"], q)
                    found.setdefault(k, []).append(p["sell_price_min"])
        result = {}
        for k, vals in found.items():
            vals.sort()
            # берём нижнюю четверть, чтобы один завышенный лот не портил оценку
            result[k] = vals[len(vals) // 4] if len(vals) > 3 else statistics.median(vals) if len(vals) > 2 else vals[0]
        # нет свежих цен — пробуем среднюю цену продаж за неделю
        missing = [k for k in pairs if k not in result]
        if missing:
            result.update(self._history(missing))
        return result

    def _history(self, pairs):
        host = core.API_HOSTS[self.cfg["server"]]
        out = {}
        items = sorted({i for i, _ in pairs})
        quals = sorted({q for _, q in pairs})
        for i in range(0, len(items), 80):
            url = (f"{host}/api/v2/stats/history/{urllib.parse.quote(','.join(items[i:i + 80]), safe=',@')}.json"
                   f"?qualities={','.join(map(str, quals))}&time-scale=24")
            try:
                data = json.loads(core.http_get(url))
            except Exception:
                continue
            sums = {}
            for s in data:
                for pt in s.get("data", [])[-7:]:
                    k = (s["item_id"], s["quality"])
                    a = sums.setdefault(k, [0, 0])
                    a[0] += pt["avg_price"] * pt["item_count"]
                    a[1] += pt["item_count"]
            for k, (tot, cnt) in sums.items():
                if cnt and k in pairs:
                    out[k] = tot / cnt
        return out

    def values(self, pairs):
        now = time.time()
        pairs = {(i, max(1, int(q or 1))) for i, q in pairs}
        need = [k for k in pairs if k not in self.cache or now - self.cache[k][1] > 3600]
        if need:
            got = self._fetch(need)
            for k in need:
                self.cache[k] = (got.get(k, 0), now)
        return {k: self.cache[k][0] for k in pairs}


def equipment_items(eq, slots=None):
    """[(slot, item_id, quality, count)] из блока Equipment события."""
    out = []
    for slot, it in (eq or {}).items():
        if not it or (slots and slot not in slots):
            continue
        out.append((slot, it["Type"], it.get("Quality") or 1, it.get("Count") or 1))
    return out


def gear_value(eq, valuer, slots=None):
    items = equipment_items(eq, slots)
    vals = valuer.values([(i, q) for _, i, q, _ in items])
    total, lines, unknown = 0, [], 0
    for slot, item, q, cnt in items:
        v = vals.get((item, q), 0) * cnt
        if not v:
            unknown += 1
        total += v
        lines.append((slot, item, q, cnt, v))
    return total, lines, unknown


def inventory_value(inv, valuer):
    items = [(it["Type"], it.get("Quality") or 1, it.get("Count") or 1) for it in (inv or []) if it]
    vals = valuer.values([(i, q) for i, q, _ in items])
    return sum(vals.get((i, q), 0) * c for i, q, c in items)


def regear_for_events(events, guild_id, valuer, slots=None):
    """Стоимость потерянного снаряжения участников гильдии по списку событий смерти."""
    slots = slots or DEFAULT_REGEAR_SLOTS
    deaths = [e for e in events if e["Victim"].get("GuildId") == guild_id]
    all_pairs = set()
    for e in deaths:
        for _, i, q, _ in equipment_items(e["Victim"]["Equipment"], slots):
            all_pairs.add((i, q))
    valuer.values(all_pairs)  # одна пачка запросов на всех
    rows = []
    for e in deaths:
        total, lines, unknown = gear_value(e["Victim"]["Equipment"], valuer, slots)
        rows.append({
            "player": e["Victim"]["Name"], "event_id": e["EventId"], "time": e["TimeStamp"],
            "ip": round(e["Victim"].get("AverageItemPower") or 0), "value": total, "lines": lines,
            "unknown": unknown, "killer": e["Killer"]["Name"], "killer_guild": e["Killer"].get("GuildName") or "",
        })
    rows.sort(key=lambda r: r["value"], reverse=True)
    return rows


def battle_summary(b):
    """Сводка битвы по гильдиям."""
    guilds = {}
    for p in b.get("players", {}).values():
        g = guilds.setdefault(p.get("guildName") or "Без гильдии", {"players": 0, "kills": 0, "deaths": 0, "fame": 0,
                                                                     "alliance": p.get("allianceName") or ""})
        g["players"] += 1
        g["kills"] += p.get("kills", 0)
        g["deaths"] += p.get("deaths", 0)
        g["fame"] += p.get("killFame", 0)
    top = sorted(b.get("players", {}).values(), key=lambda p: (p.get("kills", 0), p.get("killFame", 0)), reverse=True)
    return sorted(guilds.items(), key=lambda kv: (kv[1]["players"], kv[1]["fame"]), reverse=True), top


def short_num(n):
    n = float(n or 0)
    if n >= 1e9:
        return f"{n / 1e9:.1f} млрд".replace(".", ",")
    if n >= 1e6:
        return f"{n / 1e6:.1f} млн".replace(".", ",")
    if n >= 1e4:
        return f"{n / 1e3:.0f} тыс"
    return core.fmt_silver(n)


# ------------------------------------------------------------------ топы

WEEK_BOARDS = {
    "kills": ("Убийства (добивания)", "kills"),
    "assists": ("Участие в убийствах", "assists"),
    "fame": ("Слава за убийства ≈", "fame"),
    "deaths": ("Смерти", "deaths"),
    "damage": ("Урон", "damage"),
    "heal": ("Лечение", "heal"),
}
ALLTIME_BOARDS = {
    "pvp": ("Слава в PvP", lambda m: m.get("KillFame") or 0),
    "ratio": ("Соотношение убийств/смертей", lambda m: m.get("FameRatio") or 0),
    "pve": ("Слава в PvE", lambda m: ((m.get("LifetimeStatistics") or {}).get("PvE") or {}).get("Total", 0)),
    "gathering": ("Сбор ресурсов", lambda m: (((m.get("LifetimeStatistics") or {}).get("Gathering") or {}).get("All") or {}).get("Total", 0)),
    "crafting": ("Крафт", lambda m: ((m.get("LifetimeStatistics") or {}).get("Crafting") or {}).get("Total", 0)),
    "fishing": ("Рыбалка", lambda m: (m.get("LifetimeStatistics") or {}).get("FishingFame", 0)),
}


def guild_events(api, gid, days=7, max_events=1050):
    """Все события гильдии (убийства и смерти) за последние N дней — API отдаёт не больше ~1050 последних."""
    since = datetime.now(timezone.utc).timestamp() - days * 86400
    out, offset = [], 0
    while offset <= 1000:
        page = api.events(gid, 51, offset) or []
        fresh = [e for e in page if datetime.fromisoformat(e["TimeStamp"][:19] + "+00:00").timestamp() >= since]
        out += fresh
        if len(page) < 51 or len(fresh) < len(page) or len(out) >= max_events:
            break
        offset += 51
    return out


def week_stats(events, gid):
    """Статистика участников гильдии по событиям: добивания, участие, смерти, урон, лечение, слава."""
    st = {}

    def p(x):
        return st.setdefault(x["Id"], {"name": x["Name"], "kills": 0, "assists": 0, "deaths": 0,
                                        "damage": 0.0, "heal": 0.0, "fame": 0.0, "best": None})
    seen = set()
    for e in events:
        if e["EventId"] in seen:
            continue
        seen.add(e["EventId"])
        k, v = e["Killer"], e["Victim"]
        if v.get("GuildId") == gid:
            p(v)["deaths"] += 1
            continue
        if k.get("GuildId") != gid and not any(x.get("GuildId") == gid for x in e.get("Participants") or []):
            continue
        fame = e.get("TotalVictimKillFame") or 0
        parts = [x for x in (e.get("Participants") or []) if x.get("GuildId") == gid]
        n = max(1, e.get("numberOfParticipants") or len(e.get("Participants") or []) or 1)
        if k.get("GuildId") == gid:
            s = p(k)
            s["kills"] += 1
            if not s["best"] or fame > s["best"]["fame"]:
                s["best"] = {"fame": fame, "victim": v["Name"], "event": e["EventId"]}
        for x in parts:
            s = p(x)
            if x["Id"] != k.get("Id"):
                s["assists"] += 1
            s["damage"] += x.get("DamageDone") or 0
            s["heal"] += x.get("SupportHealingDone") or 0
            s["fame"] += fame / n
        if k.get("GuildId") == gid and not parts:
            p(k)["fame"] += fame
    return st


def top_week(stats, key, n=10):
    rows = [s for s in stats.values() if s[key]]
    return sorted(rows, key=lambda s: s[key], reverse=True)[:n]


def top_alltime(members, key, n=10):
    fn = ALLTIME_BOARDS[key][1]
    rows = [m for m in members if fn(m)]
    if key == "ratio":  # соотношение имеет смысл только у тех, кто реально воюет
        rows = [m for m in rows if (m.get("KillFame") or 0) >= 1_000_000]
    return sorted(rows, key=fn, reverse=True)[:n]


def guild_battle_deaths(api, gid, days=7):
    """Смерти участников гильдии за N дней — из списка битв (лента событий гильдии содержит только её убийства)."""
    since = datetime.now(timezone.utc).timestamp() - days * 86400
    deaths, offset = {}, 0
    while offset <= 1000:
        page = api.get("battles", {"range": "week", "limit": 51, "offset": offset, "sort": "recent", "guildId": gid}) or []
        stop = False
        for b in page:
            if datetime.fromisoformat(b["startTime"][:19] + "+00:00").timestamp() < since:
                stop = True
                continue
            for pid, p in (b.get("players") or {}).items():
                if p.get("guildId") == gid and p.get("deaths"):
                    d = deaths.setdefault(pid, {"name": p["name"], "deaths": 0})
                    d["deaths"] += p["deaths"]
        if stop or len(page) < 51:
            break
        offset += 51
    return deaths


def guild_week(api, gid, days=7):
    """Полная статистика гильдии за неделю: события + смерти из битв."""
    st = week_stats(guild_events(api, gid, days), gid)
    for pid, d in guild_battle_deaths(api, gid, days).items():
        s = st.setdefault(pid, {"name": d["name"], "kills": 0, "assists": 0, "deaths": 0,
                                "damage": 0.0, "heal": 0.0, "fame": 0.0, "best": None})
        s["deaths"] = d["deaths"]
    return st
