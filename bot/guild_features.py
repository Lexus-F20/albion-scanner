"""
Гильдейские функции Discord-бота: килборд, игроки, гильдии, битвы, регир.
Подключается из discord_bot.py.
"""
import asyncio
import csv
import io
import json
import re
from datetime import datetime, timezone

import discord
from discord import app_commands
from discord.ext import tasks

import albion_scanner as core
import gameinfo as gi

STATE_PATH = core.BASE_DIR / "killboard_state.json"
GREEN, RED, BLUE = 0x3BA55D, 0xED4245, 0x5B8DEF


def q_ru(q):
    return core.QUALITY_RU.get(int(q or 1), "")


def item_line(names, slot, item, q, cnt, value):
    c = f" ×{cnt}" if cnt > 1 else ""
    v = gi.short_num(value) if value else "нет цены"
    return f"**{gi.SLOTS_RU.get(slot, slot)}:** {core.item_label(item, names)}{c} · {q_ru(q)} — {v}"


def who(p):
    g = f" [{p['GuildName']}]" if p.get("GuildName") else ""
    a = f" <{p['AllianceName']}>" if p.get("AllianceName") else ""
    return f"**{p['Name']}**{g}{a}\nIP {round(p.get('AverageItemPower') or 0)}"


def parse_ts(s):
    try:
        return datetime.fromisoformat(s[:19] + "+00:00")
    except Exception:
        return None


