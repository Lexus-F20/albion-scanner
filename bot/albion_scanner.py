#!/usr/bin/env python3
"""
Albion Online — сканер выгодных сделок между городами с уведомлениями.

Данные: Albion Online Data Project (цены собирают сами игроки).
Программа ничего не делает в игре: только ищет сделки и присылает уведомления.

Запуск:
    python albion_scanner.py                 — сканировать по кругу (интервал в config.json)
    python albion_scanner.py --once          — один проход и выход
    python albion_scanner.py --get-chat-id   — узнать chat_id для Telegram
    python albion_scanner.py --test-notify   — отправить тестовое уведомление
"""

import argparse
import csv
import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
ITEMS_CACHE = BASE_DIR / "items_cache.json"
SENT_PATH = BASE_DIR / "sent_deals.json"
CSV_PATH = BASE_DIR / "deals.csv"

ITEMS_URL = "https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master/formatted/items.json"
API_HOSTS = {
    "europe": "https://europe.albion-online-data.com",
    "west": "https://west.albion-online-data.com",   # Америка
    "east": "https://east.albion-online-data.com",   # Азия
}
USER_AGENT = "albion-deal-scanner/1.0"

# Города, через которые придётся идти по красной/чёрной зоне или туманам
RISKY_CITIES = {"Caerleon", "Black Market", "Brecilien"}

CITY_RU = {
    "Bridgewatch": "Бриджуотч",
    "Martlock": "Мартлок",
    "Lymhurst": "Лимхёрст",
    "Fort Sterling": "Форт Стерлинг",
    "Thetford": "Тетфорд",
    "Caerleon": "Карлеон",
    "Brecilien": "Брецилиэн",
    "Black Market": "Чёрный рынок",
}

QUALITY_RU = {1: "обычное", 2: "хорошее", 3: "выдающееся", 4: "превосходное", 5: "шедевр"}

CATEGORIES = {
    "weapons": r"_(MAIN|2H|OFF)_(?!TOOL)",
    "armor": r"_(HEAD|ARMOR|SHOES)_",
    "accessories": r"_(BAG|CAPE)(?:_|@|$)",
    "resources": r"^T\d_(WOOD|ORE|HIDE|FIBER|ROCK|PLANKS|METALBAR|LEATHER|CLOTH|STONEBLOCK)(_LEVEL\d)?(@\d)?$",
    "artifacts": r"_ARTEFACT_",
    "mounts": r"_MOUNT_",
    "consumables": r"_(POTION|MEAL)_",
}
JUNK = re.compile(r"UNIQUE|SKIN|QUESTITEM|TOKEN|_EVENT|JOURNAL|TREASURE|TROPHY|FURNITURE|_VANITY|_TUTORIAL|NONTRADABLE")

DEFAULT_CONFIG = {
    "server": "europe",
    "cities": ["Bridgewatch", "Martlock", "Lymhurst", "Fort Sterling", "Thetford",
               "Caerleon", "Brecilien", "Black Market"],
    "avoid_risky_routes": False,
    "categories": ["weapons", "armor", "accessories", "resources"],
    "tiers": [4, 5, 6, 7, 8],
    "enchantments": [0, 1, 2, 3],
    "qualities": [1, 2, 3],
    "extra_items": [],
    "premium": True,
    "deal_modes": ["instant", "order"],
    "min_profit": 5000,
    "min_roi_percent": 10,
    "max_roi_percent": 300,
    "max_buy_price": 0,
    "max_data_age_hours": 3,
    "scan_interval_minutes": 10,
    "top_n_in_message": 10,
    "resend_after_hours": 6,
    "telegram": {"enabled": False, "bot_token": "", "chat_id": ""},
    "discord": {"enabled": False, "webhook_url": ""},
    "discord_bot": {"token": "", "deals_channel_id": 0, "post_top_n": 5},
    "guild": {"name": "", "id": ""},
    "killboard": {"channel_id": 0, "poll_seconds": 60, "min_fame": 0, "show_kills": True, "show_deaths": True, "weekly_top": True},
    "regear": {"slots": ["MainHand", "OffHand", "Head", "Armor", "Shoes", "Cape"]},
    "realtime": {"enabled": False, "channel_id": 0, "min_profit": 20000, "min_roi_percent": 15,
                 "max_age_minutes": 60, "cooldown_minutes": 30},
}


