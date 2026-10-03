# Milestone 2: Map and Turn Flow (Erythea) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start an Erythea game from Game Setup and play turns 1–3 as the original does on
screen: the turn banner, the free turn-1 hero, the turn-1 city production window, the map with
its overview, control and info windows, scrolling, selecting a stack, path preview, moving,
ending the turn (AI turns stubbed) and the next turn's banner. Every screen matches the
original's screenshots to ≤0.5% (cursor, Mac OS parts and random content masked), and every
rule used on the way is transliterated from the C remake with numbers from the original.

**Architecture:** M1's single chain of full-screen `Screen`s becomes a window stack
(`src/ui/wm.ts`: document, floating and modal layers) with pull-down menus and press/drag/
release events. The engine gets its one entry point, `apply(state, command, world) ->
{state, events}` (`src/engine/commands.ts`), with Mac `Random()` state inside `GameState`;
`newGame(world, setup, seed)` builds turn 1 the way the C remake's `GameInit`, `ShowGameSetup`
and the first-turn sequence do. Scenario, map, road, unit-table, hero-name and cursor data are
converted by `tools/convert.py` and parsed in `src/data/`. The in-game windows live in
`src/ui/game/` and read a `GameController`, which owns the state, the UI-only state (selection,
viewport, phase) and plays the engine's events (banner, hero offer, city window, AI progress).

**Tech Stack:** as M1: Node 20+, TypeScript 5 strict, Vite 5, Vitest 2, Playwright 1.4x,
pngjs; Python 3 (Pillow, machfs, python-dotenv, pytest via `uv run --with ...`).

**Spec:** `docs/superpowers/specs/2026-10-02-warlords2-web-design.md` (milestone 2: "Map and turn
flow — Erythea: start, scroll, select, move, end turn; turns 1–3 match the original on
screen"). M1 ledger: `docs/superpowers/2026-10-02-m1-ledger.md` (parked items (a)-(c) and the
final reviewer's recommendations are Tasks 1-5 and 7).

## Global Constraints

- Everything in M1's Global Constraints still holds (private repo; 1024×768 game desktop
  without Mac OS parts; ≤0.5% per screen; `src/engine/` free of DOM, canvas and timers; speed
  mode; source citations `// main.c:<line> <Name>` and/or `// PPC FUN_xxxxxxxx`; no AI
  attribution in commits; integer maths with `Math.trunc` for C division).
- **The engine changes only through `apply()`** (and `newGame()`, which creates the state).
  UI code never writes to `GameState`; it keeps its own UI state (selection, viewport, phase).
  `apply` never mutates its input: it works on `structuredClone(state)`.
- **Randomness lives in the state.** `GameState.rng` is the Mac `qd.randSeed`;
  `random(s)` (`src/engine/rng.ts`) is Toolbox `Random()` on it and counts calls in
  `s.rngCalls`. No `Math.random()` anywhere in `src/engine/` or in any code whose result
  reaches the engine.
- **Reference order.** Rules and their `Random()` call order follow the C remake (milestone 3
  is lockstep with it), except where this plan states a ruling that follows the original
  (each ruling is also an item to mirror into the C remake, listed in the M2 ledger).
- **AI is stubbed in M2.** An AI side's turn runs the engine's start-of-turn processing
  (income, upkeep, production, moves reset) and nothing else: no `Random()` calls, no moves,
  no production choice, no AI hero offers. The UI shows the AI progress strip with the
  original's hold timing. The real AI is milestone 4.
- **Boats are deferred to milestone 3.** The movement core keeps the port/element rules that
  keep land stacks off water (they shape every ground path), but a path step that would board
  or land stops the move before that step. Embarked drawing (sprite 5) is not drawn.
- **Combat is deferred to milestone 3.** A move whose last step is an attack stops in front of
  the target and reports `attackDeferred`; nothing is fought.
- Golden screenshots are copied once into `tests/golden/` (RGB PNG) with a line in
  `tests/golden/README.md` naming the source file and run; tests never read `$DEC` directly.
- In-game goldens mask the Mac OS parts with `inGameMasks()` (`tests/util/masks.ts`, Task 5):
  the Apple-menu area, the clock and application menu, the Control Strip, the desktop around
  the windows, and the mouse cursor.

## Review Focus

1. **Remake vs original disagreements.** Where the research for this plan found the C remake
   differing from the original's screenshots, the plan follows the original and says so:
   a refused move keeps the stack selected (main.c:34447 deselects); `GameInit` runs at Begin
   Game with the chosen options (the remake runs it before Game Setup, main.c:6661); menu
   title states per phase come from the shots (the remake's `AdjustGameMenus` does not set
   them); the AI progress strip is invalidated in the info window (main.c:23580 invalidates
   the control window). Reviewers: check each such ruling is recorded in the M2 ledger as a
   C-remake mirror item.
2. **Unit types are standard ids (= sprite index), stats are little-endian shorts.** DAT 30000
   lists types in another order; `parseUnitTable` reindexes by byte 0. Type 5 is Navy (stripped
   from non-port cities), 10 Catapults, 0x0B Scouts (neutral garrisons), 0x1C Hero.
3. **City slot stats come from the unit table, then jitter.** The SCN city record's own
   turns/strength/move/cost bytes are used only by the starting-unit score. Mirea's Heavy Inf.
   shows Time 2, Cost 5, Strength 3, Move 8 in the original (DAT values) unless jittered.
4. **The view origin is in pixels.** Mirea (86,8) centres to origin (3072,0) (`tile*40+20 −
   776/2`, clamped). Every screen-to-tile test depends on it; scroll bars may still be in tiles
   (Task 5 decides from the golden).
5. **Pixel tests depend on random content.** The hero name is random in the original; window
   goldens are drawn from states whose random fields are set to the shot's values (documented
   per test). The e2e replay uses a seed whose turn-1 Sirian hero offer is male.
6. **`apply` purity and cost.** `structuredClone` on every command must stay cheap: map data
   that never changes lives in `World`, not `GameState`.

---

## File Structure

New and changed files (M1 files not listed are unchanged):

```
warlords2-web/
  package.json                 + test:tools, test:all (Task 1)
  tools/
    convert.py                 --out; scenario/terrain/items binaries, cursors (Tasks 1, 6)
    fonts.py                   --out (Task 1)
    liftart.py                 golden rect -> pltt-index art table (Task 4)
    mac/crsrdec.py             'crsr' -> RGBA + hotspot (Task 6)
    test_convert.py, test_fonts.py   temp-dir output compared with committed assets (Tasks 1, 6)
  assets/
    scenarios/<slug>/{SCN,MAP,RD}.bin, terrain/Grasslands/DAT*.bin, data/DAT1011.bin,
    cursors/<id>.png, data/cursors.json                                     (Task 6)
  src/
    data/
      assets.ts                bin(), scenarioDir(), cursor() (Task 6)
      scenario.ts              SCN/MAP/RD readers (Task 6)
      units.ts                 unit table (by standard id), hero names, item defs (Task 6)
      world.ts                 World = the read-only game data (Task 6)
    engine/
      rng.ts                   + random/rnd/rollDie on the state (Task 7)
      state.ts                 GameState, Army, City, Player, HeroOffer (Task 7, + fightOrder Task 8)
      registry.ts              command handler registry (Task 7)
      commands.ts              Command, GameEvent, apply() (Task 7)
      setup.ts                 + applySetup / SetupCommand (Task 7)
      init.ts                  newGame: GameInit + setup write + slot jitter + turn 1 (Task 8)
      turnstart.ts             ProcessStartOfTurn, M2 subset (Task 8)
      fog.ts                   fog bits and reveals (Task 8)
      armies.ts                record helpers (Task 8)
      heroes.ts                hero offers (free Task 8, paid Task 10), answerHero
      production.ts            setProduction (Task 8)
      stack.ts                 stack lead, stack slots, checks, Next Group (Task 9)
      move.ts                  flag grid, search, trace, execute; move/step/... handlers (Task 9)
      turn.ts                  endTurn / AdvanceToNextPlayer (Task 10)
      ai.ts                    the AI stub (Task 10; milestone 4 replaces it)
    gfx/
      gameport.ts              makeGamePort, presentRgba (Task 2)
      platinum.ts              Mac OS 8.6 art lifted from the original: menus, windows, soft shadow (Tasks 4, 5, 16)
      chrome.ts                document/windoid frames, scroll bars, grow box, altDBox, soft shadow (Tasks 5, 15, 16)
      sprites.ts               army sprites, small shields, sheet keys (Task 11)
      art.ts                   + path rings (Task 11)
    ui/
      events.ts                Mods, MouseEv, KeyEv (Task 3)
      wm.ts                    WindowManager, Win (Task 3)
      menus.ts                 MenuTracker (Task 4)
      textfield.ts             TextEdit field (Task 16)
      screen.ts                ScreenResult/Done only (Task 3)
      app.ts                   window stack, menus, game start (Tasks 3, 4, 18)
      game/
        layout.ts              window rects at 1024x768 (Task 11)
        controller.ts          GameController, openGameWindows (Tasks 11-14)
        mapwin.ts              map window drawing (Task 11)
        mapinput.ts            map clicks, drags, keys (Task 14)
        cursors.ts             MapCursorType (Task 14)
        overview.ts            overview base and window (Task 12)
        controlwin.ts          button area (Task 13)
        infowin.ts             treasury, stack panel, AI strip (Task 13)
        banner.ts              View 3100 (Task 15)
        herowin.ts             View 3200 (Task 16)
        citywin.ts             Views 3300/3303 (Task 17)
        flow.ts                event playback, end turn, AI holds (Task 18)
        menus.ts               menu titles and commands per phase (Task 18)
    main.ts                    pointer/key events with modifiers, cursors, seed, halo blink (Tasks 3, 14, 18)
  tests/
    golden/*.png               new in-game goldens (Tasks 4, 5, 11-18; README lists source and run)
    scripts/{full_t1_t3,screens2}.json   the original's step scripts (Task 18)
    util/events.ts             ev(), kev() (Task 3)
    util/masks.ts              Mac OS masks, cursorBox (Tasks 5, 11)
    util/game.ts               erythea(), turn1() (Task 8)
    util/gamescreen.ts         in-game golden harness (Tasks 11, 14)
    unit/*.test.ts             per task
    e2e/replay.spec.ts         turns 1-3 replay (Task 18)
```

`$DEC` = `/Users/lucaspick/workspace/itpick/warlords2-decompile` (the C remake and the
original's screenshots in `$DEC/.devloop/shots/3200/`). **Line numbers drift:** `main.c` is
still being changed (it moved by 20-450 lines while this plan was written). The numbers
below are from commit `3b60499` and are only a guide; always find the code by the function
name the plan gives (`grep -n '^static .* FunctionName(' $DEC/src/main.c`) and its PPC/68k
FUN citation, and cite the current line in your code comments.

---

### Task 1: Tool tests in npm, converters write to a chosen directory

Ledger item (c). `tools/convert.py` and `tools/fonts.py` write straight into the committed
`assets/`, and pytest is not part of `npm test`. After this task both tools take `--out DIR`,
the pytest suites convert into a temporary directory and compare the result with the committed
files, and `npm run test:tools` runs them.

**Files:**
- Modify: `tools/convert.py`, `tools/fonts.py`, `tools/test_convert.py`, `tools/test_fonts.py`, `package.json`

**Interfaces:**
- Produces:
  - `python tools/convert.py [--out DIR]` and `python tools/fonts.py [--out DIR] [--require Family:size ...]`. `DIR` defaults to `$WL2_ASSETS_OUT`, else `<repo>/assets`.
  - `npm run test:tools` = `uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools -q`.
  - Task 6 adds converters for scenario and terrain data; they take the same `--out` and get the same "temp dir equals committed" test.

- [ ] **Step 1: Write the failing tests**

Replace the module set-up in `tools/test_convert.py` (keep every existing test function; they
read from `A`, which now points at the temporary output):
```python
import filecmp, json, os, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMMITTED = os.path.join(ROOT, 'assets')
A = tempfile.mkdtemp(prefix='wl2-convert-')
MANIFEST = os.path.join(A, 'manifest.json')

def setup_module(_):
    # convert.py shares manifest.json with fonts.py: plant a foreign key to check it survives
    json.dump({'fonts': ['__probe__']}, open(MANIFEST, 'w'))
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'convert.py'), '--out', A], check=True, cwd=ROOT)

def test_writes_only_into_out_dir():
    assert os.path.exists(os.path.join(A, 'data', 'pltt1000.json'))

def test_output_equals_committed_assets():
    """A converter change must not silently alter the committed assets: regenerate with
    `npm run assets` and commit both together."""
    for f in ('pltt1000', 'strings', 'dat1000', 'views', 'txst', 'scenarios', 'menus'):
        assert open(os.path.join(A, 'data', f'{f}.json'), 'rb').read() == \
               open(os.path.join(COMMITTED, 'data', f'{f}.json'), 'rb').read(), f
    ours, theirs = json.load(open(MANIFEST)), json.load(open(os.path.join(COMMITTED, 'manifest.json')))
    for k in ('pict', 'cicn', 'icon'):
        assert ours[k] == theirs[k], k
    for d, k in (('pict', 'pict'), ('cicn', 'cicn')):
        for i in ours[k]:
            assert filecmp.cmp(os.path.join(A, d, f'{i}.png'), os.path.join(COMMITTED, d, f'{i}.png'), shallow=False), f'{d} {i}'

def test_manifest_keeps_foreign_keys():
    m = json.load(open(MANIFEST))
    assert m['fonts'] == ['__probe__'] and 3000 in m['pict'] and 1001 in m['pict']
```
Delete the old `teardown_module` and the old `test_manifest_keeps_foreign_keys` (replaced
above). In `tools/test_fonts.py`:
```python
import json, os, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = tempfile.mkdtemp(prefix='wl2-fonts-')
F = os.path.join(OUT, 'fonts')
REQUIRED = [('Chicago', 12), ('Geneva', 9), ('Geneva', 10), ('Geneva', 12), ('Illuria', 17), ('Illuria', 24), ('Illuria', 36)]

def setup_module(_):
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'fonts.py'), '--out', OUT], check=True, cwd=ROOT)

def test_output_equals_committed_fonts():
    for fam, size in REQUIRED:
        for ext in ('json', 'png'):
            assert open(os.path.join(F, f'{fam}-{size}.{ext}'), 'rb').read() == \
                   open(os.path.join(ROOT, 'assets', 'fonts', f'{fam}-{size}.{ext}'), 'rb').read(), f'{fam}-{size}.{ext}'
    assert json.load(open(os.path.join(OUT, 'manifest.json')))['fonts'] == sorted(f'{f}-{s}' for f, s in REQUIRED)
```
Keep the three existing font tests (they read `F`). In `test_missing_size_fails_loudly` add
`'--out', OUT` to the command.

- [ ] **Step 2: Run to verify failure**

Run: `uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools -q`
Expected: FAIL (`convert.py: error: unrecognized arguments: --out`).

- [ ] **Step 3: Implement `--out`**

`tools/convert.py`: replace the module constant `OUT = os.path.join(ROOT, 'assets')` with
`OUT = os.path.join(ROOT, 'assets')   # set by main()` and start `main()` with:
```python
def main(argv=None):
    import argparse
    global OUT
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.environ.get('WL2_ASSETS_OUT') or os.path.join(ROOT, 'assets'))
    OUT = ap.parse_args(argv).out
```
(`dump_json` and every `os.path.join(OUT, ...)` already go through `OUT`.)
`tools/fonts.py`: add `ap.add_argument('--out', default=os.environ.get('WL2_ASSETS_OUT') or os.path.join(ROOT, 'assets'))`
and use `args.out` for both `out = os.path.join(args.out, 'fonts')` and
`mpath = os.path.join(args.out, 'manifest.json')`.

`package.json` scripts: add
```json
"test:tools": "uv run --with pytest --with pillow --with machfs --with python-dotenv pytest tools -q",
"test:all": "npm test && npm run test:tools"
```

- [ ] **Step 4: Run the tests**

Run: `npm run test:tools`
Expected: all pass (12 convert + 4 font tests). `git status --short assets` prints nothing:
the run no longer touches the committed assets.

- [ ] **Step 5: Commit**

```bash
git add tools package.json
git commit -m "Tools: --out directory, tool tests in npm (test:tools) compare with committed assets"
```

---

### Task 2: One port factory and one present() for the app and the tests

Ledger item (b) plus the deferred gfx minors. `App` and `tests/util/harness.ts` each build the
Port (CLUT, pictures, fonts, smoothed sets, blend) and each convert palette indices to RGB.
After this task both call `makeGamePort()` and `presentRgba()`.

**Files:**
- Create: `src/gfx/gameport.ts`, `tests/unit/gameport.test.ts`
- Modify: `src/gfx/present.ts`, `src/ui/app.ts`, `tests/util/harness.ts`, `src/gfx/port.ts` (copyBits source clamp), `src/gfx/text.ts` (blend-miss warning), `src/main.ts` (BASE_URL), `index.html` (small-viewport clipping)

**Interfaces:**
- Produces:
  - `makeGamePort(a: Assets, w = 1024, h = 768): Port`: Port with `new Clut(a.pal)`, `pictures = a.pict`, fonts attached, `smoothSet = a.smooth`, `smoothBlend = a.blend`.
  - `presentRgba(p: Port, lut: Uint8Array, area?: Rect): Bitmap`: the port (or `area` of it, in screen coordinates) as RGBA through `lut`.
  - `present(p, ctx, lut)` keeps its signature and uses `presentRgba`.
  - `Port.copyBits` clamps the source rect to the source bitmap (pixels outside are skipped, never read as `undefined`).
  - `text.ts`: a smoothed draw whose fore colour has no blend-table row logs `console.warn('no measured blend for fore', rgb)` once per colour (development builds and tests), then uses the linear fallback as before.
  - `main.ts` loads assets from `` `${import.meta.env.BASE_URL}assets` `` (Vite's base, `/` by default).
  - `index.html`: at a viewport smaller than 1024×768 the canvas is scrollable from its top-left (no clipping of the menu bar).

- [ ] **Step 1: Write the failing tests**

`tests/unit/gameport.test.ts`:
```ts
import { expect, test, vi } from 'vitest';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { displayLut } from '../../src/gfx/clut';
import { rect } from '../../src/gfx/bitmap';
import { testAssets } from '../util/harness';

test('makeGamePort draws pictures and text like the M1 harness port', () => {
  const p = makeGamePort(testAssets());
  p.drawPicture(1001, 0, 0);
  p.textFont('Chicago'); p.textSize(12); p.rgbForeColor(0, 0, 0); p.moveTo(10, 30); p.drawString('Turn 1');
  expect(p.width).toBe(1024);
  const m = testAssets().pict(1001).rgba;
  expect(p.getPixel(0, 0)).toBe(p.clut.color2Index([m[0]!, m[1]!, m[2]!]));
});

test('presentRgba crops an area through the gamma LUT', () => {
  const p = makeGamePort(testAssets(), 8, 8);
  p.rgbForeColor(0xbbbb, 0xbbbb, 0xbbbb); p.paintRect(rect(0, 0, 8, 8));
  const b = presentRgba(p, displayLut(), rect(2, 2, 4, 5));
  expect([b.width, b.height]).toEqual([2, 3]);
  expect(Array.from(b.rgba.slice(0, 4))).toEqual([0xcd, 0xcd, 0xcd, 255]);
});

test('copyBits never reads outside the source bitmap', () => {
  const p = makeGamePort(testAssets(), 8, 8);
  p.foreIndex(7); p.paintRect(rect(0, 0, 8, 8));
  const src = { width: 2, height: 2, rgba: new Uint8ClampedArray(16).fill(255) };
  p.copyBits(src, rect(-2, -2, 4, 4), rect(0, 0, 6, 6), 'copy');
  expect(p.getPixel(0, 0)).toBe(7);           // source (-2,-2) is outside: destination kept
  expect(p.getPixel(2, 2)).toBe(p.clut.index([255, 255, 255]));
});

test('a smoothed draw in an unmeasured fore colour warns once', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const p = makeGamePort(testAssets(), 64, 20);
  p.textFont('Chicago'); p.textSize(12); p.rgbForeColor(0x1212, 0x8888, 0xd0d0);
  p.moveTo(2, 14); p.drawString('ab'); p.moveTo(2, 14); p.drawString('cd');
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/gameport.test.ts`
Expected: FAIL (`Cannot find module '../../src/gfx/gameport'`).

- [ ] **Step 3: Implement**

`src/gfx/gameport.ts`:
```ts
// The one place a game Port is built and turned into RGB: the app (src/ui/app.ts,
// src/gfx/present.ts) and the golden-test harness (tests/util/harness.ts) share it, so
// they cannot drift apart (M1 ledger, final review item 4).
import type { Assets } from '../data/assets';
import { Clut } from './clut';
import { Port } from './port';
import { rect, type Bitmap, type Rect } from './bitmap';
import { attachFonts } from './text';

export function makeGamePort(a: Assets, w = 1024, h = 768): Port {
  const p = new Port(w, h, new Clut(a.pal));
  p.pictures = id => a.pict(id);
  attachFonts(p, a.font);
  p.smoothSet = a.smooth;
  p.smoothBlend = a.blend;
  return p;
}

/** Palette index -> CLUT colour -> display gamma, for `area` (screen coordinates) of the port. */
export function presentRgba(p: Port, lut: Uint8Array, area: Rect = rect(0, 0, p.width, p.height)): Bitmap {
  const w = area.right - area.left, h = area.bottom - area.top;
  const pal = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const c = p.clut.rgb(i);
    pal[i * 3] = lut[c[0]]!; pal[i * 3 + 1] = lut[c[1]]!; pal[i * 3 + 2] = lut[c[2]]!;
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = p.pixels[(area.top + y) * p.width + area.left + x]! * 3, o = (y * w + x) * 4;
    rgba[o] = pal[k]!; rgba[o + 1] = pal[k + 1]!; rgba[o + 2] = pal[k + 2]!; rgba[o + 3] = 255;
  }
  return { width: w, height: h, rgba };
}
```
`src/gfx/present.ts`: keep the cached `ImageData`, fill it with
`cached.img.data.set(presentRgba(p, lut).rgba)` and `putImageData`.

`src/ui/app.ts` constructor: replace the six Port lines with `this.port = makeGamePort(a);`.

`tests/util/harness.ts` `setupHarness`: replace the Port construction with
`const port = makeGamePort(assets, w, h); port.clip = rect(0, 0, w, h);` and the `present`
closure with `() => presentRgba(port, lut)`. Remove the now unused imports.

`src/gfx/port.ts` `copyBits`: after computing `sx, sy` add
`if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;`.

`src/gfx/text.ts` `drawString` (smoothed branch): after `const rows = port.smoothBlend?.(fore);`
add `if (!rows) warnBlendMiss(fore);` with, at module level:
```ts
const warnedFores = new Set<number>();
/** A fore colour with no measured blend row draws through the linear fallback, which can be one
 *  CLUT entry off the Mac (tools/glyphcap README, "Blend table"): say so once per colour. */
function warnBlendMiss(c: RGB) {
  const k = (c[0] << 16) | (c[1] << 8) | c[2];
  if (warnedFores.has(k)) return;
  warnedFores.add(k);
  console.warn('no measured blend for fore', c);
}
```
`src/main.ts`: `const assets = await loadAssets(`${import.meta.env.BASE_URL}assets`);`
(`BASE_URL` ends with `/`).

`index.html` `#wrap`: `position:fixed;inset:0;overflow:auto;display:flex;` and give the
canvas `margin:auto` instead of `align-items/justify-content:center` (flex `margin:auto`
centres when there is room and keeps the top-left reachable when there is not).

- [ ] **Step 4: Run all unit tests**

Run: `npm test`
Expected: all pass, including every M1 golden at its old threshold (the harness now uses the
shared factory; nothing it draws changes).

- [ ] **Step 5: Commit**

```bash
git add src tests index.html
git commit -m "gfx: one game-port factory and presentRgba for app and tests; copyBits source clamp; blend-miss warning; BASE_URL assets"
```

---

### Task 3: Window stack and mouse/keyboard events (replaces the Screen chain)

M1's App shows one full-screen `Screen` at a time and routes only `pointerdown` and `keydown`.
The game needs several windows at once (map, three floating windows, modal dialogs over them),
press/drag/release, modifier keys (Option-drag pans the map, Shift and Command change the map
cursor) and a keyboard owner (the hero-name text field must get `F`). This task adds the window
manager and moves the picker and Game Setup into it as modal windows. Nothing new is drawn.

**Files:**
- Create: `src/ui/wm.ts`, `src/ui/events.ts`, `tests/unit/wm.test.ts`, `tests/util/events.ts`
- Modify: `src/ui/screen.ts` (drop `Screen`, keep `ScreenResult`/`Done`), `src/ui/picker.ts`, `src/ui/setup.ts`, `src/ui/placeholder.ts`, `src/ui/app.ts`, `src/main.ts`, `tests/unit/picker.test.ts`, `tests/unit/setupScreen.test.ts`, `tests/unit/app.test.ts`

**Interfaces:**
- Produces (`src/ui/events.ts`):
  ```ts
  export type Mods = { shift: boolean; option: boolean; command: boolean };
  export const NO_MODS: Mods = { shift: false, option: false, command: false };
  /** Screen coordinates on the 1024x768 desktop; `when` in ms (event time, for double clicks). */
  export type MouseEv = { x: number; y: number; mods: Mods; when: number };
  export type KeyEv = { key: string; repeat: boolean; mods: Mods };
  ```
- Produces (`src/ui/wm.ts`):
  ```ts
  export type Layer = 'document' | 'floating' | 'modal';
  export interface Win {
    readonly name: string;                 // test/debug id: 'picker', 'setup', 'map', 'overview', ...
    readonly layer: Layer;
    /** Whole window on screen, frame and shadow included (hit testing). */
    frame(): Rect;
    /** Draws frame and content in screen coordinates. The WM resets origin/clip around it. */
    draw(p: Port, active: boolean): void;
    mouseDown?(e: MouseEv): void;
    /** `down` = the button is held (a drag that began in this window). */
    mouseMove?(e: MouseEv, down: boolean): void;
    mouseUp?(e: MouseEv): void;
    /** true = handled. */
    key?(e: KeyEv): boolean;
    /** true while a text field in the window owns the keyboard (app hotkeys such as F are off). */
    takesText?(): boolean;
  }
  export class WindowManager {
    onInvalidate: () => void;
    /** Back-to-front: documents, then floating windows, then modals (MacApp floating layer;
     *  main.c:34903 KeepFloatsInFront). Within a layer, the order of add/select. */
    ordered(): Win[];
    add(w: Win): void;
    remove(w: Win): void;
    select(w: Win): void;                  // bring to the front of its layer
    topModal(): Win | null;
    /** The window that takes keys: the top modal, else the front document. */
    active(): Win | null;
    /** Adds `w`, resolves with `done` once it settles, then removes `w`. */
    run<T>(w: Win, done: Promise<T>): Promise<T>;
    draw(p: Port): void;
    /** 'beep' when a modal is up and the press is outside it (the Mac's SysBeep, no action). */
    mouseDown(e: MouseEv): 'beep' | void;
    mouseMove(e: MouseEv): void;
    mouseUp(e: MouseEv): void;
    key(e: KeyEv): boolean;
    takesText(): boolean;
  }
  ```
- `PickerScreen`, `SetupScreen` and `PlaceholderScreen` implement `Win` (`layer: 'modal'`);
  their `mouseDown(x, y)` becomes `mouseDown(e: MouseEv)` and `key(k, info)` becomes
  `key(e: KeyEv): boolean`. Behaviour is unchanged (the one-Enter-per-screen guard stays: a
  window ignores keys until it has been drawn once and ignores repeated Enter/Escape).
- `App` keeps `run()`, `render()`, `screenName`, `drawnName`, `selectScenario()`,
  `selectedScenarioName()`, and gains `mouseDown/mouseMove/mouseUp(e: MouseEv)`,
  `key(e: KeyEv)`, `takesText()` and `readonly wm: WindowManager`.
- `tests/util/events.ts`: `ev(x, y, mods?: Partial<Mods>, when = 0): MouseEv` and
  `kev(key, mods?: Partial<Mods>, repeat = false): KeyEv`.

- [ ] **Step 1: Write the failing tests**

`tests/util/events.ts`:
```ts
import { NO_MODS, type KeyEv, type Mods, type MouseEv } from '../../src/ui/events';
export const ev = (x: number, y: number, mods: Partial<Mods> = {}, when = 0): MouseEv => ({ x, y, mods: { ...NO_MODS, ...mods }, when });
export const kev = (key: string, mods: Partial<Mods> = {}, repeat = false): KeyEv => ({ key, repeat, mods: { ...NO_MODS, ...mods } });
```
`tests/unit/wm.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { WindowManager, type Win, type Layer } from '../../src/ui/wm';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { ev, kev } from '../util/events';

function win(name: string, layer: Layer, r: Rect, log: string[], text = false): Win {
  return {
    name, layer, frame: () => r,
    draw: (_p, active) => log.push(`draw ${name}${active ? '*' : ''}`),
    mouseDown: e => log.push(`down ${name} ${e.x},${e.y}`),
    mouseMove: (e, down) => log.push(`move ${name} ${e.x},${e.y}${down ? ' drag' : ''}`),
    mouseUp: e => log.push(`up ${name} ${e.x},${e.y}`),
    key: e => (log.push(`key ${name} ${e.key}`), true),
    takesText: () => text,
  };
}
const fakePort = { origin: { x: 0, y: 0 }, clip: null } as never;

describe('WindowManager', () => {
  test('draw order: documents, floating, modals; active = top modal else front document', () => {
    const log: string[] = [], wm = new WindowManager();
    const map = win('map', 'document', rect(0, 20, 800, 768), log);
    const over = win('over', 'floating', rect(800, 20, 1024, 350), log);
    wm.add(over); wm.add(map);
    wm.draw(fakePort);
    expect(log).toEqual(['draw map*', 'draw over*']);
    log.length = 0;
    const dlg = win('dlg', 'modal', rect(300, 300, 500, 400), log);
    wm.add(dlg);
    wm.draw(fakePort);
    expect(log).toEqual(['draw map', 'draw over', 'draw dlg*']);
    expect(wm.active()).toBe(dlg);
  });
  test('a drag stays with the window it began in; release goes there too', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.add(win('over', 'floating', rect(800, 20, 1024, 350), log));
    wm.mouseDown(ev(100, 100)); wm.mouseMove(ev(900, 100)); wm.mouseUp(ev(900, 100));
    expect(log).toEqual(['down map 100,100', 'move map 900,100 drag', 'up map 900,100']);
  });
  test('hover moves go to the window under the mouse', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.mouseMove(ev(10, 30));
    expect(log).toEqual(['move map 10,30']);
  });
  test('with a modal up, a press outside it beeps and reaches nobody', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.add(win('dlg', 'modal', rect(300, 300, 500, 400), log));
    expect(wm.mouseDown(ev(10, 30))).toBe('beep');
    expect(log).toEqual([]);
  });
  test('keys go to the active window; takesText follows it', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    expect(wm.takesText()).toBe(false);
    wm.add(win('hero', 'modal', rect(300, 300, 500, 400), log, true));
    wm.key(kev('f'));
    expect(log).toEqual(['key hero f']);
    expect(wm.takesText()).toBe(true);
  });
  test('run() adds the window and removes it when done settles', async () => {
    const log: string[] = [], wm = new WindowManager();
    let finish!: (v: number) => void;
    const p = wm.run(win('dlg', 'modal', rect(0, 0, 10, 10), log), new Promise<number>(r => { finish = r; }));
    expect(wm.topModal()?.name).toBe('dlg');
    finish(7);
    expect(await p).toBe(7);
    expect(wm.topModal()).toBe(null);
  });
});
```
In `tests/unit/picker.test.ts`, `tests/unit/setupScreen.test.ts` and `tests/unit/app.test.ts`
replace `s.mouseDown(x, y)` with `s.mouseDown(ev(x, y))`, `s.key('Enter')` with
`s.key(kev('Enter'))`, `app.key('Enter', { repeat })` with `app.key(kev('Enter', {}, repeat))`
and `app.mouseDown(x, y)` with `app.mouseDown(ev(x, y))`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/wm.test.ts`
Expected: FAIL (`Cannot find module '../../src/ui/wm'`).

- [ ] **Step 3: Implement src/ui/events.ts and src/ui/wm.ts**

```ts
// src/ui/wm.ts — the window list of the 1024x768 desktop: MacApp's document windows, its
// floating-window layer (the overview, control and info windows; main.c:34886 IsFloatWin,
// 34903 KeepFloatsInFront) and modal dialogs (MacApp PoseModally). A press goes to the window
// under it and the drag/release stay with that window (TrackMouse). With a modal up, a press
// outside it only beeps (the Mac's modal filter).
import type { Port } from '../gfx/port';
import type { Rect } from '../gfx/bitmap';
import type { KeyEv, MouseEv } from './events';

export type Layer = 'document' | 'floating' | 'modal';
export interface Win { /* exactly as under Interfaces */ }

const LAYERS: Layer[] = ['document', 'floating', 'modal'];
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class WindowManager {
  onInvalidate: () => void = () => {};
  private wins: Win[] = [];
  private capture: Win | null = null;

  ordered(): Win[] { return LAYERS.flatMap(l => this.wins.filter(w => w.layer === l)); }
  add(w: Win) { this.wins = [...this.wins.filter(x => x !== w), w]; this.onInvalidate(); }
  remove(w: Win) { this.wins = this.wins.filter(x => x !== w); if (this.capture === w) this.capture = null; this.onInvalidate(); }
  select(w: Win) { if (this.wins.includes(w)) this.add(w); }
  topModal(): Win | null { return this.ordered().filter(w => w.layer === 'modal').pop() ?? null; }
  active(): Win | null { return this.topModal() ?? this.ordered().filter(w => w.layer === 'document').pop() ?? null; }
  async run<T>(w: Win, done: Promise<T>): Promise<T> {
    this.add(w);
    try { return await done; } finally { this.remove(w); }
  }
  draw(p: Port) {
    const act = this.active(), modal = this.topModal();
    for (const w of this.ordered()) {
      p.origin = { x: 0, y: 0 }; p.clip = null;
      // floating windows look active unless a modal dialog is up (Mac OS 8 floating layer)
      w.draw(p, w === act || (w.layer === 'floating' && !modal));
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }
  private hit(x: number, y: number): Win | null {
    const o = this.ordered();
    for (let i = o.length - 1; i >= 0; i--) if (inside(o[i]!.frame(), x, y)) return o[i]!;
    return null;
  }
  mouseDown(e: MouseEv): 'beep' | void {
    const modal = this.topModal();
    const w = this.hit(e.x, e.y);
    if (modal && w !== modal) return 'beep';
    if (!w) return;
    if (w.layer === 'document') this.select(w);
    this.capture = w;
    w.mouseDown?.(e);
    this.onInvalidate();
  }
  mouseMove(e: MouseEv) {
    if (this.capture) { this.capture.mouseMove?.(e, true); this.onInvalidate(); return; }
    const modal = this.topModal(), w = this.hit(e.x, e.y);
    if (w && (!modal || w === modal)) w.mouseMove?.(e, false);
  }
  mouseUp(e: MouseEv) {
    const w = this.capture;
    this.capture = null;
    w?.mouseUp?.(e);
    this.onInvalidate();
  }
  key(e: KeyEv): boolean { const r = this.active()?.key?.(e) ?? false; this.onInvalidate(); return r; }
  takesText(): boolean { return this.active()?.takesText?.() ?? false; }
}
```
(`draw` in the test passes a fake port with only `origin`/`clip`; keep `draw` free of other
port calls.)

- [ ] **Step 4: Move the picker, Game Setup and placeholder into the WM**

- `src/ui/screen.ts`: delete the `Screen` interface; keep `ScreenResult` and `Done`.
- `PickerScreen`: add `readonly name = 'picker'; readonly layer = 'modal' as const;` and
  `frame()` = the plainDBox rect `rect(ox - 1, oy - 1, ox + 483, oy + 363)`. `draw(p, _active)`.
  `mouseDown(e: MouseEv)` uses `e.x/e.y`; double-click is not needed (re-click loads, as in M1).
  `key(e: KeyEv): boolean` handles `e.key` as before and returns true for keys it used.
- `SetupScreen`: same, `name = 'setup'`, `frame()` = content plus 1-px frame and 2-px shadow
  `rect(ox - 1, oy - 1, ox + EASY_W + 3, oy + EASY_H + 3)`; the `shown`/repeat guard reads `e.repeat`.
- `PlaceholderScreen`: `name = 'placeholder'`, `frame()` = its framed rect. (Task 18 keeps it for the random-map path only.)
- `App`: `readonly wm = new WindowManager()`; `run()` becomes
  ```ts
  const picker = new PickerScreen(this.a);
  const r = await this.wm.run(picker, picker.done);
  ```
  and the same for setup; `screenName` is the top modal's `name` (`'boot'` before the first).
  `render()`: black desktop, `this.menuBar.draw(p)`, `this.wm.draw(p)`; `drawnName = screenName`.
  `mouseDown/Move/Up(e)` and `key(e)` forward to `wm` (`key` also handles nothing else yet);
  `takesText()` = `wm.takesText()`.
- `src/main.ts`: pointer events → `MouseEv`:
  ```ts
  const mods = (e: MouseEvent | KeyboardEvent): Mods => ({ shift: e.shiftKey, option: e.altKey, command: e.metaKey || e.ctrlKey });
  const at = (e: PointerEvent): MouseEv => ({ ...toGame(e.clientX, e.clientY, canvas.getBoundingClientRect(), scale), mods: mods(e), when: e.timeStamp });
  canvas.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); app.mouseDown(at(e)); });
  canvas.addEventListener('pointermove', e => app.mouseMove(at(e)));
  canvas.addEventListener('pointerup', e => { if (e.button === 0) app.mouseUp(at(e)); });
  ```
  The `keydown` handler no longer drops Option/Command keys (the game has ⌘-key menu
  equivalents, Task 4); it calls `toggleFullScreen()` for `f`/`F` only when
  `!e.metaKey && !e.ctrlKey && !app.takesText()`, then `app.key({ key: e.key, repeat: e.repeat, mods: mods(e) })`,
  and calls `e.preventDefault()` when `app.key` returns true or the key is Enter, Escape,
  Tab, Space, Backspace or an arrow.
  `pointerdown` outside a modal returns `'beep'`: play nothing yet (sound is milestone 5)
  but keep the return value so a later task can hook SysBeep (sound is milestone 5).

- [ ] **Step 5: Run all tests**

Run: `npm test && npm run e2e`
Expected: all pass (new WM tests; M1 picker/setup/app tests with the new event shapes; e2e
flow unchanged).

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "ui: window stack with floating/modal layers, press-drag-release and modifier events; picker and setup are modal windows"
```

