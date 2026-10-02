# Milestone 1: Foundation, Scenario Picker and Game Setup — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Vite + TypeScript app that converts the original Warlords II resources into
assets, draws through a QuickDraw-exact software framebuffer, and shows the Scenario picker
(View 3000) and Game Setup (View 3024) matching the original's screenshots to ≤0.5%
difference.

**Architecture:** Python tools (copied from warlords2-decompile) convert the original resource
forks into PNG and JSON under `assets/`. `src/gfx/` is an 8-bit indexed framebuffer with the
game's CLUT (pltt 1000). Its methods are named after the QuickDraw calls, so the C remake's
drawing code (`warlords2-decompile/src/main.c`) can be transliterated line by line. The buffer
is shown on a canvas through the emulator's display gamma (0.69). Screens live in `src/ui/`.
Rules (the difficulty rating, setup state) live in `src/engine/`, with no drawing.

**Tech Stack:** Node 20+, TypeScript 5 (strict), Vite 5, Vitest 2, Playwright 1.4x, pngjs.
Python 3 with Pillow and machfs (via `uv run --with ...`) for the conversion tools.

**Spec:** `docs/superpowers/specs/2026-10-02-warlords2-web-design.md`

## Global Constraints

- Private repo `itpick/warlords2-web`. Original art, sounds and maps are committed under `assets/`.
- The screen is a fixed 1024×768 "game desktop" with the game's menu bar and no Mac OS parts
  (no Apple menu contents, no clock, no application menu, no Finder, no Control Strip).
- A screen is done when it is ≤0.5% different from the original's screenshot (random content
  and the mouse cursor masked).
- `src/engine/` has no DOM, canvas or timers.
- Development builds run fast by default. `?speed=original` restores the original's pacing.
  Production builds always use the original's timing.
- Every ported function cites its source: `// main.c:<line> <Name>` and/or `// PPC FUN_xxxxxxxx`.
- Commits carry no AI attribution lines (no Co-Authored-By).
- Integer maths for all game numbers (`Math.trunc` for C integer division).

## Review Focus

1. **Display colours.** The original's screenshots show palette colours through a ~0.69 gamma
   (0xBB→0xCD). A canvas that writes raw palette RGB will be ~2% off everywhere. Task 4 pins
   the gamma table with the six measured pairs.
2. **RGB → palette index.** `RGBForeColor` with a grey that isn't in pltt 1000 must snap to the
   nearest entry, as the Mac does in 8-bit mode. Pictures with their own colour tables must be
   snapped too. Task 4 tests snapping for a colour that is absent from the palette.
3. **System-font text is smoothed.** The picker list, the popup label and the menu titles use
   the system font (Charcoal 12 on Mac OS 8.6), which the Mac anti-aliases. Rendering it from a
   bitmap font is visibly wrong. Task 6 captures those glyphs from the running Mac instead.
4. **Missing font sizes.** If a needed NFNT size (Illuria 17/24/36, Chicago 12, Geneva 9/10) is
   absent, QuickDraw would scale another size. The font tool must fail loudly, not silently
   substitute. Task 3 tests this.
5. **Clicks while the canvas is scaled or full screen.** Mouse coordinates must be divided by
   the integer scale and offset by the letterbox, or every button misses. Task 12 tests a
   click at scale 2 in full screen.

---

## File Structure

```
warlords2-web/
  package.json, tsconfig.json, vite.config.ts, vitest.config.ts, playwright.config.ts, .env.example
  tools/
    mac/rsrc.py            resource-fork parser (bytes or ..namedfork path)
    mac/pictdec.py         PICT → Pillow image (copied)
    mac/cicndec.py         cicn → RGBA (copied)
    mac/viewdump.py        MacApp View resource → records (copied, made importable)
    convert.py             original files → assets/ (PICT, cicn, pltt, STR#, DAT 1000, TxSt, View, scenarios)
    disk.py                reassemble an InfiniteMac disk image from chunks; read files with machfs
    fonts.py               NFNT/FONT → strike PNG + metrics JSON (System + app fonts)
    glyphcap/              capture of smoothed system-font glyphs (README + slicer)
    test_*.py              pytest for the tools
  assets/                  generated: pict/, cicn/, fonts/, data/*.json, manifest.json
  src/
    data/assets.ts         manifest + loaders (PNG → Bitmap, JSON tables)
    gfx/clut.ts            CLUT, RGB→index snapping, display gamma LUT
    gfx/port.ts            Port: indexed framebuffer + QuickDraw-named drawing methods
    gfx/bitmap.ts          Bitmap type, copyBits (srcCopy / transparent / srcOr)
    gfx/text.ts            NFNT strike text + captured smoothed glyphs, stringWidth, bold
    gfx/controls.ts        MacApp 3D controls (button, cluster, sunken text, radio, check, popup)
    gfx/present.ts         Port → canvas ImageData through the gamma LUT
    ui/menubar.ts          the game's menu bar
    ui/picker.ts           View 3000 scenario picker
    ui/setup.ts            View 3024 Game Setup
    ui/app.ts              boot flow, input routing, scaling, full screen, speed mode
    engine/rng.ts          Mac Toolbox Random() (needed by setup's random choices later; tested now)
    engine/setup.ts        setup state, presets, difficulty rating
    main.ts                entry
  tests/
    golden/                cropped reference PNGs from the original + masks
    unit/*.test.ts         Vitest
    e2e/*.spec.ts          Playwright
    util/pixdiff.ts        PNG diff with masks
  docs/superpowers/...
```

Reference repo (read-only source of truth): `~/workspace/itpick/warlords2-decompile`, called
`$DEC` below. Configure it in `.env` as `WL2_DECOMPILE=/Users/lucaspick/workspace/itpick/warlords2-decompile`.

---

### Task 1: Scaffold the project

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `index.html`, `src/main.ts`, `.env.example`, `tests/unit/smoke.test.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces: `npm run dev | build | test | e2e | assets`; a page with `<canvas id="screen" width="1024" height="768">`.

- [ ] **Step 1: Create package.json**

```json
{
  "name": "warlords2-web",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "test": "vitest run",
    "e2e": "playwright test",
    "assets": "uv run --with pillow --with machfs --with python-dotenv python tools/convert.py && uv run --with pillow --with machfs --with python-dotenv python tools/fonts.py"
  },
  "devDependencies": {
    "@playwright/test": "^1.47.0",
    "@types/node": "^20.14.0",
    "@types/pngjs": "^6.0.5",
    "pngjs": "^7.0.0",
    "typescript": "^5.5.0",
    "vite": "^5.4.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.json, vite and test configs**

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler",
    "strict": true, "noUncheckedIndexedAccess": true, "noImplicitReturns": true,
    "lib": ["ES2022", "DOM"], "types": ["vite/client", "node"], "resolveJsonModule": true,
    "skipLibCheck": true
  },
  "include": ["src", "tests"]
}
```
`vite.config.ts`:
```ts
import { defineConfig } from 'vite';
export default defineConfig({ server: { port: 5173 }, build: { target: 'es2022' } });
```
`vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' } });
```
`playwright.config.ts`:
```ts
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 900 } },
  webServer: { command: 'npm run dev', port: 5173, reuseExistingServer: true },
});
```
`.env.example`:
```
WL2_DECOMPILE=/Users/lucaspick/workspace/itpick/warlords2-decompile
INFINITE_MAC=/Users/lucaspick/workspace/infinite-mac
```

- [ ] **Step 3: Create index.html and src/main.ts**

`index.html`:
```html
<!doctype html>
<html><head><meta charset="utf-8"><title>Warlords II</title>
<style>
  html,body{margin:0;height:100%;background:#000;}
  #wrap{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;}
  #screen{image-rendering:pixelated;}
</style></head>
<body><div id="wrap"><canvas id="screen" width="1024" height="768"></canvas></div>
<script type="module" src="/src/main.ts"></script></body></html>
```
`src/main.ts`:
```ts
const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
ctx.fillStyle = '#000';
ctx.fillRect(0, 0, 1024, 768);
```

- [ ] **Step 4: Write the smoke tests**

`tests/unit/smoke.test.ts`:
```ts
import { expect, test } from 'vitest';
test('toolchain runs', () => { expect(Math.trunc(-7 / 2)).toBe(-3); });
```
`tests/e2e/smoke.spec.ts`:
```ts
import { expect, test } from '@playwright/test';
test('page has the 1024x768 screen canvas', async ({ page }) => {
  await page.goto('/');
  const c = page.locator('#screen');
  await expect(c).toHaveAttribute('width', '1024');
  await expect(c).toHaveAttribute('height', '768');
});
```

- [ ] **Step 5: Install and run**

Run: `npm install && npx playwright install chromium && npm test && npm run e2e`
Expected: 1 unit test passed, 1 e2e test passed.

- [ ] **Step 6: Commit**

```bash
cp .env.example .env
git add -A ':!.env'
git commit -m "Scaffold: Vite, TypeScript strict, Vitest, Playwright"
```

---

### Task 2: Resource conversion tool

Converts the original game's resource forks into assets. The Python decoders are copied from
`$DEC/tools/infinitemac/devloop/` so this repo stands alone.

**Files:**
- Create: `tools/mac/__init__.py`, `tools/mac/rsrc.py`, `tools/mac/pictdec.py` (copy), `tools/mac/cicndec.py` (copy), `tools/mac/viewdump.py` (copy, then wrap), `tools/convert.py`, `tools/test_convert.py`
- Generated: `assets/pict/<id>.png`, `assets/cicn/<id>.png`, `assets/data/{pltt1000,strings,dat1000,txst,views,scenarios}.json`, `assets/manifest.json`

**Interfaces:**
- Produces (JSON shapes later tasks rely on):
  - `pltt1000.json`: `[[r,g,b], ...]` 256 entries, 8-bit components (`R16 >> 8`).
  - `strings.json`: `{ "<STR# id>": ["s1", "s2", ...] }` (index 0 = the Mac's item 1), decoded from Mac Roman.
  - `dat1000.json`: `["raw0", "raw1", ...]` (DAT 1000 split on NUL, raw indices as GetDATRawString uses them).
  - `txst.json`: `{ "<id>": { "font": "Illuria", "size": 17, "face": 0, "color": [r,g,b] } }`.
  - `views.json`: `{ "<View id>": [ { "kind":"butn", "cls":"T3DButton", "id":"go  ", "v":248, "h":204, "height":29, "width":140, "refs":[] }, ... ] }`.
  - `scenarios.json`: `[ { "file":"Isles of Sorcery", "name":"Isles of Sorcery", "description":"The four Colleges of Magic", "cities":20, "ruins":16, "players":4, "sides":[{"name":"Magicians","used":true}, ...] } ]`, ordered as the picker lists them (alphabetical, Tutoria last).
  - `manifest.json`: `{ "pict": [ids], "cicn": [ids] }`.

- [ ] **Step 1: Copy the decoders and write the fork reader**

```bash
mkdir -p tools/mac && touch tools/mac/__init__.py
for f in pictdec.py cicndec.py viewdump.py; do cp "$WL2_DECOMPILE/tools/infinitemac/devloop/$f" tools/mac/; done
```
`tools/mac/rsrc.py`:
```python
import os, struct

def parse_fork(d: bytes) -> dict:
    """Mac resource fork bytes -> {(type, id): (name, data)}."""
    if len(d) < 16:
        return {}
    doff, moff, _dlen, mlen = struct.unpack('>IIII', d[:16])
    m = d[moff:moff + mlen]
    tl_off, nl_off = struct.unpack('>HH', m[24:28])
    tl = m[tl_off:]
    out = {}
    for i in range(struct.unpack('>H', tl[:2])[0] + 1):
        t, cnt, ref = struct.unpack('>4sHH', tl[2 + i * 8:10 + i * 8])
        for j in range(cnt + 1):
            rid, no, ao = struct.unpack('>hHI', tl[ref + j * 12:ref + j * 12 + 8])
            off = doff + (ao & 0xFFFFFF)
            ln = struct.unpack('>I', d[off:off + 4])[0]
            name = '' if no == 0xFFFF else m[nl_off + no + 1:nl_off + no + 1 + m[nl_off + no]].decode('mac_roman')
            out[(t.decode('mac_roman'), rid)] = (name, d[off + 4:off + 4 + ln])
    return out

def read_fork(path: str) -> dict:
    """A file's resource fork: macOS named fork first, else the file itself (a raw .rsrc dump)."""
    nf = path + '/..namedfork/rsrc'
    if os.path.exists(nf) and os.path.getsize(nf) > 0:
        return parse_fork(open(nf, 'rb').read())
    return parse_fork(open(path, 'rb').read())
```
Open `tools/mac/viewdump.py`. If it runs only as a script, move its body into
`def dump(view_bytes: bytes) -> list[dict]` returning dicts with the keys listed under
Interfaces, and keep a `if __name__ == '__main__':` block that prints them. Change its
resource loading to `from tools.mac.rsrc import read_fork`.

- [ ] **Step 2: Write the failing tests**

`tools/test_convert.py`:
```python
import json, os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, 'assets')