# ---------------------------------------------------------------- утилиты

def log(msg):
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def http_get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read()
        if resp.headers.get("Content-Encoding") == "gzip":
            data = gzip.decompress(data)
        return data


def http_post_json(url, payload, timeout=30):
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"Content-Type": "application/json", "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fmt_silver(n):
    return f"{int(round(n)):,}".replace(",", " ")


def parse_date(s):
    if not s or s.startswith("0001"):
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "")).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def age_hours(dt, now):
    return (now - dt).total_seconds() / 3600 if dt else None


def item_tier(item_id):
    m = re.match(r"^T(\d)_", item_id)
    return int(m.group(1)) if m else None


def item_enchant(item_id):
    m = re.search(r"@(\d)$", item_id)
    return int(m.group(1)) if m else 0


def item_label(item_id, names):
    name = names.get(item_id, item_id)
    t = item_tier(item_id)
    tier = f"T{t}.{item_enchant(item_id)}" if t else ""
    return f"{name} ({tier})" if tier else name


# ---------------------------------------------------------------- конфиг

def load_config():
    if not CONFIG_PATH.exists():
        CONFIG_PATH.write_text(json.dumps(DEFAULT_CONFIG, ensure_ascii=False, indent=2), encoding="utf-8")
        log(f"Создан файл настроек: {CONFIG_PATH}")
        log("Открой его, впиши данные Telegram (или оставь выключенным) и запусти программу снова.")
        sys.exit(0)
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    merged = {**DEFAULT_CONFIG, **cfg}
    for key in ("telegram", "discord", "discord_bot", "guild", "killboard", "regear", "realtime"):
        merged[key] = {**DEFAULT_CONFIG[key], **cfg.get(key, {})}
    if merged["server"] not in API_HOSTS:
        sys.exit(f"Неизвестный сервер '{merged['server']}'. Варианты: {', '.join(API_HOSTS)}")
    return merged


# ---------------------------------------------------------------- предметы

def load_items():
    """Список всех предметов с русскими названиями (скачивается один раз, ~25 МБ)."""
    if ITEMS_CACHE.exists():
        return json.loads(ITEMS_CACHE.read_text(encoding="utf-8"))
    log("Скачиваю список предметов (один раз, ~25 МБ)...")
    raw = json.loads(http_get(ITEMS_URL, timeout=300))
    items = {}
    for it in raw:
        uid = it.get("UniqueName")
        if not uid:
            continue
        names = it.get("LocalizedNames") or {}
        items[uid] = names.get("RU-RU") or names.get("EN-US") or uid
    ITEMS_CACHE.write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
    log(f"Сохранено {len(items)} предметов в {ITEMS_CACHE.name}")
    return items


def select_items(all_items, cfg):
    patterns = []
    for c in cfg["categories"]:
        if c not in CATEGORIES:
            sys.exit(f"Неизвестная категория '{c}'. Варианты: {', '.join(CATEGORIES)}")
        patterns.append(re.compile(CATEGORIES[c]))
    tiers, enchants = set(cfg["tiers"]), set(cfg["enchantments"])
    chosen = []
    for uid in all_items:
        if JUNK.search(uid):
            continue
        if item_tier(uid) not in tiers or item_enchant(uid) not in enchants:
            continue
        if any(p.search(uid) for p in patterns):
            chosen.append(uid)
    chosen += [i for i in cfg["extra_items"] if i not in chosen]
    return sorted(chosen)


# ---------------------------------------------------------------- цены