---

### Task 4: Pull-down menus

The original's menus are MacApp CMNUs drawn by Mac OS 8.6 (Platinum). The replica draws the
pull-down itself, tracks it with the mouse, sends the chosen command number to the app, and
answers ⌘-key equivalents. The Mac OS Help menu has no items in the replica (its items are Mac
OS parts): clicking it highlights the title and shows nothing.

**Files:**
- Create: `src/ui/menus.ts`, `src/gfx/platinum.ts` (menu art half; Task 5 adds the window half), `tests/unit/menus.test.ts`, `tests/golden/heroes_menu_full.png`, `tools/liftart.py`
- Modify: `src/ui/menubar.ts` (title rects), `src/ui/app.ts`, `tests/golden/README.md`

**Interfaces:**
- Consumes: `MenuBar`, `MenuDef` (`assets/data/menus.json`: `command` numbers, `key`, `style` 64 = Shift), `MouseEv`, `KeyEv`.
- Produces:
  - `MenuBar.titleRect(menuId): Rect` (the highlighted title rect) and `MenuBar.menu(menuId): MenuDef`.
  - `class MenuTracker { constructor(bar: MenuBar, enabled: (command: number) => boolean);`
    `readonly open: { menuId: number; item: number | null } | null;`
    `mouseDown(e: MouseEv): boolean /* true when the press was in the bar (y < 20) */;`
    `mouseMove(e: MouseEv): void; mouseUp(e: MouseEv): number | null /* chosen command */;`
    `keyEquivalent(e: KeyEv): number | null; draw(p: Port): void }`
  - Mac OS 8 tracking: press on a title opens it; dragging highlights enabled items; release on
    an enabled item chooses it. A click (press and release on the title within one title) leaves
    the menu open ("sticky"); the next press chooses or closes.
  - `keyEquivalent`: ⌘ + the item's key (Shift as well when `style & 64`), only for enabled
    items in enabled menus (Mac OS MenuKey).
  - `App.command(cmd: number): void` (dispatch, filled in by later tasks), `App.commandEnabled(cmd): boolean` (Task 18 fills it from the phase table and main.c:31518 AdjustGameMenus; until then: nothing enabled).
  - `src/gfx/platinum.ts` exports `drawMenuTitleHilite(p, r)`, `drawPulldown(p, left, top, items: PulldownItem[], hilite: number | null)` with `PulldownItem = { text: string; key: string; shift: boolean; enabled: boolean; separator: boolean }`, and the art tables `CMD_GLYPH`, `SHIFT_GLYPH` (pltt indices, lifted).

- [ ] **Step 1: Copy the golden and lift the glyph art**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'fg_heroesmenu.png').convert('RGB').save('tests/golden/heroes_menu_full.png')
PY
```
`fg_heroesmenu.png` is Isles of Sorcery with the Heroes menu open: Inspect Heroes… ⇧⌘H and
Hero Levels… ⇧⌘L enabled, Plant Flag ⇧⌘P and Search… ⇧⌘S disabled; the pointer is on the title.

`tools/liftart.py` turns a rect of a golden into a palette-index table, the way the C remake
keeps measured art (main.c `kRadioOn`, src/gfx/art.ts):
```python
"""Lift a rect of an original screenshot into a TS table of pltt 1000 indices.
usage: liftart.py SHOT.png NAME left top right bottom [--key R,G,B]
Each screen colour is mapped back through the display gamma (0.69) to the nearest pltt 1000
entry; pixels equal to --key (the background around the art) become -1 (not drawn)."""
import json, os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
pal = json.load(open(os.path.join(ROOT, 'assets', 'data', 'pltt1000.json')))
g = lambda v: round(255 * (v / 255) ** 0.69)
shown = [tuple(g(c) for c in e) for e in pal]
def nearest(rgb):
    return min(range(256), key=lambda i: sum((a - b) ** 2 for a, b in zip(shown[i], rgb)))
def main():
    shot, name, l, t, r, b = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7])
    key = tuple(map(int, sys.argv[8].split(','))) if len(sys.argv) > 8 and sys.argv[7] == '--key' else None
    im = Image.open(shot).convert('RGB')
    rows = [[-1 if key and im.getpixel((x, y)) == key else nearest(im.getpixel((x, y))) for x in range(l, r)] for y in range(t, b)]
    print(f'/** Lifted from {os.path.basename(shot)} ({l},{t})-({r},{b}) by tools/liftart.py. */')
    print(f'export const {name}: number[][] = {json.dumps(rows)};')
if __name__ == '__main__':
    main()
```
Measured while writing this plan (screen pixels of `heroes_menu_full.png`): the highlighted
title spans x 227-284, rows 1-17 in (84,132,175) with row 18 (0,0,147); the pull-down's black
frame is (227,19)-(402,85) with a 1-2 px black shadow right and below; its background is white
(row 30 = 255: Mac OS 8.6 pull-downs are white, not the bar's 0xDDDD), so enabled items are
Charcoal 12 0000-on-FFFF and disabled ones 7777-on-FFFF (both captured in M1). Measure the item
height, text x and baselines, the key-equivalent column and the ⇧ and ⌘ glyphs of "⇧⌘H"
(zoom a crop as in M1 Task 8). Lift ⇧ and ⌘ with `--key 255,255,255` into
`CMD_GLYPH`/`SHIFT_GLYPH` in `src/gfx/platinum.ts`. Write every measured
number as a named constant with a comment naming the pixel it came from, as `menubar.ts` does.

- [ ] **Step 2: Write the failing tests**

`tests/unit/menus.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { MenuBar } from '../../src/ui/menubar';
import { MenuTracker } from '../../src/ui/menus';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { displayLut } from '../../src/gfx/clut';
import { rect } from '../../src/gfx/bitmap';
import { loadPng } from '../util/loadpng';
import { diffFraction } from '../util/pixdiff';
import { arrowCursorMask, testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

const HEROES = 6, INSPECT = 1600, PLANT = 1601, LEVELS = 1602, SEARCH = 1603;
const enabledInShot = new Set([INSPECT, LEVELS]);

function setup(enabled: (c: number) => boolean = c => enabledInShot.has(c)) {
  const a = testAssets(), p = makeGamePort(a), bar = new MenuBar(a.menus);
  bar.layout(p);
  return { a, p, bar, t: new MenuTracker(bar, enabled) };
}

describe('menu tracking', () => {
  test('press on Heroes, drag to Hero Levels, release chooses it', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    expect(t.mouseDown(ev(r.left + 5, 8))).toBe(true);
    expect(t.open?.menuId).toBe(HEROES);
    t.mouseMove(ev(r.left + 20, 20 + 2 * 16 + 8));   // third row (measure: item height)
    expect(t.mouseUp(ev(r.left + 20, 20 + 2 * 16 + 8))).toBe(LEVELS);
    expect(t.open).toBe(null);
  });
  test('release on a disabled item chooses nothing', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    t.mouseDown(ev(r.left + 5, 8));
    expect(t.mouseUp(ev(r.left + 20, 20 + 1 * 16 + 8))).toBe(null);   // Plant Flag, disabled
  });
  test('a click on a title keeps the menu open; the next click chooses', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    t.mouseDown(ev(r.left + 5, 8));
    expect(t.mouseUp(ev(r.left + 5, 8))).toBe(null);
    expect(t.open?.menuId).toBe(HEROES);
    t.mouseDown(ev(r.left + 20, 20 + 8));
    expect(t.mouseUp(ev(r.left + 20, 20 + 8))).toBe(INSPECT);
  });
  test('the Help menu opens with no items', () => {
    const { bar, t } = setup();
    const help = bar.titleRect(-16490);
    t.mouseDown(ev(help.left + 3, 8));
    expect(t.open?.menuId).toBe(-16490);
    expect(t.mouseUp(ev(help.left + 3, 60))).toBe(null);
  });
  test('Shift-Command-L is Hero Levels; plain Command-L is not', () => {
    const { t } = setup();
    expect(t.keyEquivalent(kev('L', { command: true, shift: true }))).toBe(LEVELS);
    expect(t.keyEquivalent(kev('l', { command: true }))).toBe(null);
    expect(t.keyEquivalent(kev('P', { command: true, shift: true }))).toBe(null);   // disabled
  });
});

test('open Heroes menu matches the original (heroes_menu_full.png)', () => {
  const { p, bar, t } = setup();
  // the bar as in the shot: Edit disabled, the rest enabled
  for (const m of [2, 4, 5, 6, 7, 8, 9]) bar.setEnabled(m, true);
  bar.setEnabled(3, false);
  bar.draw(p);
  const r = bar.titleRect(HEROES);
  t.mouseDown(ev(r.left + 5, 8));
  t.draw(p);
  const gold = loadPng('tests/golden/heroes_menu_full.png');
  const ours = presentRgba(p, displayLut());
  // the highlighted title (227..284, rows 0-18), the pull-down frame (227,19)-(402,85) and its
  // shadow, measured in heroes_menu_full.png; the arrow's tip is at (255,10)
  const area = rect(224, 0, 406, 88);
  expect(diffFraction(ours, gold, area, arrowCursorMask(254, 9))).toBeLessThanOrEqual(0.005);
});
```

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/menus.test.ts`
Expected: FAIL (`Cannot find module '../../src/ui/menus'`).

- [ ] **Step 4: Implement**

