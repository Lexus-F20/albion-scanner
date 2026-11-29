#!/usr/bin/env python3
"""
Albion Online — Discord-бот со сделками и ценами.

Команды:
  /deals   — лучшие сделки (фильтры: категория, город, безопасный маршрут, мин. прибыль)
  /bm      — лучшие сделки с продажей на Чёрный рынок
  /price   — цены предмета во всех городах (с подсказками по названию)
  /status  — когда было последнее сканирование
  /scan    — просканировать прямо сейчас (только для админов сервера)
  /player, /guild, /battles, /battle, /regear, /regear_player, /kill — гильдия и PvP
  /top, /week, /topkills, /topbattles — топы

Мгновенные сделки: бот слушает поток новых цен и сразу сообщает о выгодной сделке (realtime.py).

Плюс килборд: бот сам публикует убийства и смерти участников гильдии.

Плюс бот сам публикует новые выгодные сделки в выбранный канал.

Установка:  pip install discord.py
Запуск:     python discord_bot.py
"""

import asyncio
import json
import re
import sys
import time
import urllib.parse
from datetime import datetime, timezone

try:
    import discord
    from discord import app_commands
    from discord.ext import tasks
except ImportError:
    sys.exit("Нужна библиотека discord.py. Установи командой:  pip install discord.py")

import albion_scanner as core
from guild_features import GuildFeatures
from realtime import RealtimeWatcher

SENT_DISCORD_PATH = core.BASE_DIR / "sent_discord.json"
GOLD = 0xE5B04A

CATEGORY_RU = {
    "weapons": "Оружие", "armor": "Броня", "accessories": "Сумки и плащи", "resources": "Ресурсы",
    "artifacts": "Артефакты", "mounts": "Маунты", "consumables": "Зелья и еда",
}
CATEGORY_RE = {k: re.compile(v) for k, v in core.CATEGORIES.items()}
CITY_CHOICES = [app_commands.Choice(name=core.CITY_RU[c], value=c)
                for c in ["Bridgewatch", "Martlock", "Lymhurst", "Fort Sterling", "Thetford", "Caerleon", "Brecilien"]]
QUALITY_CHOICES = [app_commands.Choice(name=n.capitalize(), value=q) for q, n in core.QUALITY_RU.items()]


def item_icon(item_id, quality=1):
    return f"https://render.albiononline.com/v1/item/{urllib.parse.quote(item_id)}.png?quality={quality}&size=128"


def deal_category(item_id):
    for name, rx in CATEGORY_RE.items():
        if rx.search(item_id):
            return name
    return None


def short_deal(d, names):
    mode = "сразу в ордер" if d["mode"] == "instant" else "своим лотом"
    warn = " ⚠️" if d["risky"] else ""
    q = core.QUALITY_RU.get(d["quality"], d["quality"])
    return (f"🛒 {core.CITY_RU.get(d['from'], d['from'])}: **{core.fmt_silver(d['buy'])}**\n"
            f"💰 {core.CITY_RU.get(d['to'], d['to'])}: **{core.fmt_silver(d['sell'])}** ({mode}){warn}\n"
            f"📈 Прибыль **{core.fmt_silver(d['profit'])}** ({d['roi']:.0f}%) {core.alt_label(d)} · {q} · {d['age'] * 60:.0f} мин назад")


def deals_embed(title, deals, names, footer=None):
    emb = discord.Embed(title=title, color=GOLD)
    if not deals:
        emb.description = "Подходящих сделок сейчас нет. Попробуй ослабить фильтры."
    for d in deals[:10]:
        emb.add_field(name=core.item_label(d["item"], names)[:256], value=short_deal(d, names), inline=False)
    if deals:
        emb.set_thumbnail(url=item_icon(deals[0]["item"], deals[0]["quality"]))
    emb.set_footer(text=footer or "Цены собирают игроки — проверь в игре перед покупкой. ⚠️ = опасный маршрут")
    return emb


class ItemIndex:
    """Поиск предмета по названию (рус/англ ID) и тиру вида «5.2» или «t5»."""

    def __init__(self, names):
        self.names = names
        self.entries = [(iid, f"{name} {iid}".lower()) for iid, name in names.items()
                        if core.item_tier(iid) and not core.JUNK.search(iid)]

    def search(self, query, limit=25):
        q = query.lower().strip()
        tier = ench = None
        m = re.search(r"\b[tт]?(\d)\.(\d)\b", q)
        if m:
            tier, ench = int(m.group(1)), int(m.group(2))
            q = q.replace(m.group(0), " ")
        else:
            m = re.search(r"\b[tт](\d)\b", q)
            if m:
                tier = int(m.group(1))
                q = q.replace(m.group(0), " ")
        words = q.split()
        out = []
        for iid, hay in self.entries:
            if tier and core.item_tier(iid) != tier:
                continue
            e = core.item_enchant(iid)
            if ench is not None and e != ench:
                continue
            if ench is None and e != 0:  # без явного зачарования показываем .0
                continue
            if all(w in hay for w in words):
                out.append(iid)
                if len(out) >= limit:
                    break
        return out