def setup_module(_):
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'convert.py')], check=True, cwd=ROOT)

def test_palette_has_256_entries_and_known_greys():
    pal = json.load(open(os.path.join(A, 'data', 'pltt1000.json')))
    assert len(pal) == 256
    assert [0xBB, 0xBB, 0xBB] in pal and [0x55, 0x55, 0x55] in pal and [0, 0, 0] in pal

def test_picker_and_marble_picts_have_expected_sizes():
    from PIL import Image
    assert Image.open(os.path.join(A, 'pict', '3000.png')).size == (480, 360)
    assert Image.open(os.path.join(A, 'pict', '1001.png')).size == (512, 364)

def test_view_3024_has_the_begin_button():
    views = json.load(open(os.path.join(A, 'data', 'views.json')))
    go = [r for r in views['3024'] if r['id'] == 'go  '][0]
    assert (go['v'], go['h'], go['height'], go['width']) == (248, 204, 29, 140)

def test_strings_3000_button_titles():
    s = json.load(open(os.path.join(A, 'data', 'strings.json')))
    assert s['3000'][1] == 'Use Selected Scenario'
    assert s['3000'][2].startswith('Use Random Map')

def test_scenarios_listed_in_picker_order():
    sc = json.load(open(os.path.join(A, 'data', 'scenarios.json')))
    assert [x['name'] for x in sc][-1] == 'Tutoria'
    isles = [x for x in sc if x['name'] == 'Isles of Sorcery'][0]
    assert (isles['cities'], isles['ruins'], isles['players']) == (20, 16, 4)
```

- [ ] **Step 3: Run to verify failure**

Run: `uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools/test_convert.py -q`
Expected: FAIL (`convert.py` does not exist).

- [ ] **Step 4: Write tools/convert.py**

```python
"""Convert the original Warlords II resources into assets/ (PNG + JSON)."""
import json, os, struct, sys
from dotenv import load_dotenv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.mac.rsrc import read_fork
from tools.mac import pictdec, cicndec, viewdump

load_dotenv(os.path.join(ROOT, '.env'))
DEC = os.environ['WL2_DECOMPILE']
GAME = os.path.join(DEC, 'Warlords II')
APP = os.path.join(GAME, 'Warlords II.app')
OUT = os.path.join(ROOT, 'assets')

def mac(b: bytes) -> str:
    return b.decode('mac_roman')

def pstrs(data: bytes) -> list[str]:            # STR# resource
    n = struct.unpack('>H', data[:2])[0]; i = 2; out = []
    for _ in range(n):
        ln = data[i]; out.append(mac(data[i + 1:i + 1 + ln])); i += 1 + ln
    return out

def main():
    os.makedirs(os.path.join(OUT, 'pict'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'cicn'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'data'), exist_ok=True)
    app = read_fork(APP)
    terrain = read_fork(os.path.join(GAME, 'Terrain', os.listdir(os.path.join(GAME, 'Terrain'))[0]))
    manifest = {'pict': [], 'cicn': []}
    for src in (app, terrain):
        for (t, rid), (_n, data) in src.items():
            if t == 'PICT' and rid not in manifest['pict']:
                pictdec.decode(data).save(os.path.join(OUT, 'pict', f'{rid}.png')); manifest['pict'].append(rid)
            elif t == 'cicn' and rid not in manifest['cicn']:
                cicndec.decode(data).save(os.path.join(OUT, 'cicn', f'{rid}.png')); manifest['cicn'].append(rid)
    pal = app[('pltt', 1000)][1]
    n = struct.unpack('>H', pal[:2])[0]
    entries = [list(struct.unpack('>3H', pal[16 + i * 16:22 + i * 16])) for i in range(n)]
    json.dump([[c >> 8 for c in e] for e in entries], open(os.path.join(OUT, 'data', 'pltt1000.json'), 'w'))
    json.dump({str(rid): pstrs(d) for (t, rid), (_n, d) in app.items() if t == 'STR#'},
              open(os.path.join(OUT, 'data', 'strings.json'), 'w'), ensure_ascii=False)
    dat = app[('DAT ', 1000)][1]
    json.dump([mac(s) for s in dat.split(b'\0')], open(os.path.join(OUT, 'data', 'dat1000.json'), 'w'), ensure_ascii=False)
    json.dump({str(rid): viewdump.dump(d) for (t, rid), (_n, d) in app.items() if t == 'View'},
              open(os.path.join(OUT, 'data', 'views.json'), 'w'))
    json.dump(txst_table(app), open(os.path.join(OUT, 'data', 'txst.json'), 'w'))
    json.dump(scenarios(), open(os.path.join(OUT, 'data', 'scenarios.json'), 'w'), ensure_ascii=False)
    json.dump({k: sorted(v) for k, v in manifest.items()}, open(os.path.join(OUT, 'manifest.json'), 'w'))
```
Add `txst_table(app)` and `scenarios()` to the same file:
- `txst_table`: each 'TxSt' resource is a MacApp TextStyle: `int16 font id, uint8 face, uint8 pad, int16 size, RGBColor (3×uint16)`. Map the font id to its name through the app's 'FOND' resources (FOND name = resource name) and the System font ids `0 → "Charcoal"`, `3 → "Geneva"`, `4 → "Monaco"`, `1602 → "Illuria"`, `0 (TxSt 1002 names Chicago explicitly; keep "Chicago" when the id is 0 and the resource is 1002)`. Before writing it, dump TxSt 1002, 1005, 1011 and 1015 with `xxd` and confirm the field order against `$DEC/src/main.c` comments ("TxSt 1011: Illuria 17pt", "TxSt 1005" head, "TxSt 1015"); fix the struct if it disagrees.
- `scenarios`: for each folder in `$GAME` whose resource fork has `('SCN ', 10000)` (the remake's `ScanForScenarios`, main.c, defines the order and the fields). Take name and description from the strings the remake's picker shows (`sScenarioNames` / description sources in `ShowScenarioSelection`, main.c:6215-6440). The counts come from the SCN block: cities = LE short at 0x157B, ruins = count of 0x1F-stride site records at SCN+0x811 until a type-0 record, and players = number of used sides. Read `$DEC/src/main.c` `ScanForScenarios` and the picker's "Cities/Ruins/Players" drawing (main.c ~6385-6410) and reproduce exactly what it shows.

Finish with:
```python
if __name__ == '__main__':
    main()
```

- [ ] **Step 5: Run the tests**

Run: `uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools/test_convert.py -q`
Expected: 5 passed. If `test_scenarios_listed_in_picker_order` fails on counts, compare with the
picker screenshot `$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png` (Isles: Cities 20, Ruins 16, Players 4).

- [ ] **Step 6: Commit**

```bash
git add tools assets package.json
git commit -m "Resource conversion: PICT, cicn, pltt 1000, STR#, DAT 1000, TxSt, Views, scenarios"
```

---

### Task 3: Bitmap fonts from the System file and the game

Chicago 12 and Geneva 9/10 come from Mac OS 8.6's System file. Illuria comes from the game's
own NFNT resources. The System file is read from the InfiniteMac "Warlords II" disk image,
reassembled from its chunks.

**Files:**
- Create: `tools/disk.py`, `tools/fonts.py`, `tools/test_fonts.py`
- Generated: `assets/fonts/<Family>-<size>.png` (1-bit strike, black on white), `assets/fonts/<Family>-<size>.json`

**Interfaces:**
- Produces `assets/fonts/<Family>-<size>.json`:
  `{ "family":"Chicago", "size":12, "ascent":12, "descent":3, "leading":0, "fRectHeight":15, "firstChar":0, "lastChar":255, "widMax":16, "kernMax":0, "glyphs": { "65": { "x": 312, "w": 8, "advance": 9, "offset": 0 } } }`.
  `x`/`w` are the glyph's column range in the strike image, `advance` its width (from the
  width table), and `offset` its image offset (`(offset/width word >> 8) + kernMax`).
- Required set (fail if missing): Chicago 12; Geneva 9, 10, 12; Illuria 17, 24, 36.

- [ ] **Step 1: Write the disk reader**

`tools/disk.py`:
```python
"""Reassemble an InfiniteMac chunked disk image and read files from its HFS volume."""
import json, os
import machfs

def assemble(infinite_mac: str, disk_name: str) -> bytes:
    man = json.load(open(os.path.join(infinite_mac, 'src', 'Data', f'{disk_name}.dsk.json')))
    size, cs = man['totalSize'], man['chunkSize']
    out = bytearray(size)
    for i, h in enumerate(man['chunks']):
        if h:  # '' = an all-zero chunk
            data = open(os.path.join(infinite_mac, 'Images', 'build', f'{h}.chunk'), 'rb').read()
            out[i * cs:i * cs + len(data)] = data
    return bytes(out)

def find_file(vol: 'machfs.Volume', path: list[str]):
    node = vol
    for part in path:
        node = node[part]
    return node  # machfs.File: .data, .rsrc

def hfs_slice(img: bytes) -> bytes:
    """The HFS volume inside a bare or Apple-Partition-Map image."""
    if img[1024:1026] == b'BD':                      # bare HFS: MDB signature at 1024
        return img
    if img[0:2] == b'ER':                            # driver descriptor -> partition map at block 1
        blk = 1
        while img[blk * 512:blk * 512 + 2] == b'PM':
            e = img[blk * 512:(blk + 1) * 512]
            start, count = struct.unpack('>II', e[8:16])
            ptype = e[48:80].split(b'\0')[0]
            if ptype == b'Apple_HFS':
                return img[start * 512:(start + count) * 512]
            blk += 1
    raise ValueError('no HFS volume found in image')

