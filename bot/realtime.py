"""
Мгновенные сделки: бот слушает поток новых цен Albion Online Data Project (NATS) и сразу сообщает
о выгодной перепродаже — через секунды после того, как кто-то с клиентом Albion Data открыл рынок.

Нужна библиотека:  pip install nats-py
Включается в config.json → "realtime": {"enabled": true, "channel_id": ...}
"""
import asyncio
import json
import time

import albion_scanner as core

# Публичные адреса потока Data Project (логин public, пароль публичный — так указано в их документации)
NATS_URLS = {
    "west": "nats://public:thenewalbiondata@nats.albion-online-data.com:4222",
    "east": "nats://public:thenewalbiondata@nats.albion-online-data.com:24222",
    "europe": "nats://public:thenewalbiondata@nats.albion-online-data.com:34222",
}
SUBJECT = "marketorders.deduped"

# Номера рыночных локаций в данных игры
LOCATIONS = {
    "7": "Thetford", "0007": "Thetford", "1002": "Lymhurst", "2004": "Bridgewatch", "3008": "Martlock",
    "4002": "Fort Sterling", "3005": "Caerleon", "3003": "Black Market", "5003": "Brecilien",
}


def parse_orders(payload):
    """Сообщение потока → список заявок {id, item, quality, city, price, amount, side}. Неизвестное пропускаем."""
    try:
        data = json.loads(payload)
    except (ValueError, TypeError):
        return []
    if isinstance(data, dict):
        data = data.get("Orders") or data.get("orders") or [data]
    out = []
    for o in data if isinstance(data, list) else []:
        try:
            loc = str(o.get("LocationId", "")).split("-")[0]
            city = LOCATIONS.get(loc)
            item = o["ItemTypeId"]
            ench = int(o.get("EnchantmentLevel") or 0)
            if ench and "@" not in item:
                item = f"{item}@{ench}"
            side = {"offer": "sell", "request": "buy"}.get(str(o.get("AuctionType", "")).lower())
            price = float(o["UnitPriceSilver"]) / 10000  # в данных игры цена хранится ×10000
            if not city or not side or price <= 0:
                continue
            out.append({"id": o.get("Id"), "item": item, "quality": int(o.get("QualityLevel") or 1), "city": city,
                        "price": price, "amount": int(o.get("Amount") or 1), "side": side})
        except (KeyError, ValueError, TypeError):
            continue
    return out


class OrderBook:
    """Последние увиденные заявки: (предмет, качество, город, сторона) → {id заявки: (цена, кол-во, время)}."""

    def __init__(self, keep_seconds=3 * 3600):
        self.keep = keep_seconds
        self.book = {}

    def add(self, o, ts=None):
        ts = ts or time.time()
        key = (o["item"], o["quality"], o["city"], o["side"])
        self.book.setdefault(key, {})[o["id"] or f"api-{o['price']}"] = (o["price"], o["amount"], ts)

    def seed_from_api(self, rows):
        """Заполнить книгу ценами из обычного сканирования (Data Project API), чтобы было с чем сравнивать."""
        for p in rows:
            for side, pk, dk in (("sell", "sell_price_min", "sell_price_min_date"), ("buy", "buy_price_max", "buy_price_max_date")):
                d = core.parse_date(p.get(dk))
                if p.get(pk) and d and p.get("city") in core.CITY_RU:
                    self.add({"id": f"api-{side}", "item": p["item_id"], "quality": p["quality"], "city": p["city"],
                              "price": p[pk], "amount": 1, "side": side}, d.timestamp())

    def best(self, item, quality, city, side, max_age, now=None):
        now = now or time.time()
        orders = self.book.get((item, quality, city, side), {})
        fresh = [(pr, am, ts) for pr, am, ts in orders.values() if now - ts <= max_age]
        if not fresh:
            return None
        return min(fresh, key=lambda x: x[0]) if side == "sell" else max(fresh, key=lambda x: x[0])

    def cities(self, item, quality):
        return {k[2] for k in self.book if k[0] == item and k[1] == quality}

    def prune(self, now=None):
        now = now or time.time()
        for key in list(self.book):
            self.book[key] = {i: v for i, v in self.book[key].items() if now - v[2] <= self.keep}
            if not self.book[key]:
                del self.book[key]


def live_deals(book, item, quality, rt, premium, now=None):
    """Купить по самому дешёвому лоту в городе А и сразу продать в самый дорогой заказ в городе Б."""
    tax = 0.04 if premium else 0.08
    max_age = rt.get("max_age_minutes", 60) * 60
    out = []
    cities = book.cities(item, quality)
    for src in cities - {"Black Market"}:
        buy = book.best(item, quality, src, "sell", max_age, now)
        if not buy:
            continue
        for dst in cities - {src}:
            sell = book.best(item, quality, dst, "buy", max_age, now)
            if not sell:
                continue
            profit = sell[0] * (1 - tax) - buy[0]
            roi = profit / buy[0] * 100
            if profit < rt.get("min_profit", 20000) or roi < rt.get("min_roi_percent", 15) or roi > rt.get("max_roi_percent", 300):
                continue
            qty = max(1, min(buy[1], sell[1]))
            out.append({"item": item, "quality": quality, "from": src, "to": dst, "buy": buy[0], "sell": sell[0],
                        "profit": profit, "roi": roi, "qty": qty, "total": profit * qty,
                        "age": (time.time() - min(buy[2], sell[2])) / 60,  # возраст по более старой цене
                        "risky": src in core.RISKY_CITIES or dst in core.RISKY_CITIES})
    return sorted(out, key=lambda d: d["total"], reverse=True)