class GuildFeatures:
    def __init__(self, bot):
        self.bot = bot
        self.cfg = bot.cfg
        self.names = bot.names
        self.api = gi.GameInfo(self.cfg["server"])
        self.valuer = gi.GearValuer(self.cfg)
        g = self.cfg.get("guild", {})
        self.guild_id = g.get("id") or ""
        self.guild_name = g.get("name") or ""
        kb = self.cfg.get("killboard", {})
        self.kb_channel = int(kb.get("channel_id") or 0)
        self.kb_min_fame = int(kb.get("min_fame") or 0)
        self.kb_kills = kb.get("show_kills", True)
        self.kb_deaths = kb.get("show_deaths", True)
        self.regear_slots = self.cfg.get("regear", {}).get("slots") or gi.DEFAULT_REGEAR_SLOTS
        try:
            self.state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            self.state = {}
        self.killboard_loop.change_interval(seconds=max(30, int(kb.get("poll_seconds") or 60)))
        self.weekly_top = kb.get("weekly_top", True)
        self.week_cache = {}  # gid -> (ts, stats)
        self.register()
        self.register_tops()

    # ------------------------------------------------------------ общее

    async def run(self, fn, *a):
        return await asyncio.to_thread(fn, *a)

    async def resolve_guild(self):
        if not self.guild_id and self.guild_name:
            g = await self.run(self.api.find_guild, self.guild_name)
            if g:
                self.guild_id, self.guild_name = g["Id"], g["Name"]
                core.log(f"Гильдия: {self.guild_name} ({self.guild_id})")
            else:
                core.log(f"Гильдия «{self.guild_name}» не найдена")
        return self.guild_id

    async def start(self):
        await self.resolve_guild()
        if self.guild_id and self.kb_channel:
            self.killboard_loop.start()
            core.log("Килборд включён")
            if self.weekly_top:
                self.weekly_loop.start()

    # ------------------------------------------------------------ карточка убийства

    async def kill_embed(self, e, kind=None):
        killer, victim = e["Killer"], e["Victim"]
        if kind is None:
            kind = "death" if victim.get("GuildId") == self.guild_id else "kill"
        total, lines, unknown = await self.run(gi.gear_value, victim["Equipment"], self.valuer)
        inv = await self.run(gi.inventory_value, victim.get("Inventory"), self.valuer)
        title = (f"⚔️ {killer['Name']} убил {victim['Name']}" if kind == "kill" else f"💀 {victim['Name']} погиб от {killer['Name']}")
        emb = discord.Embed(title=title[:256], url=self.api.kill_url(e["EventId"]), color=GREEN if kind == "kill" else RED,
                            timestamp=parse_ts(e["TimeStamp"]))
        emb.add_field(name="Убийца", value=who(killer), inline=True)
        emb.add_field(name="Жертва", value=who(victim), inline=True)
        emb.add_field(name="Слава", value=core.fmt_silver(e.get("TotalVictimKillFame") or 0), inline=True)
        emb.add_field(name="Снаряжение жертвы", value=f"**{gi.short_num(total)}**" + (" (не всё оценено)" if unknown else ""), inline=True)
        emb.add_field(name="Инвентарь", value=gi.short_num(inv) if inv else "—", inline=True)
        parts = e.get("numberOfParticipants") or len(e.get("Participants") or [])
        emb.add_field(name="Участников", value=str(parts), inline=True)
        desc = "\n".join(item_line(self.names, *l) for l in lines)
        emb.description = desc[:4000] if desc else None
        mh = (victim["Equipment"] or {}).get("MainHand")
        if mh:
            emb.set_thumbnail(url=f"https://render.albiononline.com/v1/item/{mh['Type']}.png?quality={mh.get('Quality') or 1}&size=128")
        emb.set_footer(text="Стоимость — по текущим ценам рынков (Albion Online Data Project)")
        return emb

    # ------------------------------------------------------------ килборд

    @tasks.loop(seconds=60)
    async def killboard_loop(self):
        try:
            events = await self.run(self.api.events, self.guild_id, 51)
        except Exception as e:
            core.log(f"Килборд: {e}")
            return
        last = int(self.state.get("last_event", 0))
        new = sorted((e for e in events if e["EventId"] > last), key=lambda e: e["EventId"])
        if not new:
            return
        if not last:  # первый запуск — не заваливаем канал старыми событиями
            self.save_state(new[-1]["EventId"])
            return
        channel = self.bot.get_channel(self.kb_channel) or await self.bot.fetch_channel(self.kb_channel)
        for e in new:
            is_death = e["Victim"].get("GuildId") == self.guild_id
            if (is_death and not self.kb_deaths) or (not is_death and not self.kb_kills):
                continue
            if (e.get("TotalVictimKillFame") or 0) < self.kb_min_fame:
                continue
            try:
                await channel.send(embed=await self.kill_embed(e, "death" if is_death else "kill"))
            except Exception as ex:
                core.log(f"Килборд: не удалось отправить {e['EventId']}: {ex}")
        self.save_state(new[-1]["EventId"])

    @killboard_loop.before_loop
    async def before_kb(self):
        await self.bot.wait_until_ready()

    def save_state(self, last):
        self.state["last_event"] = last
        STATE_PATH.write_text(json.dumps(self.state), encoding="utf-8")

    # ------------------------------------------------------------ команды

    def register(self):
        tree = self.bot.tree
        me = self

        @tree.command(name="player", description="Статистика игрока")
        @app_commands.describe(name="Ник игрока")
        async def player_cmd(inter: discord.Interaction, name: str):
            await inter.response.defer()
            p = await me.run(me.api.find_player, name)
            if not p:
                return await inter.followup.send(f"Игрок «{name}» не найден.")
            info = await me.run(me.api.player, p["Id"]) or p
            deaths = await me.run(me.api.player_deaths, p["Id"])
            kills = await me.run(me.api.player_kills, p["Id"])
            ls = info.get("LifetimeStatistics") or {}
            pve = (ls.get("PvE") or {}).get("Total", 0)
            gather = ((ls.get("Gathering") or {}).get("All") or {}).get("Total", 0)
            craft = (ls.get("Crafting") or {}).get("Total", 0)
            emb = discord.Embed(title=f"👤 {info['Name']}", color=BLUE)
            emb.add_field(name="Гильдия", value=(info.get("GuildName") or "—") + (f" <{info['AllianceName']}>" if info.get("AllianceName") else ""), inline=False)
            emb.add_field(name="Слава за убийства", value=gi.short_num(info.get("KillFame")), inline=True)
            emb.add_field(name="Слава за смерти", value=gi.short_num(info.get("DeathFame")), inline=True)
            emb.add_field(name="Соотношение", value=str(info.get("FameRatio") or "—"), inline=True)
            emb.add_field(name="PvE", value=gi.short_num(pve), inline=True)
            emb.add_field(name="Сбор", value=gi.short_num(gather), inline=True)
            emb.add_field(name="Крафт", value=gi.short_num(craft), inline=True)
            recent = sorted([("⚔️", e) for e in kills[:5]] + [("💀", e) for e in deaths[:5]], key=lambda x: x[1]["TimeStamp"], reverse=True)[:6]
            if recent:
                emb.add_field(name="Последние бои", inline=False, value="\n".join(
                    f"{s} [{e['Killer']['Name']} → {e['Victim']['Name']}]({me.api.kill_url(e['EventId'])}) · {core.fmt_silver(e.get('TotalVictimKillFame') or 0)} славы"
                    for s, e in recent)[:1024])
            await inter.followup.send(embed=emb)

        @tree.command(name="guild", description="Информация о гильдии")
        @app_commands.describe(name="Название гильдии (по умолчанию — своя)")
        async def guild_cmd(inter: discord.Interaction, name: str = None):
            await inter.response.defer()
            gid = None
            if name:
                g = await me.run(me.api.find_guild, name)
                gid = g and g["Id"]
            else:
                gid = await me.resolve_guild()
            if not gid:
                return await inter.followup.send("Гильдия не найдена." if name else "Укажи название или впиши свою гильдию в config.json → \"guild\".")
            info = await me.run(me.api.guild, gid)
            members = await me.run(me.api.guild_members, gid)
            emb = discord.Embed(title=f"🏰 {info['Name']}" + (f" [{info['AllianceTag']}]" if info.get("AllianceTag") else ""), color=BLUE)
            emb.add_field(name="Основатель", value=info.get("FounderName") or "—", inline=True)
            emb.add_field(name="Участников", value=str(info.get("MemberCount") or len(members)), inline=True)
            founded = (info.get("Founded") or "")[:10]
            emb.add_field(name="Основана", value=founded or "—", inline=True)
            emb.add_field(name="Слава за убийства", value=gi.short_num(info.get("killFame")), inline=True)
            emb.add_field(name="Слава за смерти", value=gi.short_num(info.get("DeathFame")), inline=True)
            top = sorted(members, key=lambda m: m.get("KillFame") or 0, reverse=True)[:10]
            if top:
                emb.add_field(name="Лучшие в PvP", inline=False, value="\n".join(
                    f"{i}. **{m['Name']}** — {gi.short_num(m.get('KillFame'))} (соотн. {m.get('FameRatio')})" for i, m in enumerate(top, 1)))
            await inter.followup.send(embed=emb)

        @tree.command(name="battles", description="Последние битвы гильдии")
        @app_commands.describe(name="Гильдия (по умолчанию — своя)")
        async def battles_cmd(inter: discord.Interaction, name: str = None):
            await inter.response.defer()
            gid = (await me.run(me.api.find_guild, name) or {}).get("Id") if name else await me.resolve_guild()
            if not gid:
                return await inter.followup.send("Гильдия не найдена.")
            bs = await me.run(me.api.recent_battles, gid, 10)
            if not bs:
                return await inter.followup.send("За неделю битв не найдено.")
            lines = []
            for b in bs:
                ours = [p for p in b["players"].values() if p.get("guildId") == gid]
                k, d = sum(p["kills"] for p in ours), sum(p["deaths"] for p in ours)
                t = (b.get("startTime") or "")[:16].replace("T", " ")
                lines.append(f"`{b['id']}` · {t} · игроков {len(b['players'])} · наши: {len(ours)} чел., {k} убийств / {d} смертей")
            emb = discord.Embed(title="📜 Последние битвы", description="\n".join(lines), color=BLUE)
            emb.set_footer(text="Отчёт: /battle id   ·   Регир: /regear id")
            await inter.followup.send(embed=emb)

        @tree.command(name="battle", description="Отчёт о битве")
        @app_commands.describe(battle="ID битвы или ссылка на неё с сайта игры")
        async def battle_cmd(inter: discord.Interaction, battle: str):
            await inter.response.defer()
            m = re.search(r"\d{6,}", battle)
            b = m and await me.run(me.api.battle, m.group(0))
            if not b:
                return await inter.followup.send("Битва не найдена. Укажи ID, например из /battles.")
            guilds, top = gi.battle_summary(b)
            start = (b.get("startTime") or "")[:16].replace("T", " ")
            emb = discord.Embed(title=f"⚔️ Битва {b['id']}", color=BLUE,
                                description=f"{start} UTC · игроков: {len(b['players'])} · убийств: {b.get('totalKills')} · слава: {gi.short_num(b.get('totalFame'))}")
            emb.add_field(name="Гильдии", inline=False, value="\n".join(
                f"**{n}**{(' <' + s['alliance'] + '>') if s['alliance'] else ''} — {s['players']} чел., ⚔️ {s['kills']} / 💀 {s['deaths']}, слава {gi.short_num(s['fame'])}"
                for n, s in guilds[:12])[:1024] or "—")
            emb.add_field(name="Лучшие игроки", inline=False, value="\n".join(
                f"{i}. **{p['name']}** [{p.get('guildName') or '—'}] — ⚔️ {p['kills']}, слава {gi.short_num(p['killFame'])}"
                for i, p in enumerate(top[:10], 1))[:1024] or "—")
            emb.set_footer(text="Регир для своей гильдии: /regear " + str(b["id"]))
            await inter.followup.send(embed=emb)

        @tree.command(name="regear", description="Расчёт регира: сколько стоило потерянное снаряжение в битве")
        @app_commands.describe(battle="ID битвы или ссылка", guild="Гильдия (по умолчанию — своя)")
        async def regear_cmd(inter: discord.Interaction, battle: str, guild: str = None):
            await inter.response.defer()
            m = re.search(r"\d{6,}", battle)
            if not m:
                return await inter.followup.send("Укажи ID битвы.")
            gid, gname = None, guild
            if guild:
                g = await me.run(me.api.find_guild, guild)
                gid, gname = (g["Id"], g["Name"]) if g else (None, guild)
            else:
                gid, gname = await me.resolve_guild(), me.guild_name
            if not gid:
                return await inter.followup.send("Гильдия не найдена. Укажи её или впиши в config.json → \"guild\".")
            events = await me.run(me.api.battle_events, m.group(0))
            rows = await me.run(gi.regear_for_events, events, gid, me.valuer, me.regear_slots)
            await inter.followup.send(**me.regear_message(rows, f"битва {m.group(0)}", gname))

        @tree.command(name="regear_player", description="Стоимость последних смертей игрока")
        @app_commands.describe(name="Ник игрока", count="Сколько последних смертей (до 10)")
        async def regear_player_cmd(inter: discord.Interaction, name: str, count: app_commands.Range[int, 1, 10] = 5):
            await inter.response.defer()
            p = await me.run(me.api.find_player, name)
            if not p:
                return await inter.followup.send(f"Игрок «{name}» не найден.")
            deaths = (await me.run(me.api.player_deaths, p["Id"]))[:count]
            for e in deaths:  # считаем все смерти игрока, даже если он менял гильдию
                e["Victim"]["GuildId"] = "player"
            rows = await me.run(gi.regear_for_events, deaths, "player", me.valuer, me.regear_slots)
            await inter.followup.send(**me.regear_message(rows, f"последние {len(rows)} смертей", p["Name"]))

        @tree.command(name="kill", description="Карточка убийства со стоимостью снаряжения")
        @app_commands.describe(event="ID события или ссылка с килборда")
        async def kill_cmd(inter: discord.Interaction, event: str):
            await inter.response.defer()
            m = re.search(r"\d{6,}", event)
            e = m and await me.run(me.api.get, f"events/{m.group(0)}")
            if not e:
                return await inter.followup.send("Событие не найдено.")
            await inter.followup.send(embed=await me.kill_embed(e))

    def regear_message(self, rows, what, gname):
        total = sum(r["value"] for r in rows)
        emb = discord.Embed(title=f"🛡️ Регир — {gname}", color=RED,
                            description=f"{what} · смертей: {len(rows)} · **итого {core.fmt_silver(total)}**")
        for r in rows[:20]:
            gear = ", ".join(f"{core.item_label(i, self.names)}" for _, i, q, c, v in r["lines"] if _ in ("MainHand", "Armor"))
            emb.add_field(name=f"{r['player']} — {core.fmt_silver(r['value'])}" + (" ⚠️" if r["unknown"] else ""),
                          value=f"IP {r['ip']} · {gear[:150]}\n[килборд]({self.api.kill_url(r['event_id'])}) · убил {r['killer']}", inline=False)
        if len(rows) > 20:
            emb.add_field(name="…", value=f"и ещё {len(rows) - 20} — полный список в файле", inline=False)
        emb.set_footer(text=f"Слоты: {', '.join(gi.SLOTS_RU[s] for s in self.regear_slots)} · ⚠️ = на часть вещей нет цены")
        if not rows:
            emb.description = f"{what}: смертей участников гильдии не найдено."
            return {"embed": emb}
        buf = io.StringIO()
        w = csv.writer(buf, delimiter=";")
        w.writerow(["Игрок", "IP", "Стоимость", "Слот", "Предмет", "ID", "Качество", "Кол-во", "Цена", "Убийца", "Ссылка"])
        for r in rows:
            for slot, item, q, cnt, v in r["lines"]:
                w.writerow([r["player"], r["ip"], round(r["value"]), gi.SLOTS_RU.get(slot, slot), core.item_label(item, self.names),
                            item, q_ru(q), cnt, round(v), r["killer"], self.api.kill_url(r["event_id"])])
        file = discord.File(io.BytesIO(buf.getvalue().encode("utf-8-sig")), filename="regear.csv")
        return {"embed": emb, "file": file}


