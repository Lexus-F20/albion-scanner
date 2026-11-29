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
JUNK = re.compile(r"UNIQUE|SKIN|QUESTITEM|TOKEN|_EVENT|JOURNAL|TREASURE|TROPHY|FURNITURE|_VANITY|_TUTORIAL|NONTRADABLE")


def load(src):
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=300) as r:
            return json.loads(r.read())
    return json.loads(Path(src).read_text(encoding="utf-8"))


def as_list(x):
    return x if isinstance(x, list) else ([] if x is None else [x])


def market_id(name, ench):
    return f"{name}@{ench}" if ench else name


def main(formatted_src=FORMATTED, raw_src=RAW):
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


if __name__ == "__main__":
    main(*sys.argv[1:3]) if len(sys.argv) >= 3 else main()