def open_volume(img: bytes) -> 'machfs.Volume':
    v = machfs.Volume()
    v.read(hfs_slice(img))
    return v
```
Add `import struct` at the top of `tools/disk.py`. Check it against the real image: list
`open_volume(assemble(...)).keys()` and confirm `System Folder` is present.

- [ ] **Step 2: Write the failing font test**

`tools/test_fonts.py`:
```python
import json, os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F = os.path.join(ROOT, 'assets', 'fonts')
REQUIRED = [('Chicago', 12), ('Geneva', 9), ('Geneva', 10), ('Geneva', 12), ('Illuria', 17), ('Illuria', 24), ('Illuria', 36)]

def setup_module(_):
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'fonts.py')], check=True, cwd=ROOT)

def test_required_fonts_exist_with_metrics():
    for fam, size in REQUIRED:
        m = json.load(open(os.path.join(F, f'{fam}-{size}.json')))
        assert m['size'] == size and m['ascent'] > 0 and '65' in m['glyphs']

def test_chicago_12_known_metrics():
    m = json.load(open(os.path.join(F, 'Chicago-12.json')))
    assert m['ascent'] == 12 and m['descent'] == 3
    assert m['glyphs']['32']['advance'] == 4      # space

def test_missing_size_fails_loudly():
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'fonts.py'), '--require', 'Illuria:99'],
                       cwd=ROOT, capture_output=True, text=True)
    assert r.returncode != 0 and 'Illuria 99' in r.stderr
```

- [ ] **Step 3: Run to verify failure**

Run: `uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools/test_fonts.py -q`
Expected: FAIL (fonts.py missing).

- [ ] **Step 4: Write tools/fonts.py**

NFNT/FONT layout (Inside Macintosh: Text, "The Bitmapped Font Resource"): header of 13
big-endian int16 fields: `fontType, firstChar, lastChar, widMax, kernMax, nDescent, fRectWidth,
fRectHeight, owTLoc, ascent, descent, leading, rowWords`. Then the bit image
(`rowWords*2*fRectHeight` bytes), the location table (`lastChar-firstChar+3` int16), then the
offset/width table (same count; `0xFFFF` = missing glyph; high byte offset, low byte width).
FOND resources map (size, style) → NFNT id in their font association table: int16 count-1,
then entries of `int16 size, int16 style, int16 id`.

```python
"""Extract NFNT bitmap fonts to strike PNGs + metrics JSON."""
import argparse, json, os, struct, sys
from dotenv import load_dotenv
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.mac.rsrc import read_fork, parse_fork
from tools import disk

REQUIRED = ['Chicago:12', 'Geneva:9', 'Geneva:10', 'Geneva:12', 'Illuria:17', 'Illuria:24', 'Illuria:36']

def fond_table(fork: dict) -> dict:
    """{(family, size): nfnt_id} for plain-style entries."""
    out = {}
    for (t, rid), (name, d) in fork.items():
        if t != 'FOND':
            continue
        n = struct.unpack('>h', d[52:54])[0] + 1
        for i in range(n):
            size, style, fid = struct.unpack('>hhh', d[54 + i * 6:60 + i * 6])
            if style == 0 and size > 0:
                out[(name, size)] = fid
    return out

def decode_nfnt(d: bytes, family: str, size: int):
    h = struct.unpack('>13h', d[:26])
    first, last, widMax, kernMax, _nd, _frw, frh, _owt, ascent, descent, leading, rowWords = h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8], h[9], h[10], h[11], h[12]
    bits = d[26:26 + rowWords * 2 * frh]
    n = last - first + 3
    loc = struct.unpack(f'>{n}H', d[26 + len(bits):26 + len(bits) + n * 2])
    ow = struct.unpack(f'>{n}H', d[26 + len(bits) + n * 2:26 + len(bits) + n * 4])
    w = rowWords * 16
    img = Image.new('1', (w, frh), 1)
    for y in range(frh):
        for x in range(w):
            if (bits[y * rowWords * 2 + (x >> 3)] >> (7 - (x & 7))) & 1:
                img.putpixel((x, y), 0)
    glyphs = {}
    for c in range(first, last + 1):
        k = c - first
        if ow[k] == 0xFFFF:
            continue
        glyphs[str(c)] = {'x': loc[k], 'w': loc[k + 1] - loc[k], 'advance': ow[k] & 0xFF, 'offset': (ow[k] >> 8) + kernMax}
    meta = {'family': family, 'size': size, 'ascent': ascent, 'descent': descent, 'leading': leading,
            'fRectHeight': frh, 'firstChar': first, 'lastChar': last, 'widMax': widMax, 'kernMax': kernMax,
            'glyphs': glyphs}
    return img, meta

def main():
    load_dotenv(os.path.join(ROOT, '.env'))
    ap = argparse.ArgumentParser(); ap.add_argument('--require', action='append')
    args = ap.parse_args()
    required = args.require or REQUIRED
    vol = disk.open_volume(disk.assemble(os.environ['INFINITE_MAC'], 'Warlords II'))
    system = parse_fork(disk.find_file(vol, ['System Folder', 'System']).rsrc)
    forks = [system]
    fonts_dir = vol['System Folder']['Fonts']
    for name in fonts_dir.keys():
        forks.append(parse_fork(fonts_dir[name].rsrc))
    forks.append(read_fork(os.path.join(os.environ['WL2_DECOMPILE'], 'Warlords II', 'Warlords II.app')))
    out = os.path.join(ROOT, 'assets', 'fonts'); os.makedirs(out, exist_ok=True)
    missing = []
    for spec in required:
        fam, size = spec.split(':'); size = int(size)
        found = None
        for fork in forks:
            fid = fond_table(fork).get((fam, size))
            if fid is not None and (('NFNT', fid) in fork or ('FONT', fid) in fork):
                found = fork.get(('NFNT', fid)) or fork.get(('FONT', fid)); break
        if not found:
            missing.append(f'{fam} {size}'); continue
        img, meta = decode_nfnt(found[1], fam, size)
        img.save(os.path.join(out, f'{fam}-{size}.png'))
        json.dump(meta, open(os.path.join(out, f'{fam}-{size}.json'), 'w'))
    if missing:
        print('missing bitmap font sizes: ' + ', '.join(missing), file=sys.stderr); sys.exit(1)

if __name__ == '__main__':
    main()
```

- [ ] **Step 5: Run the tests**

Run: `uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools/test_fonts.py -q`
Expected: 3 passed. If a required size is genuinely absent from every fork, do not substitute a
size: report it, check which sizes the original actually draws (the C remake's TextSize calls
for that font), and adjust REQUIRED only to sizes the original uses.

- [ ] **Step 6: Commit**

```bash
git add tools assets/fonts
git commit -m "Bitmap fonts: Chicago, Geneva (System) and Illuria (game) as strikes + metrics"
```

---

### Task 4: Palette, colour snapping and display gamma

**Files:**
- Create: `src/gfx/clut.ts`, `tests/unit/clut.test.ts`

**Interfaces:**
- Produces:
  - `type RGB = [number, number, number]` (8-bit components)
  - `class Clut { constructor(entries: RGB[]); index(rgb: RGB): number; rgb(i: number): RGB }`. `index` returns the nearest entry, with ties going to the lowest index; exact matches are cached.
  - `rgb16(r16: number, g16: number, b16: number): RGB` converts Mac 16-bit components (`>> 8`).
  - `const DISPLAY_GAMMA = 0.69`
  - `displayLut(): Uint8Array` (256 entries, `round(255 * (v/255) ** DISPLAY_GAMMA)`)

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import { Clut, displayLut, rgb16 } from '../../src/gfx/clut';

const pal: [number, number, number][] = Array.from({ length: 256 }, (_, i) => [i, i, i]);
pal[10] = [0xbb, 0xbb, 0xbb];

describe('Clut', () => {
  test('exact colour maps to its index', () => {
    expect(new Clut(pal).index([0xbb, 0xbb, 0xbb])).toBe(10);
  });
  test('absent colour snaps to the nearest entry', () => {
    const c = new Clut([[0, 0, 0], [100, 100, 100], [255, 255, 255]]);
    expect(c.index([90, 95, 110])).toBe(1);
  });
  test('rgb16 drops the low byte', () => {
    expect(rgb16(0xbbbb, 0x5555, 0xffff)).toEqual([0xbb, 0x55, 0xff]);
  });
});

describe('display gamma', () => {
  test('matches the six greys measured on the emulator (±1)', () => {
    const lut = displayLut();
    const pairs: [number, number][] = [[0xbb, 0xcd], [0x77, 0x96], [0x55, 0x77], [0x88, 0xa5], [0xdd, 0xe7], [0xcc, 0xda]];
    for (const [i, o] of pairs) expect(Math.abs(lut[i]! - o)).toBeLessThanOrEqual(1);
    expect(lut[0]).toBe(0);
    expect(lut[255]).toBe(255);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/clut.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement src/gfx/clut.ts**

```ts
export type RGB = [number, number, number];
export const DISPLAY_GAMMA = 0.69;

export function rgb16(r16: number, g16: number, b16: number): RGB {
  return [r16 >> 8, g16 >> 8, b16 >> 8];
}

export function displayLut(): Uint8Array {
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, DISPLAY_GAMMA));
  return lut;
}