# ---------------------------------------------------------------- топы

MEDALS = ["🥇", "🥈", "🥉"]
TOP_CHOICES = [app_commands.Choice(name=f"За неделю: {t}", value="w:" + k) for k, (t, _) in gi.WEEK_BOARDS.items()] + \
              [app_commands.Choice(name=f"За всё время: {t}", value="a:" + k) for k, (t, _) in gi.ALLTIME_BOARDS.items()]


def place(i):
    return MEDALS[i] if i < 3 else f"`{i + 1}.`"


def fmt_val(key, v):
    if key in ("kills", "assists", "deaths"):
        return str(int(v))
    if key == "ratio":
        return str(v)
    return gi.short_num(v)


async def _week(self, gid):
    import time as _t
    c = self.week_cache.get(gid)
    if c and _t.time() - c[0] < 600:
        return c[1]
    st = await self.run(gi.guild_week, self.api, gid)
    self.week_cache[gid] = (_t.time(), st)
    return st


async def _resolve(self, name):
    if name:
        g = await self.run(self.api.find_guild, name)
        return (g["Id"], g["Name"]) if g else (None, name)
    return await self.resolve_guild(), self.guild_name


def _week_embed(self, st, gname, boards=None, n=3):
    emb = discord.Embed(title=f"🏆 Итоги недели — {gname}", color=0xE5B04A)
    for key in boards or ["kills", "fame", "assists", "damage", "heal", "deaths"]:
        title = gi.WEEK_BOARDS[key][0]
        rows = gi.top_week(st, key, n)
        if rows:
            emb.add_field(name=title, inline=True, value="\n".join(f"{place(i)} **{r['name']}** — {fmt_val(key, r[key])}" for i, r in enumerate(rows)))
    if not emb.fields:
        emb.description = "За неделю нет боевой активности."
    best = max((r for r in st.values() if r.get("best")), key=lambda r: r["best"]["fame"], default=None)
    if best:
        b = best["best"]
        emb.add_field(name="Лучшее убийство недели", inline=False,
                      value=f"**{best['name']}** → {b['victim']} · {core.fmt_silver(b['fame'])} славы · [килборд]({self.api.kill_url(b['event'])})")
    emb.set_footer(text="По данным килборда за 7 дней (до ~1000 последних событий гильдии)")
    return emb