class RealtimeWatcher:
    """Подключение к потоку и отправка мгновенных сделок в Discord."""

    def __init__(self, bot):
        self.bot = bot
        self.cfg = bot.cfg
        self.rt = {**{"enabled": False, "channel_id": 0, "min_profit": 20000, "min_roi_percent": 15,
                      "max_roi_percent": 300, "max_age_minutes": 60, "cooldown_minutes": 30, "nats_url": ""},
                   **self.cfg.get("realtime", {})}
        self.book = OrderBook()
        self.sent = {}
        self.received = 0

    async def start(self):
        if not self.rt["enabled"] or not self.rt["channel_id"]:
            return
        try:
            import nats  # noqa: WPS433 — необязательная зависимость
        except ImportError:
            core.log("Мгновенные сделки выключены: установи библиотеку командой  pip install nats-py")
            return
        # подключаемся в фоне, чтобы недоступный поток не мешал запуску остального бота
        self.task = asyncio.create_task(self._connect(nats))

    async def _connect(self, nats):
        url = self.rt["nats_url"] or NATS_URLS[self.cfg["server"]]
        delay = 10
        while True:
            try:
                self.nc = await asyncio.wait_for(
                    nats.connect(url, name="albion-scanner-bot", max_reconnect_attempts=-1, reconnect_time_wait=5,
                                 connect_timeout=10, allow_reconnect=True, error_cb=self._on_error), timeout=30)
                await self.nc.subscribe(SUBJECT, cb=self.on_message)
                core.log(f"Мгновенные сделки: подключено к потоку цен ({self.cfg['server']})")
                return
            except Exception as e:
                core.log(f"Мгновенные сделки: нет связи с потоком цен ({e or type(e).__name__}), повтор через {delay} с")
                await asyncio.sleep(delay)
                delay = min(delay * 2, 600)

    async def _on_error(self, e):
        # библиотека по умолчанию печатает длинную трассировку — заменяем одной понятной строкой
        now = time.time()
        if now - getattr(self, "_last_err", 0) > 300:
            self._last_err = now
            core.log(f"Мгновенные сделки: ошибка связи с потоком цен: {e or type(e).__name__}")

    def seed(self, rows):
        self.book.seed_from_api(rows)

    async def on_message(self, msg):
        orders = parse_orders(msg.data)
        if not orders:
            return
        self.received += len(orders)
        touched = set()
        for o in orders:
            self.book.add(o)
            touched.add((o["item"], o["quality"]))
        if self.received % 5000 < len(orders):
            self.book.prune()
        for item, q in touched:
            for d in live_deals(self.book, item, q, self.rt, self.cfg["premium"])[:1]:
                await self.post(d)

    def is_new(self, d, now=None):
        now = now or time.time()
        key = f"{d['item']}|{d['quality']}|{d['from']}|{d['to']}"
        prev = self.sent.get(key)
        if prev and now - prev[0] < self.rt["cooldown_minutes"] * 60 and d["profit"] < prev[1] * 1.2:
            return False
        self.sent[key] = (now, d["profit"])
        return True

    async def post(self, d):
        if not self.is_new(d):
            return
        import discord
        names = self.bot.names
        emb = discord.Embed(title=f"⚡ {core.item_label(d['item'], names)}"[:256], color=0xF0B232,
                            description=f"Качество: {core.QUALITY_RU.get(d['quality'], d['quality'])} · данные {max(0, d['age']):.0f} мин назад")
        emb.add_field(name="Купить", value=f"{core.CITY_RU[d['from']]}\n**{core.fmt_silver(d['buy'])}**", inline=True)
        emb.add_field(name="Продать сразу в заказ", value=f"{core.CITY_RU[d['to']]}\n**{core.fmt_silver(d['sell'])}**", inline=True)
        emb.add_field(name="Прибыль", value=f"**+{core.fmt_silver(d['profit'])}** за шт. ({d['roi']:.0f}%)\n"
                                            f"до {d['qty']} шт. = +{core.fmt_silver(d['total'])}", inline=True)
        if d["risky"]:
            emb.set_footer(text="⚠️ Опасный маршрут · проверь цену в игре перед покупкой")
        else:
            emb.set_footer(text="Проверь цену в игре перед покупкой — лот могут выкупить за минуты")
        emb.set_thumbnail(url=f"https://render.albiononline.com/v1/item/{d['item']}.png?quality={d['quality']}&size=128")
        try:
            ch = self.bot.get_channel(int(self.rt["channel_id"])) or await self.bot.fetch_channel(int(self.rt["channel_id"]))
            await ch.send(embed=emb)
        except Exception as e:
            core.log(f"Мгновенные сделки: не удалось отправить: {e}")