export class Clut {
  private readonly cache = new Map<number, number>();
  constructor(readonly entries: RGB[]) {}
  rgb(i: number): RGB { return this.entries[i] ?? [0, 0, 0]; }
  index(c: RGB): number {
    const key = (c[0] << 16) | (c[1] << 8) | c[2];
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    let best = 0, bestD = Infinity;
    this.entries.forEach((e, i) => {
      const d = (e[0] - c[0]) ** 2 + (e[1] - c[1]) ** 2 + (e[2] - c[2]) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    this.cache.set(key, best);
    return best;
  }
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/clut.test.ts`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add src/gfx/clut.ts tests/unit/clut.test.ts
git commit -m "gfx: CLUT snapping and the emulator's display gamma"
```

---

### Task 5: Port: framebuffer, QuickDraw drawing, copyBits, pictures

**Files:**
- Create: `src/gfx/bitmap.ts`, `src/gfx/port.ts`, `src/data/assets.ts`, `tests/unit/port.test.ts`, `tests/util/pixdiff.ts`, `tests/util/loadpng.ts`

**Interfaces:**
- Consumes: `Clut`, `RGB`, `rgb16` (Task 4).
- Produces:
  - `interface Bitmap { width: number; height: number; rgba: Uint8ClampedArray }`
  - `type Rect = { left: number; top: number; right: number; bottom: number }` and `rect(l, t, r, b): Rect`
  - `class Port { readonly width; readonly height; readonly pixels: Uint8Array /* CLUT indices */; clut: Clut; origin: {x:number,y:number}; clip: Rect | null;`
    `rgbForeColor(r16, g16, b16): void; rgbBackColor(r16, g16, b16): void; foreIndex(i: number): void; backIndex(i: number): void;`
    `penSize(w, h): void; moveTo(x, y): void; lineTo(x, y): void; move(dx, dy): void;`
    `paintRect(r: Rect): void; frameRect(r: Rect): void; eraseRect(r: Rect): void; invertRect(r: Rect): void; frameRoundRect(r: Rect, ow: number, oh: number): void;`
    `setCPixel(x, y, i: number): void; getPixel(x, y): number;`
    `copyBits(src: Bitmap, s: Rect, d: Rect, mode: 'copy' | 'transparent' | 'or'): void;`
    `drawPicture(id: number, x: number, y: number): void }`
  - `CopyMode`: `'copy'` writes the snapped source; `'transparent'` (QuickDraw mode 36) skips
    source pixels equal to the current back colour; `'or'` (srcOr, for 1-bit masks) writes the
    fore colour where the source is black.
  - `loadAssets(base: string): Promise<Assets>` with `Assets { pal: RGB[]; strings: Record<string,string[]>; dat: string[]; views: Record<string, ViewRec[]>; txst: Record<string, TxSt>; scenarios: ScenarioInfo[]; pict(id: number): Bitmap; cicn(id: number): Bitmap }`. Node tests use a filesystem variant `loadAssetsFs(dir)` in `tests/util/loadpng.ts`.

QuickDraw rules that must hold (from Inside Macintosh: Imaging; these are what the C remake relies on):
- **Pen.** `lineTo` with a w×h pen paints, for every point on the Bresenham line, the w×h
  rectangle whose top-left is that point. The pen is at the current position.
- **Frames.** `frameRect` outlines the inside of the rect with the pen (1×1: rows `top` and
  `bottom-1`, columns `left` and `right-1`). `paintRect` fills `[left,right)×[top,bottom)`.
- **frameRoundRect(r, 16, 16).** Use QuickDraw's oval-corner rasterisation. Verify against the
  picker's default-button ring in the golden image (Task 10). If the ring differs, lift the
  ring's pixels from the original (as the C remake does for other art) into a constant table
  instead of computing them.
- **invertRect** in 8-bit mode inverts the index bits (`i ^ 0xFF`). The C remake relies on this
  for the picker selection.
- **Clipping.** Every write is clipped to the port bounds and to `clip` (in local coordinates).
- **Coordinates.** All coordinates are local; `origin` is the window's top-left on the screen.

- [ ] **Step 1: Write the failing tests**

`tests/unit/port.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { Clut } from '../../src/gfx/clut';
import { Port, rect } from '../../src/gfx/port';

const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);
const mk = () => new Port(20, 20, new Clut(pal));

describe('Port', () => {
  test('paintRect fills half-open rect', () => {
    const p = mk(); p.foreIndex(9); p.paintRect(rect(2, 3, 5, 6));
    expect(p.getPixel(2, 3)).toBe(9); expect(p.getPixel(4, 5)).toBe(9);
    expect(p.getPixel(5, 5)).toBe(0); expect(p.getPixel(4, 6)).toBe(0);
  });
  test('frameRect outlines the inside', () => {
    const p = mk(); p.foreIndex(7); p.frameRect(rect(0, 0, 4, 4));
    expect(p.getPixel(3, 0)).toBe(7); expect(p.getPixel(0, 3)).toBe(7); expect(p.getPixel(1, 1)).toBe(0);
  });
  test('2x2 pen line paints below-right of each point', () => {
    const p = mk(); p.foreIndex(5); p.penSize(2, 2); p.moveTo(1, 1); p.lineTo(4, 1);
    expect(p.getPixel(5, 2)).toBe(5); expect(p.getPixel(6, 1)).toBe(0); expect(p.getPixel(1, 3)).toBe(0);
  });
  test('rgbForeColor snaps 16-bit colour to the clut', () => {
    const p = mk(); p.rgbForeColor(0xbbbb, 0xbbbb, 0xbbbb); p.setCPixel(0, 0, -1);
    expect(p.getPixel(0, 0)).toBe(0xbb);
  });
  test('invertRect flips index bits', () => {
    const p = mk(); p.foreIndex(0x0f); p.paintRect(rect(0, 0, 2, 2)); p.invertRect(rect(0, 0, 1, 1));
    expect(p.getPixel(0, 0)).toBe(0xf0); expect(p.getPixel(1, 1)).toBe(0x0f);
  });
  test('transparent copyBits skips the back colour', () => {
    const p = mk(); p.foreIndex(3); p.paintRect(rect(0, 0, 2, 1));
    const src = { width: 2, height: 1, rgba: new Uint8ClampedArray([200, 200, 200, 255, 40, 40, 40, 255]) };
    p.backIndex(200); p.copyBits(src, rect(0, 0, 2, 1), rect(0, 0, 2, 1), 'transparent');
    expect(p.getPixel(0, 0)).toBe(3); expect(p.getPixel(1, 0)).toBe(40);
  });
  test('clip rect limits drawing', () => {
    const p = mk(); p.clip = rect(0, 0, 2, 2); p.foreIndex(1); p.paintRect(rect(0, 0, 10, 10));
    expect(p.getPixel(1, 1)).toBe(1); expect(p.getPixel(2, 2)).toBe(0);
  });
});
```
`setCPixel(x, y, -1)` means "use the current fore colour". Give it that signature:
`setCPixel(x: number, y: number, index: number)` with `-1` = fore.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/port.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement bitmap.ts and port.ts**

`src/gfx/bitmap.ts`:
```ts
export interface Bitmap { width: number; height: number; rgba: Uint8ClampedArray }
export type Rect = { left: number; top: number; right: number; bottom: number };
export const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
export const insetRect = (r: Rect, dx: number, dy: number): Rect => rect(r.left + dx, r.top + dy, r.right - dx, r.bottom - dy);
export const offsetRect = (r: Rect, dx: number, dy: number): Rect => rect(r.left + dx, r.top + dy, r.right + dx, r.bottom + dy);
```
`src/gfx/port.ts`:
```ts
import { Bitmap, Rect, rect } from './bitmap';
import { Clut } from './clut';
export { rect } from './bitmap';
export type CopyMode = 'copy' | 'transparent' | 'or';

export class Port {
  readonly pixels: Uint8Array;
  origin = { x: 0, y: 0 };
  clip: Rect | null = null;
  private fore = 0xff;   // black is the last entry in a Mac CLUT; fixed by foreIndex/rgbForeColor
  private back = 0;
  private pen = { x: 0, y: 0, w: 1, h: 1 };
  pictures: (id: number) => Bitmap = () => { throw new Error('no picture source'); };

  constructor(readonly width: number, readonly height: number, public clut: Clut) {
    this.pixels = new Uint8Array(width * height);
  }
  foreIndex(i: number) { this.fore = i; }
  backIndex(i: number) { this.back = i; }
  rgbForeColor(r: number, g: number, b: number) { this.fore = this.clut.index([r >> 8, g >> 8, b >> 8]); }
  rgbBackColor(r: number, g: number, b: number) { this.back = this.clut.index([r >> 8, g >> 8, b >> 8]); }
  penSize(w: number, h: number) { this.pen.w = w; this.pen.h = h; }
  moveTo(x: number, y: number) { this.pen.x = x; this.pen.y = y; }
  move(dx: number, dy: number) { this.pen.x += dx; this.pen.y += dy; }

  private put(lx: number, ly: number, i: number) {
    if (this.clip && (lx < this.clip.left || lx >= this.clip.right || ly < this.clip.top || ly >= this.clip.bottom)) return;
    const x = lx + this.origin.x, y = ly + this.origin.y;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.pixels[y * this.width + x] = i;
  }
  getPixel(lx: number, ly: number): number {
    return this.pixels[(ly + this.origin.y) * this.width + lx + this.origin.x] ?? 0;
  }
  setCPixel(x: number, y: number, index: number) { this.put(x, y, index < 0 ? this.fore : index); }

  paintRect(r: Rect) { for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) this.put(x, y, this.fore); }
  eraseRect(r: Rect) { for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) this.put(x, y, this.back); }
  invertRect(r: Rect) {
    for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) this.put(x, y, this.getPixel(x, y) ^ 0xff);
  }
  frameRect(r: Rect) {
    const { w, h } = this.pen;
    this.paintRect(rect(r.left, r.top, r.right, Math.min(r.bottom, r.top + h)));
    this.paintRect(rect(r.left, Math.max(r.top, r.bottom - h), r.right, r.bottom));
    this.paintRect(rect(r.left, r.top, Math.min(r.right, r.left + w), r.bottom));
    this.paintRect(rect(Math.max(r.left, r.right - w), r.top, r.right, r.bottom));
  }
  lineTo(x1: number, y1: number) {
    let x0 = this.pen.x, y0 = this.pen.y;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.paintRect(rect(x0, y0, x0 + this.pen.w, y0 + this.pen.h));
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    this.pen.x = x1; this.pen.y = y1;
  }
  frameRoundRect(r: Rect, ow: number, oh: number) {
    // QuickDraw oval corners: for each row of a corner, the frame spans to the oval's edge.
    const rx = ow / 2, ry = oh / 2;
    for (let y = r.top; y < r.bottom; y++) {
      const dyTop = y - r.top, dyBot = r.bottom - 1 - y;
      const dy = Math.min(dyTop, dyBot);
      let inset = 0;
      if (dy < ry) {
        const t = (ry - dy - 0.5) / ry;
        inset = Math.round(rx - rx * Math.sqrt(Math.max(0, 1 - t * t)));
      }
      const l = r.left + inset, rr = r.right - 1 - inset;
      const edgeRow = dy < this.pen.h;
      if (edgeRow) this.paintRect(rect(l, y, rr + 1, y + 1));
      else { this.paintRect(rect(l, y, l + this.pen.w, y + 1)); this.paintRect(rect(rr - this.pen.w + 1, y, rr + 1, y + 1)); }
    }
  }
  copyBits(src: Bitmap, s: Rect, d: Rect, mode: CopyMode) {
    const sw = s.right - s.left, sh = s.bottom - s.top, dw = d.right - d.left, dh = d.bottom - d.top;
    const backRgb = this.clut.rgb(this.back);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const sx = s.left + Math.trunc((x * sw) / dw), sy = s.top + Math.trunc((y * sh) / dh);
      const o = (sy * src.width + sx) * 4;
      if (src.rgba[o + 3] === 0) continue;
      const c: [number, number, number] = [src.rgba[o]!, src.rgba[o + 1]!, src.rgba[o + 2]!];
      if (mode === 'transparent' && c[0] === backRgb[0] && c[1] === backRgb[1] && c[2] === backRgb[2]) continue;
      if (mode === 'or') { if (c[0] === 0) this.put(d.left + x, d.top + y, this.fore); continue; }
      this.put(d.left + x, d.top + y, this.clut.index(c));
    }
  }
  drawPicture(id: number, x: number, y: number) {
    const b = this.pictures(id);
    this.copyBits(b, rect(0, 0, b.width, b.height), rect(x, y, x + b.width, y + b.height), 'copy');
  }
}
```
Note on `frameRoundRect`: the inset formula is a first approximation. Task 10's golden test
decides. If it disagrees, replace the computed corner with a lifted pixel table, as the step
text above says.

`src/data/assets.ts` (browser):
```ts
import type { RGB } from '../gfx/clut';
import type { Bitmap } from '../gfx/bitmap';
export type ViewRec = { kind: string; cls: string; id: string; v: number; h: number; height: number; width: number; refs: number[] };
export type TxSt = { font: string; size: number; face: number; color: RGB };
export type ScenarioInfo = { file: string; name: string; description: string; cities: number; ruins: number; players: number; sides: { name: string; used: boolean }[] };
export interface Assets {
  pal: RGB[]; strings: Record<string, string[]>; dat: string[]; views: Record<string, ViewRec[]>;
  txst: Record<string, TxSt>; scenarios: ScenarioInfo[];
  pict(id: number): Bitmap; cicn(id: number): Bitmap; font(family: string, size: number): FontData;
}
export type FontData = { meta: any; strike: Bitmap; smooth?: Record<string, Bitmap> };

async function json<T>(url: string): Promise<T> { return (await fetch(url)).json() as Promise<T>; }
async function png(url: string): Promise<Bitmap> {
  const img = new Image(); img.src = url; await img.decode();
  const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  return { width: img.width, height: img.height, rgba: g.getImageData(0, 0, img.width, img.height).data };
}
export async function loadAssets(base = '/assets'): Promise<Assets> {
  const [pal, strings, dat, views, txst, scenarios, manifest] = await Promise.all([
    json<RGB[]>(`${base}/data/pltt1000.json`), json<Record<string, string[]>>(`${base}/data/strings.json`),
    json<string[]>(`${base}/data/dat1000.json`), json<Record<string, ViewRec[]>>(`${base}/data/views.json`),
    json<Record<string, TxSt>>(`${base}/data/txst.json`), json<ScenarioInfo[]>(`${base}/data/scenarios.json`),
    json<{ pict: number[]; cicn: number[]; fonts?: string[] }>(`${base}/manifest.json`),
  ]);
  const picts = new Map<number, Bitmap>(), cicns = new Map<number, Bitmap>(), fonts = new Map<string, FontData>();
  await Promise.all(manifest.pict.map(async id => picts.set(id, await png(`${base}/pict/${id}.png`))));
  await Promise.all(manifest.cicn.map(async id => cicns.set(id, await png(`${base}/cicn/${id}.png`))));
  for (const f of manifest.fonts ?? []) {
    fonts.set(f, { meta: await json(`${base}/fonts/${f}.json`), strike: await png(`${base}/fonts/${f}.png`) });
  }
  const need = <T>(m: Map<any, T>, k: any, what: string) => { const v = m.get(k); if (!v) throw new Error(`missing ${what} ${k}`); return v; };
  return { pal, strings, dat, views, txst, scenarios,
    pict: id => need(picts, id, 'PICT'), cicn: id => need(cicns, id, 'cicn'),
    font: (fam, size) => need(fonts, `${fam}-${size}`, 'font') };
}
```
Extend `tools/fonts.py` (Task 3) so it writes `"fonts": ["Chicago-12", ...]` into `assets/manifest.json`.

`tests/util/loadpng.ts` (Node):
```ts
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import type { Bitmap } from '../../src/gfx/bitmap';
export function loadPng(path: string): Bitmap {
  const p = PNG.sync.read(readFileSync(path));
  return { width: p.width, height: p.height, rgba: new Uint8ClampedArray(p.data) };
}
```
`tests/util/pixdiff.ts`:
```ts
import type { Bitmap } from '../../src/gfx/bitmap';
import type { Rect } from '../../src/gfx/bitmap';
/** Fraction of pixels in `area` (outside `masks`) whose RGB differs by more than `tol` on any channel. */
export function diffFraction(a: Bitmap, b: Bitmap, area: Rect, masks: Rect[] = [], tol = 2): number {
  let n = 0, bad = 0;
  for (let y = area.top; y < area.bottom; y++) for (let x = area.left; x < area.right; x++) {
    if (masks.some(m => x >= m.left && x < m.right && y >= m.top && y < m.bottom)) continue;
    n++;
    const i = (y * a.width + x) * 4, j = (y * b.width + x) * 4;
    if (Math.abs(a.rgba[i]! - b.rgba[j]!) > tol || Math.abs(a.rgba[i + 1]! - b.rgba[j + 1]!) > tol || Math.abs(a.rgba[i + 2]! - b.rgba[j + 2]!) > tol) bad++;
  }
  return n ? bad / n : 0;
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/port.test.ts`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git add src/gfx src/data tests
git commit -m "gfx: Port framebuffer with QuickDraw primitives, copyBits modes, pictures; asset loader"
```

---

### Task 6: Text: bitmap strikes, bold, and captured smoothed system font

**Files:**
- Create: `src/gfx/text.ts`, `tests/unit/text.test.ts`, `tools/glyphcap/README.md`, `tools/glyphcap/slice.py`
- Modify (reference repo, dev-only): `$DEC/src/main.c`. Add a `DEV_GLYPH_SHEET` flag (default 0) that draws the glyph sheet described below at launch and waits for a click.

**Interfaces:**
- Consumes: `Port`, `Bitmap`, `Assets.font`.
- Produces:
  - `class TextState { family: string; size: number; face: number /* 0 plain, 1 bold */ }` set on the Port as `port.textFont(family)`, `port.textSize(n)`, `port.textFace(f)`.
  - `port.drawString(s: string): void` draws at the pen (baseline) in the fore colour (srcOr) and advances the pen.
  - `port.stringWidth(s: string): number`
  - `port.fontInfo(): { ascent: number; descent: number; leading: number; widMax: number }`
  - Smoothed glyph sets: `assets/fonts/smooth/<Family>-<size>-<fg>-<bg>.png + .json`, used by `drawString` when the current (family, size, fore, back) has a captured set. Families: `Charcoal` (the system font). Pairs used in M1: black on white (picker list, popup) and black on menu grey (menu bar).

QuickDraw text rules:
- Glyph `c` is drawn with its strike columns `[x, x+w)` placed at `penX + offset`, rows
  `[baseline - ascent, baseline + descent)`. The pen advances by `advance`.
- **Bold** (face 1) draws each glyph twice, at `+0` and `+1` px, and advances by `advance + 1`.
- Characters outside the font use the font's missing-glyph (the entry at `lastChar + 1`).
- Strings are Mac Roman. JS strings from assets are already decoded; encode them back to Mac
  Roman bytes for glyph lookup with a 128-entry table (`src/gfx/macroman.ts`).

Smoothed system font (Review Focus 3): Mac OS 8.6 anti-aliases Charcoal. Instead of
re-implementing Apple's rasteriser, capture what the Mac draws:
1. In `$DEC/src/main.c`, under `#if DEV_GLYPH_SHEET`, draw a 16×14 grid (chars 0x20–0xFF), cell
   32×24, one sheet per (font, size, fg, bg) pair, each glyph drawn alone with `DrawChar` at
   cell (x+8, y+18) after `EraseRect` with the bg colour. Also draw a row of `CharWidth` values
   as small Geneva 9 numbers under each glyph, and save them to a log with the remake's
   existing dev logger.
2. Build and launch the remake on emulator port 3202 (`WL_PORT=3202 $DEC/tools/infinitemac/devloop/relaunch_remake.sh`), take `wl.sh shot glyphs_<pair>`.
3. `tools/glyphcap/slice.py <shot.png> <family> <size> <fg> <bg>` crops each cell's ink box
   (pixels ≠ bg), records its x offset from the pen and the advance, and writes the PNG + JSON.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, test } from 'vitest';
import { Clut } from '../../src/gfx/clut';
import { Port } from '../../src/gfx/port';
import { attachFonts } from '../../src/gfx/text';
import { loadFontFs } from '../util/loadpng';

const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);

describe('text', () => {
  const p = new Port(200, 40, new Clut(pal));
  attachFonts(p, (fam, size) => loadFontFs('assets/fonts', fam, size));
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);

  test('stringWidth sums advances', () => {
    expect(p.stringWidth(' ')).toBe(4);
    expect(p.stringWidth('  ')).toBe(8);
  });
  test('bold adds one pixel per glyph', () => {
    const plain = p.stringWidth('Begin Game');
    p.textFace(1); expect(p.stringWidth('Begin Game')).toBe(plain + 10); p.textFace(0);
  });
  test('drawString advances the pen and inks pixels', () => {
    p.foreIndex(0); p.backIndex(255); p.moveTo(2, 20); p.drawString('A');
    let ink = 0; for (let y = 0; y < 40; y++) for (let x = 0; x < 20; x++) if (p.getPixel(x, y) === 0) ink++;
    expect(ink).toBeGreaterThan(5);
  });
});
```
Add `loadFontFs(dir, family, size)` to `tests/util/loadpng.ts`: it reads the JSON and the PNG
and returns `FontData`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/text.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement src/gfx/macroman.ts and src/gfx/text.ts**

`macroman.ts`: a 128-entry array mapping bytes 0x80–0xFF to Unicode code points (standard Mac
Roman table; for example 0xC9 = '…' U+2026, 0xD2/0xD3 = curly double quotes), plus
`toMacRoman(s: string): number[]`.

`text.ts`:
```ts
import type { Port } from './port';
import type { FontData } from '../data/assets';
import { toMacRoman } from './macroman';