def fetch_prices(item_ids, cfg, fetch=http_get):
    host = API_HOSTS[cfg["server"]]
    locations = urllib.parse.quote(",".join(cfg["cities"]))
    qualities = ",".join(str(q) for q in cfg["qualities"])
    results, batch, url_len = [], [], 0
    batches = []
    for iid in item_ids:  # держим длину URL < ~3500 символов
        if url_len + len(iid) + 1 > 3000 and batch:
            batches.append(batch)
            batch, url_len = [], 0
        batch.append(iid)
        url_len += len(iid) + 1
    if batch:
        batches.append(batch)

    for n, b in enumerate(batches, 1):
        url = (f"{host}/api/v2/stats/prices/{urllib.parse.quote(','.join(b), safe=',@')}.json"
               f"?locations={locations}&qualities={qualities}")
        for attempt in range(4):
            try:
                results += json.loads(fetch(url))
                break
            except urllib.error.HTTPError as e:
                if e.code == 429:  # лимит запросов
                    log("Лимит запросов API, жду 60 сек...")
                    time.sleep(60)
                else:
                    log(f"Ошибка API {e.code}, попытка {attempt + 1}/4")
                    time.sleep(5 * (attempt + 1))
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
                log(f"Сетевая ошибка: {e}, попытка {attempt + 1}/4")
                time.sleep(5 * (attempt + 1))
        if fetch is http_get:
            time.sleep(0.4)  # лимит API ~180 запросов/мин
        if n % 10 == 0:
            log(f"  загружено {n}/{len(batches)} пачек")
    return results


# ---------------------------------------------------------------- поиск сделок

def find_deals(prices, cfg, now=None):
    now = now or datetime.now(timezone.utc)
    max_age = cfg["max_data_age_hours"]
    tax = 0.04 if cfg["premium"] else 0.08
    setup_fee = 0.025

    # (item, quality) -> city -> данные
    book = {}
    for p in prices:
        city = p.get("city")
        if city not in cfg["cities"]:
            continue
        book.setdefault((p["item_id"], p["quality"]), {})[city] = p

    def fresh(p, price_key, date_key):
        price = p.get(price_key) or 0
        dt = parse_date(p.get(date_key))
        a = age_hours(dt, now)
        if price > 0 and a is not None and a <= max_age:
            return price, a
        return None, None

    deals = []
    for (item, quality), cities in book.items():
        for src, sp in cities.items():
            if src == "Black Market":  # на Чёрном рынке нельзя купить
                continue
            buy_price, buy_age = fresh(sp, "sell_price_min", "sell_price_min_date")
            if not buy_price:
                continue
            if cfg["max_buy_price"] and buy_price > cfg["max_buy_price"]:
                continue
            for dst, dp in cities.items():
                if dst == src:
                    continue
                risky = src in RISKY_CITIES or dst in RISKY_CITIES
                if risky and cfg["avoid_risky_routes"]:
                    continue
                options = []
                if "instant" in cfg["deal_modes"]:
                    bo, bo_age = fresh(dp, "buy_price_max", "buy_price_max_date")
                    if bo:  # продать сразу в чужой ордер на покупку
                        options.append(("instant", bo, bo * (1 - tax), bo_age))
                if "order" in cfg["deal_modes"] and dst != "Black Market":
                    so, so_age = fresh(dp, "sell_price_min", "sell_price_min_date")
                    if so:  # выставить свой ордер на продажу чуть дешевле минимума
                        price = so - 1
                        options.append(("order", price, price * (1 - tax - setup_fee), so_age))
                for mode, sell_price, net, sell_age in options:
                    profit = net - buy_price
                    roi = profit / buy_price * 100
                    if profit < cfg["min_profit"] or roi < cfg["min_roi_percent"]:
                        continue
                    if roi > cfg["max_roi_percent"]:  # почти наверняка устаревшая/ошибочная цена
                        continue
                    deals.append({
                        "item": item, "quality": quality, "from": src, "to": dst, "mode": mode,
                        "buy": buy_price, "sell": sell_price, "profit": profit, "roi": roi,
                        "profit_alt": sell_price * (1 - (0.08 if cfg["premium"] else 0.04) - (0 if mode == "instant" else setup_fee)) - buy_price,
                        "premium": cfg["premium"],
                        "age": max(buy_age, sell_age), "risky": risky,
                    })
    deals.sort(key=lambda d: d["profit"], reverse=True)
    return deals


