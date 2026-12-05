"""Generate compact visual features from locally cached render.albiononline.com PNGs.

Usage: python app/scripts/make-icon-index.py /path/to/official-render-cache
Requires Pillow; no network is used. Individual images are not distributed.
"""
import base64, json, sys
from pathlib import Path
from PIL import Image, ImageStat

repo=Path(__file__).resolve().parents[2]
items=json.loads((repo/'site/items.json').read_text())
items.update({f'T{n}_SKILLBOOK_NONTRADABLE': [] for n in range(1,9)})
cache=Path(sys.argv[1])
badge=[(x,y) for y in range(-12,13,3) for x in range(-12,13,3) if x*x+y*y<=145]
points=[(x,y) for y in range(13,111,8) for x in range(13,111,8)
        if not (x<42 and y<44 or x>83 and (y>75 or y<47) or y>=91 and x<=45)]
def rgb(im, pts):
    vals=[]
    for x,y in pts:
        sample=ImageStat.Stat(im.crop((x-1,y-1,x+2,y+2))).mean
        vals.extend(round(ch) for ch in sample[:3])
    return bytes(vals)
representations={}
badges={}
for p in sorted(cache.glob('*.png')):
    if p.stem not in items: continue
    with Image.open(p) as image:
        im=image.convert('RGBA')
        if im.size!=(128,128): continue
        if p.stem.endswith('_BAG') and p.stem[1:2].isdigit() and len(p.stem)==6:
            badges[p.stem[1]]=list(rgb(im, [(x+26,y+27) for x,y in badge]))
        if sum(im.getpixel((x,y))[3]>225 for x,y in points)<len(points)*.85: continue
        representations[p.stem]=rgb(im,points)
if not all(str(t) in badges for t in range(2,9)):
    raise SystemExit('Missing T2–T8 bag renders for tier calibration')
out={'version':1,'points':points,'badgePoints':badge,'badges':badges,'ids':list(representations),
     'data':base64.b64encode(b''.join(representations.values())).decode()}
dest=repo/'site/inventory-scan/icon-index.json'
dest.write_text(json.dumps(out,separators=(',',':'))+'\n')
print(f"{len(representations)} verified render templates, {dest.stat().st_size} bytes")