`MenuBar`: keep the laid-out `Title`s; `titleRect(id)` returns
`rect(t.x - TITLE_HILITE_PAD_L, 1, t.x + t.width + TITLE_HILITE_PAD_R, MBAR_HEIGHT - 1)` with
the pads measured in Step 1; `menu(id)` returns the `MenuDef` (the Help menu's `items` is `[]`).

`MenuTracker`: items of the open menu are `bar.menu(id).items`; a row is `separator` when
`text === '-'`; `enabled` = menu enabled && `enabled(item.command)`. Row hit: `y` in
`[PULLDOWN_TOP + i*ITEM_H, +ITEM_H)` and `x` inside the pull-down. Sticky rule: if the
release lands on the title the press opened, keep `open` and set `sticky = true`; a later press
outside the bar and the pull-down closes it and returns null. `draw(p)`: when `open`, redraw
that title highlighted (`drawMenuTitleHilite` then the title text in the highlight text colour)
and `drawPulldown` (skip for an empty item list).

Text colours: enabled items black (0000 on DDDD: captured set), disabled 7777 on DDDD
(captured), highlighted items and the highlighted title in white on the selection colour. If
the white-on-highlight text misses the golden by more than the budget, capture
`Charcoal 12 FFFF/<highlight>` with the glyphcap pipeline (tools/glyphcap README §1-3, emulator
port 3202, add the pair to `replay.sh`); do not raise the threshold.

`App`: a `MenuTracker` built with `c => this.commandEnabled(c)`; `mouseDown` offers the press
to the tracker first (bar or open menu) and to `wm` only when the tracker declines;
`mouseMove`/`mouseUp` go to the tracker while it is open; a chosen command calls
`this.command(cmd)`. `key(e)`: with ⌘ held, `tracker.keyEquivalent(e)` first. `render()` draws
the tracker after the windows. Until Task 18, `commandEnabled` returns false for everything
and `command` does nothing.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/menus.test.ts tests/unit/menubar.test.ts tests/unit/app.test.ts`
Expected: all pass; the golden menu crop ≤0.5%.

- [ ] **Step 6: Commit**

```bash
git add src tools/liftart.py tests
git commit -m "ui: pull-down menus with Mac OS 8 tracking and command-key equivalents; Platinum menu art lifted from the original"
```

---

### Task 5: Platinum window chrome: document window, floating windows, scroll bars, grow box

In the original, Mac OS draws the frames: the map window "untitled" is a zoomDocProc document
window in the Platinum appearance, the overview, control and info windows are Infinity Windoid
floaters (the app's WDEF 3, procID 56: 11-px title bar with close and zoom boxes, always shown
active), the scroll bars are the system CDEF and the grow box is DrawGrowIcon (main.c:35700-35790,
9652-9679). The C remake gets all of this from Mac OS, so there is no code to transliterate: the
art is lifted from the original's screenshots and the geometry comes from main.c.

**Files:**
- Create: `src/gfx/chrome.ts` (Task 4 created `src/gfx/platinum.ts` for menu art; this task adds the window art there), `tests/unit/chrome.test.ts`, `tests/golden/map_t1_full.png`, `tests/golden/banner_t1_full.png`, `tests/util/masks.ts`
- Modify: `src/gfx/platinum.ts`, `tests/golden/README.md`

**Interfaces:**
- Produces (`src/gfx/chrome.ts`, all rects in screen coordinates, `content` = the window's content rect):
  - `docFrame(content: Rect): Rect` (the whole structure: frame + title bar), `drawDocWindow(p: Port, content: Rect, title: string, active: boolean): void`
  - `floatFrame(content: Rect): Rect`, `drawFloatWindow(p: Port, content: Rect, active: boolean): void`
  - `drawScrollBar(p: Port, r: Rect, vertical: boolean, s: { value: number; max: number; page: number } | null /* null = inactive: no arrows or thumb */): void`
  - `scrollBarHit(r: Rect, vertical: boolean, s: { value: number; max: number; page: number }, x: number, y: number): 'up' | 'down' | 'pageUp' | 'pageDown' | 'thumb' | null` (up/pageUp = left/page-left for horizontal bars)
  - `drawGrowBox(p: Port, r: Rect, active: boolean): void`
  - `tests/util/masks.ts`: `MAC_OS_MASKS: Rect[]` = the screen areas that are Mac OS in the original and absent in the replica: the Apple menu `(0,0)-(40,20)`, the clock and application menu (measured; narrower than M1's `(780,0)-(1024,20)`), the Control Strip (measured, about `(0,744)-(152,768)`), and the desktop showing between and beside the game windows (right of the map window below the info window). `inGameMasks(cursorAt?: [number, number]): Rect[]` adds the arrow-cursor mask.

Geometry (main.c:35719-35790, measured on the original at 1024×768): map window content
(10,40)-(801,765) (W−223, H−3); overview (797,34)-(1021,346); control window
(797,362)-(1021,476); info window (797,492)-(1021,621). Map window, in its local coordinates
(portRect p = (0,0)-(791,725)): vertical scroll bar `(p.right−15, −1, p.right+1, p.bottom−15+1)`
= (776,−1)-(792,711), horizontal `(199, p.bottom−15, p.right−15+1, p.bottom+1)` =
(199,710)-(777,726) (TURN_VIEW_W 199, main.c:1561-1564, 34954 LayoutMapScrollBars), grow box
`(p.right−15, p.bottom−15, p.right, p.bottom)` = (776,710)-(791,725).

- [ ] **Step 1: Copy the goldens and lift the art**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'full_t1_t3_18_sound_erythea.map.png').convert('RGB').save('tests/golden/map_t1_full.png')
Image.open(S+'full_t1_t3_09_sound_erythea.splash.png').convert('RGB').save('tests/golden/banner_t1_full.png')
PY
```
`map_t1_full.png`: turn 1 after the city window closed, every window active (the floaters
always look active). `banner_t1_full.png`: the turn banner is up, so the map window is inactive
(no ridges, grey title, empty scroll bars) while the floaters stay active.

With `tools/liftart.py` lift, from `map_t1_full.png`: the document close box, zoom box and
collapse box; one ridge row pair of the title bar; the left/right/bottom frame columns; the
windoid title-bar fill (a 2×2 tile of its dotted pattern), its close and zoom boxes; the
scroll-bar arrows (4 directions, active), the thumb with its grip (horizontal and vertical),
the track; the grow box. From `banner_t1_full.png`: the inactive title bar, the inactive
scroll-bar track and the inactive grow box. Measure the title text position ("untitled",
system font 12, bold in the active title as Platinum draws it, centred in the bar, with the
ridges stopping short of the text). Put every table and measured constant in
`src/gfx/platinum.ts` with its source rect in a comment.

- [ ] **Step 2: Write the failing tests**

`tests/unit/chrome.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { drawDocWindow, drawFloatWindow, drawScrollBar, drawGrowBox, docFrame, floatFrame, scrollBarHit } from '../../src/gfx/chrome';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { displayLut } from '../../src/gfx/clut';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { loadPng } from '../util/loadpng';
import { diffFraction } from '../util/pixdiff';
import { testAssets } from '../util/harness';

const MAP = rect(10, 40, 801, 765), OVER = rect(797, 34, 1021, 346), CTRL = rect(797, 362, 1021, 476), INFO = rect(797, 492, 1021, 621);
const VBAR = rect(MAP.left + 791 - 15, MAP.top - 1, MAP.left + 791 + 1, MAP.top + 725 - 14);
const HBAR = rect(MAP.left + 199, MAP.top + 725 - 15, MAP.left + 791 - 14, MAP.top + 725 + 1);
const GROW = rect(MAP.left + 791 - 15, MAP.top + 725 - 15, MAP.left + 791, MAP.top + 725);

function frames(active: boolean, bars: boolean) {
  const p = makeGamePort(testAssets());
  drawDocWindow(p, MAP, 'untitled', active);
  for (const r of [OVER, CTRL, INFO]) drawFloatWindow(p, r, true);
  drawScrollBar(p, VBAR, true, bars ? { value: 0, max: 156 - 17, page: 17 } : null);
  drawScrollBar(p, HBAR, false, bars ? { value: 76, max: 112 - 19, page: 19 } : null);
  drawGrowBox(p, GROW, active);
  return presentRgba(p, displayLut());
}
const minus = (outer: Rect, inner: Rect): Rect[] => [   // the frame band between two rects
  rect(outer.left, outer.top, outer.right, inner.top), rect(outer.left, inner.bottom, outer.right, outer.bottom),
  rect(outer.left, inner.top, inner.left, inner.bottom), rect(inner.right, inner.top, outer.right, inner.bottom)];

describe('Platinum chrome vs the original', () => {
  test('active map window frame and title bar (map_t1_full.png)', () => {
    const ours = frames(true, true), gold = loadPng('tests/golden/map_t1_full.png');
    for (const band of minus(docFrame(MAP), MAP)) expect(diffFraction(ours, gold, band)).toBeLessThanOrEqual(0.005);
  });
  test('floating window frames (map_t1_full.png)', () => {
    const ours = frames(true, true), gold = loadPng('tests/golden/map_t1_full.png');
    for (const w of [OVER, CTRL, INFO]) for (const band of minus(floatFrame(w), w))
      expect(diffFraction(ours, gold, band)).toBeLessThanOrEqual(0.005);
  });
  test('active scroll bars and grow box', () => {
    const ours = frames(true, true), gold = loadPng('tests/golden/map_t1_full.png');
    expect(diffFraction(ours, gold, VBAR)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, HBAR)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, GROW)).toBeLessThanOrEqual(0.005);
  });
  test('inactive map window while the banner is up (banner_t1_full.png)', () => {
    const ours = frames(false, false), gold = loadPng('tests/golden/banner_t1_full.png');
    const title = rect(docFrame(MAP).left, docFrame(MAP).top, docFrame(MAP).right, MAP.top);
    expect(diffFraction(ours, gold, title)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, HBAR)).toBeLessThanOrEqual(0.005);
  });
});

describe('scroll bar hits', () => {
  test('arrows, pages and thumb on the vertical bar', () => {
    const s = { value: 0, max: 139, page: 17 };
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.top + 5)).toBe('up');
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.bottom - 5)).toBe('down');
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.top + 400)).toBe('pageDown');
  });
});
```
Scroll values here are tiles, as the C remake keeps them (main.c:9654-9667; the original's
TScroller works in pixels: the thumb position at value 76/93 must match the golden, which tells
whether the thumb follows tiles or pixels; adjust `drawScrollBar`'s callers, not the test, if
the golden shows pixel units). The turn strip (x 10..209 at the bottom of the map window) is
drawn by Task 11 and is not compared here.

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/chrome.test.ts`
Expected: FAIL (`Cannot find module '../../src/gfx/chrome'`).

- [ ] **Step 4: Implement src/gfx/chrome.ts**

Draw each part from the lifted tables (`drawPaletteArt` from `src/gfx/controls.ts` draws a
table; `-1` cells are skipped) and the measured constants. Title text: `textFont('Charcoal')`,
`textSize(12)`, face bold when active, colour black active / 0x7777-ish grey inactive as
measured, centred in the bar, the ridges cleared around it by the measured margin. Floating
windows: `active` false is never drawn in M2 (the floaters stay active) but keep the parameter.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/chrome.test.ts`
Expected: 5 passed, every band ≤0.5%.

- [ ] **Step 6: Commit**

```bash
git add src/gfx tests
git commit -m "gfx: Platinum document and windoid frames, scroll bars and grow box, lifted from the original"
```

---

### Task 6: Scenario, terrain-set and cursor data

Converts the resources the game needs beyond M1's screens, and parses them in TypeScript the
way the C remake reads them (raw bytes at the offsets main.c uses, so every parser can cite
its line). Verified on the Erythea file while writing this plan: SCN 12,001 bytes, MAP 34,944
(112×156×2), RD 17,472 (112×156), 80 cities, gold 200/75/150/45/125/95/35/80.

**Files:**
- Create: `tools/mac/crsrdec.py`, `src/data/scenario.ts`, `src/data/units.ts`, `src/data/world.ts`, `tests/unit/scenario.test.ts`
- Modify: `tools/convert.py`, `tools/test_convert.py`, `src/data/assets.ts`, `tests/util/loadpng.ts` (`loadAssetsFs`)
- Generated: `assets/scenarios/<slug>/{SCN,MAP,RD}.bin` for every scenario, `assets/terrain/Grasslands/DAT{30000,30010..30017,30020}.bin`, `assets/data/DAT1011.bin`, `assets/cursors/<id>.png` + `assets/data/cursors.json`

**Interfaces:**
- Produces (manifest): `"bin": [relative paths]`, `"scenarioDirs": { "<scenarios.json file>": "scenarios/<slug>" }`, `"cursors": [ids]`. `slug = file.lower()` with every run of non-alphanumerics replaced by `-` (`Erythea Campaign` → `erythea-campaign`).
- Produces (`src/data/assets.ts`): `Assets.bin(path: string): Uint8Array` (throws on a path not in the manifest), `Assets.scenarioDir(file: string): string`, `Assets.cursor(id: number): { image: Bitmap; hotX: number; hotY: number }`.
- Produces (`src/data/scenario.ts`):
  ```ts
  export const MAP_W = 112, MAP_H = 156, TILE = 40;
  /** Terrain types (gs+0x710 table values; MEMORY "Terrain Type Mapping", main.c:12657). */
  export const T = { ROAD: 0, BRIDGE: 1, WATER: 2, SHORE: 3, FOREST: 4, HILLS: 5, MOUNTAINS: 6, PLAINS: 7, MARSH: 8, SEA: 9, CITY: 10, RUIN: 11 } as const;
  export interface ScenarioData { file: string; scn: Uint8Array; map: Uint8Array; roads: Uint8Array }
  export type ScnSide = { name: string; used: boolean; gold: number; capX: number; capY: number };
  export type ScnCity = { x: number; y: number; name: string; defence: number; owner: number; slots: number[]; turns: number[]; strength: number[]; move: number[]; cost: number[]; income: number };
  export type ScnSite = { x: number; y: number; name: string; type: number };
  export function tileIndex(s: ScenarioData, x: number, y: number): number;   // MAP[y*0xE0 + x*2]
  export function tileByte1(s: ScenarioData, x: number, y: number): number;   // MAP[y*0xE0 + x*2 + 1]
  export function terrainType(s: ScenarioData, x: number, y: number): number; // SCN[0x710 + tileIndex], >11 -> 7 (main.c:12657)
  export function roadTile(s: ScenarioData, x: number, y: number): number;    // RD[y*0x70 + x] & 0x1F
  export function scnSides(scn: Uint8Array): ScnSide[];                        // 8 x 20-byte names at 0; player blocks SCN+0x185+p*0x14 (LE gold +0, capX +4, capY +6)
  export function scnCities(scn: Uint8Array): ScnCity[];                       // LE count 0x157B, records 0x157D stride 0x41
  export function scnSites(scn: Uint8Array): ScnSite[];                        // 0x811 stride 0x1F, 40 max, stop at type 0
  export function scnStandardNames(scn: Uint8Array): string[];                 // SCN+0xCE9 + i*0x1D, name[20] (main.c:2019)
  ```
- Produces (`src/data/units.ts`):
  ```ts
  /** stat indices into UnitType.stats (LE shorts at entry +0x16; MEMORY unit-type-standard-ids). */
  export const S = { STRENGTH: 0, TURNS: 1, UPKEEP: 2, MOVE: 3, PRICE: 4, ALLY: 13, FLY: 16, FOREST: 17, HILLS: 18, NAVAL: 19 } as const;
  export const HERO = 0x1c, NAVY = 5, SCOUTS = 0x0b;
  export type UnitType = { id: number; name: string; stats: number[] };
  export function parseUnitTable(dat: Uint8Array): UnitType[];   // 29 x 0x3E entries, result[id] where id = entry byte 0 (main.c:1034 IndexUnitTypesBySprite)
  export type HeroName = { name: string; female: boolean };
  export function parseHeroNames(dat: Uint8Array): HeroName[];   // '#<g> <name>\r\n' entries; g != '0' = female (main.c:21480)
  export type ItemDef = { name: string; type: number; value: number };
  export function parseItemDefs(dat: Uint8Array): ItemDef[];     // main.c:769 LoadDATItemDefs: pstring name, BE short type, BE short value; max 39
  ```
- Produces (`src/data/world.ts`):
  ```ts
  /** Everything the engine reads but never changes. */
  export interface World { scenario: ScenarioData; units: UnitType[]; heroNames: HeroName[][]; mapColor: Uint8Array; items: ItemDef[] }
  export function loadWorld(a: Assets, scenarioFile: string): World;
  ```

- [ ] **Step 1: Write the failing tests**

Add to `tools/test_convert.py`:
```python
def test_erythea_binaries_and_terrain_set():
    m = json.load(open(MANIFEST))
    d = m['scenarioDirs']['Erythea Campaign']
    assert d == 'scenarios/erythea-campaign'
    sizes = {f: os.path.getsize(os.path.join(A, d, f'{f}.bin')) for f in ('SCN', 'MAP', 'RD')}
    assert sizes == {'SCN': 12001, 'MAP': 34944, 'RD': 17472}
    for i in [30000, 30020] + list(range(30010, 30018)):
        assert f'terrain/Grasslands/DAT{i}.bin' in m['bin']
    assert os.path.getsize(os.path.join(A, 'terrain', 'Grasslands', 'DAT30000.bin')) == 1798
    assert os.path.getsize(os.path.join(A, 'terrain', 'Grasslands', 'DAT30020.bin')) == 1200

def test_cursors_have_hotspots():
    from PIL import Image
    m = json.load(open(MANIFEST))
    assert m['cursors'] == list(range(1000, 1013))
    c = json.load(open(os.path.join(A, 'data', 'cursors.json')))
    for i in m['cursors']:
        im = Image.open(os.path.join(A, 'cursors', f'{i}.png'))
        assert im.size == (16, 16) and im.mode == 'RGBA'
        assert 0 <= c[str(i)]['hotX'] < 16 and 0 <= c[str(i)]['hotY'] < 16
```
and extend `test_output_equals_committed_assets` with the new files (`.bin` byte-equal, cursor PNGs, `cursors.json`).

`tests/unit/scenario.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { testAssets } from '../util/harness';
import { loadWorld } from '../../src/data/world';
import { scnCities, scnSides, scnSites, terrainType, roadTile, tileIndex, T } from '../../src/data/scenario';
import { HERO, S } from '../../src/data/units';

const w = loadWorld(testAssets(), 'Erythea Campaign');

describe('Erythea SCN', () => {
  test('sides, gold and capitals (SCN+0x185 player blocks)', () => {
    const s = scnSides(w.scenario.scn);
    expect(s.map(x => x.name)).toEqual(['Sirians', 'Stone Giants', 'White Dwarves', 'Ussyrian Orcs', 'Dark Elves', 'Kingdoms', 'Horse Tribes', 'Lich King']);
    expect(s.map(x => x.gold)).toEqual([200, 75, 150, 45, 125, 95, 35, 80]);
    expect(s.map(x => [x.capX, x.capY])).toEqual([[86, 8], [48, 121], [42, 86], [14, 137], [103, 64], [41, 48], [85, 70], [18, 20]]);
  });
  test('80 cities; #0 Kuuria, #1 Mirea with its SCN slots', () => {
    const c = scnCities(w.scenario.scn);
    expect(c).toHaveLength(80);
    expect(c[0]!.name).toBe('Kuuria');
    expect(c[1]).toMatchObject({ x: 86, y: 8, name: 'Mirea', owner: 0x0f, slots: [1, 4, 5, 10], income: 38 });
  });
  test('sites start with the Lich Temple (type 1)', () => {
    expect(scnSites(w.scenario.scn)[0]).toEqual({ x: 32, y: 7, name: 'Lich Temple', type: 1 });
    expect(scnSites(w.scenario.scn)).toHaveLength(40);
  });
  test('terrain types and roads around Mirea (SCN+0x710, RD)', () => {
    const sc = w.scenario;
    expect(tileIndex(sc, 86, 8)).toBe(96);
    expect(terrainType(sc, 86, 8)).toBe(T.CITY);
    expect(terrainType(sc, 86, 10)).toBe(T.PLAINS);
    expect(roadTile(sc, 86, 10)).toBe(4);
    expect(terrainType(sc, 86, 11)).toBe(T.MARSH);
    expect(roadTile(sc, 86, 11)).toBe(2);
    expect([87, 88, 89].map(x => [terrainType(sc, x, 11), roadTile(sc, x, 11)])).toEqual([[8, 0], [8, 0], [8, 0]]);
  });
});

describe('Grasslands unit table (DAT 30000, reindexed by sprite)', () => {
  test('standard ids and little-endian stats', () => {
    expect(w.units[1]!.name).toBe('Heavy Inf.');
    expect(w.units[1]!.stats.slice(0, 5)).toEqual([3, 2, 5, 8, 300]);
    expect(w.units[4]!.name).toBe('Heavy Cav.');
    expect(w.units[4]!.stats.slice(0, 5)).toEqual([4, 3, 8, 16, 500]);
    expect(w.units[5]!.name).toBe('Navy');
    expect(w.units[5]!.stats[S.NAVAL]).toBe(1);
    expect(w.units[10]!.stats[S.PRICE]).toBe(500);
    expect(w.units[HERO]!.stats.slice(0, 4)).toEqual([5, 0, 0, 14]);
  });
  test('Sirian hero names (DAT 30010): Sir Gregor is the 4th, male', () => {
    expect(w.heroNames[0]!.slice(0, 4)).toEqual([
      { name: 'Sir Nick', female: false }, { name: 'Sir Roger', female: false },
      { name: 'Sir Ian', female: false }, { name: 'Sir Gregor', female: false }]);
  });
  test('MAPCOLOR is 1200 bytes; items parse', () => {
    expect(w.mapColor.length).toBe(1200);
    expect(w.items.length).toBeGreaterThan(0);
    expect(w.items.length).toBeLessThanOrEqual(39);
  });
});

test('cursor 1000 loads with its hotspot', () => {
  const c = testAssets().cursor(1000);
  expect([c.image.width, c.image.height]).toEqual([16, 16]);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm run test:tools; npx vitest run tests/unit/scenario.test.ts`
Expected: FAIL (`KeyError: 'scenarioDirs'`; `Cannot find module '../../src/data/world'`).

- [ ] **Step 3: Write the cursor decoder**

`tools/mac/crsrdec.py` (Inside Macintosh: Imaging With QuickDraw, "Color Cursor Resource"):
```python
"""'crsr' colour cursor -> RGBA 16x16 PNG + hotspot.
Layout (big-endian): crsrType u16 (0x8001), crsrMap u32 (offset of the PixMap), crsrData u32
(offset of the pixel data), crsrXData u32, crsrXValid u16, crsrXHandle u32, crsr1Data 16x u16,
crsrMask 16x u16, crsrHotSpot (v i16, h i16), crsrXTable u32, crsrID u32. The PixMap: baseAddr
u32, rowBytes u16 (& 0x3FFF), bounds (t,l,b,r i16), pmVersion, packType, packSize u32, hRes,
vRes u32, pixelType, pixelSize, cmpCount, cmpSize u16, planeBytes u32, pmTable u32 (offset of
the colour table: ctSeed u32, ctFlags u16, ctSize u16, then (value u16, r, g, b u16) x (ctSize+1)),
pmReserved u32. A pixel is drawn where its crsrMask bit is 1 (alpha 255), else transparent."""
import struct
from PIL import Image

def decode(d: bytes):
    _t, map_off, data_off = struct.unpack('>HII', d[:10])
    mask = struct.unpack('>16H', d[0x34:0x54])
    hot_v, hot_h = struct.unpack('>hh', d[0x54:0x58])
    pm = d[map_off:map_off + 50]
    row_bytes = struct.unpack('>H', pm[4:6])[0] & 0x3FFF
    t, l, b, r = struct.unpack('>4h', pm[6:14])
    pixel_size = struct.unpack('>H', pm[32:34])[0]
    table_off = struct.unpack('>I', pm[42:46])[0]
    n = struct.unpack('>H', d[table_off + 6:table_off + 8])[0] + 1
    ctab = {}
    for i in range(n):
        v, cr, cg, cb = struct.unpack('>4H', d[table_off + 8 + i * 8:table_off + 16 + i * 8])
        ctab[v] = (cr >> 8, cg >> 8, cb >> 8)
    w, h = r - l, b - t
    im = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    for y in range(min(h, 16)):
        row = d[data_off + y * row_bytes:data_off + (y + 1) * row_bytes]
        for x in range(min(w, 16)):
            bit = x * pixel_size
            v = (row[bit >> 3] >> (8 - pixel_size - (bit & 7))) & ((1 << pixel_size) - 1)
            if (mask[y] >> (15 - x)) & 1:
                im.putpixel((x, y), ctab.get(v, (0, 0, 0)) + (255,))
    return im, hot_h, hot_v
```

- [ ] **Step 4: Extend tools/convert.py**

Add after `menus(app)`:
```python
def slug(name: str) -> str:
    import re
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')

def write_bin(rel: str, data: bytes, out: list):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(data)
    out.append(rel)

def game_data(app: dict, terrain: dict) -> tuple:
    """Raw resources the engine parses (src/data/*.ts): each scenario's SCN/MAP/RD 10000
    (main.c:6661-6760 copies them raw into gs, gMapTiles and gRoadData), the default terrain
    set's DAT 30000 (unit table), 30010-30017 (hero names), 30020 (MAPCOLOR) (main.c:3719
    LoadTerrainSprites, 4184 LoadArmySprites) and the app's DAT 1011 (items, main.c:769)."""
    bins, dirs = [], {}
    for sc in scenarios():
        r = read_fork(os.path.join(GAME, sc['file']))
        d = 'scenarios/' + slug(sc['file'])
        dirs[sc['file']] = d
        for t, name in (('SCN ', 'SCN'), ('MAP ', 'MAP'), ('RD  ', 'RD')):
            write_bin(f'{d}/{name}.bin', r[(t, 10000)][1], bins)
    for i in [30000, 30020] + list(range(30010, 30018)):
        write_bin(f'terrain/Grasslands/DAT{i}.bin', terrain[('DAT ', i)][1], bins)
    write_bin('data/DAT1011.bin', app[('DAT ', 1011)][1], bins)
    return sorted(bins), dirs

def cursors(app: dict) -> list:
    from tools.mac import crsrdec
    os.makedirs(os.path.join(OUT, 'cursors'), exist_ok=True)
    ids, hot = [], {}
    for (t, rid), (_n, data) in sorted(app.items()):
        if t != 'crsr':
            continue
        im, hx, hy = crsrdec.decode(data)
        im.save(os.path.join(OUT, 'cursors', f'{rid}.png'))
        ids.append(rid); hot[str(rid)] = {'hotX': hx, 'hotY': hy}
    dump_json(hot, 'data', 'cursors.json')
    return ids
```
In `main()`, before the manifest write: `bins, dirs = game_data(app, terrain)` and
`curs = cursors(app)`; then `manifest['bin'] = bins`, `manifest['scenarioDirs'] = dirs`,
`manifest['cursors'] = curs`.

- [ ] **Step 5: Implement the TypeScript parsers and loaders**

`src/data/assets.ts`: add `bin`, `scenarioDir`, `cursor` to `Assets`; in `loadAssets` fetch
every `manifest.bin` path as `new Uint8Array(await (await get(url)).arrayBuffer())`, every
cursor PNG plus `data/cursors.json`. `loadAssetsFs` reads the same with `readFileSync`.

`src/data/scenario.ts`, the readers (all little-endian, as the SCN is; main.c:2121, 3313):
```ts
const le16 = (b: Uint8Array, o: number) => ((b[o]! | (b[o + 1]! << 8)) << 16) >> 16;
/** A NUL-terminated Mac Roman field of at most n bytes. The WHATWG "macintosh" decoder is
 *  Apple's ROMAN.TXT with 0xDB = U+20AC, the same table as src/gfx/macroman.ts (data/ must not
 *  import gfx/). */
const MAC = new TextDecoder('macintosh');
const cstr = (b: Uint8Array, o: number, n: number) => {
  let e = o;
  while (e < o + n && b[e]) e++;
  return MAC.decode(b.subarray(o, e));
};
```
`scnSides`: `used` follows
`tools/convert.py _side_used` (main.c:7693 SetupSlotUnused). `scnCities`: fields at +0 x, +2 y,
+4 name[16], +0x14 defence, +0x15 owner, +0x16..0x19 slots, +0x1A turns[4], +0x1E strength[4],
+0x22 move[4], +0x26 cost[4], +0x2A income (bytes; slots 0xFF = empty and are dropped from
`slots` but kept in the parallel arrays by index). `scnSites`: +0 x byte, +2 y byte, +4 name[20],
+0x18 type; stop at the first record with type 0.

`src/data/units.ts`: `parseUnitTable` reads 29 entries of 0x3E bytes: `id = e[0]`, `name =
cstr(e, 2, 20)`, `stats[k] = le16(e, 0x16 + 2k)` for k = 0..19, and returns an array indexed
by `id` (throw if the ids are not a permutation of 0..28: main.c:1034 keeps the DAT order then,
which would silently break every type id). `parseHeroNames` splits on `#`, gender char right
after it, name after the following separator up to CR/LF (main.c:21480 PickHeroName reads
from `i += 2`). `parseItemDefs`: main.c:769.

`src/data/world.ts`:
```ts
export function loadWorld(a: Assets, scenarioFile: string): World {
  const d = a.scenarioDir(scenarioFile);
  return {
    scenario: { file: scenarioFile, scn: a.bin(`${d}/SCN.bin`), map: a.bin(`${d}/MAP.bin`), roads: a.bin(`${d}/RD.bin`) },
    units: parseUnitTable(a.bin('terrain/Grasslands/DAT30000.bin')),
    heroNames: Array.from({ length: 8 }, (_, p) => parseHeroNames(a.bin(`terrain/Grasslands/DAT${30010 + p}.bin`))),
    mapColor: a.bin('terrain/Grasslands/DAT30020.bin'),
    items: parseItemDefs(a.bin('data/DAT1011.bin')),
  };
}
```

- [ ] **Step 6: Run the tests**

Run: `npm run assets && npm run test:tools && npx vitest run tests/unit/scenario.test.ts`
Expected: all pass. `git status --short assets` lists only the new files and the manifest.

- [ ] **Step 7: Commit**

```bash
git add tools src/data tests assets
git commit -m "Data: scenario SCN/MAP/RD, Grasslands unit table, hero names, MAPCOLOR, items and cursors, parsed as the remake reads them"
```

---

### Task 7: Engine state, Random() in the state, and apply()

Ledger item (a). Adds the game state types, the Random() helpers that work on the state, the
command/event unions and `apply`, and routes Game Setup through commands (`applySetup`), so no
UI code mutates engine state. Later tasks fill in the handlers; an unhandled command throws.

**Files:**
- Create: `src/engine/state.ts`, `src/engine/registry.ts`, `src/engine/commands.ts`, `tests/unit/commands.test.ts`
- Modify: `src/engine/rng.ts`, `src/engine/setup.ts`, `src/ui/setup.ts`, `tests/unit/rng.test.ts`, `tests/unit/setupScreen.test.ts`

**Interfaces:**
- Produces (`src/engine/rng.ts`, added; `MacRandom` stays):
  ```ts
  export type RngState = { rng: number; rngCalls: number };
  /** Toolbox Random() on s.rng (signed short; -32768 -> 0). */
  export function random(s: RngState): number;
  /** main.c:345 RND: (unsigned short)Random() % n */
  export function rnd(s: RngState, n: number): number;
  /** main.c:895 RollDie: 1..sides, no Random() call when sides < 1 (returns 1). */
  export function rollDie(s: RngState, sides: number): number;
  ```
- Produces (`src/engine/state.ts`):
  ```ts
  export type Point = { x: number; y: number };
  /** The C remake's army record (gs+0x1604 + i*0x42, main.c:2524; field list main.c:23714 area). */
  export interface Army {
    x: number; y: number;              // +0, +2
    name: string;                      // +4, 16 bytes
    sprite: number;                    // +0x14 (unit table byte 0 of types[0]; 0x1D female hero)
    owner: number;                     // +0x15, 0..7, 0x0F neutral
    types: number[];                   // +0x16..0x19, 0xFF = empty (always length 4)
    baseMove: number[];                // +0x1A[4]
    strength: number[];                // +0x1E[4]
    defBonus: number[];                // +0x22[4]
    xp: number[];                      // +0x26[4]
    status: number;                    // +0x2C byte; 0x10 = embarked
    fortify: number;                   // +0x2D
    mp: number;                        // +0x2E
    originOwner: number;               // +0x2F
    moved: number;                     // +0x30
    heroLevel: number;                 // +0x31
    orders: number;                    // +0x32 (1 = has a stored destination)
    dest: Point;                       // +0x34/+0x36, -1/-1 = none
    items: number[];                   // +0x3A[4]
    visited: boolean;                  // sArmyVisited / the original's unit flag 0x200 (Next Group)
  }
  /** sCityData (stride 0x20) + the ext city record (ext+0x24C + i*0x5C): cities first, then sites. */
  export interface City {
    x: number; y: number; name: string;
    owner: number;                     // +4: 0..7, 0x0F neutral, 0xFF for sites
    defence: number;                   // +6
    income: number;                    // +8
    sType: number;                     // +0x17: 0 city, 1 capital, >=2 site (main.c site types)
    slots: number[];                   // ext+0x06[4], -1 = empty
    slotTurns: number[]; slotStrength: number[]; slotMove: number[]; slotCost: number[];   // ext+0x40/0x44/0x48/0x4C
    production: number;                // ext+0x02 unit type, -1 idle
    progress: number;                  // ext+0x58 turns left
    flags: number;                     // ext+0x5A: 0x08 port, 0x10 tower, 0x20 temple
    site: Record<string, number>;      // site-only fields (+0x0C kind, +0x0E ally rank, +0x10 item, +0x1A guardian, +0x1C hard, +0x1D searchable, +0x1E visited)
  }
  export interface Player {
    name: string; alive: boolean; human: boolean; level: number;   // gs+0x138, 0xD0 (0 human), 0xC0
    gold: number;                      // gs+0x186 + p*0x14
    capital: Point;                    // pstat +4/+6
    home: Point;                       // pstat +0x0E/+0x10
    notoriety: number;                 // gs+0x1122
    heroGender: number;                // gs+0x594 (0 male, 1 female), last hired hero
    nextRef: Point;                    // Next Group reference (FUN_100558f8: the capital at turn start)
  }
  export type HeroOffer = { player: number; city: number; name: string; female: boolean; cost: number; initial: boolean };
  export interface GameState extends RngState {
    scenario: string;                  // scenarios.json `file`
    turn: number;                      // gs+0x136
    current: number;                   // gs+0x110
    order: number[];                   // gs+0x164
    orderIndex: number;                // gs+0x174
    options: import('./setup').Options;
    greatest: boolean;                 // gs+0x116
    players: Player[];                 // 8
    cities: City[];                    // cities, then sites
    cityCount: number;                 // number of real cities (Erythea 80)
    armies: Army[];                    // <= 100 records
    tileFlags: Uint8Array;             // MAP byte 1 per tile (owner nibble, 0x10 army, 0x20, 0x80 anchor)
    roadFlags: Uint8Array;             // RD byte per tile (bits 5-7; bits 0-4 never change)
    fogExplored: Uint8Array;           // 8 x 2184 bytes (main.c:1315 FogSetBit layout)
    fogVisible: Uint8Array;            // 8 x 2184 bytes
    items: { name: string; type: number; value: number; status: number; carrier: number; x: number; y: number }[];   // gs+0xD12, 22 records
    fightOrder: number[];              // SCN+0x60C, 9 rows x 29 (row 8 = defaults); lower fights first
    pending: HeroOffer | null;         // a decision the engine waits for (answerHero)
  }
  ```
- Produces (`src/engine/commands.ts`):
  ```ts
  export type Command =
    | { type: 'answerHero'; hire: boolean; name: string; female: boolean }
    | { type: 'setProduction'; city: number; unitType: number }      // -1 = stop (STOP + Done)
    | { type: 'select'; armies: number[] }                           // marks them visited
    | { type: 'move'; armies: number[]; to: Point }                  // set orders and run (click / drag release)
    | { type: 'setPath'; armies: number[]; to: Point }               // Command-click: orders only
    | { type: 'runOrders'; armies: number[] }                        // a plain click with a pending path; Move Group
    | { type: 'cancelPath'; armies: number[] }
    | { type: 'step'; armies: number[]; dir: number }                // MoveSelectedArmyBy, dir 0..7 = N, NE, E, SE, S, SW, W, NW
    | { type: 'leaveGroup'; armies: number[] }                       // Leave Group 0x57E: the turn's skip bit, MP kept
    | { type: 'nextGroup' }
    | { type: 'endTurn' };
  export type GameEvent =
    | { type: 'turnBegins'; player: number; turn: number }           // banner; the UI centres on the capital first
    | { type: 'heroOffer'; offer: HeroOffer }                        // waits for answerHero
    | { type: 'heroHired'; army: number; allies: number }
    | { type: 'cityProduction'; city: number }                       // turn-1 production windows, one per owned city
    | { type: 'aiTurn'; player: number }                             // AI progress strip (stub: no moves)
    | { type: 'moved'; armies: number[]; path: Point[] }             // committed steps, for animation
    | { type: 'moveRefused'; reason: 'noPath' | 'noMoves' }          // noPath beeps SND_CHORD
    | { type: 'stoppedShort'; armies: number[] }                     // moved, stopped before the target, orders kept
    | { type: 'attackDeferred'; armies: number[]; at: Point }        // combat is milestone 3
    | { type: 'boatsDeferred'; armies: number[]; at: Point }         // boarding/landing is milestone 3
    | { type: 'nextGroupSelected'; armies: number[] }
    | { type: 'nothingToSelect' };
  export type Applied = { state: GameState; events: GameEvent[] };
  export function apply(state: GameState, c: Command, w: World): Applied;
  export { applySetup, type SetupCommand } from './setup';
  ```
- Produces (`src/engine/setup.ts`, added):
  ```ts
  export type SetupCommand =
    | { type: 'setupSide'; side: number }
    | { type: 'setupLevel'; level: ComputerLevel }
    | { type: 'setupGreatest' };
  /** main.c:7611-7659 as pure transitions: each sets aiAssigned and re-syncs the levels. */
  export function applySetup(st: SetupState, c: SetupCommand): SetupState;
  ```
  `SetupScreen` replaces its direct writes with `this.state = applySetup(this.state, ...)`
  (its `state` becomes a non-readonly field) and resolves `done` with the current
  `this.state`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/rng.test.ts`:
```ts
import { random, rnd, rollDie } from '../../src/engine/rng';
test('random() on a state matches MacRandom and counts calls', () => {
  const s = { rng: 1, rngCalls: 0 }, m = new MacRandom(1);
  for (let i = 0; i < 5; i++) expect(random(s)).toBe(m.next());
  expect(s.rngCalls).toBe(5);
  expect(s.rng).toBe(m.seed);
});
test('rnd and rollDie follow main.c:345 and :895', () => {
  const s = { rng: 1, rngCalls: 0 };
  expect(rnd(s, 100)).toBe(7);          // 16807 % 100
  expect(rollDie({ rng: 1, rngCalls: 0 }, 100)).toBe(8);
  const z = { rng: 1, rngCalls: 0 };
  expect(rollDie(z, 0)).toBe(1);
  expect(z.rngCalls).toBe(0);           // sides < 1: no Random() call
});
```
`tests/unit/commands.test.ts`:
```ts
import { expect, test } from 'vitest';
import { apply, applySetup } from '../../src/engine/commands';
import { newSetup } from '../../src/engine/setup';
import type { GameState } from '../../src/engine/state';

const emptyState = (): GameState => ({
  rng: 1, rngCalls: 0, scenario: 'x', turn: 1, current: 0, order: [0, 1, 2, 3, 4, 5, 6, 7], orderIndex: 0,
  options: newSetup({ sides: [] }, 0).options, greatest: false, players: [], cities: [], cityCount: 0, armies: [],
  tileFlags: new Uint8Array(112 * 156), roadFlags: new Uint8Array(112 * 156),
  fogExplored: new Uint8Array(8 * 2184), fogVisible: new Uint8Array(8 * 2184), items: [], fightOrder: [], pending: null,
});

test('apply never mutates its input', () => {
  const s = emptyState();
  const before = structuredClone(s);
  try { apply(s, { type: 'nextGroup' }, {} as never); } catch { /* handler may not exist yet */ }
  expect(s).toEqual(before);
});

test('an unknown command type throws', () => {
  expect(() => apply(emptyState(), { type: 'nope' } as never, {} as never)).toThrow(/unknown command/);
});

test('setup commands are pure and keep the M1 rules', () => {
  const st = newSetup({ sides: Array.from({ length: 8 }, (_, i) => ({ name: `S${i}`, used: true })) }, 1);
  const a = applySetup(st, { type: 'setupLevel', level: 'warlord' });
  expect(st.computerLevel).toBe('knight');
  expect(a.computerLevel).toBe('warlord');
  expect(a.aiAssigned).toBe(true);
  expect(a.sides.filter(s => s.level === 'warlord')).toHaveLength(7);
  const g = applySetup(a, { type: 'setupGreatest' });
  expect(g.greatest).toBe(true);
  const side = applySetup(st, { type: 'setupSide', side: 3 });
  expect(side.sides[3]!.level).toBe('human');
});
```
In `tests/unit/setupScreen.test.ts` read the state back from the screen: replace each `st.` in
an `expect` after a click with `s.state.`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/rng.test.ts tests/unit/commands.test.ts`
Expected: FAIL (`random` is not exported; `Cannot find module '../../src/engine/commands'`).

- [ ] **Step 3: Implement**

`src/engine/rng.ts` additions:
```ts
export type RngState = { rng: number; rngCalls: number };
export function random(s: RngState): number {
  s.rng = Number((BigInt(s.rng) * 16807n) % 2147483647n);
  s.rngCalls++;
  const v = ((s.rng & 0xffff) << 16) >> 16;
  return v === -32768 ? 0 : v;
}
export function rnd(s: RngState, n: number): number { return (random(s) & 0xffff) % n; }
export function rollDie(s: RngState, sides: number): number { return sides < 1 ? 1 : rnd(s, sides) + 1; }
```
`src/engine/registry.ts` (handlers live in their own module so `turn.ts`/`move.ts` can
register without an import cycle through `commands.ts`):
```ts
import type { World } from '../data/world';
import type { GameState } from './state';
import type { Command, GameEvent } from './commands';
type Handler = (s: GameState, c: never, w: World, ev: GameEvent[]) => void;
export const handlers: Partial<Record<Command['type'], Handler>> = {};
export function handle<T extends Command['type']>(type: T, h: (s: GameState, c: Extract<Command, { type: T }>, w: World, ev: GameEvent[]) => void) {
  handlers[type] = h as Handler;
}
```
`src/engine/commands.ts`:
```ts
// The one way to change the game (spec "Commands"): apply() clones the state, runs the
// command's handler on the clone and returns it with the events the UI plays.
import type { World } from '../data/world';
import type { GameState, Point, HeroOffer } from './state';
import { handlers } from './registry';

export type Command = /* as under Interfaces */;
export type GameEvent = /* as under Interfaces */;
export type Applied = { state: GameState; events: GameEvent[] };

export function apply(state: GameState, c: Command, w: World): Applied {
  const h = handlers[c.type];
  if (!h) throw new Error(`unknown command ${(c as { type: string }).type}`);
  const s = structuredClone(state), events: GameEvent[] = [];
  h(s, c as never, w, events);
  return { state: s, events };
}
export { applySetup, type SetupCommand } from './setup';
```
Handlers register when their module is imported: Tasks 8-10 add `import './heroes';`,
`import './production';`, `import './move';` and `import './turn';` at the top of
`commands.ts` (they import only `registry.ts`, never `commands.ts` at run time). Until then `apply` throws for every game command, which the test
above accepts.

`src/engine/setup.ts` `applySetup`: transliterate the three branches of `SetupScreen.mouseDown`
(main.c:7611-7659: side radio sets `selectedSide` and `aiAssigned`; level radio sets
`computerLevel` and `aiAssigned`; Greatest toggles and, when checked, sets `computerLevel =
'warlord'` and `aiAssigned`), on `structuredClone(st)`, then `syncSetupLevels`. In
`src/ui/setup.ts` replace the three mutation blocks with the matching `applySetup` calls.

- [ ] **Step 4: Run all unit tests**

Run: `npm test`
Expected: all pass (rng, commands, the M1 setup screen tests reading `s.state`).

- [ ] **Step 5: Commit**

```bash
git add src/engine src/ui/setup.ts tests
git commit -m "engine: GameState with Random() state, apply(state, command, world) and setup commands"
```

---

### Task 8: Engine: new game and turn 1

`newGame(world, setup, seed)` builds the state the original shows when the turn-1 banner
appears, emits the first turn's events, and handles the two turn-1 decisions (`answerHero`,
`setProduction`). It transliterates, in this order:

1. `GameInit` (main.c:2006-3308) with the setup's options. **Ruling:** the C remake runs
   `GameInit` when the picker loads the scenario, before Game Setup (main.c:6661-6760), so its
   neutral garrisons and Quick Start always use the defaults; the original initialises after
   Begin Game (PPC FUN_1003c368). The web follows the original; with the default Beginner
   options both give the same game. Ledger: mirror into the C remake before the M3 lockstep.
   Sections: side names and Standards (2019), basic fields (2038), alive flags (2061), turn
   order (2104), gold (2121), city rebuild with the Navy strip (2140-2278, FUN_00002118),
   sites (2279), ext city init (2338), capital coords and validation (2465-2523), armies
   cleared (2524), ruins and items (2594-2756, PPC FUN_1003956c), Quick Start (2756-2800),
   neutral garrisons (2801-2911), starting armies (2913-3055, 68k FUN_00000be0/FUN_00000db4),
   per-army variance (3057-3121: it only advances `Random()` because `RefreshInitialArmyStats`
   overwrites the results; keep it for the call order), map flags (3131-3235), fog (3289).
   Skip the notoriety placeholder (2109, TickCount: overwritten by step 2) and the move-cost
   table (2543: Task 9 owns costs).
2. `ShowGameSetup`'s state write on Begin Game (main.c:8151-8377): current side, human/AI and
   levels, options (6962 `WriteOptionsToGameState`), turn 1, order 0..7 and the Random Turns
   shuffle (20 × two `Random()%8`), notoriety `RollDie(8)` × 8 (+400 for a human under "I am the
   Greatest"), fight order from SCN+0x60C. The remake's "Escape still starts the game" quirk
   (35688) is not ported.
3. The unit table steps of main.c:35844-35848: `FinalizeCitySlots` (3921: port filter, stable
   sort by |stat 4|, `InitCitySlotStatsBase`, `JitterCitySlotStats` FUN_1003b9f8) and
   `RefreshInitialArmyStats` (4091).
4. The first turn (main.c:35880-35936): `ProcessStartOfTurn(start)`, order index after the
   start player, then the events `turnBegins`, then the free hero offer (`ShowHeroHire(start,
   true)` 21544: `Random()%20` fallback index, then `PickHeroName` 21480) as `pending`.
   `answerHero` then creates the hero (no gold, no dice, at the capital, its Standard), runs
   `AIGiveInitialHero` (23670) for every other alive AI side in index order, and emits one
   `cityProduction` per owned city (35927-35936).

`ProcessStartOfTurn` (main.c:28733-29563) is ported here in the M2 subset: §0 capital
recalculation, §1 income and upkeep (heroes free; gold clamped 0..30000), §2 production
countdown and spawn, §2b/2c record cleanup, §3 moves reset (`min(base + min(left, 2), 99)`;
`20 + left` when embarked), §3c fortify bits, §4 `FogUpdatePlayer`. Not ported (later
milestones, each a TODO comment naming its lines): §0b/0c diplomacy, §0d hero promotion,
§3b movement-item bonus.

**Files:**
- Create: `src/engine/init.ts`, `src/engine/turnstart.ts`, `src/engine/fog.ts`, `src/engine/armies.ts`, `src/engine/heroes.ts`, `src/engine/production.ts`, `tests/unit/newgame.test.ts`, `tests/util/game.ts`
- Modify: `src/engine/commands.ts` (import `./heroes` and `./production` so their handlers register)

**Interfaces:**
- Consumes: `World` (Task 6), `GameState`, `apply`, `handle`, `random/rnd/rollDie` (Task 7), `SetupState` (M1).
- Produces:
  - `GameState.fightOrder` filled from SCN+0x60C (9 rows × 29) at Begin Game.
  - `newGame(w: World, setup: SetupState, seed: number): Applied` (`src/engine/init.ts`). Events: `[{type:'turnBegins', player, turn: 1}, {type:'heroOffer', offer}]`; `state.pending` = that offer.
  - `processStartOfTurn(s: GameState, w: World, p: number): void` (`src/engine/turnstart.ts`).
  - `src/engine/fog.ts`: `fogBit(map: Uint8Array, p: number, x: number, y: number): boolean`, `fogReveal(s, p, x, y)` (6×6, [-2,+3]), `fogRevealUnit(s, w, p, x, y, naval)` (3×3, 5×5 naval or on a city tile), `fogUpdatePlayer(s, p)` (main.c:1315-1403; bit `y*112+x`, LSB first, 2184 bytes per player).
  - `src/engine/armies.ts`: `armiesAt(s, x, y): number[]` (record indices), `unitCount(a: Army): number`, `newArmy(): Army` (all fields zero / 0xFF types / dest -1), `recalcArmyStrength(a)` (main.c:12636), `cityAt(s, x, y): number` (index of the city whose 2×2 footprint holds the tile, -1), `capitalOf(s, p): number`.
  - Command handlers: `answerHero` (`src/engine/heroes.ts`), `setProduction` (`src/engine/production.ts`).
  - `tests/util/game.ts`: `erythea()` → `{ w: World; setup: SetupState }` (Erythea, Sirians human, others Knight, Beginner); `TEST_SEED = 1`; `turn1(seed = TEST_SEED): { w; s: GameState }` = `newGame` then `answerHero(hire, 'Sir Gregor', male)` — the hero the original's turn-1 shots show — with no production set.

- [ ] **Step 1: Write the failing tests**

`tests/util/game.ts`:
```ts
import { testAssets } from './harness';
import { loadWorld, type World } from '../../src/data/world';
import { newSetup, type SetupState } from '../../src/engine/setup';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import type { GameState } from '../../src/engine/state';

export const TEST_SEED = 1;
export function erythea(): { w: World; setup: SetupState } {
  const a = testAssets();
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  return { w: loadWorld(a, 'Erythea Campaign'), setup: newSetup(a.scenarios[idx]!, idx) };
}
/** Turn 1 as in the original's shots: Sir Gregor hired, nothing produced. */
export function turn1(seed = TEST_SEED): { w: World; s: GameState } {
  const { w, setup } = erythea();
  const start = newGame(w, setup, seed);
  return { w, s: apply(start.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w).state };
}
```
`tests/unit/newgame.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { erythea, turn1, TEST_SEED } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import { armiesAt } from '../../src/engine/armies';
import { fogBit } from '../../src/engine/fog';
import { HERO, SCOUTS } from '../../src/data/units';

const MIREA = 1;

describe('newGame (Erythea, Sirians, Beginner)', () => {
  const { w, setup } = erythea();
  const g = newGame(w, setup, TEST_SEED), s = g.state;

  test('turn 1, Sirians first, the banner then the free hero offer', () => {
    expect([s.turn, s.current]).toEqual([1, 0]);
    expect(g.events[0]).toEqual({ type: 'turnBegins', player: 0, turn: 1 });
    expect(g.events[1]).toMatchObject({ type: 'heroOffer', offer: { player: 0, city: MIREA, cost: 0, initial: true } });
    expect(s.pending?.initial).toBe(true);
  });
  test('the offered name is one of the first 8 Sirian names (turn 1 caps the pick at 8)', () => {
    expect(w.heroNames[0]!.slice(0, 8).map(h => h.name)).toContain(s.pending!.name);
  });
  test('treasury 234 = 200 + Mirea income 38 - Heavy Cav. upkeep 8/2 (original turn-1 shot)', () => {
    expect(s.players[0]!.gold).toBe(234);
    expect(s.players.slice(1).map(p => p.gold)).toEqual([75, 150, 45, 125, 95, 35, 80]);
  });
  test('Mirea: Sirian capital, slots Heavy Inf., Heavy Cav., Catapults (Navy stripped, sorted by price)', () => {
    const m = s.cities[MIREA]!;
    expect([m.name, m.owner, m.x, m.y]).toEqual(['Mirea', 0, 86, 8]);
    expect(m.slots.filter(t => t >= 0)).toEqual([1, 4, 10]);
    expect(m.production).toBe(-1);
  });
  test('slot stats start from the unit table (jitter aside)', () => {
    const m = s.cities[MIREA]!;
    // Heavy Inf. base: strength 3, turns 2, cost 5, move 8; jitter moves each by a small step at most
    expect(Math.abs(m.slotStrength[0]! - 3)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.slotTurns[0]! - 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.slotMove[0]! - 8)).toBeLessThanOrEqual(4);
  });
  test('one starting unit per capital: Sirians Heavy Cav. with its full 16 moves after the turn-1 reset', () => {
    const at = armiesAt(s, 86, 8).map(i => s.armies[i]!);
    expect(at).toHaveLength(1);
    expect([at[0]!.types[0], at[0]!.owner, at[0]!.mp]).toEqual([4, 0, 16]);
  });
  test('the other capitals get the remake\'s picks (docs/RE_starting_armies.md; Starfire differs from the original)', () => {
    const caps: [number, number, number][] = [[48, 121, 22], [42, 86, 9], [14, 137, 7], [103, 64, 26], [41, 48, 4], [85, 70, 4], [18, 20, 24]];
    for (const [x, y, t] of caps) expect(s.armies[armiesAt(s, x, y)[0]!]!.types[0]).toBe(t);
  });
  test('72 neutral garrisons of Scouts, fortified', () => {
    const neutral = s.armies.filter(a => a.owner === 0x0f);
    expect(neutral).toHaveLength(72);
    expect(neutral.every(a => a.types[0] === SCOUTS && a.fortify === 3)).toBe(true);
  });
  test('fog: turn-start sight is 6x6 around each own army ([-2,+3])', () => {
    expect(fogBit(s.fogVisible, 0, 86 + 3, 8 + 3)).toBe(true);
    expect(fogBit(s.fogVisible, 0, 86 + 4, 8)).toBe(false);
    expect(fogBit(s.fogVisible, 0, 84, 6)).toBe(true);
  });
  test('the same seed gives the same game; Random() was used', () => {
    const again = newGame(w, setup, TEST_SEED).state;
    expect(again).toEqual(s);
    expect(s.rngCalls).toBeGreaterThan(80);   // ruins/items, army variance, notoriety, jitter, hero name
  });
});

describe('turn-1 decisions', () => {
  test('hiring the free hero: at Mirea, no cost, 14 moves; AI heroes at the 7 AI capitals', () => {
    const { w, setup } = erythea();
    const g = newGame(w, setup, TEST_SEED);
    const calls = g.state.rngCalls;
    const r = apply(g.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w);
    const s = r.state, hero = s.armies.find(a => a.owner === 0 && a.types[0] === HERO)!;
    expect([hero.x, hero.y, hero.name, hero.mp, hero.strength[0]]).toEqual([86, 8, 'Sir Gregor', 14, 5]);
    expect(s.players[0]!.gold).toBe(234);
    expect(s.pending).toBe(null);
    expect(s.armies.filter(a => a.owner >= 1 && a.owner <= 7 && a.types[0] === HERO)).toHaveLength(7);
    expect(s.rngCalls - calls).toBe(7);    // AIGiveInitialHero: one Random()%20 per AI side
    expect(r.events.map(e => e.type)).toEqual(['heroHired', 'cityProduction']);
    expect(r.events[1]).toEqual({ type: 'cityProduction', city: MIREA });
  });
  test('setProduction costs nothing and starts the countdown at the slot turns', () => {
    const { w, s } = turn1();
    const m = s.cities[MIREA]!;
    const r = apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state.cities[MIREA]!;
    expect([r.production, r.progress]).toEqual([1, m.slotTurns[0]]);
    expect(apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state.players[0]!.gold).toBe(234);
    expect(apply(s, { type: 'setProduction', city: MIREA, unitType: -1 }, w).state.cities[MIREA]!.production).toBe(-1);
  });
  test('answering without a pending offer throws', () => {
    const { w, s } = turn1();
    expect(() => apply(s, { type: 'answerHero', hire: true, name: 'x', female: false }, w)).toThrow(/no pending/);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/newgame.test.ts`
Expected: FAIL (`Cannot find module '../../src/engine/init'`).

- [ ] **Step 3: Implement**

Transliterate the functions named above into the files listed, keeping the C order of every
`Random()`/`RollDie()` call (they go through `random(s)`/`rnd(s, n)`/`rollDie(s, n)`; a
`(unsigned short)Random() % n` is `rnd(s, n)`). Conventions:

- The C remake keeps several things in globals outside `gs` (`sCityData`, the ext record,
  `sFogVisible`, `sArmyVisited`): in the web they are all `GameState` fields (Task 7).
- `sCityData` site records are appended after the cities in `s.cities`; `s.cityCount` = SCN
  city count. `sType` mapping for sites: SCN type via `{0,2,3,4,3,5,3}` (main.c:2279).
- Record offsets become field names (`state.ts` comments); keep the offset in a comment at
  each use, e.g. `a.mp = 0;   // +0x2E`.
- Unit stats: `w.units[t].stats[k]` (LE shorts) where the C calls `UnitStatLE(t, k)`; where it
  calls `GetUnitTypeStat(t, k)` (low byte, main.c:1518) use `stats[k] & 0xff` and leave a
  comment: the two differ for stat 4 ≥ 256.
- `RollDie` sites keep `rollDie`; `(unsigned short)Random() % n` keeps `rnd`.
- The turn-1 hero (`answerHero` with `pending.initial`): main.c:21544-22104 initial path:
  record type 0x1C, strength stat 0, moves stat 3, `mp` = moves, name, gender in
  `players[p].heroGender`, sprite 0x1D when female, `GiveStartingStandard` (19116: Standard
  item record p → the hero's first item slot), placed at `GetCapitalXY` (1804). Then
  `AIGiveInitialHero` (23670; names from `sHeroNames` 21420, female for indices 1, 4, 9, 14,
  17) for each alive AI side ≠ start, index order. `hire: false` is refused for an initial
  offer (the original shows no Don't Hire button): throw. The hero instance record
  (gs+0x1422, with `TickCount() & 0xFF` at +3) is not modelled in M2.
- `setProduction` (main.c ShowCityWindow Done path, 22687-23214): `production = unitType`,
  `progress = CitySlotStat(ci, unitType, 1)` (4072), no gold; `-1` sets both to -1. Throw if
  the city is not the current player's or the type is not one of its slots.
- `newGame` returns `{ state, events }` like `apply`.

Register `answerHero` and `setProduction` with `handle()` and import both modules at the top
of `src/engine/commands.ts`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/newgame.test.ts`
Expected: 13 passed. A failure in the 234 / slot / starting-unit / garrison numbers is a
transliteration bug: compare with the C remake (`$DEC/src/main.c`) line by line; do not edit
the expectations, which come from the original's screenshots and the remake's verified runs.

- [ ] **Step 5: Commit**

```bash
git add src/engine tests
git commit -m "engine: new game (GameInit, setup write, slot jitter), start of turn, free turn-1 hero and production choice"
```

---

### Task 9: Engine: stacks and movement (ground and flying)

Transliterates the C remake's stack movement core (the block from `PathDirFromDelta` to
`RunStoredPath`, main.c:12799-13820, PPC 1.0.7 model; memory note movement-path-core) and the
selection helpers. **Boats:** the flag grid's port bit (0x10), the land/water relaxation rule
and the trace's element check are ported (they keep ground stacks off water); the executor's
board/land branch (`trans`, `PathBoardOrLand` 13394, `PathBoardAfterBattle` 13417) is not: when
a committed step would set `trans`, the move stops before it with `boatsDeferred`. Naval-mode
stacks (all-naval units) refuse to move (`boatsDeferred`). **Combat:** where
`ExecutePathSteps` would attack (main.c:13468-13625 step 4), it emits `attackDeferred`
instead, leaving the stack in front of the target with its orders.

**Original-over-remake ruling:** after a click whose path cannot take a single step (no moves
left), the original keeps the stack selected with its pending path (shot
`full_t1_t3_36_step_east.e3.png`: "01", ghost on (89,11), Move and Cancel lit); the remake
deselects (main.c:34447). The engine only reports `moveRefused { reason: 'noMoves' }` with the
orders stored; Task 14's UI keeps the selection. Deselection happens only after `stoppedShort`
(moved, then stopped before the target) — the remake's turn-2 drag rule, verified on the
original. Ledger: mirror into the C remake.

**Files:**
- Create: `src/engine/move.ts`, `src/engine/stack.ts`, `tests/unit/move.test.ts`
- Modify: `src/engine/commands.ts` (import `./move`)

**Interfaces:**
- Produces (`src/engine/stack.ts`, main.c:12129-12464):
  ```ts
  export type StackSlot = { army: number; group: number; selected: boolean };
  /** main.c:12294 StackLeadAt: the record clicked on at (x,y) for player p, or -1. */
  export function stackLeadAt(s: GameState, w: World, x: number, y: number, p: number): number;
  /** main.c:12315 BuildStackArrays: the lead first (group 0, selected), up to 8 slots. */
  export function buildStack(s: GameState, w: World, lead: number): StackSlot[];
  /** main.c:33646 StackCheckStates (PPC FUN_1005c5d4): per slot 'hidden' | 'x' | 'check'. */
  export function stackChecks(slots: StackSlot[]): ('hidden' | 'x' | 'check')[];
  /** FUN_100559ac Next Group (map-click-cursor-table memory): the next own stack by Manhattan
   *  distance from players[p].nextRef, unvisited first; -1 when none. */
  export function nextGroupLead(s: GameState, w: World, p: number): number;
  ```
- Produces (`src/engine/move.ts`):
  ```ts
  export const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];   // N NE E SE S SW W NW
  /** main.c:12938 BuildPathFlagGrid cost by terrain type (FUN_10044110). */
  export const TERRAIN_COST = [1, 1, 1, 2, 4, 6, 0, 2, 5, 2, 1, 2];
  export type PathMode = { mode: 0 | 1 | 2; flags: number; movers: number[]; owner: number };   // 0 naval, 1 ground, 2 flying; flags 1 hills, 2 forest, 8 embarked
  export function pathBuildStack(s: GameState, w: World, movers: number[]): PathMode;   // 12807
  export function buildFlagGrid(s: GameState, w: World, m: PathMode): Uint8Array;      // 12938, 112*156 cells
  /** 13282 ComputeWavefrontPath: steps from the lead's tile to dst; [] = already there, null = unreachable. */
  export function computePath(s: GameState, w: World, movers: number[], dst: Point): Point[] | null;
  /** 13229/13244 hover preview: the path plus the cumulative cost of each step (capped at 255). */
  export function previewPath(s: GameState, w: World, movers: number[], dst: Point): { steps: Point[]; cum: number[] } | null;
  /** 13003 PathStepCost for one step from `from` to `to` (flying/ground rules, no trans). */
  export function stepCost(grid: Uint8Array, m: PathMode, from: Point, to: Point): number;
  ```
  Command handlers (registered here): `select`, `move`, `setPath`, `runOrders`, `cancelPath`,
  `step`, `skip`, `nextGroup` (Task 7 signatures). `move`/`step`/`runOrders` run
  `ExecutePathSteps` (13468) and emit `moved` (committed steps), then one of `stoppedShort`,
  `attackDeferred`, `boatsDeferred`, `moveRefused` when it applies (none when the stack
  arrived). Each committed step reveals fog with `fogRevealUnit` (Task 8).

- [ ] **Step 1: Write the failing tests**

`tests/unit/move.test.ts` (the turn-1 walk is the original's `full_t1_t3` script: select at
screen (398,380) = Mirea (86,8), click (398,500) = (86,11), then (438,500), (478,500),
(518,500) = (87..89,11); MP shown by the original: 14 → 11 → 6 → 1, then refused):
```ts
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { apply } from '../../src/engine/commands';
import { stackLeadAt, buildStack, stackChecks, nextGroupLead } from '../../src/engine/stack';
import { computePath, buildFlagGrid, pathBuildStack, TERRAIN_COST } from '../../src/engine/move';
import { fogBit } from '../../src/engine/fog';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const go = (w: World, s: GameState, armies: number[], x: number, y: number) => apply(s, { type: 'move', armies, to: { x, y } }, w);

describe('stacks at Mirea on turn 1', () => {
  const { w, s } = turn1();
  const lead = stackLeadAt(s, w, 86, 8, 0);
  test('the hero leads (fight order + 50 for heroes)', () => {
    expect(s.armies[lead]!.types[0]).toBe(HERO);
  });
  test('two slots: hero selected (14 MP), Heavy Cav. its own group (16 MP)', () => {
    const slots = buildStack(s, w, lead);
    expect(slots.map(x => [s.armies[x.army]!.mp, x.group, x.selected])).toEqual([[14, 0, true], [16, 1, false]]);
    expect(stackChecks(slots)).toEqual(['check', 'x']);
  });
  test('Next Group picks the Mirea stack and marks it visited', () => {
    expect(nextGroupLead(s, w, 0)).toBe(lead);
    const r = apply(s, { type: 'nextGroup' }, w);
    expect(r.events).toEqual([{ type: 'nextGroupSelected', armies: [lead] }]);
    expect(r.state.armies[lead]!.visited).toBe(true);
  });
});

describe('the original\'s turn-1 walk', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  const a = go(w, s, [hero], 86, 11);
  test('down the road to (86,11): path (86,9),(86,10),(86,11), cost 3, 14 -> 11', () => {
    expect(a.events[0]).toEqual({ type: 'moved', armies: [hero], path: [{ x: 86, y: 9 }, { x: 86, y: 10 }, { x: 86, y: 11 }] });
    expect(a.events).toHaveLength(1);
    expect(a.state.armies[hero]!.mp).toBe(11);
    expect(a.state.armies[hero]!.orders).toBe(0);       // arrived: orders cleared
  });
  const b = go(w, a.state, [hero], 87, 11), c = go(w, b.state, [hero], 88, 11), d = go(w, c.state, [hero], 89, 11);
  test('east through marsh: 11 -> 6 -> 1', () => {
    expect(b.state.armies[hero]!.mp).toBe(6);
    expect(c.state.armies[hero]!.mp).toBe(1);
  });
  test('the fourth click is refused with 1 MP left; the path is kept (orders to (89,11))', () => {
    expect(d.events).toEqual([{ type: 'moveRefused', reason: 'noMoves' }]);
    const h = d.state.armies[hero]!;
    expect([h.x, h.y, h.mp, h.orders, h.dest.x, h.dest.y]).toEqual([88, 11, 1, 1, 89, 11]);
  });
  test('moving reveals 3x3 around each step', () => {
    expect(fogBit(c.state.fogVisible, 0, 89, 12)).toBe(true);
  });
  test('the Heavy Cav. stayed in Mirea with 16 MP', () => {
    const cav = d.state.armies.findIndex(x => x.owner === 0 && x.types[0] === 4);
    expect([d.state.armies[cav]!.x, d.state.armies[cav]!.y, d.state.armies[cav]!.mp]).toEqual([86, 8, 16]);
  });
});

describe('costs and blocking', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  test('terrain cost table (FUN_10044110): mountains block', () => {
    expect(TERRAIN_COST).toEqual([1, 1, 1, 2, 4, 6, 0, 2, 5, 2, 1, 2]);
  });
  test('a neutral city (Myre, 87..88 x 14..15) is blocked for a human ground stack except as the destination', () => {
    const g = buildFlagGrid(s, w, pathBuildStack(s, w, [hero]));
    expect(g[14 * 112 + 87]! & 7).toBe(0);
    expect(g[8 * 112 + 86]! & 0x80).toBe(0x80);       // own city flag
  });
  test('a path onto Myre stops in front and reports the deferred attack', () => {
    const fresh = structuredClone(s);
    fresh.armies[hero]!.mp = 40;                       // enough to reach Myre this turn
    const r = go(w, fresh, [hero], 87, 14);
    expect(r.events.at(-1)).toMatchObject({ type: 'attackDeferred', at: { x: 87, y: 14 } });
    const h = r.state.armies[hero]!;
    expect(Math.max(Math.abs(h.x - 87), Math.abs(h.y - 14))).toBe(1);
  });
  test('an unreachable tile is refused with noPath and the orders are cleared', () => {
    expect(computePath(s, w, [hero], { x: 0, y: 0 })).toBe(null);
    const r = go(w, s, [hero], 0, 0);
    expect(r.events).toEqual([{ type: 'moveRefused', reason: 'noPath' }]);
    expect(r.state.armies[hero]!.orders).toBe(0);
  });
  test('cancelPath clears stored orders', () => {
    const p = apply(s, { type: 'setPath', armies: [hero], to: { x: 86, y: 11 } }, w).state;
    expect(p.armies[hero]!.orders).toBe(1);
    expect(apply(p, { type: 'cancelPath', armies: [hero] }, w).state.armies[hero]!.orders).toBe(0);
  });
  test('step S from Mirea is a one-step move without a search (adjacent, same element)', () => {
    const r = apply(s, { type: 'step', armies: [hero], dir: 4 }, w);   // S
    expect(r.events[0]).toEqual({ type: 'moved', armies: [hero], path: [{ x: 86, y: 9 }] });
  });
});
```
Turn-2 expectations (the drag from (88,11) to (90,13) ends there with "08"; the turn-2 drag to
(81,15) stops short at (89,15)) need end of turn and are in Task 10's tests.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/move.test.ts`
Expected: FAIL (`Cannot find module '../../src/engine/stack'`).