# ---------------------------------------------------------------- вывод

def deal_key(d):
    return f"{d['item']}|{d['quality']}|{d['from']}|{d['to']}|{d['mode']}"


def alt_label(d):
    """Подпись с прибылью для второго варианта: с премом / без према."""
    if "profit_alt" not in d:
        return ""
    return f"({'без према' if d.get('premium') else 'с премом'}: {fmt_silver(d['profit_alt'])})"


def describe(d, names, html=False):
    b = (lambda s: f"<b>{s}</b>") if html else (lambda s: s)
    mode = "продать сразу в ордер" if d["mode"] == "instant" else "выставить на продажу"
    warn = " ⚠️ опасный маршрут" if d["risky"] else ""
    q = QUALITY_RU.get(d["quality"], d["quality"])
    return (f"{b(item_label(d['item'], names))}, качество: {q}\n"
            f"  Купить: {CITY_RU.get(d['from'], d['from'])} за {fmt_silver(d['buy'])}\n"
            f"  Продать: {CITY_RU.get(d['to'], d['to'])} за {fmt_silver(d['sell'])} ({mode})\n"
            f"  Прибыль: {b(fmt_silver(d['profit']))} ({d['roi']:.0f}%) {alt_label(d)}, данные {d['age'] * 60:.0f} мин назад{warn}")


def print_deals(deals, names, limit=20):
    if not deals:
        log("Подходящих сделок не найдено.")
        return
    log(f"Найдено сделок: {len(deals)}. Лучшие:")
    for d in deals[:limit]:
        print(describe(d, names))
        print()


def save_csv(deals, names):
    with open(CSV_PATH, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["Предмет", "ID", "Качество", "Где купить", "Где продать", "Способ",
                    "Цена покупки", "Цена продажи", "Прибыль", "ROI %", "Возраст данных (мин)", "Опасно"])
        for d in deals:
            w.writerow([item_label(d["item"], names), d["item"], d["quality"],
                        CITY_RU.get(d["from"], d["from"]), CITY_RU.get(d["to"], d["to"]),
                        "сразу" if d["mode"] == "instant" else "ордер",
                        d["buy"], d["sell"], round(d["profit"]), round(d["roi"], 1),
                        round(d["age"] * 60), "да" if d["risky"] else ""])


# ---------------------------------------------------------------- уведомления

def send_telegram(cfg, text):
    tg = cfg["telegram"]
    url = f"https://api.telegram.org/bot{tg['bot_token']}/sendMessage"
    http_post_json(url, {"chat_id": tg["chat_id"], "text": text, "parse_mode": "HTML",
                         "disable_web_page_preview": True})


def send_discord(cfg, text):
    plain = re.sub(r"</?b>", "**", text)
    for i in range(0, len(plain), 1900):
        http_post_json(cfg["discord"]["webhook_url"], {"content": plain[i:i + 1900]})


def notify(cfg, text):
    sent = False
    for name, enabled, fn in (("Telegram", cfg["telegram"]["enabled"], send_telegram),
                              ("Discord", cfg["discord"]["enabled"], send_discord)):
        if not enabled:
            continue
        try:
            fn(cfg, text)
            sent = True
        except Exception as e:  # уведомление не должно ронять сканер
            log(f"Не удалось отправить в {name}: {e}")
    return sent