class AlbionBot(discord.Client):
    def __init__(self, cfg, names):
        super().__init__(intents=discord.Intents.default())
        self.cfg = cfg
        self.names = names
        self.items = core.select_items(names, cfg)
        self.index = ItemIndex(names)
        self.tree = app_commands.CommandTree(self)
        self.deals = []
        self.last_scan = None
        self.scan_lock = asyncio.Lock()
        try:
            self.sent = json.loads(SENT_DISCORD_PATH.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            self.sent = {}
        register_commands(self)
        self.guild_features = GuildFeatures(self)
        self.realtime = RealtimeWatcher(self)

    async def setup_hook(self):
        await self.guild_features.start()
        await self.realtime.start()
        await self.tree.sync()
        self.scan_loop.change_interval(minutes=self.cfg["scan_interval_minutes"])
        self.scan_loop.start()

    async def on_ready(self):
        core.log(f"Бот запущен как {self.user}. Серверов: {len(self.guilds)}")

    async def run_scan(self):
        async with self.scan_lock:
            core.log(f"Сканирую {len(self.items)} предметов...")
            prices = await asyncio.to_thread(core.fetch_prices, self.items, self.cfg)
            self.realtime.seed(prices)  # мгновенным сделкам есть с чем сравнивать новые цены
            self.deals = core.find_deals(prices, self.cfg)
            self.last_scan = datetime.now(timezone.utc)
            core.log(f"Найдено сделок: {len(self.deals)}")

    @tasks.loop(minutes=10)
    async def scan_loop(self):
        try:
            await self.run_scan()
            await self.post_new_deals()
        except Exception as e:
            core.log(f"Ошибка сканирования: {e}")

    @scan_loop.before_loop
    async def before_scan(self):
        await self.wait_until_ready()

    async def post_new_deals(self):
        channel_id = int(self.cfg["discord_bot"].get("deals_channel_id") or 0)
        if not channel_id:
            return
        channel = self.get_channel(channel_id) or await self.fetch_channel(channel_id)
        now_ts = time.time()
        self.sent = {k: v for k, v in self.sent.items() if now_ts - v["ts"] < 7 * 86400}
        new = core.pick_new_deals(self.deals, self.cfg, self.sent, now_ts)[:self.cfg["discord_bot"]["post_top_n"]]
        if not new:
            return
        await channel.send(embed=deals_embed(f"💰 Новые сделки: {len(new)}", new, self.names))
        for d in new:
            self.sent[core.deal_key(d)] = {"ts": now_ts, "profit": d["profit"]}
        SENT_DISCORD_PATH.write_text(json.dumps(self.sent), encoding="utf-8")


def filter_deals(deals, category=None, city=None, safe=False, min_profit=0, to=None):
    out = []
    for d in deals:
        if category and deal_category(d["item"]) != category:
            continue
        if city and d["from"] != city:
            continue
        if safe and d["risky"]:
            continue
        if to and d["to"] != to:
            continue
        if d["profit"] < min_profit:
            continue
        out.append(d)
    return out


def register_commands(bot: AlbionBot):
    tree = bot.tree
    cat_choices = [app_commands.Choice(name=CATEGORY_RU[c], value=c) for c in bot.cfg["categories"]]

    async def need_data(inter):
        if bot.last_scan is None:
            await inter.response.send_message("⏳ Первое сканирование ещё идёт, попробуй через минуту.", ephemeral=True)
            return False
        return True

    def scan_footer():
        mins = (datetime.now(timezone.utc) - bot.last_scan).total_seconds() / 60
        return f"Сканирование {mins:.0f} мин назад · проверь цены в игре перед покупкой · ⚠️ = опасный маршрут"

    @tree.command(name="deals", description="Лучшие сделки между городами")
    @app_commands.describe(category="Категория предметов", city="Где покупать",
                           safe="Только безопасные маршруты (без Карлеона и Чёрного рынка)",
                           min_profit="Минимальная прибыль со штуки")
    @app_commands.choices(category=cat_choices, city=CITY_CHOICES)
    async def deals_cmd(inter: discord.Interaction, category: app_commands.Choice[str] = None,
                        city: app_commands.Choice[str] = None, safe: bool = False, min_profit: int = 0):
        if not await need_data(inter):
            return
        found = filter_deals(bot.deals, category.value if category else None,
                             city.value if city else None, safe, min_profit)
        title = "📊 Лучшие сделки" + (f" — {category.name}" if category else "") + (f" из {city.name}" if city else "")
        await inter.response.send_message(embed=deals_embed(title, found, bot.names, scan_footer()))

    @tree.command(name="bm", description="Лучшие сделки с продажей на Чёрный рынок")
    @app_commands.describe(city="Где покупать", min_profit="Минимальная прибыль со штуки")
    @app_commands.choices(city=CITY_CHOICES)
    async def bm_cmd(inter: discord.Interaction, city: app_commands.Choice[str] = None, min_profit: int = 0):
        if not await need_data(inter):
            return
        found = filter_deals(bot.deals, city=city.value if city else None, min_profit=min_profit, to="Black Market")
        await inter.response.send_message(embed=deals_embed("🏴 Чёрный рынок", found, bot.names, scan_footer()))

    @tree.command(name="price", description="Цены предмета во всех городах")
    @app_commands.describe(item="Название предмета, можно с тиром: «палаш 5.2»", quality="Качество")
    @app_commands.choices(quality=QUALITY_CHOICES)
    async def price_cmd(inter: discord.Interaction, item: str, quality: app_commands.Choice[int] = None):
        if item not in bot.names:
            found = bot.index.search(item, 1)
            if not found:
                await inter.response.send_message(f"Не нашёл предмет «{item}».", ephemeral=True)
                return
            item = found[0]
        q = quality.value if quality else 1
        await inter.response.defer()
        prices = await asyncio.to_thread(core.fetch_prices, [item], {**bot.cfg, "qualities": [q]})
        await inter.followup.send(embed=price_embed(item, q, prices, bot.names))

    @price_cmd.autocomplete("item")
    async def price_autocomplete(inter: discord.Interaction, current: str):
        if len(current.strip()) < 2:
            return []
        return [app_commands.Choice(name=core.item_label(i, bot.names)[:100], value=i)
                for i in bot.index.search(current)]

    @tree.command(name="status", description="Состояние сканера")
    async def status_cmd(inter: discord.Interaction):
        if bot.last_scan is None:
            text = "⏳ Первое сканирование ещё идёт."
        else:
            text = (f"Последнее сканирование: <t:{int(bot.last_scan.timestamp())}:R>\n"
                    f"Предметов: {len(bot.items)} · сделок найдено: {len(bot.deals)}\n"
                    f"Сервер: {bot.cfg['server']} · интервал: {bot.cfg['scan_interval_minutes']} мин")
        await inter.response.send_message(text, ephemeral=True)

    @tree.command(name="scan", description="Просканировать рынок прямо сейчас (для админов)")
    @app_commands.default_permissions(manage_guild=True)
    async def scan_cmd(inter: discord.Interaction):
        if bot.scan_lock.locked():
            await inter.response.send_message("Сканирование уже идёт.", ephemeral=True)
            return
        await inter.response.defer(ephemeral=True, thinking=True)
        await bot.run_scan()
        await inter.followup.send(f"Готово, найдено сделок: {len(bot.deals)}", ephemeral=True)


def price_embed(item, quality, prices, names):
    now = datetime.now(timezone.utc)
    emb = discord.Embed(title=core.item_label(item, names)[:256], color=GOLD,
                        description=f"Качество: {core.QUALITY_RU.get(quality, quality)}")
    emb.set_thumbnail(url=item_icon(item, quality))

    def cell(price, date):
        if not price:
            return "—"
        a = core.age_hours(core.parse_date(date), now)
        ago = "" if a is None else (f" ({a * 60:.0f} мин)" if a < 1 else f" ({a:.0f} ч)")
        return f"{core.fmt_silver(price)}{ago}"

    rows = sorted((p for p in prices if p.get("city") in core.CITY_RU), key=lambda p: core.CITY_RU[p["city"]])
    for p in rows:
        emb.add_field(name=core.CITY_RU[p["city"]],
                      value=f"Продают от: **{cell(p['sell_price_min'], p['sell_price_min_date'])}**\n"
                            f"Скупают до: **{cell(p['buy_price_max'], p['buy_price_max_date'])}**",
                      inline=True)
    if not rows:
        emb.description += "\nНет данных о ценах."
    emb.set_footer(text="В скобках — сколько назад обновлялась цена")
    return emb


def main():
    cfg = core.load_config()
    token = cfg["discord_bot"].get("token")
    if not token:
        sys.exit("Впиши токен бота в config.json → \"discord_bot\": {\"token\": \"...\"} (см. README).")
    names = core.load_items()
    AlbionBot(cfg, names).run(token)


if __name__ == "__main__":
    main()