type FontSource = (family: string, size: number) => FontData;
declare module './port' {
  interface Port {
    textFont(f: string): void; textSize(n: number): void; textFace(f: number): void;
    drawString(s: string): void; stringWidth(s: string): number;
    fontInfo(): { ascent: number; descent: number; leading: number; widMax: number };
  }
}

export function attachFonts(port: Port, fonts: FontSource) {
  const st = { family: 'Chicago', size: 12, face: 0 };
  const cur = () => fonts(st.family, st.size);
  port.textFont = f => { st.family = f; };
  port.textSize = n => { st.size = n; };
  port.textFace = f => { st.face = f; };
  port.fontInfo = () => { const m = cur().meta; return { ascent: m.ascent, descent: m.descent, leading: m.leading, widMax: m.widMax }; };
  const glyph = (f: FontData, c: number) => f.meta.glyphs[String(c)] ?? f.meta.glyphs[String(f.meta.lastChar + 1)];
  port.stringWidth = s => {
    const f = cur(); let w = 0;
    for (const c of toMacRoman(s)) { const g = glyph(f, c); if (g) w += g.advance + (st.face & 1 ? 1 : 0); }
    return w;
  };
  port.drawString = s => {
    const f = cur(); const m = f.meta;
    const smooth = (port as any).smoothSet?.(st.family, st.size) as FontData | undefined;
    for (const c of toMacRoman(s)) {
      const g = glyph(f, c); if (!g) continue;
      const { x: penX, y: baseline } = (port as any).penPos();
      if (smooth && smooth.smooth?.[String(c)]) {
        const b = smooth.smooth[String(c)]!; const sg = smooth.meta.glyphs[String(c)];
        port.copyBits(b, { left: 0, top: 0, right: b.width, bottom: b.height },
          { left: penX + sg.dx, top: baseline + sg.dy, right: penX + sg.dx + b.width, bottom: baseline + sg.dy + b.height }, 'transparent');
      } else {
        const passes = st.face & 1 ? [0, 1] : [0];
        for (const dx of passes) {
          port.copyBits(f.strike, { left: g.x, top: 0, right: g.x + g.w, bottom: m.fRectHeight },
            { left: penX + g.offset + dx, top: baseline - m.ascent, right: penX + g.offset + dx + g.w, bottom: baseline - m.ascent + m.fRectHeight }, 'or');
        }
      }
      port.move(g.advance + (st.face & 1 ? 1 : 0), 0);
    }
  };
}
```
Add `penPos(): {x:number,y:number}` to `Port` (returns the pen) and `smoothSet?:` as an optional
hook installed by `ui/app.ts` from the captured sets. Captured glyphs are stored on a key-colour
background (magenta), and `copyBits(..., 'transparent')` is called with back set to magenta for
that blit. Implement this by saving and restoring the back index around the blit, using
`clut.index([255,0,255])` only if magenta is in the CLUT. Otherwise add an `'alphaKey'` mode to
`copyBits` that skips pixels with alpha 0. Prefer `'alphaKey'`: write the captured PNGs with
alpha 0 outside the ink.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/text.test.ts`
Expected: 3 passed.