def load_sent():
    try:
        return json.loads(SENT_PATH.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def pick_new_deals(deals, cfg, sent, now_ts):
    """Не присылаем одну и ту же сделку повторно, если она не стала заметно выгоднее."""
    cooldown = cfg["resend_after_hours"] * 3600
    fresh = []
    for d in deals:
        prev = sent.get(deal_key(d))
        if prev and now_ts - prev["ts"] < cooldown and d["profit"] < prev["profit"] * 1.2:
            continue
        fresh.append(d)
    return fresh


def notify_deals(deals, names, cfg):
    if not (cfg["telegram"]["enabled"] or cfg["discord"]["enabled"]):
        return
    sent = load_sent()
    now_ts = time.time()
    sent = {k: v for k, v in sent.items() if now_ts - v["ts"] < 7 * 86400}
    new = pick_new_deals(deals, cfg, sent, now_ts)[:cfg["top_n_in_message"]]
    if not new:
        log("Новых сделок для уведомления нет.")
        return
    parts = [f"💰 <b>Albion: {len(new)} новых сделок</b>\n"]
    for d in new:
        parts.append(describe(d, names, html=True))
    text = ""
    for p in parts:  # лимит Telegram — 4096 символов
        if len(text) + len(p) > 3800:
            notify(cfg, text)
            text = ""
        text += p + "\n\n"
    if text and notify(cfg, text):
        for d in new:
            sent[deal_key(d)] = {"ts": now_ts, "profit": d["profit"]}
        log(f"Отправлено уведомление о {len(new)} сделках.")
    SENT_PATH.write_text(json.dumps(sent), encoding="utf-8")


# ---------------------------------------------------------------- команды

def get_chat_id(cfg):
    token = cfg["telegram"]["bot_token"]
    if not token:
        sys.exit("Сначала впиши bot_token в config.json.")
    data = json.loads(http_get(f"https://api.telegram.org/bot{token}/getUpdates"))
    chats = {}
    for upd in data.get("result", []):
        msg = upd.get("message") or upd.get("channel_post") or {}
        chat = msg.get("chat")
        if chat:
            chats[chat["id"]] = chat.get("username") or chat.get("title") or chat.get("first_name")
    if not chats:
        print("Сообщений не найдено. Напиши своему боту любое сообщение в Telegram и запусти команду снова.")
    for cid, name in chats.items():
        print(f"chat_id: {cid}   ({name})")


def scan_once(cfg, names, items):
    log(f"Сканирую {len(items)} предметов на сервере {cfg['server']}...")
    prices = fetch_prices(items, cfg)
    log(f"Получено {len(prices)} записей о ценах.")
    deals = find_deals(prices, cfg)
    print_deals(deals, names)
    save_csv(deals, names)
    notify_deals(deals, names, cfg)


def main():
    ap = argparse.ArgumentParser(description="Сканер выгодных сделок Albion Online")
    ap.add_argument("--once", action="store_true", help="один проход и выход")
    ap.add_argument("--get-chat-id", action="store_true", help="показать chat_id для Telegram")
    ap.add_argument("--test-notify", action="store_true", help="отправить тестовое уведомление")
    args = ap.parse_args()

    cfg = load_config()
    if args.get_chat_id:
        return get_chat_id(cfg)
    if args.test_notify:
        ok = notify(cfg, "✅ Сканер Albion подключён, уведомления работают!")
        return print("Отправлено." if ok else "Ничего не отправлено: проверь настройки telegram/discord.")

    names = load_items()
    items = select_items(names, cfg)
    if not items:
        sys.exit("По настройкам не выбран ни один предмет — проверь categories/tiers/enchantments.")

    while True:
        try:
            scan_once(cfg, names, items)
        except KeyboardInterrupt:
            raise
        except Exception as e:
            log(f"Ошибка во время сканирования: {e}")
        if args.once:
            break
        log(f"Следующее сканирование через {cfg['scan_interval_minutes']} мин. (Ctrl+C — выход)\n")
        time.sleep(cfg["scan_interval_minutes"] * 60)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nОстановлено.")