- [ ] **Step 3: Implement**

Transliterate, keeping the C structure and comments (each function cites its PPC FUN):
`PathDirFromDelta` 12799, `PathBuildStack` 12807, `PathStackSig` 12869, `PathMoversMinMP`
12876, `CityIsCoastal` 12889, `PathCityIndexAt` 12903, `BuildPathFlagGrid` 12938,
`PathStepCost` 13003, `PathRelaxCost` 13033, `PathSetPenalty` 13057, `PathSearch` 13086
(destination-rooted Chebyshev passes: negative = open; two more passes after the source is
expanded; attempt 1 widens to ±50, ±20 flying; cap 400 passes), `PathDirToward` 13170,
`PathTrace` 13188 (dir offsets `[0, 7, 1, 6, 2, 5, 3, 4]` from the base direction; flyers
accept an equal label), `ComputePathGridOnly`/`TracePreviewPath` 13229-13282,
`ComputeWavefrontPath` 13282 (adjacent one-step shortcut), `PathUnitsAt` 13334,
`PathCityOwnerAt` 13355, `PathMoveStackTo` 13369 (clears tile bit 0x20, `+0x2D = 0`, fog),
`ExecutePathSteps` 13468 (budget; stop rules: foreign city → result 5, foreign army → 3,
≤ 8 units per tile; MP −= cumulative cost; arrival clears `+0x32`), `IsAdjacentAttackTarget`
13632, `RunStoredPath` 13789, `MoveSelectedArmyBy` 33117 (pending path first, then the
single step; never auto-selects), `StackLeadAt` 12294, `BuildStackArrays` 12315 (fight order
`fightOrder[p*29 + type]`, hero +50; insertion sort; groups renumbered), `StackCheckStates`
33646, `SelectNextArmy` 12129 **without** its remake-only turn-1 rule (12129-: "strongest,
leftmost" on `gs+0x136 == 0` is not the original's FUN_100559ac; ledger item). `PathAnimateStep`
is UI (Task 14): the engine reports the committed steps in `moved.path`.
`GetMovementCost` (12718) is the legacy query: do not port it.

The map army bit (tile byte 1, 0x10) is kept in `s.tileFlags`: set on the new tile, cleared on
the old one when no record of the owner remains there (main.c:3206 stamp layout
`(b & 0xE0) | 0x10 | owner`).

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/move.test.ts tests/unit/newgame.test.ts`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/engine tests
git commit -m "engine: stacks, Next Group and the PPC path core (ground and flying; boats and combat deferred)"
```

---

### Task 10: Engine: end turn, AI stub, later turns

`endTurn` transliterates the human branch of the End Turn handler (main.c:32741 → 29715
`AdvanceToNextPlayer`): selection is UI state, pending orders are not run, the round boundary
(turn + 1, `ProcessNeutralCities` 28626 — a no-op unless neutrals are Active, ported as is —,
order reset and Random Turns shuffle, `EliminateDeadPlayers` 29570 only as far as "a side
with no city": later milestones show its notices), then for each next alive player
`processStartOfTurn`; an AI player gets the **stub** (`aiTurnStub`: emits `aiTurn`, changes
nothing, calls no `Random()`); the first human player ends the loop. Then the human's turn
start of main.c:30040-30160: `turnBegins` (the UI centres on the capital first), the paid hero
offer `ShowHeroHire(cur, false)` (21544, remake order: caps → cost `301 + rnd(400)` or `1001 +
rnd(600)` → gold check → `rnd(30) < 6` → city `rnd(owned)`; `heroOffer` with `pending`), and
`fogUpdatePlayer`. `answerHero` for a paid offer charges the cost and, from turn 2 on, adds
allies (`HeroBringsAllies` 21524, `HeroAllyType` 21507: one `rnd(n)` over types with stat 13,
then `rnd(100) + 1` → 1/2/3); `hire: false` declines. `LoadAndPlayMusic`'s `Random()` (328) is
sound (milestone 5) and is not modelled: ledger item for the M3 lockstep (run the C remake with
music off).

**Files:**
- Create: `src/engine/turn.ts`, `src/engine/ai.ts`, `tests/unit/turn.test.ts`
- Modify: `src/engine/heroes.ts` (paid offers, allies), `src/engine/commands.ts` (import `./turn`)

**Interfaces:**
- Produces: `endTurn` handler; `aiTurnStub(s: GameState, w: World, p: number, ev: GameEvent[]): void` (`src/engine/ai.ts`, the place milestone 4 replaces); `heroOfferCheck(s, w, p, initial: boolean): HeroOffer | null` (`src/engine/heroes.ts`).
- `endTurn` events, in order: `aiTurn` for each AI side that plays, then `turnBegins`, then `heroOffer` when one is made.

- [ ] **Step 1: Write the failing tests**

`tests/unit/turn.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { apply } from '../../src/engine/commands';
import { stackLeadAt } from '../../src/engine/stack';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const MIREA = 1;
const end = (w: World, s: GameState) => apply(s, { type: 'endTurn' }, w);
const go = (w: World, s: GameState, armies: number[], x: number, y: number) => apply(s, { type: 'move', armies, to: { x, y } }, w).state;

/** The original's turn 1: the hero walks to (88,11) with 1 MP left. */
function walked() {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  let t = go(w, s, [hero], 86, 11);
  t = go(w, t, [hero], 87, 11); t = go(w, t, [hero], 88, 11);
  return { w, s: t, hero };
}

describe('end of turn 1 (AI stubbed)', () => {
  const { w, s, hero } = walked();
  const r = end(w, s);
  test('seven AI turns, then the Sirians\' turn 2', () => {
    expect(r.events.map(e => e.type).slice(0, 8)).toEqual([...Array(7).fill('aiTurn'), 'turnBegins']);
    expect(r.events.filter(e => e.type === 'aiTurn').map(e => (e as { player: number }).player)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(r.events[7]).toEqual({ type: 'turnBegins', player: 0, turn: 2 });
    expect([r.state.turn, r.state.current]).toEqual([2, 0]);
  });
  test('treasury 268 = 234 + 38 - 4 (original turn-2 shot)', () => {
    expect(r.state.players[0]!.gold).toBe(268);
  });
  test('moves reset to base + min(left, 2): hero 14 + 1 = 15 (shot "15"), Heavy Cav. 16 + 2 = 18', () => {
    expect(r.state.armies[hero]!.mp).toBe(15);
    expect(r.state.armies.find(a => a.owner === 0 && a.types[0] === 4)!.mp).toBe(18);
  });
  test('the only Random() call is the turn-2 hero cost roll (268 gold < 301: no offer)', () => {
    expect(r.state.rngCalls - s.rngCalls).toBe(1);
    expect(r.events.some(e => e.type === 'heroOffer')).toBe(false);
  });
  test('AI income was collected on their turns', () => {
    expect(r.state.players[1]!.gold).toBeGreaterThan(75);
  });
});

describe('turns 2 and 3 as in the original\'s shots', () => {
  const { w, s, hero } = walked();
  const t2 = end(w, s).state;
  test('turn-2 drag to (90,13) ends there with 8 MP ("08", drag_test.armydrag_end)', () => {
    const t = go(w, t2, [hero], 90, 13);
    expect([t.armies[hero]!.x, t.armies[hero]!.y, t.armies[hero]!.mp]).toEqual([90, 13, 8]);
  });
  test('turn-2 map drag towards (81,15) goes round Myre and stops short at (89,15), orders kept', () => {
    const t = go(w, t2, [hero], 90, 13);
    const r = apply(t, { type: 'move', armies: [hero], to: { x: 81, y: 15 } }, w);
    expect(r.events.at(-1)).toEqual({ type: 'stoppedShort', armies: [hero] });
    const h = r.state.armies[hero]!;
    expect([h.x, h.y, h.orders, h.dest.x, h.dest.y]).toEqual([89, 15, 1, 81, 15]);
  });
  test('turn 3: 302 gold (screens2 turn-3 shot)', () => {
    const t3 = end(w, end(w, t2).state).state;
    expect([t3.turn, t3.players[0]!.gold]).toEqual([3, 302]);
  });
});

describe('production', () => {
  test('Heavy Inf. set on turn 1 appears in Mirea at the start of turn 3 with the slot\'s moves', () => {
    const { w, s } = turn1();
    const m = s.cities[MIREA]!, k = m.slots.indexOf(1);
    let t = apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state;
    const turnsNeeded = m.slotTurns[k]!;
    const before = t.armies.length;
    for (let i = 0; i < turnsNeeded; i++) t = end(w, t).state;
    const made = t.armies.slice(before).filter(a => a.owner === 0 && a.types[0] === 1);
    expect(made).toHaveLength(1);
    expect(made[0]!.mp).toBe(m.slotMove[k]);
    expect(t.cities[MIREA]!.progress).toBe(turnsNeeded);   // reloaded
  });
});

describe('paid hero offers (turn >= 2)', () => {
  test('with gold, some seed brings an offer of 301..700; hiring charges it and adds 1-3 allies of one ally type', () => {
    let found = false;
    for (let seed = 1; seed <= 300 && !found; seed++) {
      const { w, s } = turn1(seed);
      const rich: GameState = { ...s, players: s.players.map((p, i) => (i === 0 ? { ...p, gold: 5000 } : p)) };
      const r = end(w, rich);
      const offer = r.events.find(e => e.type === 'heroOffer');
      if (!offer || offer.type !== 'heroOffer') continue;
      found = true;
      expect(offer.offer.cost).toBeGreaterThanOrEqual(1001);    // a hero is already owned: 1001..1600
      expect(offer.offer.cost).toBeLessThanOrEqual(1600);
      const h = apply(r.state, { type: 'answerHero', hire: true, name: 'X', female: false }, w);
      expect(h.state.players[0]!.gold).toBe(r.state.players[0]!.gold - offer.offer.cost);
      const hired = h.events.find(e => e.type === 'heroHired');
      expect(hired && hired.type === 'heroHired' && hired.allies).toBeGreaterThanOrEqual(1);
      const heroRec = h.state.armies[(hired as { army: number }).army]!;
      expect(heroRec.types[0]).toBe(HERO);
    }
    expect(found).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/turn.test.ts`
Expected: FAIL (`unknown command endTurn`).

- [ ] **Step 3: Implement**

`src/engine/turn.ts`: the `endTurn` handler as described above (main.c:29715-30160, cite each
block). `src/engine/ai.ts`:
```ts
// Milestone 4 replaces this with the port of ExecuteAITurn (main.c:28104, the 20-step pipeline
// AIStep0-19). M2 stub: the AI side's start of turn has already run (income, upkeep,
// production, moves); the stub only tells the UI to show the side's progress strip. It calls
// no Random(), so from the first AI turn on the RNG differs from the C remake's.
import type { GameState } from './state';
import type { World } from '../data/world';
import type { GameEvent } from './commands';
export function aiTurnStub(_s: GameState, _w: World, p: number, ev: GameEvent[]): void {
  ev.push({ type: 'aiTurn', player: p });
}
```
`src/engine/heroes.ts`: `heroOfferCheck` (paid path) and the paid branch of `answerHero`
(gold, allies: `AddAlliesToStack` 19205), with `HeroAllyType` and `HeroBringsAllies`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/turn.test.ts tests/unit/move.test.ts tests/unit/newgame.test.ts`
Expected: all pass. The two turn-2 positions come from the original's shots
(`full_t1_t3_65_drag_test.armydrag_end.png`, `screens2_86_t3.png`); if they fail, debug the
path core against the remake before touching them.

- [ ] **Step 5: Commit**

```bash
git add src/engine tests
git commit -m "engine: end turn and turn start for every side, AI stub, paid hero offers with allies"
```

---

### Task 11: The map window

The document window "untitled" with the map, the turn strip, the scroll bars and the grow box,
drawn from the state. Transliterates `DrawMapInWindow` (main.c:8432-9822) in its draw order:
terrain (8512-8571), roads (8580-8631), port anchors (8633-8649), sites pass 0 and cities
pass 1 (8652-8811), army sprites (8908-9057), stack flags (9059-9150), path preview
(9260-9320), selection halo and the selected sprite (9322-9402), then the turn strip
(9749-9817) and the scroll bars and grow box (9652-9679, 9819). Not ported: the defend
indicator (9152-9210, a remake invention drawing the boat sprite), city labels (8813-8906,
off in the original), the vectoring/order dots, signposts and SGN labels (9404-9600,
remake-only), and the hidden-map fog drawing (9212-9255: unverified against the original;
Erythea's default Beginner setup has no hidden map; milestone 5 with Edit Options).

This task also creates the `GameController`, the UI-side owner of the game state.

**Files:**
- Create: `src/ui/game/layout.ts`, `src/ui/game/controller.ts`, `src/ui/game/mapwin.ts`, `src/gfx/sprites.ts`, `tests/util/gamescreen.ts`, `tests/unit/mapwin.test.ts`, `tests/golden/cityprod_t1_full.png`
- Modify: `tests/golden/README.md`, `tests/util/masks.ts` (add `cursorBox`)

**Interfaces:**
- Produces (`src/ui/game/layout.ts`, main.c:35700-35790 at 1024×768):
  ```ts
  export const MAP_CONTENT = rect(10, 40, 801, 765);      // "untitled" content (10,40)-(W-223,H-3)
  export const SCROLLBAR = 15, TURN_VIEW_W = 199;          // main.c:1561-1564
  export const MAP_VIEW_W = 776, MAP_VIEW_H = 710;         // content minus the scroll bars (main.c:8446)
  export const OVERVIEW = rect(797, 34, 1021, 346), CONTROL = rect(797, 362, 1021, 476), INFO = rect(797, 492, 1021, 621);
  ```
- Produces (`src/ui/game/controller.ts`):
  ```ts
  export type Phase = 'play' | 'banner' | 'hero' | 'city' | 'ai' | 'busy';
  export type Selection = { lead: number; slots: StackSlot[] };
  export class GameController {
    constructor(readonly a: Assets, readonly w: World, state: GameState);
    state: GameState;
    /** Map origin in pixels (sViewportX*40 + sViewPixX, ...). */
    view: Point;
    selection: Selection | null;
    /** Drag or hover path preview (main.c:9260 sDragPreview / sPreviewCum). */
    preview: { steps: Point[]; cum: number[] } | null;
    haloFrame: number;                 // 0..3, PICT 1002 frame (main.c:36000)
    phase: Phase;
    controlsLive: boolean;             // sControlsLive
    ai: { player: number; progress: number } | null;
    onChange: () => void;
    /** main.c:1731 CenterViewportOn. */
    centerOn(tx: number, ty: number): void;
    /** main.c:1762 RevealTile (PPC FUN_100836dc): keep a <=280px box around the tile visible. */
    reveal(tx: number, ty: number): void;
    /** Screen point -> tile, or null outside the map view (main.c:33900). */
    tileAt(x: number, y: number): Point | null;
    /** The selected records (selected slots of the selection, lead first). */
    selectedArmies(): number[];
    /** apply() a command, keep the new state, return its events. */
    send(c: Command): GameEvent[];
  }
  ```
- Produces (`src/ui/game/mapwin.ts`): `class MapWindow implements Win` (`name: 'map'`, `layer: 'document'`, `frame() = docFrame(MAP_CONTENT)`), and `drawMapView(p: Port, ctl: GameController): void` (the map, clipped to the 776×710 view), `drawTurnStrip(p, ctl)`.
- Produces (`src/gfx/sprites.ts`): `sheetKey(b: Bitmap): number` (the transparent index: the sheet's pixel (0,0) through `color2Index`, except PICT 30024 whose key is at (310,26) and PICT 30010 fixed at 0xEFEFEF, main.c:3822); `drawArmySprite(p, a: Assets, owner: number, sprite: number, x: number, y: number, faded = false)` (main.c:33576: PICT 30000+owner, neutral 0x0F → 30008, src `(idx%16*32, floor(idx/16)*30)` 32×29, mode 36; faded = each non-key pixel `(c + 0xFFFF)/2`); `drawSmallShield(p, a, side, x, y)` (main.c:4677: PICT 30010 `(112 + floor(f/4)*16, 94 + (f%4)*14)` 11×14).
- `tests/util/gamescreen.ts`: `gameScreen(w: World, s: GameState, golden: string, prep?: (c: GameController) => void)` → `{ ctl, wm, port, draw(): void, diff(r: Rect, masks?: Rect[]): number, dump(name, r) }`. It builds a 1024×768 game port, a `WindowManager` with the game windows (`openGameWindows(wm, ctl)`, filled by Tasks 11-13), centres on the current player's capital, runs `prep`, draws, and compares against `tests/golden/<golden>`.
- `tests/util/masks.ts`: `cursorBox(x: number, y: number): Rect` = `rect(x - 8, y - 8, x + 16, y + 16)` (any of the game's 16×16 crsr cursors with its hotspot inside).

- [ ] **Step 1: Copy the golden**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'o_cityprod.png').convert('RGB').save('tests/golden/cityprod_t1_full.png')
PY
```
`o_cityprod.png` (turn 1, Mirea's city window with Heavy Inf. chosen) is the one shot where the
Control Strip is collapsed, so the turn strip shows ("Turn 1", 8 shields, Sirians boxed).

- [ ] **Step 2: Write the failing tests**

`tests/unit/mapwin.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { rect } from '../../src/gfx/bitmap';
import { MAP_CONTENT, MAP_VIEW_W, MAP_VIEW_H } from '../../src/ui/game/layout';

const VIEW = rect(MAP_CONTENT.left, MAP_CONTENT.top, MAP_CONTENT.left + MAP_VIEW_W, MAP_CONTENT.top + MAP_VIEW_H);

describe('viewport', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  test('turn 1 centres on Mirea (86,8): origin (3072,0), as measured on the original', () => {
    expect(g.ctl.view).toEqual({ x: 3072, y: 0 });
  });
  test('screen to tile: the script\'s clicks', () => {
    expect(g.ctl.tileAt(398, 380)).toEqual({ x: 86, y: 8 });
    expect(g.ctl.tileAt(398, 500)).toEqual({ x: 86, y: 11 });
    expect(g.ctl.tileAt(518, 500)).toEqual({ x: 89, y: 11 });
    expect(g.ctl.tileAt(5, 500)).toBe(null);
  });
  test('reveal() does not scroll when the 280px box is visible', () => {
    g.ctl.reveal(89, 11);
    expect(g.ctl.view).toEqual({ x: 3072, y: 0 });
  });
});

describe('map window vs the original', () => {
  test('turn 1 map view (map_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png');
    expect(g.diff(VIEW, [cursorBox(718, 455)])).toBeLessThanOrEqual(0.005);
  });
  test('turn strip: "Turn 1", eight shields, Sirians boxed (cityprod_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'cityprod_t1_full.png');
    const strip = rect(MAP_CONTENT.left, MAP_CONTENT.bottom - 15, MAP_CONTENT.left + 199, MAP_CONTENT.bottom);
    expect(g.diff(strip, [rect(0, 744, 17, 768)])).toBeLessThanOrEqual(0.005);   // the collapsed Control Strip tab, (0,744)-(16,767) in the shot
  });
  test('scroll bars and grow box, active (map_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png');
    expect(g.diff(rect(MAP_CONTENT.left + 199, MAP_CONTENT.bottom - 15, MAP_CONTENT.right, MAP_CONTENT.bottom + 1))).toBeLessThanOrEqual(0.005);
    expect(g.diff(rect(MAP_CONTENT.right - 15, MAP_CONTENT.top - 1, MAP_CONTENT.right + 1, MAP_CONTENT.bottom - 14))).toBeLessThanOrEqual(0.005);
  });
});
```

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/mapwin.test.ts`
Expected: FAIL (`Cannot find module '../util/gamescreen'`).

- [ ] **Step 4: Implement**

`GameController.centerOn` (main.c:1731, 776×710 view, 112×156 map):
```ts
centerOn(tx: number, ty: number) {
  const px = tx * TILE + TILE / 2 - Math.trunc(MAP_VIEW_W / 2), py = ty * TILE + TILE / 2 - Math.trunc(MAP_VIEW_H / 2);
  const maxX = MAP_W * TILE - MAP_VIEW_W, maxY = MAP_H * TILE - MAP_VIEW_H;
  this.view = { x: Math.max(0, Math.min(px, maxX)), y: Math.max(0, Math.min(py, maxY)) };
}
tileAt(x: number, y: number): Point | null {
  const lx = x - MAP_CONTENT.left, ly = y - MAP_CONTENT.top;
  if (lx < 0 || ly < 0 || lx >= MAP_VIEW_W || ly >= MAP_VIEW_H) return null;
  return { x: Math.trunc((lx + this.view.x) / TILE), y: Math.trunc((ly + this.view.y) / TILE) };
}
```
`reveal`: transliterate main.c:1762-1800 on `this.view`. `send`: `const r = apply(this.state,
c, this.w); this.state = r.state; this.onChange(); return r.events;`.

`drawMapView`: set `p.origin = {x: MAP_CONTENT.left, y: MAP_CONTENT.top}`, `p.clip = rect(0,
0, 776, 710)`; each element at `(tx*40 - view.x, ty*40 - view.y)`; loop over the visible
tiles `floor(view/40) .. +tilesWide` (`776/40 + 2`, main.c:8446). Terrain: sheet PICT 30022 if
`idx < 96` else 30023, local `idx % 96` at `(local%16*40, floor(local/16)*40)`, srcCopy
(through `color2Index`, as `drawPicture` does). Roads: `t = roadTile - 1`, PICT 30021 at
`(t%13*48, floor(t/13)*40)`, transparent with the sheet's (0,0) key. Anchors: tile byte 1 bit
0x80 → PICT 30010 (0,0,32,30). Cities (pass 1): 80×80 from PICT 30023 at
`((owner+1)%7*80, floor((owner+1)/7)*80)`, neutral owner+1 = 0, at the city's top-left tile.
Armies: one per tile, chosen as main.c:8908-9057 says (selected first, then hero, then lowest
index); sprite at (+8,+7). Flags: main.c:9059-9150 (pole lines, pennant from the owner's
sheet `(464, top, 512, top+8)` with `top = [29,38,47,56][min(n,4)-1]`). Path preview: rings
(the 14×14 1-bit glyphs inline at main.c:9285-9294; copy them into `src/gfx/art.ts` as
`PATH_RING`/`PATH_RING_CROSSED`) at (+17,+13), crossed when `cum[i] > mp`; last step
`DrawArmyGhostAt` (33621). Halo: PICT 1002 frame `haloFrame` `(f*32, 0, f*32+31, 30)` at
(+8,+7), then the selected sprite again.

`drawTurnStrip`: main.c:9749-9817 (white strip, black line, "Turn " + n in Chicago 12 at
(3, bottom-15+11), shields of alive sides in turn order at `67 + 16*slot` with slots starting
at `8 - alive`, the current side's slot boxed).

`MapWindow.draw(p, active)`: `drawDocWindow(p, MAP_CONTENT, 'untitled', active)` (Task 5), the
view, the turn strip, `drawScrollBar` ×2 (inactive when `!active`) and `drawGrowBox`.
`openGameWindows(wm, ctl)` (in `src/ui/game/controller.ts`) adds the `MapWindow`; Tasks 12
and 13 add the others there.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/mapwin.test.ts`
Expected: 6 passed, each window rect ≤0.5%.

- [ ] **Step 6: Commit**

```bash
git add src/ui/game src/gfx tests
git commit -m "ui: map window (terrain, roads, cities, armies, flags, turn strip, scroll bars) and the game controller"
```

---

### Task 12: The overview window

The floating "Stategy Map" window: the 224×312 overview of the whole map with city shields,
ruins and the viewport frame, plus the dialog variants the hero offer and city window use.
Transliterates `BuildOverviewBase` (main.c:9843-9922, PPC FUN_10063af8) and `DrawOverviewTo`
(9931-10165). The hill pool is seeded with the constant the C remake uses (0x2AA0D649, the
reference run's `randSeed`); the original rolls it from the live `randSeed`, so the hill
speckle varies between the original's runs: if the golden differs only on hill pixels, mask
them (`hillMask(w)`) and record it in the ledger. Not ported: the remake's army dots (gated
off), its selected-army crosshair and fog on the overview (unverified).

**Files:**
- Create: `src/ui/game/overview.ts`, `tests/unit/overview.test.ts`
- Modify: `src/ui/game/controller.ts` (`openGameWindows` adds the overview)

**Interfaces:**
- Produces:
  - `buildOverviewBase(a: Assets, w: World): Uint8Array` — 224×312 pltt indices (2 px per tile): PICT 1012 under, then per tile 4 quadrant pixels from MAPCOLOR (`w.mapColor`: road → `[1120 + q*20 + idx]`, else `[q*256 + idx]`; `< 16` remapped through the LE short at `[1024 + col*2]`; non-road colour 5 skipped; 15 → white), hills/mountains (tile index 80..95, no road) from the 256-entry pool.
  - `drawOverview(p: Port, ctl: GameController, left: number, top: number, mode: 'window' | 'dialog' | 'cityPane'): void` — `window`: base + city shields (neutral PICT 30010 (131,54,139,62), owner p `(p*16+7, 86)` 8×8 at `(2x-1, 2y-1)`, mode 36) + ruins (2×2 white at `(2x, 2y)`) + the viewport frame (2-px white `FrameRect` of `(vx/20, vy/20, (vx+776+19)/20+1, (vy+710+19)/20+1)` inset by -2); `dialog` (hero offer, city Info/Build): base + shields + ruins, no frame; `cityPane` (city Production/Vectoring): base + the 10×10 selection shield (PICT 30010 (96,94,106,104)) on each of the current player's cities (map-click-cursor-table memory).
  - `class OverviewWindow implements Win` (`name: 'overview'`, `layer: 'floating'`, `frame() = floatFrame(OVERVIEW)`).

- [ ] **Step 1: Write the failing tests**

`tests/unit/overview.test.ts`:
```ts
import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { buildOverviewBase } from '../../src/ui/game/overview';
import { OVERVIEW } from '../../src/ui/game/layout';
import { testAssets } from '../util/harness';

test('the base is 224x312 (2 px per tile of the 112x156 map)', () => {
  const { w } = turn1();
  expect(buildOverviewBase(testAssets(), w).length).toBe(224 * 312);
});

test('overview window on turn 1 matches the original (map_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  expect(g.diff(OVERVIEW, [cursorBox(718, 455)])).toBeLessThanOrEqual(0.005);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/overview.test.ts`
Expected: FAIL (`Cannot find module '../../src/ui/game/overview'`).

- [ ] **Step 3: Implement**

Transliterate as described, caching the base per world (it never changes in M2: razing is
milestone 3). `OverviewWindow.draw`: `drawFloatWindow(p, OVERVIEW, true)` then
`drawOverview(p, ctl, OVERVIEW.left, OVERVIEW.top, 'window')`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/overview.test.ts`
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add src/ui/game tests
git commit -m "ui: overview window (PPC FUN_10063af8 base, shields, ruins, viewport frame)"
```

---

### Task 13: The control and info windows

The button area (View 1008 on marble) and the info area: the idle treasury (ABITS icons with
cities / gold / income / upkeep), the stack panel while a stack is selected, the AI progress
strip during AI turns, and blank marble while the controls are not live. Transliterates
`DrawButtonArea` (main.c:33492-33518) with `PanelButtonEnabled` (33439-33490),
`DrawT3DIconButton`/`PlotCIconState` (33289-33341), `DrawT3DScrollPad`/`Cell` (33341-33403),
`DrawT3DDiamond` (33403), `ButtonAreaHit` (33521); the info-area branch of `HandleUpdate`
(35027-35191: marble aligned to the bottom, `BlitAbits` 33543, `DrawAbitsNumber` 33564,
`DrawStackPanel` 33660-33712 with `DrawArmySpriteAt` 33576, the AI strip 35043-35132).
**Ruling:** the AI strip is drawn in the info window and redrawn when the progress changes
(the remake invalidates the control window by mistake, main.c:23580). `DrawInfoStackUI` and
`HandleInfoStackClick` (34626, 34804) are dead code: not ported.

**Files:**
- Create: `src/ui/game/controlwin.ts`, `src/ui/game/infowin.ts`, `tests/unit/panels.test.ts`, goldens `select_t1_full.png`, `step3_t1_full.png`, `ai_t3s_full.png`, `ai_t10s_full.png`
- Modify: `src/ui/game/controller.ts` (`openGameWindows`), `tests/golden/README.md`

**Interfaces:**
- Produces:
  - `class ControlWindow implements Win` (`name: 'control'`, floating, `CONTROL`); `buttonAt(x: number, y: number): number | null` (local hit, main.c:33521: 0..12 buttons, 100+cell for the pad); `buttonEnabled(ctl, i): boolean` (33439); `BUTTON_COMMANDS`: the command each button sends (34578-34607: Move 0x57A, Next 0x57D, Leave 0x57E, Defend 0x57F, Deselect 0x580, Path 0x57C, Delete 0x57C, Help beep, Diplomacy (5,9), shortcut slots `sShortcutSlot` = {23 Search, 0 Move All, 20 Inspect Heroes, 24 End Turn} → cicn 2023, 2000, 2020, 2024).
  - `class InfoWindow implements Win` (`name: 'info'`, floating, `INFO`); `stackPanelHit(ctl, x, y): { kind: 'ring' | 'check'; slot: number } | { kind: 'grp' } | null` (33716).
  - `src/ui/game/controller.ts`: `GameController.panelState(): 'blank' | 'treasury' | 'stack' | 'ai'` (blank when `!controlsLive` and no AI turn; ai while `ai` is set; stack with a selection; else treasury).

- [ ] **Step 1: Copy the goldens**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
for src, dst in [('full_t1_t3_22_select_army.selected', 'select_t1_full'), ('full_t1_t3_36_step_east.e3', 'step3_t1_full'),
                 ('full_t1_t3_39_end_turn.t3s', 'ai_t3s_full'), ('full_t1_t3_41_end_turn.t10s', 'ai_t10s_full')]:
    Image.open(S + src + '.png').convert('RGB').save('tests/golden/' + dst + '.png')
PY
```
`ai_t3s_full.png` shows Stone Giants and `ai_t10s_full.png` Kingdoms, each strip fully coloured
(progress 100, checked while writing this plan).

- [ ] **Step 2: Write the failing tests**

`tests/unit/panels.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { apply } from '../../src/engine/commands';
import { stackLeadAt, buildStack } from '../../src/engine/stack';
import { CONTROL, INFO } from '../../src/ui/game/layout';

// Both shots show the strip complete (the side's AI has finished and the turn is in its hold):
// Stone Giants at 3 s and Kingdoms at 10 s after End Turn.
const AI_T3S = { player: 1, progress: 100 };
const AI_T10S = { player: 5, progress: 100 };

describe('turn 1, no selection (map_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
  test('control window: Next, pad (not centre), help, Move All, Inspect Heroes, End Turn lit', () => {
    expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005);
  });
  test('info window: 1 city, 234gp, 38gp, 4gp', () => {
    expect(g.diff(INFO)).toBeLessThanOrEqual(0.005);
  });
});

describe('Mirea stack selected (select_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'select_t1_full.png', c => {
    c.controlsLive = true;
    const lead = stackLeadAt(c.state, w, 86, 8, 0);
    c.selection = { lead, slots: buildStack(c.state, w, lead) };
  });
  test('control window with a selection', () => { expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005); });
  test('stack panel: hero 14 (check), Heavy Cav. 16 faded (X), Group Move 14', () => {
    expect(g.diff(INFO, [cursorBox(398, 380)])).toBeLessThanOrEqual(0.005);
  });
});

