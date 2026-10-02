"""Slice the smoothed-text blend table (DEV_GLYPH_SHEET 3 in the C remake) into
assets/fonts/smooth/blend.json.

  blend.py <shot.png>

Mac OS 8.6 draws a smoothed glyph pixel of coverage level L (0..15, 15 = solid) in fore colour F
over destination pltt entry D as a fixed palette entry that is NOT the nearest colour to the
linear blend (measured: e.g. black at level 3 over 0xDDDD is 183, linear gives 176.8). The sheet
draws Charcoal 12 'w' (it inks all 15 levels) in each fore over each of the 256 entries; cell
i = fore*256 + D at global (i%64*16, 24 + i//64*14), pen at (+3, +11). The levels of the 'w'
pixels come from the captured Charcoal-12-0000-FFFF set: level = round((255 - v) / 17).
Output: {"fores": [[r,g,b] 8-bit...], "table": [fore][D] -> 16 pltt indices (level 0..15)}.
Every (fore, D, level) must be measured by at least one pixel and all its pixels must agree.
"""
import json, os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GAMMA = 0.69
FORES = [(0, 0, 0), (0x88,) * 3, (0xDD,) * 3, (0x77,) * 3, (0xBB,) * 3, (0x44,) * 3, (0xAA,) * 3,
         (0xFF, 0xFF, 0xCC), (0xFF,) * 3, (0x55,) * 3]

def main():
    im = Image.open(sys.argv[1]).convert('RGB')
    pal = json.load(open(os.path.join(ROOT, 'assets', 'data', 'pltt1000.json')))
    g = lambda v: round(255 * (v / 255) ** GAMMA)
    shown = [tuple(g(v) for v in c) for c in pal]
    cache = {}
    # screen colours closer than the capture's +-1 gamma rounding cannot be told apart
    near = lambda a, b: sum((x - y) ** 2 for x, y in zip(shown[a], shown[b])) <= 3
    def index(c):
        if c not in cache:
            d, i = min((sum((a - b) ** 2 for a, b in zip(s, c)), i) for i, s in enumerate(shown))
            if d > 3: raise SystemExit(f'screen colour {c} is not a pltt 1000 entry')
            cache[c] = i
        return cache[c]
    sd = os.path.join(ROOT, 'assets', 'fonts', 'smooth')
    meta = json.load(open(os.path.join(sd, 'Charcoal-12-0000-FFFF.json')))
    atlas = Image.open(os.path.join(sd, 'Charcoal-12-0000-FFFF.png')).convert('RGBA')
    gw = meta['glyphs'][str(ord('w'))]
    level = {}
    for y in range(gw['h']):
        for x in range(gw['w']):
            p = atlas.getpixel((gw['x'] + x, y))
            if p[3]: level[(gw['dx'] + x, gw['dy'] + y)] = round((255 - p[0]) / 17)
    table = []
    for f in range(len(FORES)):
        rows = []
        for d in range(256):
            i = f * 256 + d
            cx, cy = (i % 64) * 16, 24 + (i // 64) * 14
            px, py = cx + 3, cy + 11
            row = [None] * 16
            row[0] = index(im.getpixel((cx + 15, cy + 1)))
            for (dx, dy), L in level.items():
                v = index(im.getpixel((px + dx, py + dy)))
                if row[L] is not None and not near(row[L], v):
                    raise SystemExit(f'fore {f} dest {d} level {L}: {pal[row[L]]} vs {pal[v]}')
                row[L] = v
            if None in row: raise SystemExit(f'fore {f} dest {d}: level {row.index(None)} unmeasured')
            if not near(row[0], d): raise SystemExit(f'fore {f} dest {d}: cell background {pal[row[0]]} != {pal[d]}')
            row[0] = d
            rows.append(row)
        table.append(rows)
    json.dump({'fores': [list(c) for c in FORES], 'table': table}, open(os.path.join(sd, 'blend.json'), 'w'))
    # manifest.json is shared with convert.py/fonts.py/slice.py: this tool owns only "blend"
    mpath = os.path.join(ROOT, 'assets', 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest['blend'] = 'fonts/smooth/blend.json'
    json.dump(manifest, open(mpath, 'w'), ensure_ascii=False)
    print(f'blend.json: {len(FORES)} fores x 256 dests x 16 levels')

if __name__ == '__main__':
    main()
