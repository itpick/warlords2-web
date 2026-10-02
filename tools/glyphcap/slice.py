"""Slice one glyph capture sheet (drawn by DEV_GLYPH_SHEET in the C remake) into a smoothed
glyph set: assets/fonts/smooth/<Family>-<size>-<fg>-<bg>.png + .json.

  slice.py <shot.png> <family> <size> <fg> <bg> --at X,Y [--omit L,T,R,B ...]

fg/bg are the 16-bit grey levels the sheet used (e.g. 0000 FFFF). --at is the sheet's global
origin (top-left of its metrics bars). Sheet layout (see README): 4 metric bars at rows
Y, Y+3, Y+6, Y+9 (ascent, descent, leading, widMax as run lengths), then 16x14 cells of 32x24
from Y+16 for chars 0x20-0xFF; the pen is at cell (8, 18); row 23 of a cell is a black run of
CharWidth pixels from the pen. Screen pixels are mapped back through the display gamma to their
pltt 1000 entry, so the PNG holds palette colours (what the web Port snaps to).
--omit drops cells overlapping a screen rect (e.g. the Control Strip); those glyphs are left
out and the renderer derives them from another set.
"""
import argparse, json, os
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GAMMA = 0.69   # src/gfx/clut.ts DISPLAY_GAMMA

def screen_to_palette():
    pal = json.load(open(os.path.join(ROOT, 'assets', 'data', 'pltt1000.json')))
    g = lambda v: round(255 * (v / 255) ** GAMMA)
    shown = [tuple(g(v) for v in c) for c in pal]
    cache = {}
    def conv(c):
        if c not in cache:
            d, i = min((sum((a - b) ** 2 for a, b in zip(s, c)), i) for i, s in enumerate(shown))
            if d > 3:
                raise SystemExit(f'screen colour {c} is not a pltt 1000 entry (nearest {shown[i]})')
            cache[c] = tuple(pal[i])
        return cache[c]
    return conv

def run_len(im, x, y):
    n = 0
    while im.getpixel((x + n, y)) == (0, 0, 0):
        n += 1
    return n

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('shot'); ap.add_argument('family'); ap.add_argument('size', type=int)
    ap.add_argument('fg'); ap.add_argument('bg')
    ap.add_argument('--at', required=True)
    ap.add_argument('--omit', action='append', default=[])
    a = ap.parse_args()
    im = Image.open(a.shot).convert('RGB')
    ox, oy = map(int, a.at.split(','))
    omits = [tuple(map(int, r.split(','))) for r in a.omit]
    conv = screen_to_palette()
    g16 = lambda h: [int(h, 16) >> 8] * 3
    fg, bg = g16(a.fg), g16(a.bg)
    ascent, descent, leading, widMax = (run_len(im, ox, oy + k * 3) for k in range(4))
    bg_screen = im.getpixel((ox + 1, oy + 17))
    if conv(bg_screen) != tuple(bg):
        raise SystemExit(f'sheet background {bg_screen} does not match bg {a.bg}')
    glyphs, crops = {}, []
    for ch in range(0x20, 0x100):
        cx = ox + ((ch - 0x20) & 15) * 32
        cy = oy + 16 + ((ch - 0x20) >> 4) * 24
        if any(cx < r and cx + 32 > l and cy < b and cy + 24 > t for l, t, r, b in omits):
            continue
        advance = run_len(im, cx + 8, cy + 23)
        ink = [(x, y) for y in range(cy, cy + 23) for x in range(cx, cx + 32) if im.getpixel((x, y)) != bg_screen]
        if not ink:
            glyphs[str(ch)] = {'x': 0, 'w': 0, 'h': 0, 'dx': 0, 'dy': 0, 'advance': advance}
            continue
        l = min(x for x, _ in ink); r = max(x for x, _ in ink) + 1
        t = min(y for _, y in ink); b = max(y for _, y in ink) + 1
        crop = Image.new('RGBA', (r - l, b - t), (0, 0, 0, 0))
        for x, y in ink:
            crop.putpixel((x - l, y - t), conv(im.getpixel((x, y))) + (255,))
        glyphs[str(ch)] = {'w': r - l, 'h': b - t, 'dx': l - (cx + 8), 'dy': t - (cy + 18), 'advance': advance}
        crops.append((ch, crop))
    width = sum(c.width for _, c in crops) or 1
    height = max((c.height for _, c in crops), default=1)
    atlas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    x = 0
    for ch, c in crops:
        atlas.paste(c, (x, 0)); glyphs[str(ch)]['x'] = x; x += c.width
    name = f'{a.family}-{a.size}-{a.fg.upper()}-{a.bg.upper()}'
    out = os.path.join(ROOT, 'assets', 'fonts', 'smooth'); os.makedirs(out, exist_ok=True)
    atlas.save(os.path.join(out, name + '.png'))
    meta = {'family': a.family, 'size': a.size, 'fg': fg, 'bg': bg, 'ascent': ascent, 'descent': descent,
            'leading': leading, 'widMax': widMax, 'glyphs': {k: glyphs[k] for k in sorted(glyphs, key=int)}}
    json.dump(meta, open(os.path.join(out, name + '.json'), 'w'))
    # manifest.json is shared with convert.py/fonts.py: this tool owns only "smooth"
    mpath = os.path.join(ROOT, 'assets', 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest['smooth'] = sorted(set(manifest.get('smooth', [])) | {name})
    json.dump(manifest, open(mpath, 'w'), ensure_ascii=False)
    print(f'{name}: {len(glyphs)} glyphs, ascent {ascent} descent {descent} leading {leading} widMax {widMax}')

if __name__ == '__main__':
    main()