def register_tops(self):
    tree, me = self.bot.tree, self

    @tree.command(name="top", description="Топ участников гильдии")
    @app_commands.describe(board="Какой топ", guild="Гильдия (по умолчанию — своя)")
    @app_commands.choices(board=TOP_CHOICES)
    async def top_cmd(inter: discord.Interaction, board: app_commands.Choice[str], guild: str = None):
        await inter.response.defer()
        gid, gname = await me._resolve(guild)
        if not gid:
            return await inter.followup.send("Гильдия не найдена. Укажи её или впиши в config.json → \"guild\".")
        kind, key = board.value.split(":")
        if kind == "w":
            st = await me._week(gid)
            rows = gi.top_week(st, key, 15)
            lines = [f"{place(i)} **{r['name']}** — {fmt_val(key, r[key])}" for i, r in enumerate(rows)]
            title = f"🏆 {gi.WEEK_BOARDS[key][0]} за неделю — {gname}"
        else:
            members = await me.run(me.api.guild_members, gid)
            fn = gi.ALLTIME_BOARDS[key][1]
            rows = gi.top_alltime(members, key, 15)
            lines = [f"{place(i)} **{m['Name']}** — {fmt_val(key, fn(m))}" for i, m in enumerate(rows)]
            title = f"🏆 {gi.ALLTIME_BOARDS[key][0]} — {gname}"
        emb = discord.Embed(title=title, color=0xE5B04A, description="\n".join(lines) or "Пока пусто.")
        if kind == "a" and key == "ratio":
            emb.set_footer(text="Только игроки со славой в PvP от 1 млн")
        await inter.followup.send(embed=emb)

    @tree.command(name="week", description="Итоги недели гильдии: все топы сразу")
    @app_commands.describe(guild="Гильдия (по умолчанию — своя)")
    async def week_cmd(inter: discord.Interaction, guild: str = None):
        await inter.response.defer()
        gid, gname = await me._resolve(guild)
        if not gid:
            return await inter.followup.send("Гильдия не найдена.")
        await inter.followup.send(embed=me._week_embed(await me._week(gid), gname))

    @tree.command(name="topkills", description="Самые крупные убийства недели")
    @app_commands.describe(scope="Где искать")
    @app_commands.choices(scope=[app_commands.Choice(name="Весь сервер", value="server"), app_commands.Choice(name="Моя гильдия", value="guild")])
    async def topkills_cmd(inter: discord.Interaction, scope: app_commands.Choice[str] = None):
        await inter.response.defer()
        if scope and scope.value == "guild":
            gid = await me.resolve_guild()
            if not gid:
                return await inter.followup.send("Впиши свою гильдию в config.json → \"guild\".")
            events = await me.run(me.api.get, f"guilds/{gid}/top", {"range": "week", "limit": 10, "offset": 0, "region": "Total"})
            title = f"💥 Лучшие убийства недели — {me.guild_name}"
        else:
            events = await me.run(me.api.get, "events/killfame", {"range": "week", "limit": 10, "offset": 0})
            title = "💥 Самые крупные убийства недели на сервере"
        lines = [f"{place(i)} [{e['Killer']['Name']} → {e['Victim']['Name']}]({me.api.kill_url(e['EventId'])}) · "
                 f"**{gi.short_num(e.get('TotalVictimKillFame') or 0)}** славы · {e['Victim'].get('GuildName') or 'без гильдии'}"
                 for i, e in enumerate(events or [])]
        await inter.followup.send(embed=discord.Embed(title=title, color=0xE5B04A, description="\n".join(lines)[:4000] or "Пусто."))

    @tree.command(name="topbattles", description="Крупнейшие битвы недели на сервере")
    async def topbattles_cmd(inter: discord.Interaction):
        await inter.response.defer()
        bs = await me.run(me.api.get, "battles", {"range": "week", "limit": 30, "offset": 0, "sort": "totalfame"}) or []
        since = datetime.now().timestamp() - 7 * 86400
        bs = [b for b in bs if datetime.fromisoformat(b["startTime"][:19] + "+00:00").timestamp() >= since][:10]
        lines = []
        for i, b in enumerate(bs):
            guilds = {}
            for p in b["players"].values():
                if p.get("guildName"):
                    guilds[p["guildName"]] = guilds.get(p["guildName"], 0) + 1
            top = ", ".join(n for n, _ in sorted(guilds.items(), key=lambda kv: -kv[1])[:3])
            lines.append(f"{place(i)} `{b['id']}` · {len(b['players'])} игроков · {b['totalKills']} убийств · {gi.short_num(b['totalFame'])} славы\n　{top}")
        emb = discord.Embed(title="⚔️ Крупнейшие битвы недели", color=0xE5B04A, description="\n".join(lines)[:4000] or "Пусто.")
        emb.set_footer(text="Подробнее: /battle ID")
        await inter.followup.send(embed=emb)


@tasks.loop(time=__import__("datetime").time(hour=18, minute=0))
async def weekly_loop(self):
    if datetime.now(timezone.utc).weekday() != 6:  # публикуем по воскресеньям в 18:00 UTC
        return
    try:
        channel = self.bot.get_channel(self.kb_channel) or await self.bot.fetch_channel(self.kb_channel)
        self.week_cache.pop(self.guild_id, None)
        await channel.send(embed=self._week_embed(await self._week(self.guild_id), self.guild_name))
    except Exception as e:
        core.log(f"Итоги недели: {e}")


GuildFeatures._week = _week
GuildFeatures._resolve = _resolve
GuildFeatures._week_embed = _week_embed
GuildFeatures.register_tops = register_tops
GuildFeatures.weekly_loop = weekly_loop