test('after the walk: one ring, "01" (step3_t1_full.png)', () => {
  const { w, s } = turn1();
  const lead = stackLeadAt(s, w, 86, 8, 0);
  let t = s;
  for (const [x, y] of [[86, 11], [87, 11], [88, 11], [89, 11]] as const) t = apply(t, { type: 'move', armies: [lead], to: { x, y } }, w).state;
  const g = gameScreen(w, t, 'step3_t1_full.png', c => {
    c.controlsLive = true;
    c.selection = { lead, slots: buildStack(c.state, w, lead) };
  });
  expect(g.diff(INFO)).toBeLessThanOrEqual(0.005);
  expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005);    // Move and Cancel Path lit: a path is pending
});

describe('banner up: controls not live (banner_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'banner_t1_full.png', c => { c.controlsLive = false; });
  test('every button disabled', () => { expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005); });
  test('info window is plain marble', () => { expect(g.diff(INFO)).toBeLessThanOrEqual(0.005); });
});

describe('AI progress strip', () => {
  for (const [golden, ai] of [['ai_t3s_full.png', AI_T3S], ['ai_t10s_full.png', AI_T10S]] as const) {
    test(golden, () => {
      const { w, s } = turn1();
      const g = gameScreen(w, s, golden, c => { c.controlsLive = false; c.ai = ai; });
      expect(g.diff(INFO, [cursorBox(939, 448)])).toBeLessThanOrEqual(0.005);
    });
  }
});
```

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/panels.test.ts`
Expected: FAIL (`Cannot find module` for the windows, via `openGameWindows`).