- [ ] **Step 5: Capture the smoothed Charcoal 12 sets**

Follow `tools/glyphcap/README.md` (write it from the three numbered steps above). Pairs:
black on white (0xFFFF), and black on the menu-bar grey (sample it from the original's menu bar
in `$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png` at (300,10), then map it back
through the inverse gamma to its palette entry). Commit the generated PNG/JSON under
`assets/fonts/smooth/`.

- [ ] **Step 6: Commit**

```bash
git add src/gfx tests tools/glyphcap assets/fonts/smooth
git commit -m "gfx: bitmap text with bold, Mac Roman, and captured smoothed system-font glyphs"
```
Commit the `DEV_GLYPH_SHEET` change in `$DEC` separately, with the flag left at 0.

---

### Task 7: MacApp 3D controls

Transliterate the C remake's control drawing into `src/gfx/controls.ts`, one function per C
function, with the same names in camelCase. Each QuickDraw call maps 1:1:
`RGBForeColor(&c)` → `p.rgbForeColor(c.r, c.g, c.b)`, `MoveTo/LineTo/PenSize/PaintRect/FrameRect/InsetRect/SetRect`
→ Port methods / `rect` / `insetRect`, `TextFont(IlluriaFont())` → `p.textFont('Illuria')`,
`GetFontInfo(&fi)` → `p.fontInfo()`, `DrawString(s)` → `p.drawString(s)`,
`SetCPixel(x,y,&c)` with palette art → `p.setCPixel(x, y, index)`.

**Files:**
- Create: `src/gfx/controls.ts`, `src/gfx/art.ts`, `tests/unit/controls.test.ts`, `tests/golden/README.md`, `tests/golden/*.png`

**Interfaces:**
- Consumes: Port + text (Tasks 5, 6).
- Produces (all take local coordinates):
  - `frameT3DOutline(p, L, T, R, B)` (main.c:5831)
  - `drawT3DBevel(p, r)` (main.c:5869)
  - `drawT3DButton(p, r, label)` (main.c:5852)
  - `drawT3DDisabledFace(p, r)` (main.c:5842), `drawT3DButtonDisabled(p, r, label)` (find with `grep -n "^static void DrawT3DButtonDisabled" $DEC/src/main.c`)
  - `drawEmbossedStringIn(p, s, x, baseline, fg: [r16,g16,b16], darkV, lightV)` (main.c:7053)
  - `drawEmbossedString(p, s, x, baseline, fg)` (main.c:7072)
  - `drawT3DClusterColor(p, v, title, col)` / `drawT3DCluster(p, v, title)` (main.c:7095-7146)
  - `drawSunkenTextColor(p, v, s, family, size, just, fg)` / `drawSunkenText(...)` (main.c:7149-7170)
  - `drawPaletteArt(p, art: number[][], x, y)`, `drawT3DRadio(p, left, top, on)` (main.c:7175-7262, art tables `kRadioOff`/`kRadioOn` → `art.ts`)
  - `drawT3DCheckBox(p, left, top, on)` (main.c:7212)
  - `drawT3DPopup(p, left, top, item)` (main.c:7235; `kPopupArt` from `$DEC/src/include/mac_ui_art.h` → `art.ts`)
  - `drawDefaultRing(p, r)`: the 3px black round-rect ring around a default button
    (`FrameRoundRect(&ring,16,16)` with `PenSize(3,3)`, main.c around 6417 and ShowCityVictory).
- Colour constants: `CREAM = [0xFFFF,0xFFFF,0xCCCC]`, `BLACK = [0,0,0]`.

- [ ] **Step 1: Make the golden crops**

`tests/golden/README.md` explains the source of each crop. Run once:
```bash
uv run --with pillow python - <<'EOF'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'screens_fixorig_02_picker.png').convert('RGB').save('tests/golden/picker_full.png')
Image.open(S+'screens_fixorig_11_setup.png').convert('RGB').save('tests/golden/setup_full.png')
EOF
```
The picker window content is at screen (271,213), 480×360 (main.c:6241-6247). The setup
window content is centred: `left = (1024 - (353+2))/2`, `top = mbar + (768 - mbar - (286+2))/2`
with `mbar = 20` (main.c:7504). Compute both from those formulas in a helper
`tests/util/geom.ts` and use them in every test (no hard-coded duplicates).

- [ ] **Step 2: Write the failing tests**

Each test renders one control on a Port the size of the window, with the window's background
PICT drawn first (marble 1001 for setup, 3000 for the picker). It presents the result through
the gamma LUT and compares the control's rect against the same rect of the golden image.
```ts
import { describe, expect, test } from 'vitest';
import { setupHarness } from '../util/harness';
import { drawT3DButton, drawT3DCluster, drawT3DRadio, drawT3DCheckBox, drawT3DPopup, drawSunkenText, drawDefaultRing } from '../../src/gfx/controls';
import { rect } from '../../src/gfx/bitmap';

describe('3D controls vs the original (Game Setup, View 3024)', () => {
  const h = setupHarness('setup');  // Port at the setup window, marble drawn, fonts attached
  test('More Choices button', () => {
    const r = rect(13, 252, 13 + 132, 252 + 21);
    drawT3DButton(h.port, r, h.str(3010, 'More Choices'));   // label source: see Task 11
    expect(h.diff(r)).toBeLessThanOrEqual(0.005);
  });
  test('Side to play cluster frame and title', () => {
    const r = rect(9, 48, 9 + 162, 48 + 166);
    drawT3DCluster(h.port, r, h.strings['3020']![10]!);       // STR# 3020 #11 "Side to play"
    expect(h.diff(rect(r.left, r.top, r.right, r.top + 20))).toBeLessThanOrEqual(0.005);
  });
  test('Computer level radio, on and off', () => {
    drawT3DRadio(h.port, 179 + 14, 48 + 20, true);
    drawT3DRadio(h.port, 179 + 14, 48 + 37, false);
    expect(h.diff(rect(179 + 14, 48 + 20, 179 + 30, 48 + 53))).toBeLessThanOrEqual(0.005);
  });
  test('Options popup', () => {
    drawT3DPopup(h.port, 179 + 16, 132 + 20, 'Beginner');
    expect(h.diff(rect(195, 152, 195 + 132, 152 + 19))).toBeLessThanOrEqual(0.005);
  });
  test('I am the Greatest checkbox (off)', () => {
    drawT3DCheckBox(h.port, 179 + 14, 132 + 80, false);
    expect(h.diff(rect(193, 212, 193 + 16, 212 + 16))).toBeLessThanOrEqual(0.005);
  });
  test('Begin Game with default ring', () => {
    const r = rect(204, 248, 204 + 140, 248 + 29);
    drawDefaultRing(h.port, r);
    drawT3DButton(h.port, rect(208, 252, 340, 273), 'Begin Game');
    expect(h.diff(r)).toBeLessThanOrEqual(0.005);
  });
  test('Title "Game setup" sunken Illuria 36', () => {
    const r = rect(0, 8, 353, 48);
    drawSunkenText(h.port, r, 'Game setup', 'Illuria', 36, 1);
    expect(h.diff(r)).toBeLessThanOrEqual(0.005);
  });
});
```
`tests/util/harness.ts` builds the Port (window size, origin 0), loads assets from disk
(`loadAssetsFs('assets')`, a Node twin of `loadAssets` reading files with pngjs), attaches
fonts, draws the window's background, and exposes `diff(r)`. `diff(r)` presents the Port to RGB
with `displayLut()` and calls `diffFraction` against the golden crop offset by the window's
screen position, masking the mouse cursor (setup shot: the cursor's 11×16 box at screen
(367,320); picker: (358,411)). Before the tests, check the label strings against the C remake's
`ViewString(s, 3010, 20, "\pGame setup")` calls (main.c:7537-7560) and use the same STR# ids
and indices.

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/controls.test.ts`
Expected: FAIL (controls.ts missing).

- [ ] **Step 4: Transliterate**

Port the C functions listed under Interfaces into `controls.ts` and the art tables into
`art.ts`. Keep every comment that records a measurement. Example of the expected style (from
main.c:5831-5900):
```ts
import type { Port } from './port';
import { rect, Rect } from './bitmap';
type C16 = [number, number, number];
const fg = (p: Port, c: C16) => p.rgbForeColor(c[0], c[1], c[2]);
const line = (p: Port, x0: number, y0: number, x1: number, y1: number) => { p.moveTo(x0, y0); p.lineTo(x1, y1); };

// main.c:5831 FrameT3DOutline — the cut-corner outline shared by enabled and disabled buttons.
export function frameT3DOutline(p: Port, L: number, T: number, R: number, B: number) {
  line(p, L + 3, T, R - 4, T); line(p, L + 3, B - 1, R - 4, B - 1);
  line(p, L + 1, T + 1, L + 2, T + 1); line(p, R - 3, T + 1, R - 2, T + 1);
  line(p, L + 1, B - 2, L + 2, B - 2); line(p, R - 3, B - 2, R - 2, B - 2);
  line(p, L + 1, T + 2, L + 1, T + 2); line(p, R - 2, T + 2, R - 2, T + 2);
  line(p, L + 1, B - 3, L + 1, B - 3); line(p, R - 2, B - 3, R - 2, B - 3);
  line(p, L, T + 3, L, B - 4); line(p, R - 1, T + 3, R - 1, B - 4);
}

// main.c:5869 DrawT3DBevel
export function drawT3DBevel(p: Port, r: Rect) {
  const { left: L, top: T, right: R, bottom: B } = r;
  fg(p, [0xbbbb, 0xbbbb, 0xbbbb]); p.paintRect(rect(L + 1, T + 1, R - 1, B - 1));
  fg(p, [0, 0, 0]); frameT3DOutline(p, L, T, R, B);
  fg(p, [0xffff, 0xffff, 0xffff]); line(p, L + 2, T + 2, R - 4, T + 2); line(p, L + 2, T + 3, L + 2, B - 4);
  fg(p, [0x7777, 0x7777, 0x7777]); line(p, L + 3, B - 3, R - 4, B - 3); line(p, R - 3, T + 3, R - 3, B - 4); line(p, R - 4, B - 4, R - 4, B - 4);
  fg(p, [0x5555, 0x5555, 0x5555]); line(p, L + 3, B - 2, R - 4, B - 2); line(p, R - 2, T + 3, R - 2, B - 4); line(p, R - 3, B - 3, R - 3, B - 3);
  fg(p, [0x8888, 0x8888, 0x8888]); line(p, R - 3, T + 2, R - 3, T + 2); line(p, R - 4, T + 3, R - 4, T + 3); line(p, L + 3, B - 4, L + 3, B - 4); line(p, L + 2, B - 3, L + 2, B - 3);
  fg(p, [0, 0, 0]);
}

