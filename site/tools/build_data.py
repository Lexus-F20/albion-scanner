#!/usr/bin/env python3
"""
Пересобирает items.json и recipes.json для сайта из файлов игры (ao-bin-dumps).
Запуск:  python tools/build_data.py
Нужен интернет (скачивается ~40 МБ).
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent
FORMATTED = "https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master/formatted/items.json"
RAW = "https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master/items.json"
LOOT = "https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master/loot.json"
JUNK = re.compile(r"UNIQUE|SKIN|QUESTITEM|TOKEN|_EVENT|JOURNAL_TROPHY|TREASURE|TROPHY|FURNITURE|_VANITY|_TUTORIAL|NONTRADABLE")


def load(src):
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=300) as r:
            return json.loads(r.read())
    return json.loads(Path(src).read_text(encoding="utf-8"))


def as_list(x):
    return x if isinstance(x, list) else ([] if x is None else [x])


def market_id(name, ench):
    return f"{name}@{ench}" if ench else name


def avg_amount(a):
    """'3-6' → 4.5, '2' → 2"""
    a = str(a or "1")
    if "-" in a:
        lo, hi = a.split("-", 1)
        return (float(lo) + float(hi)) / 2
    return float(a)


def build_extra(defs, names, loot_src):
    """Зачарование, трансмутация, ферма → extra.json"""
    known = set(names)
    # --- лут-листы: имя → [(предмет, шанс, среднее кол-во)]
    lootlists = {}
    for ll in as_list(load(loot_src).get("LootDefinition", {}).get("Lootlist")):
        items = [(i.get("@type"), float(i.get("@chance", 1)), avg_amount(i.get("@amount"))) for i in as_list(ll.get("Item")) if i.get("@type")]
        if ll.get("@name"):
            lootlists[ll["@name"]] = items

    # --- зачарование: базовый предмет → [[ресурс, кол-во] для уровней 1..4]
    enchant = {}
    for name, d in defs.items():
        if not re.match(r"^T[4-8]_", name) or name not in known:
            continue
        steps = []
        for e in sorted(as_list((d.get("enchantments") or {}).get("enchantment")), key=lambda e: int(e["@enchantmentlevel"])):
            up = (e.get("upgraderequirements") or {}).get("upgraderesource")
            up = as_list(up)
            steps.append([up[0]["@uniquename"], int(float(up[0]["@count"]))] if up else None)
        if steps and steps[0] and all(st is None or st[0] in known for st in steps):
            enchant[name] = steps

    # --- трансмутация сырья: [продукт, исходник, кол-во, серебро]
    transmute = []
    for name, d in defs.items():
        if d.get("@shopsubcategory1") != "resources" or not re.match(r"^T[2-8]_", name):
            continue
        for r in as_list(d.get("craftingrequirements")):
            if "TRANSMUTE" not in str(r.get("@craftbuttonlocaoverride", "")):
                continue
            src = as_list(r.get("craftresource"))
            if len(src) != 1:
                continue
            ench = int(d.get("@enchantmentlevel", 0) or 0)
            prod = market_id(name, ench)
            sid = market_id(src[0]["@uniquename"], int(src[0].get("@enchantmentlevel", 0) or 0))
            if prod in known and sid in known:
                transmute.append([prod, sid, int(float(src[0]["@count"])), int(float(r.get("@silver", 0) or 0))])

    # --- ферма
    def loot_avg(name, item_prefix=None):
        out = []
        for it, ch, am in lootlists.get(name, []):
            if it in known:
                out.append([it, round(ch * am, 3)])
        return out

    plants, animals = [], []
    for name, d in defs.items():
        if not name.startswith("T") or "_FARM_" not in name:
            continue
        if d.get("@kind") == "plant" and d.get("harvest"):
            h = d["harvest"]
            seed = h.get("seed") or {}
            plants.append({"seed": name, "tier": int(d.get("@tier", 0)), "grow": int(float(h.get("@growtime", 79200))),
                           "yield": loot_avg(h.get("@lootlist")), "seedChance": float(seed.get("@chance", 0)),
                           "focusBonus": float(d.get("@activefarmbonus", 0)), "focus": int(float(d.get("@activefarmfocuscost", 0) or 0)),
                           "npc": int(float((d.get("craftingrequirements") or {}).get("@silver", 0) or 0))})
        elif d.get("@kind") == "animal" and d.get("grownitem"):
            g = d["grownitem"]
            grown = defs.get(g["@uniquename"], {})
            food = ((d.get("consumption") or {}).get("food") or {})
            gfood = ((grown.get("consumption") or {}).get("food") or {})
            acc = food.get("acceptedfood") or {}
            fav = acc.get("@favorite")
            product = ((grown.get("products") or {}).get("product") or {})
            animals.append({"baby": name, "grown": g["@uniquename"], "tier": int(d.get("@tier", 0)),
                            "grow": int(float(g.get("@growtime", 0))),
                            "growNutrition": round(int(float(g.get("@growtime", 0))) / float(food.get("@secondspernutrition", 1e9)), 1) if food else 0,
                            "dailyNutrition": round(79200 / float(gfood.get("@secondspernutrition", 1e9)), 1) if gfood else 0,
                            "food": fav, "foodNutrition": float(defs.get(fav, {}).get("@nutrition", 0) or 0) if fav else 0,
                            "favBonus": float(acc.get("@favoritebonus", 0) or 0),
                            "offspring": float((g.get("offspring") or {}).get("@chance", 0) or 0),
                            "focusBonus": float(d.get("@activefarmbonus", 0)),
                            "product": loot_avg(product.get("@lootlist")) if product else [],
                            "npc": int(float((d.get("craftingrequirements") or {}).get("@silver", 0) or 0))})
    # --- журналы: пустой → полный (за славу), и что приносит работник
    journals = []
    for name, d in defs.items():
        m = re.match(r"^(T[2-8])_JOURNAL_([A-Z]+)$", name)
        if not m or "@maxfame" not in d:
            continue
        empty, full = name + "_EMPTY", name + "_FULL"
        if empty not in known or full not in known:
            continue
        journals.append({"base": name, "tier": int(d.get("@tier", 0)), "kind": d.get("@shopsubcategory3", ""),
                         "fame": int(float(d["@maxfame"])), "loot": int(float(d.get("@baselootamount", 0) or 0)),
                         "npc": int(float((d.get("craftingrequirements") or {}).get("@silver", 0) or 0)),
                         "empty": empty, "full": full})
    return {"enchant": enchant, "transmute": transmute, "plants": plants, "animals": animals, "journals": journals}


def fishing_recipes(defs):
    chops = {}
    for recipe in as_list(defs["T1_FISHCHOPS"]["craftingrequirements"]):
        resources = as_list(recipe["craftresource"])
        if len(resources) == 1 and int(resources[0]["@count"]) == 1:
            chops[resources[0]["@uniquename"]] = int(recipe["@amountcrafted"])
    sauces = {}
    for level in range(1, 4):
        item = f"T1_FISHSAUCE_LEVEL{level}"
        recipe = defs[item]["craftingrequirements"]
        sauces[item] = {r["@uniquename"]: int(r["@count"]) for r in as_list(recipe["craftresource"])}
    return {"chops": chops, "sauces": sauces}


def main(formatted_src=FORMATTED, raw_src=RAW, loot_src=LOOT):
    names = {}
    for it in load(formatted_src):
        u = it.get("UniqueName")
        if not u or not re.match(r"^T[1-8]_", u) or JUNK.search(u):
            continue
        n = it.get("LocalizedNames") or {}
        names[u] = [n.get("RU-RU") or u, n.get("EN-US") or u]

    raw = load(raw_src)["items"]
    defs = {}
    for v in raw.values():
        for x in as_list(v) if isinstance(v, (list, dict)) and not isinstance(v, str) else []:
            if isinstance(x, dict) and "@uniquename" in x:
                defs[x["@uniquename"]] = x

    def base_value(name):
        d = defs.get(name, {})
        try:
            return float(d.get("@itemvalue", 0))
        except ValueError:
            return 0.0

    def pick_recipe(reqs):
        reqs = as_list(reqs)
        for r in reqs:  # обычный рецепт, без фракционных жетонов
            if not any("TOKEN" in c.get("@uniquename", "") for c in as_list(r.get("craftresource"))):
                return r
        return reqs[0] if reqs else None

    recipes, weights = {}, {}

    def add(product, req, ench, d):
        r = pick_recipe(req)
        if not r:
            return
        res, value = [], 0.0
        for c in as_list(r.get("craftresource")):
            rn = c["@uniquename"]
            if JUNK.search(rn) and "ARTEFACT" not in rn:
                return  # рецепт требует нерыночный предмет
            re_ = int(c.get("@enchantmentlevel", 0) or 0)
            cnt = int(float(c["@count"]))
            returnable = 0 if c.get("@maxreturnamount") == "0" else 1
            res.append([market_id(rn, re_), cnt, returnable])
            value += base_value(rn) * cnt
        if not res:
            return
        recipes[product] = {
            "f": int(float(r.get("@craftingfocus", 0) or 0)),
            "a": int(float(r.get("@amountcrafted", 1) or 1)),
            "s": int(float(r.get("@silver", 0) or 0)),
            "v": round(value, 2),
            "c": d.get("@craftingcategory", ""),
            "g": d.get("@shopcategory", ""),
            "r": res,
        }

    for name, d in defs.items():
        if not re.match(r"^T[4-8]_", name) or JUNK.search(name):
            continue
        ench0 = int(d.get("@enchantmentlevel", 0) or 0)
        prod = market_id(name, ench0)
        try:
            weights[prod] = float(d.get("@weight", 0))
        except ValueError:
            pass
        if "craftingrequirements" in d:
            add(prod, d["craftingrequirements"], ench0, d)
        for e in as_list((d.get("enchantments") or {}).get("enchantment")):
            lvl = int(e["@enchantmentlevel"])
            weights[market_id(name, lvl)] = weights.get(prod, 0)
            if "craftingrequirements" in e:
                add(market_id(name, lvl), e["craftingrequirements"], lvl, d)

    # оставляем только рецепты, где продукт и все ресурсы есть в списке рыночных предметов
    known = set(names)
    recipes = {p: r for p, r in recipes.items() if p in known and all(x[0] in known for x in r["r"])}
    weights = {k: v for k, v in weights.items() if k in known and v}

    (OUT / "items.json").write_text(json.dumps(names, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "recipes.json").write_text(json.dumps({"recipes": recipes, "weights": weights}, separators=(",", ":")), encoding="utf-8")
    print(f"items.json: {len(names)} предметов, recipes.json: {len(recipes)} рецептов, вес: {len(weights)}")
    (OUT / "fishing.json").write_text(json.dumps(fishing_recipes(defs), separators=(",", ":")), encoding="utf-8")
    extra = build_extra(defs, names, loot_src)
    (OUT / "extra.json").write_text(json.dumps(extra, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"extra.json: зачарование {len(extra['enchant'])}, трансмутация {len(extra['transmute'])}, "
          f"растения {len(extra['plants'])}, животные {len(extra['animals'])}, журналы {len(extra['journals'])}")


if __name__ == "__main__":
    main(*sys.argv[1:4]) if len(sys.argv) >= 3 else main()