- [ ] **Step 4: Implement**

Transliterate the functions listed above. Rects (local, main.c:33265-33269 `kBtnRect`
{left, top, w, h}): Move 8,10,22,22 cicn 1000; Next 40,10 cicn 1002; Leave 72,10 cicn 1001;
Defend 104,10 cicn 1003; Deselect 137,10 cicn 1004; Path 8,39,56,23 cicn 1005; Delete
104,39,56,23 cicn 1006; Help diamond 73,39,22,22 cicn 1020; Diplomacy 168,60,48,48 cicn 1007;
slots 8/47/86/125, 69, 35×35 cicn 2000+slot; pad at (168,6), 3×3 cells of 16, cicn 1011-1019.
Disabled icons: each channel `v → 0x86 + v*(0xFF-0x86)/0xFF` (PlotCIconState) before the
CLUT mapping. ABITS = PICT 10004 (544×40, key (0,0)); idle icons (344,0)→(36,22),
(344,20)→(124,22), (384,0)→(36,78), (384,20)→(114,78); values embossed Illuria 17 cream at pen
x {78,149,67,149}, baselines {33,33,89,89} (gold/income/upkeep + "gp"). Values: cities = own
cities with `sType < 2`, income = Σ their income, upkeep = Σ `stats[2]/2` over own non-hero
units (main.c:35100-35190). Stack panel slots `L = 8 + 47*(i%4)`, `T = i<4 ? 2 : 66`; ring ABITS
`((((player + group) & 7) + 1)*32, 0)` 31×30 (empty `(512,0)`); MP digits ABITS `(64+8d, 30)`
8×10, at least two digits; check/X ABITS `(456, check?16:0)` 20×16 at `(12+47*(i%4), 46|110)`;
"Group"/"Move" STR# 1005 #1/#2 in Geneva 9 at (188,44)/(189,52), the minimum MP of the selected
slots in (185,63,33×12), Grp ABITS `(290, allSelected?20:0)` 32×20 at (188,77). AI strip: side
name (14 chars) sunken Illuria 17 in (0,10)-(224,29) in the side's flag colour (the most common
colour of PICT 30030+p row 9, x 133..314, excluding black, white and the key), flag strip
PICT 30030+p `(133,0)` 182×18 at (21,90), the unfinished part paled `r=(r+0xDDDD)/2,
g=(g+0xDDDD)/2, b=(b+0xFFFF)/2`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/panels.test.ts`
Expected: 9 passed.

- [ ] **Step 6: Commit**

```bash
git add src/ui/game tests
git commit -m "ui: control window (View 1008 buttons, scroll pad, enable rules) and info window (treasury, stack panel, AI strip)"
```

---

### Task 14: Map interaction: select, preview, move, scroll

Mouse and keys on the map and its windows, as the original's click dispatch does (memory
map-click-cursor-table; main.c:33745-34619 `HandleMouseDown`, 13688 `MapCursorType`, the key
handler 36476-36800). Engine changes go through `ctl.send()` only.

- Cursor types (`MapCursorType`, PPC FUN_1003b4a4): 0 none, 2 boat-move, 3 city info, 4
  Option, 5 select, 6 land-move, 7 ruin, 8/10 attack, 9 advisor, 11 Command = set path. The
  canvas cursor shows crsr `1000 + type` (Task 6 assets) as a CSS cursor, changed only when the
  id changes (main.c:13773).
- Press with a selection sets the path and previews it while the button is held (the preview
  follows the tile under the pointer); release runs it (`move`). Press on the stack's own tile
  with a pending path cancels it. A plain click with a pending path runs it (`runOrders`). A
  click on an own stack without a selection (or with Shift) selects it (`select` command +
  `buildStack` + `reveal`). A click on an own city without a selection opens the city window
  on the production pane (Task 17). Foreign-city and ruin windows are milestone 5: beep.
- After `moved`: the UI animates each committed step (`reveal` + redraw + `wait(3 ticks)`,
  main.c:13433 `PathAnimateStep`) and keeps the stack selected unless the engine reported
  `stoppedShort` (deselect, orders kept); `moveRefused { noMoves }` keeps the selection and
  shows the pending path's ghost; `moveRefused { noPath }` clears it and beeps (SND_CHORD,
  milestone 5 plays it).
- Option-drag pans the map (more than 4 px; `view = start - d`, in whole tiles as
  main.c:33911 does; Option-click without a drag on an own city opens its production pane).
- Overview: a press (and drag) recentres the map on the tile under the pointer
  (`centerOn(local/2)`, PPC FUN_100845a0).
- Scroll bars: arrows 3 tiles, page = a viewful, thumb tracking (main.c:33857).
- Control window buttons send their commands (Task 13 table); the scroll pad moves the view by
  3 tiles, the centre cell centres on the selection.
- Info window: stack panel ring / check / Grp clicks (main.c:33716; UI-only group changes,
  `StackToggleSlot`, `StackCommitGroups`, `StackGroupAll`, `StackUngroupAll` 12464-12585).
- Keys with a selection: arrows, Q W E A D Z X C, 1-9 (numpad layout) → `step`; S and 5 →
  `skip` then Next Group; Space → centre on the stack; Backspace/Delete → `cancelPath`;
  Tab/Return/Enter → End Turn (Task 18 wires it). The remake-only extras (Esc, N, F, ;, I, P,
  G, B, O, T, the edge hand cursor, the post-step edge recentre, the Ctrl-click inspector) are
  not ported.
- Halo: the frame advances every 6 ticks (main.c:36000-36014) through `wait()`; fast mode
  still animates it (it never touches engine state), tests set `haloFrame` directly.

**Files:**
- Create: `src/ui/game/mapinput.ts`, `src/ui/game/cursors.ts`, `tests/unit/interaction.test.ts`, goldens `move_t1_full.png`, `step1_t1_full.png`, `step2_t1_full.png`, `t2_full.png`, `hover_t2_full.png`, `armydrag_mid_full.png`, `armydrag_end_full.png`, `mapdrag_mid_full.png`, `mapdrag_end_full.png`, `minidrag_end_full.png`
- Modify: `src/ui/game/mapwin.ts`, `src/ui/game/overview.ts`, `src/ui/game/controlwin.ts`, `src/ui/game/infowin.ts`, `src/ui/game/controller.ts`, `src/main.ts` (CSS cursor), `tests/util/gamescreen.ts` (`click`, `press`, `drag`, `release`, `key`, `settle()`), `tests/golden/README.md`

**Interfaces:**
- Produces: `mapCursorType(ctl, tile: Point, mods: Mods): number` (`src/ui/game/cursors.ts`); `GameController.cursorId: number` (1000 + type) and `onCursor: (id: number) => void`; `GameController.animating: Promise<void>` (resolves when the step animation ends; `settle()` in tests awaits it).
- `tests/util/gamescreen.ts` gains `click(x, y, mods?)`, `press(x, y)`, `drag(x, y)`, `release(x, y)`, `key(k, mods?)` (through the `WindowManager`, exactly like the app), and `settle(): Promise<void>`.

- [ ] **Step 1: Copy the goldens**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
for src, dst in [('full_t1_t3_27_move_army.after4s', 'move_t1_full'), ('full_t1_t3_30_step_east.e1', 'step1_t1_full'),
                 ('full_t1_t3_33_step_east.e2', 'step2_t1_full'), ('full_t1_t3_46_hover_path.turn2', 't2_full'),
                 ('full_t1_t3_52_hover_path.hover', 'hover_t2_full'), ('full_t1_t3_60_drag_test.armydrag_mid', 'armydrag_mid_full'),
                 ('full_t1_t3_63_drag_test.armydrag_end', 'armydrag_end_full'), ('full_t1_t3_70_drag_test.mapdrag_mid', 'mapdrag_mid_full'),
                 ('full_t1_t3_73_drag_test.mapdrag_end', 'mapdrag_end_full'), ('full_t1_t3_83_drag_test.minidrag_end', 'minidrag_end_full')]:
    Image.open(S + src + '.png').convert('RGB').save('tests/golden/' + dst + '.png')
PY
```
All from one run of the `full_t1_t3` script, the 8:43-8:44 PM one (menu-bar clock). The
folder also holds a second run's turn-2 shots (8:15-8:16 PM: numbers 48, 51, 54, 62, 65, 72,
75, 82, 85); do not mix them in — in that run the overview drag did not recentre. Note the run
per file in the README.

- [ ] **Step 2: Write the failing tests**

`tests/unit/interaction.test.ts` (the original's `full_t1_t3` script, step by step; the halo
box of the selected stack is masked because its frame depends on timing):
```ts
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { MAP_CONTENT, MAP_VIEW_W, MAP_VIEW_H, CONTROL, INFO, OVERVIEW } from '../../src/ui/game/layout';
import type { GameController } from '../../src/ui/game/controller';

const VIEW = rect(MAP_CONTENT.left, MAP_CONTENT.top, MAP_CONTENT.left + MAP_VIEW_W, MAP_CONTENT.top + MAP_VIEW_H);
/** The halo of the stack on tile t: 31x30 at tile+(8,7) (main.c:9322). */
const halo = (c: GameController, tx: number, ty: number): Rect => {
  const x = MAP_CONTENT.left + tx * 40 - c.view.x + 8, y = MAP_CONTENT.top + ty * 40 - c.view.y + 7;
  return rect(x, y, x + 31, y + 30);
};
const all = [VIEW, CONTROL, INFO, OVERVIEW];

describe('turn 1 (full_t1_t3)', () => {
  test('select the Mirea stack, move down the road, step east twice, refused third', async () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'move_t1_full.png', c => { c.controlsLive = true; });
    g.click(398, 380);                                  // select (86,8)
    expect(g.ctl.selection?.slots.length).toBe(2);
    g.click(398, 500); await g.settle();                // (86,11)
    for (const r of all) expect(g.diff(r, [cursorBox(398, 500), halo(g.ctl, 86, 11)])).toBeLessThanOrEqual(0.005);
    g.click(438, 500); await g.settle();
    g.use('step1_t1_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(438, 500), halo(g.ctl, 87, 11)])).toBeLessThanOrEqual(0.005);
    g.click(478, 500); await g.settle();
    g.use('step2_t1_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(478, 500), halo(g.ctl, 88, 11)])).toBeLessThanOrEqual(0.005);
    g.click(518, 500); await g.settle();
    g.use('step3_t1_full.png');
    expect(g.ctl.selection).not.toBe(null);             // the original keeps it selected
    for (const r of all) expect(g.diff(r, [cursorBox(518, 500), halo(g.ctl, 88, 11)])).toBeLessThanOrEqual(0.005);
  });
});

describe('turn 2 (full_t1_t3)', () => {
  async function turn2() {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 't2_full.png', c => { c.controlsLive = true; });
    g.click(398, 380); g.click(398, 500); await g.settle();
    g.click(438, 500); await g.settle(); g.click(478, 500); await g.settle(); g.click(518, 500); await g.settle();
    g.endTurnForTest();                                 // engine endTurn + the human's turn start (no banner)
    return g;
  }
  test('turn 2 starts centred on Mirea, nothing selected', async () => {
    const g = await turn2();
    for (const r of all) expect(g.diff(r, [cursorBox(512, 330)])).toBeLessThanOrEqual(0.005);
  });
  test('hover preview from (88,11) to (91,13)', async () => {
    const g = await turn2();
    g.click(478, 500); g.move(598, 580);
    g.use('hover_t2_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(598, 580), halo(g.ctl, 88, 11)])).toBeLessThanOrEqual(0.005);
  });
  test('army drag: preview while held, move on release to (90,13) with "08"', async () => {
    const g = await turn2();
    g.click(478, 500);
    g.press(478, 500); g.drag(518, 540); g.drag(558, 580);
    g.use('armydrag_mid_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(558, 580), halo(g.ctl, 88, 11)])).toBeLessThanOrEqual(0.005);
    g.release(558, 580); await g.settle();
    g.use('armydrag_end_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(558, 580), halo(g.ctl, 90, 13)])).toBeLessThanOrEqual(0.005);
  });
  test('map drag past Myre: preview, then the stack stops short at (89,15) and is deselected', async () => {
    const g = await turn2();
    g.click(478, 500); g.press(478, 500); g.drag(558, 580); g.release(558, 580); await g.settle();
    g.press(300, 660); g.drag(250, 660); g.drag(200, 660);
    g.use('mapdrag_mid_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(200, 660), halo(g.ctl, 90, 13)])).toBeLessThanOrEqual(0.005);
    g.release(200, 660); await g.settle();
    expect(g.ctl.selection).toBe(null);
    g.use('mapdrag_end_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(200, 660)])).toBeLessThanOrEqual(0.005);
  });
  test('overview drag recentres the map', async () => {
    const g = await turn2();
    g.click(478, 500); g.press(478, 500); g.drag(558, 580); g.release(558, 580); await g.settle();
    g.press(300, 660); g.drag(200, 660); g.release(200, 660); await g.settle();
    g.press(900, 150); g.drag(930, 180); g.drag(960, 210); g.release(960, 210);
    g.use('minidrag_end_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(960, 210)])).toBeLessThanOrEqual(0.005);
  });
});
```
`gameScreen` also needs `use(golden)` (switch the golden being compared), `move(x, y)` (hover,
button up) and `endTurnForTest()` (sends `endTurn`, applies the human turn-start UI rules of
Task 18: centre on the capital, clear the selection, controls live; no banner). Add them.
In `mapdrag_end_full.png` the view has scrolled 50 px down: `reveal` during the step
animation (RevealTile) keeps the moving stack's 280-px box in view. In `minidrag_end_full.png`
the map is centred on the tile under the release point (the C remake's recentre-on-press rule,
PPC FUN_100845a0).

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/interaction.test.ts`
Expected: FAIL (`g.click is not a function`).

- [ ] **Step 4: Implement**

`src/ui/game/mapinput.ts`: the map window's `mouseDown`/`mouseMove`/`mouseUp`, transliterating
the branches of main.c:33900-34460 listed above, with the original-over-remake rulings (keep
the selection after `moveRefused`; deselect only after `stoppedShort`). Selection uses
`stackLeadAt` + `buildStack` (engine) and `send({type:'select'})` so the visited flag is set.
Animation: `ctl.animating = (async () => { for (const step of path) { ctl.reveal(step...);
ctl.onChange(); await wait(50); } })()` — 3 ticks = 50 ms at the original's pace; `wait`
resolves at once in fast mode (M1 `src/ui/speed.ts`). The overview, scroll bars, control and
info windows get their `mouseDown`/`mouseMove`/`mouseUp` as listed. `src/main.ts`:
`ctl.onCursor = id => { canvas.style.cursor = `url(${cursorUrl(id)}) ${hotX} ${hotY}, auto`; }`
with the PNG from `Assets.cursor(id)` turned into a data URL once per id (scale 1 cursor; at
larger scales the CSS cursor stays 16×16: recorded as a known gap).

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/interaction.test.ts`
Expected: 6 passed, every window ≤0.5%.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "ui: map interaction (cursor dispatch, select, path preview, drag-move, steps, pan, overview and scroll bars, keys)"
```

---

### Task 15: Turn banner (View 3100)

`ShowTurnSplash` (main.c:28477-28616): an altDBox window with content 339×331 at
`left = (1024-343)/2 + 1 = 341`, `top = 20 + (748-335)/3 + 1 = 158`; PICT 3100 at (10,10)
clipped one pixel short on the right and bottom (TPlainPicture); the side name (≤14 chars,
`players[p].name`) and "Turn " (STR_MISC #12, see main.c) + the turn number, each a
TSunkenText in TxSt 1014 (Illuria 36, red 0xFFFF,0,0) centred across the full width in the
View 3100 rects `name` (35,0) 40×339 and `turn` (81,0) 40×339. It waits for a mouse press or
key (events flushed first; no timeout). SND_TURN (snd 1007) plays as it opens: milestone 5.
While it is up the map window is inactive and the controls are not live.

**Files:**
- Create: `src/ui/game/banner.ts`, `tests/unit/banner.test.ts`, goldens `banner_t2_full.png`, `banner_t3_full.png`
- Modify: `src/gfx/chrome.ts` (`drawAltDBox(p, content)`, `altDBoxFrame(content)`, moved out of `src/ui/setup.ts`, which then calls it), `tests/golden/README.md`

**Interfaces:**
- Produces: `class BannerWindow implements Win` (`name: 'banner'`, `layer: 'modal'`, constructor `(a: Assets, side: string, turn: number)`, `readonly done: Promise<void>` resolved by the first `mouseDown` or `key`), `BANNER_CONTENT = rect(341, 158, 680, 489)`.

- [ ] **Step 1: Copy the goldens**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'full_t1_t3_43_end_turn.t20s.png').convert('RGB').save('tests/golden/banner_t2_full.png')
Image.open(S+'screens2_83_t3_banner.png').convert('RGB').save('tests/golden/banner_t3_full.png')
PY
```
(`banner_t1_full.png` came in with Task 5. `screens2_83` is the 11:48 AM run; `screens2_85`
is a different run's shot of another window.)

- [ ] **Step 2: Write the failing tests**

`tests/unit/banner.test.ts`:
```ts
import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { BannerWindow, BANNER_CONTENT } from '../../src/ui/game/banner';
import { altDBoxFrame } from '../../src/gfx/chrome';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

for (const [turn, golden, cursor] of [[1, 'banner_t1_full.png', [608, 512]], [2, 'banner_t2_full.png', [939, 448]], [3, 'banner_t3_full.png', [939, 448]]] as const) {
  test(`Sirians, Turn ${turn} (${golden})`, () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, golden, c => { c.controlsLive = false; });
    g.wm.add(new BannerWindow(testAssets(), 'Sirians', turn));
    g.draw();
    expect(g.diff(altDBoxFrame(BANNER_CONTENT), [cursorBox(cursor[0], cursor[1])])).toBeLessThanOrEqual(0.005);
  });
}

test('a click or a key closes it', async () => {
  const b = new BannerWindow(testAssets(), 'Sirians', 1);
  b.mouseDown!(ev(510, 320));
  await expect(b.done).resolves.toBeUndefined();
  const k = new BannerWindow(testAssets(), 'Sirians', 1);
  k.key!(kev(' '));
  await expect(k.done).resolves.toBeUndefined();
});
```
The map window behind the banner is drawn inactive by the WM (Task 3), which the golden's
title bar shows; the test compares only the banner's frame rect.

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/banner.test.ts`
Expected: FAIL (`Cannot find module '../../src/ui/game/banner'`).

- [ ] **Step 4: Implement**

Transliterate main.c:28477-28616 into `BannerWindow.draw`, using `drawAltDBox` (the frame and
2-px shadow M1 measured for Game Setup), `drawPicture(3100, ...)` with the clip one pixel
short, and `drawSunkenTextColor(p, rect, s, 'Illuria', 36, 1, [0xffff, 0, 0])`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/banner.test.ts tests/unit/setupScreen.test.ts`
Expected: all pass (Game Setup still matches with the shared frame code).

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "ui: turn banner (View 3100)"
```

---

### Task 16: Hero offer (View 3200) and the text field

`ShowHeroHire`'s window (main.c:21544-22104): 504×352 at `((1024-510)/2, 20 + (748-358)/3)` =
(257,150), WDEF 128 variant 7 (no frame, soft shadow; the app's wctb 1000), marble PICT 1001
at (7,7) with the edge pictures of View 3200 (PICT 1004 top, 1005 left, 1006 bottom, 1008
right, 7 px), the overview `over` at (20,20) 224×312 in `dialog` mode with a T3DFrameAdorner
(main.c:21431 `DrawT3DFrame`), "A Hero!" (STR# 3200 #1) sunken Illuria 36 cream in (245,20)
252×35, the portrait PICT 3200 (male) / 3201 (female) inset by 1 in 'pict' (258,64) 226×172
with a T3D frame, the offer lines from DAT 1000 (free: #464-467 male / #472-475 female; paid:
#468-471 / #476-479; `%s` = city name, `%d` = cost, line 2 = gold) sunken Illuria 17 at
`x = pict.left + 1`, width 224, `y = pict.top + 90 + 16*line`, empty lines skipped; the name
field 'name' (266,241) 210×22; the Male/Female radios in the 'sex ' cluster (295,268) with
Chicago 12 cream embossed labels (STR# 3021 #21/#22), toggling swaps portrait and lines; Hire
(STR# 3200 #4) with the 3-px default ring at (406,307) 82×29; Don't Hire (paid only) at
(323,311) 74×21. Keys are ignored for the first 30 ticks; Return/Enter hires; ⌘-keys never
reach the field. Music RINT11 and the THERO tutorial page: milestone 5.

The soft shadow (WDEF 128 variant 7) is Mac OS-drawn: lift it from the golden (right and
bottom edges, and the corner) with `tools/liftart.py` into `src/gfx/platinum.ts` and add
`drawSoftShadow(p, content)` / `softShadowFrame(content)` to `src/gfx/chrome.ts`; Task 17
reuses them.

The text field is MacApp TEditText on TextEdit: Chicago 12, text inset (4,3), at most 19
characters, a white field with a white inner frame, the whole name selected when the window
opens (TextEdit highlights the selection in the hilite colour 0xCCCC,0xCCCC,0xFFFF the way
the picker's list does: draw the text black on white, then `hiliteRect` the selection),
insertion caret blinking (`GetCaretTime`, drawn only when the selection is empty), Mac Roman
printable keys insert, Backspace deletes, Left/Right move the caret, a click places the caret.

**Files:**
- Create: `src/ui/textfield.ts`, `src/ui/game/herowin.ts`, `tests/unit/textfield.test.ts`, `tests/unit/herowin.test.ts`, golden `hero_t1_full.png`
- Modify: `src/gfx/chrome.ts`, `src/gfx/platinum.ts`, `tests/golden/README.md`

**Interfaces:**
- Produces:
  - `class TextField { constructor(r: Rect /* local to its window */, text: string, maxLen = 19); text: string; selStart: number; selEnd: number; selectAll(): void; key(e: KeyEv): boolean; mouseDown(lx: number, ly: number): void; draw(p: Port, caretOn: boolean): void }`
  - `class HeroWindow implements Win` (`name: 'hero'`, modal, `takesText() = true`), constructor `(a: Assets, ctl: GameController, offer: HeroOffer)`, `readonly done: Promise<{ hire: boolean; name: string; female: boolean }>`, `HERO_CONTENT = rect(257, 150, 761, 502)`.

- [ ] **Step 1: Copy the golden**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'full_t1_t3_12_sound_erythea.hero.png').convert('RGB').save('tests/golden/hero_t1_full.png')
PY
```
The shot offers "Sir Gregor" (male) in Mirea; the pointer is at about (512,325).

- [ ] **Step 2: Write the failing tests**

`tests/unit/textfield.test.ts`:
```ts
import { expect, test } from 'vitest';
import { TextField } from '../../src/ui/textfield';
import { rect } from '../../src/gfx/bitmap';
import { kev } from '../util/events';

test('typing replaces the selection; 19 characters at most; Backspace deletes', () => {
  const f = new TextField(rect(0, 0, 210, 22), 'Sir Gregor');
  f.selectAll();
  for (const c of 'Valiant') f.key(kev(c));
  expect(f.text).toBe('Valiant');
  f.key(kev('Backspace'));
  expect(f.text).toBe('Valian');
  for (const c of 'abcdefghijklmnopqrstuvwxyz') f.key(kev(c));
  expect(f.text.length).toBe(19);
});
test('Command-keys are not typed', () => {
  const f = new TextField(rect(0, 0, 210, 22), '');
  expect(f.key(kev('h', { command: true }))).toBe(false);
  expect(f.text).toBe('');
});
```
`tests/unit/herowin.test.ts`:
```ts
import { expect, test } from 'vitest';
import { erythea } from '../util/game';
import { newGame } from '../../src/engine/init';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { HeroWindow, HERO_CONTENT } from '../../src/ui/game/herowin';
import { softShadowFrame } from '../../src/gfx/chrome';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

function offerScreen() {
  const { w, setup } = erythea();
  const s = newGame(w, setup, 1).state;
  const offer = { ...s.pending!, name: 'Sir Gregor', female: false };   // the shot's random name
  const g = gameScreen(w, s, 'hero_t1_full.png', c => { c.controlsLive = false; });
  const h = new HeroWindow(testAssets(), g.ctl, offer);
  g.wm.add(h);
  return { g, h };
}

test('free turn-1 offer in Mirea matches the original (hero_t1_full.png)', () => {
  const { g } = offerScreen();
  g.draw();
  expect(g.diff(softShadowFrame(HERO_CONTENT), [cursorBox(512, 325)])).toBeLessThanOrEqual(0.005);
});

test('Hire (the script clicks (703,470)) resolves with the field and radios', async () => {
  const { h } = offerScreen();
  h.mouseDown!(ev(703, 470)); h.mouseUp!(ev(703, 470));
  await expect(h.done).resolves.toEqual({ hire: true, name: 'Sir Gregor', female: false });
});

test('the name field takes the keyboard; Female swaps the portrait', async () => {
  const { g, h } = offerScreen();
  expect(g.wm.takesText()).toBe(true);
  h.mouseDown!(ev(257 + 372 + 5, 150 + 269 + 8));      // the Female radio
  h.key!(kev('Enter'));
  const r = await h.done;
  expect(r.female).toBe(true);
});
```
The 30-tick key guard: the test's `kev('Enter')` arrives at once; make the guard use `wait()`
time (fast mode: no guard) so tests and the e2e replay are not blocked, and test the guard in
original speed with `speedFor` injected (`HeroWindow` takes an optional `now: () => number`).

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/textfield.test.ts tests/unit/herowin.test.ts`
Expected: FAIL (modules missing).

- [ ] **Step 4: Implement**

`TextField` and `HeroWindow` as described, transliterating main.c:21544-22104's drawing and
event code (initial and paid variants; the paid one adds Don't Hire and Escape/⌘-. to
decline). The minimap marker at Mirea in the shot's overview (about (444..458,178..194)) is the
hero's position marker: find its source in main.c's hero overview code (21600-21700); if it is
not in the remake, mask it in the test and record it in the ledger.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/textfield.test.ts tests/unit/herowin.test.ts`
Expected: 5 passed.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "ui: hero offer (View 3200) with a TextEdit name field"
```

---

### Task 17: City window, production pane (Views 3300/3303)

`ShowCityWindow(ci, startTab)` (main.c:22687-23214) with the production pane: 520×352 at
`((1024-526)/2, 20 + (748-358)/3)` = (249,150), soft shadow (Task 16), the same marble and
edge pictures as the hero offer, the overview at (20,20) in `cityPane` mode, the city name
(SCN record +4) sunken Illuria 36 cream in (245,20) 268×39, the four tab buttons (cicn
3300-3303, T3DIconButtons 40×40 at (252+47i, 287); the current tab drawn pressed), Done (STR#
1000 #5) with its ring (437,292)-(505,321). Production pane, origin P = (245,20) (View 3303):
the CAPITAL banner (PICT 30011 `(owner*32, 36)` 32×23 keyed at (35,58), at P+(8,50)) when the
city is any side's capital; "Current:" (DAT #760) at P+(48,51) 61×19; the current ring
(`DrawProdView` 22304: ABITS ring `(owner*32,0)` 31×30, or the empty ring `(512,0)`, mode 36,
army sprite on top) at P+(112,44) and "%dt" (DAT #761, the slot's turns) or "-" at
P+(151,51); slots arm1-4 at P+(8+48i, 82) 32×30 (naval types only in a port, duplicates
dropped); STOP (cicn 3310) at P+(200,80) 36×36, enabled only while a type is selected; when a
type is selected: PICT 3300 in a 130×130 T3D frame at P+(15,121) and its name, "Time: n",
"Cost: n", "Strength: n", "Move: n" sunken Illuria 17 at x P+151, y P+122/152/172/192/212,
from `CitySlotStat` (the city's own slot values). Choosing changes only the window's
selection; Done (or Return) sends `setProduction` (STOP then Done sends -1); Escape cancels.
**Ruling:** Done sends `setProduction` only when the choice differs from the city's current
production (the remake re-commits on every Done and resets the countdown — main.c Done path;
the original's behaviour is unverified, so the web keeps the countdown: ledger item to verify
on the original). The Info, Build and Vectoring tabs are milestone 5: their buttons draw;
clicking them beeps.

**Files:**
- Create: `src/ui/game/citywin.ts`, `tests/unit/citywin.test.ts`, golden `city_t1_full.png`
- Modify: `tests/golden/README.md`

**Interfaces:**
- Produces: `class CityWindow implements Win` (`name: 'city'`, modal), constructor `(a: Assets, ctl: GameController, city: number)`, `selected: number` (unit type or -1), `readonly done: Promise<{ unitType: number } | null>` (null = cancelled or unchanged), `CITY_CONTENT = rect(249, 150, 769, 502)`.

- [ ] **Step 1: Copy the golden**

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'full_t1_t3_15_sound_erythea.city.png').convert('RGB').save('tests/golden/city_t1_full.png')
PY
```
`city_t1_full.png`: Mirea, nothing produced ("Current: ○ -"). `cityprod_t1_full.png` (Task 11):
Heavy Inf. chosen, before Done ("2t", Time 2, Cost 5, Strength 3, Move 8: unjittered values).

- [ ] **Step 2: Write the failing tests**

`tests/unit/citywin.test.ts`:
```ts
import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { CityWindow, CITY_CONTENT } from '../../src/ui/game/citywin';
import { softShadowFrame } from '../../src/gfx/chrome';
import { testAssets } from '../util/harness';
import { ev } from '../util/events';
import type { GameState } from '../../src/engine/state';

const MIREA = 1;
/** Mirea's slot stats as the original showed them (unjittered DAT values; jitter is random per game). */
function unjittered(s: GameState): GameState {
  const t = structuredClone(s), m = t.cities[MIREA]!;
  m.slotStrength = [3, 4, 2, m.slotStrength[3]!]; m.slotTurns = [2, 3, 4, m.slotTurns[3]!];
  m.slotCost = [5, 8, 16, m.slotCost[3]!]; m.slotMove = [8, 16, 16, m.slotMove[3]!];
  return t;
}
function cityScreen(golden: string) {
  const { w, s } = turn1();
  const g = gameScreen(w, unjittered(s), golden, c => { c.controlsLive = true; });
  const cw = new CityWindow(testAssets(), g.ctl, MIREA);
  g.wm.add(cw);
  return { g, cw };
}

test('Mirea, nothing produced (city_t1_full.png)', () => {
  const { g } = cityScreen('city_t1_full.png');
  g.draw();
  expect(g.diff(softShadowFrame(CITY_CONTENT), [cursorBox(705, 475)])).toBeLessThanOrEqual(0.005);
});

test('Heavy Inf. chosen (cityprod_t1_full.png)', () => {
  const { g, cw } = cityScreen('cityprod_t1_full.png');
  cw.mouseDown!(ev(249 + 245 + 8 + 16, 150 + 20 + 82 + 15)); cw.mouseUp!(ev(249 + 245 + 8 + 16, 150 + 20 + 82 + 15));
  expect(cw.selected).toBe(1);
  g.draw();
  expect(g.diff(softShadowFrame(CITY_CONTENT), [cursorBox(520, 265)])).toBeLessThanOrEqual(0.005);
});

test('Done sends the choice; Done without a change sends nothing', async () => {
  const a = cityScreen('city_t1_full.png');
  a.cw.mouseDown!(ev(249 + 245 + 8 + 16, 150 + 20 + 82 + 15));
  a.cw.mouseDown!(ev(718, 455));                         // Done, as the script clicks it
  await expect(a.cw.done).resolves.toEqual({ unitType: 1 });
  const b = cityScreen('city_t1_full.png');
  b.cw.mouseDown!(ev(718, 455));
  await expect(b.cw.done).resolves.toBe(null);
});
```
The `unjittered` slot values are the DAT stats of Mirea's slots (Heavy Inf. 3/2/5/8, Heavy
Cav. 4/3/8/16, Catapults 2/4/16/16; strength/turns/cost/move): check them against
`w.units[...]` while writing the test and keep the comment.

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run tests/unit/citywin.test.ts`
Expected: FAIL (`Cannot find module '../../src/ui/game/citywin'`).

- [ ] **Step 4: Implement**

Transliterate main.c:22687-23214 (frame, tabs, Done) and the production pane (22985-23009 for
the CAPITAL banner, 22304 `DrawProdView`, the pane's text), with the ruling on Done above.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/citywin.test.ts`
Expected: 3 passed.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "ui: city window with the production pane (Views 3300/3303)"
```

---

### Task 18: The game in the app: flow, menus, end turn, and the turns 1-3 replay

Connects everything: after Game Setup the app starts the game, opens the four game windows,
plays the engine's events (banner → hero offer → city windows; AI strips; animations), sets
the menu titles per phase, dispatches menu commands and the End Turn controls, and replays
the original's `full_t1_t3` and `screens2` step scripts in the browser against the original's
screenshots. The M1 placeholder stays only for "Use Random Map" (milestone 5).

Phase rules, from the original's shots (menu titles; item states inside menus are not visible
in any shot and follow main.c:31518 `AdjustGameMenus` plus the command rules below):

| Phase | Enabled menu titles | Source shots |
|---|---|---|
| banner | File, Help | `banner_t1_full.png`, `banner_t3_full.png` |
| hero offer | File, Edit, Help | `hero_t1_full.png` |
| city window | File, Help | `city_t1_full.png` |
| own turn, turn 1 | all but Edit and History; Edit too while a stack is selected | `map_t1_full.png`, `select_t1_full.png` |
| own turn, turn ≥ 2 | all but Edit; Edit too while a stack is selected | `t2_full.png`, `hover_t2_full.png` |
| AI turn | File, Game, Help | `ai_t3s_full.png` |

Commands enabled in M2 (others stay disabled until their milestone): End Turn 1900 (own turn),
Next Group 1405 (own turn), Move Group 1402 and Cancel Path 1404 (a selected stack with a
pending path), Deselect Group 1408 (a selection), Move All Armies 1403 (own turn; runs every
own stack's stored orders in record order, main.c:20873). End Turn also from the control
window's End Turn slot and Tab/Return/Enter (main.c:36638) when no modal window is up.

AI turns (main.c:30005-30038): for each `aiTurn` event the info window shows that side's strip
(`ctl.ai = { player, progress }`), progress 5 → 100 (the stub has no steps, so 5 then 100),
then holds until 105 ticks after the start and 60 after the end (`wait()`; nothing in fast
mode). Human turn start (30040-30160): selection cleared, centre on the capital (or the first
own army), banner, then a paid hero offer if any, then controls live.

Seed: `?seed=N` (development builds) pins `randSeed`; otherwise the app seeds like the Mac
(`GetDateTime`: seconds since 1904, `Math.trunc(Date.now() / 1000) + 2082844800`, masked to
31 bits) — the one place outside the engine that makes the seed.

**Files:**
- Create: `src/ui/game/flow.ts`, `src/ui/game/menus.ts`, `tests/unit/flow.test.ts`, `tests/e2e/replay.spec.ts`, `tests/scripts/full_t1_t3.json`, `tests/scripts/screens2.json`, goldens `t2_banner_s2_full.png`, `t2_s2_full.png`, `t3_s2_full.png`, `t3sel_s2_full.png`, `map_s2_full.png`
- Modify: `src/ui/app.ts`, `src/main.ts`, `src/ui/placeholder.ts` (random map only), `tests/unit/app.test.ts`, `tests/e2e/flow.spec.ts`, `tests/golden/README.md`

**Interfaces:**
- Produces:
  - `class GameFlow { constructor(a: Assets, wm: WindowManager, ctl: GameController); play(events: GameEvent[]): Promise<void>; endTurn(): Promise<void>; command(cmd: number): void; readonly idle: boolean }` (`src/ui/game/flow.ts`).
  - `menuTitles(ctl: GameController): Record<number, boolean>` and `commandEnabled(ctl, cmd): boolean` (`src/ui/game/menus.ts`).
  - `App` screen names: `'boot' | 'picker' | 'setup' | 'game' | 'placeholder'`; `App.game: { ctl: GameController; flow: GameFlow } | null`; `App.commandEnabled`/`App.command` delegate to the flow while a game runs.
  - `window.__wl` (development builds) adds `phase`, `idle` and `seed`.

- [ ] **Step 1: Copy the scripts and goldens**

```bash
cp /Users/lucaspick/workspace/itpick/warlords2-decompile/tools/infinitemac/devloop/scripts/full_t1_t3.json tests/scripts/
cp /Users/lucaspick/workspace/itpick/warlords2-decompile/tools/infinitemac/devloop/scripts/screens2.json tests/scripts/
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
for src, dst in [('screens2_35_map', 'map_s2_full'), ('screens2_49_t2_banner', 't2_banner_s2_full'), ('screens2_52_t2', 't2_s2_full'),
                 ('screens2_86_t3', 't3_s2_full'), ('screens2_89_t3sel', 't3sel_s2_full')]:
    Image.open(S + src + '.png').convert('RGB').save('tests/golden/' + dst + '.png')