// main.c:5852 DrawT3DButton — Chicago 12 label centred, baseline mid+3 (measured).
export function drawT3DButton(p: Port, r: Rect, label: string) {
  drawT3DBevel(p, r);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  const w = p.stringWidth(label);
  const x = Math.trunc((r.left + r.right - w + 1) / 2) - 1;
  drawEmbossedStringIn(p, label, x, Math.trunc((r.top + r.bottom) / 2) + 3, [0, 0, 0], 0x8888, 0xdddd);
}
```
C integer division truncates toward zero: always use `Math.trunc(a / b)` where the C code
divides `short`s.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/controls.test.ts`
Expected: 7 passed. For a failure, write the three crops (golden, ours, diff) to
`tests/out/` with a small helper, look at them, and fix the transliteration or the Port
primitive. Do not loosen the threshold.

- [ ] **Step 6: Commit**

```bash
git add src/gfx tests
git commit -m "gfx: MacApp 3D controls transliterated from the C remake, golden-tested"
```

---

### Task 8: Menu bar

**Files:**
- Create: `src/ui/menubar.ts`, `tests/unit/menubar.test.ts`
- Modify: `tools/convert.py` (also emit `menus.json` from the app's MBAR/MENU/CMNU)

**Interfaces:**
- Produces:
  - `assets/data/menus.json`: `[ { "id": 129, "title": "File", "items": [ { "text": "New", "key": "N", "enabled": true }, ... ] }, ... ]` in MBAR order. The Apple menu is excluded.
  - `class MenuBar { constructor(menus: MenuDef[]); draw(p: Port): void; setEnabled(menuId: number, enabled: boolean): void; hitTitle(x: number): number | null }`
  - The bar is 20 px high, full width, and drawn with the Mac OS 8.6 Platinum menu bar look. Titles use the
    smoothed system font (Charcoal 12, captured in Task 6). The title x positions match the
    original: "File" starts where the original's "File" starts. The Apple-menu area, the clock
    and the application menu are left blank (bar background).

- [ ] **Step 1: Extract menus**

In `convert.py`, read `('MBAR', 128)` (int16 count, then menu ids). For each id read
`('CMNU', id)` (MacApp's menu with command numbers) or `('MENU', id)`: standard MENU header
(id, width, height, procID, filler, enableFlags uint32, title Pstring), then items
(Pstring text, icon, key char, mark, style) until a zero-length text. Skip the menu titled with
the Apple character (0x14). Write `menus.json`.

- [ ] **Step 2: Measure the bar from the original**

From `tests/golden/picker_full.png`, rows 0–19: the background grey, the 1-px bottom line, and
each title's left x. Write these as constants at the top of `menubar.ts`, each with a comment
naming the shot and the pixel it came from. Greyed titles (Edit, Orders, Reports, Heroes, View,
History at the picker) are drawn in the disabled grey sampled from the same shot.

- [ ] **Step 3: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { setupHarness } from '../util/harness';
import { MenuBar } from '../../src/ui/menubar';
import { rect } from '../../src/gfx/bitmap';

test('menu bar at the picker matches the original, system parts blanked', () => {
  const h = setupHarness('screen');            // full 1024x768 port
  const mb = new MenuBar(h.menus);
  for (const id of h.menuIdsDisabledAtPicker) mb.setEnabled(id, false);   // File, Game, Help enabled
  mb.draw(h.port);
  const appleArea = rect(0, 0, 40, 20), rightArea = rect(780, 0, 1024, 20);
  expect(h.diff(rect(0, 0, 1024, 20), [appleArea, rightArea])).toBeLessThanOrEqual(0.005);
});
```

- [ ] **Step 4: Run, implement, run**

Run: `npx vitest run tests/unit/menubar.test.ts` (FAIL). Implement `MenuBar.draw` (fill, bottom
line, titles at the measured x positions, enabled or disabled colour). Run again: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ui/menubar.ts tools/convert.py assets/data/menus.json tests
git commit -m "ui: the game's menu bar (titles, enabled state), without Mac OS parts"
```

---

### Task 9: Mac Toolbox Random and setup rules (engine)

**Files:**
- Create: `src/engine/rng.ts`, `src/engine/setup.ts`, `tests/unit/rng.test.ts`, `tests/unit/setup.test.ts`

**Interfaces:**
- Produces:
  - `class MacRandom { seed: number; next(): number /* signed 16-bit like Random() */ }`. Toolbox
    `Random()`: `seed = (seed * 16807) mod (2^31 - 1)` (Park–Miller); the result is the low 16 bits
    as a signed short. If the result would be −32768 (0x8000), Random() returns 0 instead.
    (Confirm against Inside Macintosh: QuickDraw "Random"; the C remake and the original both use
    this trap.)
  - `type Level = 'knight' | 'lord' | 'warlord' | 'off' | 'human'`
  - `interface Options { neutral: 0|1|2; razing: 'always'|'onCapture'|'never'; quests: boolean; viewEnemies: boolean; hiddenMap: boolean; diplomacy: boolean; viewProduction: boolean; intenseCombat: boolean; militaryAdvisor: boolean; quickStart: boolean; randomTurns: boolean }`
  - `const PRESETS: Record<'beginner'|'intermediate'|'advanced', Options>`
    - Beginner = neutral Average(0), razing Always, viewEnemies, viewProduction, militaryAdvisor.
    - Intermediate = neutral Strong(1), razing OnCapture, quests, diplomacy, viewProduction, intenseCombat, militaryAdvisor.
    - Advanced = neutral Active(2), razing Never, quests, hiddenMap, diplomacy, intenseCombat, militaryAdvisor.
    (From the setup audit of the original's View 3021 list. Cross-check with `$DEC/src/main.c`
    preset code: `grep -n "sOptionsPreset" $DEC/src/main.c`.)
  - `matchPreset(o: Options): 'beginner'|'intermediate'|'advanced'|'custom'`
  - `difficultyRating(o: Options, levels: Level[]): number`. PPC `FUN_100584c8` (via main.c `CalcDifficultyRating*`, main.c ~6700-7046):
    - options term = `3*(neutral + diplomacy + quests + hiddenMap) − viewEnemies + (viewProduction ? 0 : 1) + (razing onCapture ? 3 : never ? 6 : 0)`, capped at 20;
    - AI term = over the sides at knight/lord/warlord (levels 0/1/2), `ai = trunc(Σ(level+1)·80 / (3n))`, `ai > 77 → 80`, no AI → 80;
    - rating = options term + AI term.
    Before writing it, read `DifficultyOptionsTerm` and `CalcDifficultyRating` in `$DEC/src/main.c` and transliterate those exactly; they are the audited version.

- [ ] **Step 1: Write the failing tests**

`tests/unit/rng.test.ts`:
```ts
import { expect, test } from 'vitest';
import { MacRandom } from '../../src/engine/rng';
test('Park–Miller sequence from seed 1', () => {
  const r = new MacRandom(1);
  const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
  expect(r.next()).toBe(s16(16807));
  expect(r.next()).toBe(s16(282475249));
  expect(r.next()).toBe(s16(1622650073));
});
```
`tests/unit/setup.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { PRESETS, difficultyRating, matchPreset, type Level } from '../../src/engine/setup';

const eight = (l: Level, n: number): Level[] => [...Array(n).fill('human'), ...Array(8 - n).fill(l)];

describe('difficulty rating (measured on the original)', () => {
  test('Beginner, 1 human vs 7 Knights = 25%', () => { expect(difficultyRating(PRESETS.beginner, eight('knight', 1))).toBe(25); });
  test('Beginner vs Lords = 52%', () => { expect(difficultyRating(PRESETS.beginner, eight('lord', 1))).toBe(52); });
  test('Beginner vs Warlords = 79%', () => { expect(difficultyRating(PRESETS.beginner, eight('warlord', 1))).toBe(79); });
  test('Beginner, all human = 79%', () => { expect(difficultyRating(PRESETS.beginner, Array(8).fill('human'))).toBe(79); });
  test('Beginner + quests vs Warlords = 82%', () => {
    expect(difficultyRating({ ...PRESETS.beginner, quests: true }, eight('warlord', 1))).toBe(82);
  });
});

describe('presets', () => {
  test('each preset matches itself', () => {
    expect(matchPreset(PRESETS.beginner)).toBe('beginner');
    expect(matchPreset(PRESETS.intermediate)).toBe('intermediate');
    expect(matchPreset(PRESETS.advanced)).toBe('advanced');
  });
  test('an edited preset is custom', () => { expect(matchPreset({ ...PRESETS.beginner, hiddenMap: true })).toBe('custom'); });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/rng.test.ts tests/unit/setup.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`rng.ts`:
```ts
// Mac Toolbox Random(): Park–Miller minimal standard, result = low word as a signed short.
export class MacRandom {
  constructor(public seed: number) {}
  next(): number {
    this.seed = Number((BigInt(this.seed) * 16807n) % 2147483647n);
    const v = ((this.seed & 0xffff) << 16) >> 16;
    return v === -32768 ? 0 : v;
  }
}
```
`setup.ts`: transliterate `DifficultyOptionsTerm`, `CalcDifficultyRating` and
`CalcDifficultyRatingSides`, plus the preset tables, from `$DEC/src/main.c`, with the
interfaces above.

- [ ] **Step 4: Run the tests**

Expected: all passed.

- [ ] **Step 5: Commit**

```bash
git add src/engine tests/unit
git commit -m "engine: Mac Random(), setup presets and the original's difficulty rating"
```

---

### Task 10: Scenario picker (View 3000)

**Files:**
- Create: `src/ui/picker.ts`, `src/ui/screen.ts`, `tests/unit/picker.test.ts`

**Interfaces:**
- Consumes: Port, text, controls, Assets, MenuBar.
- Produces:
  - `interface Screen { draw(p: Port): void; mouseDown(x: number, y: number): Promise<void> | void; key(k: string): void; done?: Promise<ScreenResult> }` (screen coordinates)
  - `type ScreenResult = { kind: 'scenario'; index: number } | { kind: 'random' } | { kind: 'setup'; state: SetupState } | { kind: 'cancel' }`
  - `class PickerScreen implements Screen { constructor(a: Assets); selected: number /* default: last = Tutoria */ }`
- Behaviour (from main.c:6215-6500 `ShowScenarioSelection`):
  - Window content 480×360 at (271,213), 1-px black frame (plainDBox), PICT 3000 at the origin.
  - List frame (15,110)-(186,274) white with a black frame; rows 18 px from y=111; icon cicn at (20, rowTop+1); name in the system font 12 at the C remake's x/baseline; the selection is an InvertRect hilite over (16,rowTop)-(170,rowTop+18). The pixel pass found the selection must be the inverted rect over text drawn on white.
  - The scroll bar is inactive when every scenario fits.
  - Info texts in Illuria 17 (TxSt 1011) at the rects listed in main.c ~6385-6410: Name, Description, Cities, Ruins, Players.
  - Buttons 'Rand' (15,292)-(187,312) and 'Star' (11,321)-(191,349) with the default ring around Star.
  - Click a row: select it and redraw. Double-click, Return or Enter, or Star: resolve `{kind:'scenario'}`. Rand: `{kind:'random'}`. Arrow keys move the selection.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { screenHarness } from '../util/harness';
import { PickerScreen } from '../../src/ui/picker';
import { rect } from '../../src/gfx/bitmap';

test('picker with Isles of Sorcery selected matches the original window', () => {
  const h = screenHarness();                         // 1024x768 port + menubar + assets
  const s = new PickerScreen(h.assets);
  s.selected = h.assets.scenarios.findIndex(x => x.name === 'Isles of Sorcery');
  h.drawScreen(s);
  const win = rect(270, 212, 271 + 482, 213 + 362);
  const cursor = rect(358, 411, 358 + 11, 411 + 16);
  expect(h.diffScreen(win, [cursor])).toBeLessThanOrEqual(0.005);
});

test('Return resolves the selected scenario', async () => {
  const h = screenHarness();
  const s = new PickerScreen(h.assets);
  s.key('Enter');
  await expect(s.done).resolves.toEqual({ kind: 'scenario', index: h.assets.scenarios.length - 1 });
});
```
`screenHarness()` returns a 1024×768 port with the backdrop (a solid colour; use the golden
shot's backdrop only in masked areas: the test window rect is all window). `drawScreen` draws the
menu bar then the screen. `diffScreen` compares a screen rect with masks.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/picker.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement src/ui/screen.ts and picker.ts**

Transliterate the drawing half of `ShowScenarioSelection` (main.c:6241-6450) into
`PickerScreen.draw`, and the event half into `mouseDown`/`key`. The `done` promise resolves
once. Keep the C comments that record measurements.

- [ ] **Step 4: Run the tests**

Expected: 2 passed (window ≤0.5%). If the default ring is off, see the frameRoundRect note in Task 5.

- [ ] **Step 5: Commit**

```bash
git add src/ui tests
git commit -m "ui: Scenario picker (View 3000), pixel-matched"
```

---

### Task 11: Game Setup (View 3024)

**Files:**
- Create: `src/ui/setup.ts`, `tests/unit/setupScreen.test.ts`
- Modify: `src/engine/setup.ts` (add `SetupState`)

**Interfaces:**
- Consumes: engine/setup (Task 9), controls (Task 7), Screen (Task 10).
- Produces:
  - `interface SetupState { scenario: number; sides: { name: string; used: boolean; level: Level }[]; selectedSide: number; computerLevel: 'knight'|'lord'|'warlord'; preset: 'beginner'|'intermediate'|'advanced'|'custom'; options: Options; greatest: boolean }`
  - `newSetup(scn: ScenarioInfo): SetupState` (defaults: the first used side human, others knight, Beginner, not Greatest; unused sides 'off').
  - `class SetupScreen implements Screen { constructor(a: Assets, state: SetupState) }`, which resolves `{kind:'setup', state}` on Begin Game or Return, and `{kind:'cancel'}` on Escape. More Choices is out of M1 scope (the button draws and does nothing).
- Behaviour (main.c:7487 `RunEasyGameSetup`, View 3024 records from `views.json`):
  - Window EASY_W×EASY_H (353×286) centred below the menu bar, altDBoxProc frame; marble PICT 1001 as the C remake draws it; title "Game setup" (STR# 3010 #20) sunken Illuria 36 at (0,8)-(353,48).
  - "Side to play" cluster (9,48)-(171,214): per side a shield (TPicCopyView `shiN` at cluster+(v,h), PICT 30024 top-row shield, 16×14) and a radio `sidN` with the side's name (embossed label). Unused sides ("Not used") are dimmed and can't be clicked.
  - "Computer Level" cluster (179,48)-(341,129): three radios Knight/Lord/Warlord (STR# 3020 #13/#14 and #5).
  - "Options" cluster (179,132)-(341,240): popup (Beginner / Intermediate / Advanced / Custom), Edit Options button (draws; M1 does nothing on click), "I am the Greatest" checkbox. Greatest sets the Computer Level to Warlord, as the original does.
  - Sunken "Difficulty Rating NN%" ('diff' at (220,10), 19×162) from `difficultyRating`.
  - Buttons More Choices (13,252)-(145,273), Begin Game (204,248)-(344,277) with the default ring.

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, test } from 'vitest';
import { screenHarness } from '../util/harness';
import { SetupScreen } from '../../src/ui/setup';
import { newSetup } from '../../src/engine/setup';
import { rect } from '../../src/gfx/bitmap';

const erythea = (h: ReturnType<typeof screenHarness>) => h.assets.scenarios.findIndex(s => s.name.startsWith('Erythea'));

test('Game Setup (Erythea defaults) matches the original window', () => {
  const h = screenHarness();
  const st = newSetup(h.assets.scenarios[erythea(h)]!);
  h.drawScreen(new SetupScreen(h.assets, st));
  const win = h.setupWindowRect();   // from tests/util/geom.ts
  expect(h.diffScreen(win, [rect(367, 320, 378, 336)])).toBeLessThanOrEqual(0.005);
});

test('clicking Warlord updates the rating to 79%', () => {
  const h = screenHarness();
  const st = newSetup(h.assets.scenarios[erythea(h)]!);
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  s.mouseDown(w.left + 179 + 14 + 6, w.top + 48 + 54 + 6);     // 'com2' radio
  expect(st.computerLevel).toBe('warlord');
  h.drawScreen(s);
  expect(h.textAt(w.left + 10, w.top + 220, 162, 19)).toContain('79');
});

test('an unused side cannot be selected', () => {
  const h = screenHarness();
  const isles = h.assets.scenarios.findIndex(s => s.name === 'Isles of Sorcery');
  const st = newSetup(h.assets.scenarios[isles]!);
  const unused = st.sides.findIndex(s => !s.used);
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  s.mouseDown(w.left + 9 + 22 + 4, w.top + 48 + 20 + unused * 17 + 6);
  expect(st.selectedSide).not.toBe(unused);
});
```
`h.textAt` is not pixel OCR: implement it as "read the last string drawn by `drawSunkenText` into
that rect". Give `drawSunkenText` an optional debug sink `p.debugText?.push({rect, s})` that the
harness enables.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/setupScreen.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Transliterate `RunEasyGameSetup` (main.c:7487 onward) drawing and click handling into
`SetupScreen`, wired to `SetupState` and `engine/setup.ts`.

- [ ] **Step 4: Run the tests**

Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git add src/ui src/engine tests
git commit -m "ui: Game Setup (View 3024) with the original's rating and side rules, pixel-matched"
```

---

### Task 12: App shell: boot flow, scaling, full screen, input, speed mode

**Files:**
- Create: `src/gfx/present.ts`, `src/ui/app.ts`, `src/ui/speed.ts`, `tests/e2e/flow.spec.ts`, `tests/unit/scale.test.ts`
- Modify: `src/main.ts`

**Interfaces:**
- Produces:
  - `present(p: Port, ctx: CanvasRenderingContext2D, lut: Uint8Array): void` (palette → gamma → ImageData)
  - `fitScale(viewW: number, viewH: number): number`: the largest integer `s ≥ 1` with `1024*s ≤ viewW && 768*s ≤ viewH`
  - `toGame(clientX, clientY, canvasRect: DOMRect, scale: number): {x:number,y:number}` = `trunc((client - rect.left)/scale)`
  - `speed(): 'fast' | 'original'`: development builds are `'fast'` unless `?speed=original`; production builds are always `'original'`
  - `wait(ms: number): Promise<void>`: resolves at once when fast. M1 has no waits, but screens must use this helper from now on.
  - Boot: load assets → picker → (scenario) → setup → (begin) → a placeholder "Game starts here" screen that shows the chosen scenario and setup summary. Random map: same placeholder.
  - Full screen: the `F` key and a small button outside the canvas call `document.documentElement.requestFullscreen()`; rescale on `resize`/`fullscreenchange`.

- [ ] **Step 1: Write the failing unit test**

```ts
import { expect, test } from 'vitest';
import { fitScale, toGame } from '../../src/ui/app';
test('integer scale fits the viewport', () => {
  expect(fitScale(1024, 768)).toBe(1);
  expect(fitScale(2560, 1440)).toBe(1);
  expect(fitScale(3840, 2160)).toBe(2);
  expect(fitScale(800, 600)).toBe(1);
});
test('client coordinates map back through scale and letterbox', () => {
  const r = { left: 100, top: 50 } as DOMRect;
  expect(toGame(100 + 2 * 300 + 1, 50 + 2 * 200 + 1, r, 2)).toEqual({ x: 300, y: 200 });
});
```

- [ ] **Step 2: Run to verify failure, then implement**

Run: `npx vitest run tests/unit/scale.test.ts` (FAIL). Implement `app.ts` (functions above plus
the screen loop: draw the current screen into the Port, then `present`; route
`pointerdown`/`keydown` through `toGame`) and `speed.ts`. Run again: PASS.

- [ ] **Step 3: Write the e2e flow test**

`tests/e2e/flow.spec.ts`:
```ts
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';

async function canvasPng(page: any): Promise<PNG> {
  const data: string = await page.evaluate(() => (document.getElementById('screen') as HTMLCanvasElement).toDataURL('image/png'));
  return PNG.sync.read(Buffer.from(data.split(',')[1]!, 'base64'));
}
function diff(a: PNG, b: PNG, l: number, t: number, r: number, bt: number, masks: number[][] = []) {
  let n = 0, bad = 0;
  for (let y = t; y < bt; y++) for (let x = l; x < r; x++) {
    if (masks.some(([ml, mt, mr, mb]) => x >= ml! && x < mr! && y >= mt! && y < mb!)) continue;
    n++; const i = (y * a.width + x) * 4, j = (y * b.width + x) * 4;
    if ([0, 1, 2].some(k => Math.abs(a.data[i + k]! - b.data[j + k]!) > 2)) bad++;
  }
  return bad / n;
}

test('boot → picker → setup → begin, canvas matches the original at picker and setup', async ({ page }) => {
  await page.goto('/?scale=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const gold = PNG.sync.read(readFileSync('tests/golden/picker_full.png'));
  await page.evaluate(() => (window as any).__wl.selectScenario('Isles of Sorcery'));
  expect(diff(await canvasPng(page), gold, 270, 212, 753, 575, [[358, 411, 369, 427]])).toBeLessThanOrEqual(0.005);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'placeholder');
});

test('clicks land at scale 2 in full screen', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 1600 });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const s = box.width / 1024;
  expect(s).toBe(2);
  // 'Use Selected Scenario' button centre in game coordinates: (271+101, 213+335)
  await page.mouse.click(box.x + (271 + 101) * s, box.y + (213 + 335) * s);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
});
```
Expose `window.__wl = { screen, selectScenario(name) }` in development builds only, for tests.
The full-screen API needs a user gesture, so the second test checks scaling and click mapping at
a large viewport. Full screen itself is checked by hand in Step 5.

- [ ] **Step 4: Run e2e**

Run: `npm run e2e`
Expected: 3 passed (smoke + 2 flow).

- [ ] **Step 5: Manual check**

Run `npm run dev` and open http://localhost:5173. Check:
- the picker shows;
- arrow keys move the selection;
- Enter goes to Setup;
- the Warlord radio changes the rating to 79%;
- Begin Game reaches the placeholder;
- `F` toggles full screen, and clicks still hit the buttons in full screen.

Run `npm run build && npx vite preview` and check that speed mode reports 'original'.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "App shell: boot flow, integer scaling, full screen, input mapping, speed mode"
```

---

## Done when

- `npm test` and `npm run e2e` pass.
- The picker and Game Setup windows are ≤0.5% different from the original's screenshots (cursor masked).
- The menu bar matches outside the blanked Mac OS areas.
- Then run `~/workspace/itpick/push.sh` from your Terminal.
