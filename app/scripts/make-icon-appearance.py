"""Append offline appearance calibrations to icon-index.json (no full renders).

Supply T4_BAG.q{1..5}.png and T4_MAIN_SWORD[@1..@4].q1.png, requested at
size=128 from https://render.albiononline.com/v1/item/ITEM.png?size=128&quality=Q.
The equipment and fixed-quality types come from the Albion Online Data Project's
game-data extraction: https://github.com/ao-data/ao-bin-dumps (items.xml).
Usage: python app/scripts/make-icon-appearance.py OFFICIAL_RENDER_DIR items.xml
"""
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image

repo = Path(__file__).resolve().parents[2]
refs, source = map(Path, sys.argv[1:3])
index_path = repo / 'site/inventory-scan/icon-index.json'
index = json.loads(index_path.read_text())
catalog = set(json.loads((repo / 'site/items.json').read_text())) | set(index['ids'])
base_ids = {name.split('@', 1)[0] for name in catalog}
# Stackable materials, consumables, logs and farm produce do not roll item
# quality. Other categories are included only if the dump explicitly says 1.
fixed_tags = {'simpleitem', 'consumableitem', 'consumablefrominventoryitem', 'journalitem', 'farmableitem'}
fixed = set()
variable = set()
for item in ET.parse(source).getroot():
    key = item.get('uniquename')
    max_quality = item.get('maxqualitylevel')
    if key in base_ids:
        if max_quality == '1' or max_quality is None and item.tag in fixed_tags:
            fixed.add(key)
        elif max_quality == '5':
            variable.add(key)

groups = [
    [(x, y) for x in range(45, 70, 5) for y in range(11, 16, 2)],
    [(x, y) for x in range(11, 16, 2) for y in range(57, 91, 4)],
    [(x, y) for x in range(109, 114, 2) for y in range(39, 81, 4)],
    [(x, y) for x in range(52, 80, 5) for y in range(102, 111, 2)],
]
pip_points = [[(x + dx, 106 + dy) for dx, dy in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)]] for x in (21, 29, 37, 45)]
def load(name):
    with Image.open(refs / (name + '.png')) as image:
        if image.size != (128, 128):
            raise ValueError(f'Expected the 128px official render: {name}')
        return image.convert('RGBA')
def sample(im, points):
    pixels = [im.getpixel(p) for p in points]
    if min(p[3] for p in pixels) < 225:
        return None
    return [v for p in pixels for v in p[:3]]
quality = []
for q in range(1, 6):
    im = load(f'T4_BAG.q{q}')
    quality.append([sample(im, points) for points in groups])
assert all(all(frame for frame in templates) for templates in quality), 'Frame sampling crossed the alpha boundary'
pips = []
for enchant in range(5):
    ident = 'T4_MAIN_SWORD' + (f'@{enchant}' if enchant else '')
    row = [sample(load(ident + '.q1'), points) for points in pip_points]
    assert all(row)
    pips.append(row)
glow_points = [
    [(x, 8) for x in range(50, 84, 5)],
    [(8, y) for y in range(57, 91, 4)],
    [(116, y) for y in range(43, 79, 5)],
    [(x, 114) for x in range(54, 91, 5)],
]
# One fully opaque point on the official outer glow gives the color of each level.
glow = [list(load(f'T4_MAIN_SWORD@{enchant}.q1').getpixel((8, 73))[:3]) for enchant in range(1, 5)]
index['appearance'] = {'points':groups, 'quality':quality, 'pipPoints':pip_points, 'pips':pips,
                       'glowPoints':glow_points, 'glow':glow, 'fixedQuality':sorted(fixed - variable)}
index_path.write_text(json.dumps(index, separators=(',', ':')) + '\n')
print(f'Appearance templates for 5 qualities and 5 enchantments, {len(fixed-variable)} fixed-quality item IDs.')