PY
```
The `screens2` shots used are all from its 11:45-11:48 AM run (the lower number of each pair;
the other number of the pair is a 1:07-1:09 PM run of the same script).

- [ ] **Step 2: Write the failing unit tests**

`tests/unit/flow.test.ts` (Node, fast mode):
```ts
import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

const tick = () => new Promise(r => setTimeout(r, 0));
/** Let the flow run until it waits for the player (fast mode: waits resolve at once). */
async function settle(app: App) { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); }
async function toGame(seed = 1) {
  const app = new App(testAssets(), { seed });
  void app.run();
  app.render(); await tick();
  app.selectScenario('Erythea Campaign');
  app.key(kev('Enter')); await tick(); app.render();
  app.key(kev('Enter')); await settle(app); app.render();   // Begin Game
  return app;
}

describe('game start', () => {
  test('Begin Game opens the game with the turn-1 banner', async () => {
    const app = await toGame();
    expect(app.screenName).toBe('game');
    expect(app.game!.ctl.phase).toBe('banner');
    expect(app.menuBar.isEnabled(9)).toBe(false);               // Game menu off during the banner
  });
  test('banner -> hero offer -> city window -> play', async () => {
    const app = await toGame();
    app.mouseDown(ev(510, 320)); app.mouseUp(ev(510, 320)); await settle(app);
    expect(app.game!.ctl.phase).toBe('hero');
    app.mouseDown(ev(703, 470)); app.mouseUp(ev(703, 470)); await settle(app);
    expect(app.game!.ctl.phase).toBe('city');
    app.mouseDown(ev(718, 455)); app.mouseUp(ev(718, 455)); await settle(app);
    expect(app.game!.ctl.phase).toBe('play');
    expect(app.game!.ctl.controlsLive).toBe(true);
    expect(app.menuBar.isEnabled(8)).toBe(false);               // History off on turn 1
    expect(app.menuBar.isEnabled(9)).toBe(true);
  });
  test('End Turn button: seven AI turns, then the turn-2 banner', async () => {
    const app = await toGame();
    for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); }
    app.mouseDown(ev(939, 448)); app.mouseUp(ev(939, 448)); await settle(app);
    expect(app.game!.ctl.state.turn).toBe(2);
    expect(app.game!.ctl.phase).toBe('banner');
    expect(app.game!.ctl.view).toEqual({ x: 3072, y: 0 });
  });
  test('Command-E is End Turn once the game is live', async () => {
    const app = await toGame();
    for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); }
    app.key(kev('e', { command: true })); await settle(app);
    expect(app.game!.ctl.state.turn).toBe(2);
  });
});
```
(`App` gains an options argument `{ seed?: number }`; `MenuBar.isEnabled(id)` is a one-line
getter to add.)

- [ ] **Step 3: Write the e2e replay**

`tests/e2e/replay.spec.ts`:
```ts
import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';
import { loadAssetsFs } from '../util/loadpng';
import { loadWorld } from '../../src/data/world';
import { newGame } from '../../src/engine/init';
import { newSetup } from '../../src/engine/setup';
import { inGameMasks, cursorBox } from '../util/masks';
import { diffFraction } from '../util/pixdiff';
import { rect } from '../../src/gfx/bitmap';

type Step = { click?: [number, number]; down?: [number, number]; up?: [number, number]; move?: [number, number]; wait?: number; shot?: string; up_hold?: number; rec?: string; audio?: string };

/** The smallest seed whose turn-1 Sirian hero offer is male (the original's shots offer Sir Gregor). */
function replaySeed(): number {
  const a = loadAssetsFs('assets'), w = loadWorld(a, 'Erythea Campaign');
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  for (let seed = 1; ; seed++) if (!newGame(w, newSetup(a.scenarios[idx]!, idx), seed).state.pending!.female) return seed;
}
/** shot name -> golden; shots not listed are skipped (with the reason). */
const FULL: Record<string, string> = {
  'sound_erythea.splash': 'banner_t1_full.png', 'sound_erythea.hero': 'hero_t1_full.png', 'sound_erythea.city': 'city_t1_full.png',
  'sound_erythea.map': 'map_t1_full.png', 'select_army.before': 'map_t1_full.png', 'select_army.selected': 'select_t1_full.png',
  'move_army.after4s': 'move_t1_full.png', 'step_east.e1': 'step1_t1_full.png', 'step_east.e2': 'step2_t1_full.png',
  'step_east.e3': 'step3_t1_full.png', 'end_turn.t20s': 'banner_t2_full.png', 'hover_path.turn2': 't2_full.png',
  'hover_path.hover': 'hover_t2_full.png', 'drag_test.armydrag_mid': 'armydrag_mid_full.png', 'drag_test.armydrag_end': 'armydrag_end_full.png',
  'drag_test.mapdrag_mid': 'mapdrag_mid_full.png', 'drag_test.mapdrag_end': 'mapdrag_end_full.png', 'drag_test.minidrag_end': 'minidrag_end_full.png',
};
// skipped: sound_erythea.setup (M1 tests it), move_army.click1 (mid-animation), end_turn.t3s/t10s (AI-turn timing; panels.test.ts
// covers the strip), hover_path.sel and drag_test.*_mid of the overview (no distinct state), everything from fight_turn3.t3 on (combat: M3)
const S2: Record<string, string> = { map: 'map_s2_full.png', t2_banner: 't2_banner_s2_full.png', t2: 't2_s2_full.png', t3_banner: 'banner_t3_full.png', t3: 't3_s2_full.png', t3sel: 't3sel_s2_full.png' };
// skipped: picker/setup/more/setup2 (M1), city_info/city_build/city_vect (M5 tabs), the f*/victory/pillage/after shots (M3)
const STOP_AT = ['fight_turn3.t3', 'f00'];

const asBitmap = (p: PNG) => ({ width: p.width, height: p.height, rgba: new Uint8ClampedArray(p.data) });
async function canvas(page: Page) {
  const d: string = await page.evaluate(() => (document.getElementById('screen') as HTMLCanvasElement).toDataURL('image/png'));
  return asBitmap(PNG.sync.read(Buffer.from(d.split(',')[1]!, 'base64')));
}
async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function replay(page: Page, script: string, shots: Record<string, string>) {
  await page.goto(`/?scale=1&seed=${replaySeed()}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const at = (p: [number, number]) => [box.x + p[0], box.y + p[1]] as const;
  let mouse: [number, number] = [0, 0];
  const steps: Step[] = JSON.parse(readFileSync(`tests/scripts/${script}.json`, 'utf8')).steps;
  for (const st of steps) {
    if (st.shot && STOP_AT.includes(st.shot)) break;
    if (st.click) { mouse = st.click; await page.mouse.click(...at(st.click)); }
    if (st.down) { mouse = st.down; await page.mouse.move(...at(st.down)); await page.mouse.down(); }
    if (st.move) { mouse = st.move; await page.mouse.move(...at(st.move), { steps: 4 }); }
    if (st.up) { mouse = st.up; await page.mouse.move(...at(st.up)); await page.mouse.up(); }
    if (st.wait !== undefined) await idle(page);
    if (st.shot && shots[st.shot]) {
      const gold = asBitmap(PNG.sync.read(readFileSync(`tests/golden/${shots[st.shot]}`)));
      const masks = [...inGameMasks(), cursorBox(mouse[0], mouse[1])];
      if (st.shot.endsWith('hero')) masks.push(rect(257 + 266 + 3, 150 + 241 + 3, 257 + 266 + 207, 150 + 241 + 19));   // the random hero name
      const d = diffFraction(await canvas(page), gold, rect(0, 0, 1024, 768), masks);
      expect.soft(d, `${script} ${st.shot}`).toBeLessThanOrEqual(0.005);
    }
  }
}

test('full_t1_t3: turns 1-2 match the original', async ({ page }) => { test.setTimeout(180_000); await replay(page, 'full_t1_t3', FULL); });
test('screens2: turns 1-3 match the original', async ({ page }) => { test.setTimeout(180_000); await replay(page, 'screens2', S2); });
```
The scripts' first clicks are the picker (360,350) = Erythea's row and (372,547) = Use
Selected Scenario, then Game Setup's Begin Game (608,512): the same coordinates work in the
replica because every window is where the original puts it. `screens2` also clicks the city
window's Info/Build/Vectoring tabs (beep, no change) and the production tab, then Done.

- [ ] **Step 4: Run to verify failure**

Run: `npx vitest run tests/unit/flow.test.ts && npm run e2e -- replay`
Expected: FAIL (the app still ends at the placeholder).

- [ ] **Step 5: Implement**

`src/ui/game/flow.ts`: `play(events)` walks the events in order —
`turnBegins` → selection cleared, `ctl.centerOn(capital)`, `controlsLive = false`,
`phase = 'banner'`, `await wm.run(banner, banner.done)`; `heroOffer` → `phase = 'hero'`, run
the `HeroWindow`, `ctl.send({type:'answerHero', ...})`, then `play` the returned events;
`heroHired` → nothing in M2 (the paid-offer "brings N allies" notice is milestone 5);
`cityProduction` → `phase = 'city'`, run the `CityWindow`, `send(setProduction)` when it
returns a choice; `aiTurn` → `phase = 'ai'`, `ctl.ai = { player, progress: 5 }`, redraw,
`progress = 100`, hold (`wait`), `ctl.ai = null`; at the end `phase = 'play'`,
`controlsLive = true`. `idle` is true when nothing is running on its own: no step animation,
no AI hold or other `wait()` in progress — a modal window waiting for the player counts as
idle (the replay's `wait` steps block on it).
`endTurn()`: `ctl.selection = null; await this.play(ctl.send({ type: 'endTurn' }))`.
`src/ui/game/menus.ts`: the phase table and command rules above. `App`: after Game Setup,
`loadWorld`, `newGame(world, setup, seed)`, a `GameController`, `openGameWindows`, a
`GameFlow`, `screenName = 'game'`, `flow.play(events)`; the menu bar's enabled titles follow
`menuTitles(ctl)` on every render; the `MenuTracker` asks `commandEnabled`. `src/main.ts`:
`?seed=` (development builds), the halo blink (`setInterval(() => ctl.haloFrame = (ctl.haloFrame + 1) & 3, 100)`
while a stack is selected — 6 ticks), `__wl.phase/idle/seed`. `tests/e2e/flow.spec.ts` and
`tests/unit/app.test.ts`: the M1 tests that expected `'placeholder'` after Begin Game now
expect `'game'`.

- [ ] **Step 6: Run everything**

Run: `npm test && npm run test:tools && npm run e2e`
Expected: all pass; every compared replay shot ≤0.5%. For a failing shot, write ours, the
golden and the diff to `tests/out/` (as `h.dump` does), find the first differing window, and
fix the code under that window's task; never raise the threshold.

- [ ] **Step 7: Manual check**

`npm run dev`, open http://localhost:5173: pick Erythea, Begin Game; the banner, hero offer and
Mirea's production window appear in turn; select the Mirea stack, drag a path, move, use the
arrow keys, Option-drag the map, drag in the overview, open each menu, end the turn (Tab):
seven AI strips (fast), the turn-2 banner. Repeat with `?speed=original` and check the AI hold
(~1.75 s per side) and the step animation. `npm run build && npx vite preview`: the same in
production timing.

- [ ] **Step 8: Commit**

```bash
git add src tests
git commit -m "Game flow: banner, hero, city windows, AI strips, menus per phase; turns 1-3 replayed against the original"
```

---

## M2 ledger seed

Record these in the M2 SDD ledger when execution starts (each is a ruling taken while writing
this plan; the "mirror" ones are fixes to carry into the C remake, `$DEC/src/main.c`):

1. `GameInit` at Begin Game with the chosen options (remake: before Game Setup) — mirror.
2. A refused move keeps the selection (remake deselects, main.c:34447) — mirror.
3. AI progress strip invalidates the info window (remake invalidates the control window,
   main.c:23580) — mirror.
4. Menu-title states per phase from the shots (remake: `AdjustGameMenus` covers only End Turn)
   — mirror.
5. `SelectNextArmy`'s turn-1 "strongest, leftmost" rule is remake-only — mirror (remove).
6. City window Done re-commits production and resets the countdown in the remake; the web
   commits only a change — verify on the original.
7. Starfire's starting unit: the remake's SCN-byte score picks Heavy Cav., the original Pegasi
   (docs/RE_starting_armies.md) — the web follows the remake for the M3 lockstep; fix both
   together.
8. Overview hill pool seed fixed at 0x2AA0D649 (the original rolls from the live randSeed).
9. Not modelled in M2: `LoadAndPlayMusic`'s `Random()` (run the C remake with music off for
   the M3 lockstep), the hero record's `TickCount() & 0xFF` (gs+0x1422+3), hero instance
   records, hidden-map fog drawing, boats, combat, AI.
10. CSS cursors are not scaled at integer scales > 1.

## Done when

- `npm test`, `npm run test:tools` and `npm run e2e` pass.
- Every window golden in Tasks 5 and 11-17 is ≤0.5% different from the original.
- The `full_t1_t3` and `screens2` replays match every compared shot to ≤0.5% (Mac OS parts,
  cursor and the hero name masked).
- Then run `~/workspace/itpick/push.sh` from your Terminal.
