// Golden-test harness: a Port the size of a window, with the window's background drawn,
// presented through the display gamma and compared with the original's screenshot.
import { mkdirSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { Clut, displayLut } from '../../src/gfx/clut';
import { Port } from '../../src/gfx/port';
import { attachFonts } from '../../src/gfx/text';
import { rect, type Bitmap, type Rect } from '../../src/gfx/bitmap';
import type { Assets, MenuDef } from '../../src/data/assets';
import { loadAssetsFs, loadPng } from './loadpng';
import { diffFraction } from './pixdiff';
import { pickerWindowRect, screenRect, setupWindowRect } from './geom';
import { MenuBar } from '../../src/ui/menubar';

type Kind = 'setup' | 'picker' | 'screen' | 'setupScreen';
const SPEC: Record<Kind, { win: () => Rect; golden: string; background: number | null; cursor: [number, number] }> = {
  setup: { win: setupWindowRect, golden: 'tests/golden/setup_full.png', background: 1001, cursor: [367, 320] },
  picker: { win: pickerWindowRect, golden: 'tests/golden/picker_full.png', background: 3000, cursor: [358, 411] },
  // The whole 1024x768 screen at the picker, nothing drawn (for the menu bar and the desktop).
  screen: { win: screenRect, golden: 'tests/golden/picker_full.png', background: null, cursor: [358, 411] },
  // The whole screen at Game Setup (setup_full.png), nothing drawn.
  setupScreen: { win: screenRect, golden: 'tests/golden/setup_full.png', background: null, cursor: [367, 320] },
};
/** main.c:35132 (picker menu bar): Edit..History (menus 3-8) are disabled; File, Game stay enabled. */
const MENU_IDS_DISABLED_AT_PICKER = [3, 4, 5, 6, 7, 8];
const CURSOR_W = 11, CURSOR_H = 16;

let assetsCache: Assets | null = null;
export const testAssets = (): Assets => (assetsCache ??= loadAssetsFs('assets'));

export interface Harness {
  port: Port; assets: Assets; strings: Record<string, string[]>; win: Rect;
  /** The app's menus (assets/data/menus.json), and the ids the picker disables. */
  menus: MenuDef[]; menuIdsDisabledAtPicker: number[];
  /** GetIndString(id, index) with the C remake's ViewString fallback (index is 1-based). */
  str(id: number, index: number, fallback: string): string;
  /** The Port presented to RGB through the display gamma (window-local). */
  present(): Bitmap;
  /** The original's screenshot cropped to the window (window-local). */
  golden: Bitmap;
  /** Fraction of differing pixels in window-local rect r, cursor and `masks` masked. */
  diff(r: Rect, masks?: Rect[]): number;
  /** Write golden / ours / diff crops of r to tests/out/<name>-*.png. */
  dump(name: string, r: Rect): void;
}

function crop(b: Bitmap, r: Rect): Bitmap {
  const w = r.right - r.left, h = r.bottom - r.top, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((r.top + y) * b.width + r.left + x) * 4, o = (y * w + x) * 4;
    rgba[o] = b.rgba[i]!; rgba[o + 1] = b.rgba[i + 1]!; rgba[o + 2] = b.rgba[i + 2]!; rgba[o + 3] = 255;
  }
  return { width: w, height: h, rgba };
}

function savePng(path: string, b: Bitmap) {
  const p = new PNG({ width: b.width, height: b.height });
  p.data = Buffer.from(b.rgba);
  writeFileSync(path, PNG.sync.write(p));
}

export function setupHarness(kind: Kind): Harness {
  const spec = SPEC[kind], win = spec.win(), assets = testAssets();
  const w = win.right - win.left, h = win.bottom - win.top;
  const clut = new Clut(assets.pal);
  const port = new Port(w, h, clut);
  port.clip = rect(0, 0, w, h);
  port.pictures = id => assets.pict(id);
  attachFonts(port, assets.font);
  port.smoothSet = assets.smooth;
  port.smoothBlend = assets.blend;
  if (spec.background !== null) port.drawPicture(spec.background, 0, 0);
  const golden = crop(loadPng(spec.golden), win);
  const cursor = rect(spec.cursor[0] - win.left, spec.cursor[1] - win.top,
    spec.cursor[0] - win.left + CURSOR_W, spec.cursor[1] - win.top + CURSOR_H);
  const lut = displayLut();
  const present = (): Bitmap => {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const c = clut.rgb(port.pixels[i]!);
      rgba[i * 4] = lut[c[0]]!; rgba[i * 4 + 1] = lut[c[1]]!; rgba[i * 4 + 2] = lut[c[2]]!; rgba[i * 4 + 3] = 255;
    }
    return { width: w, height: h, rgba };
  };
  return {
    port, assets, strings: assets.strings, win, golden, present,
    menus: assets.menus, menuIdsDisabledAtPicker: MENU_IDS_DISABLED_AT_PICKER,
    str: (id, index, fallback) => assets.strings[String(id)]?.[index - 1] || fallback,
    diff: (r, masks = []) => diffFraction(present(), golden, r, [cursor, ...masks]),
    dump: (name, r) => {
      mkdirSync('tests/out', { recursive: true });
      const ours = crop(present(), r), gold = crop(golden, r);
      const d = { width: ours.width, height: ours.height, rgba: new Uint8ClampedArray(ours.rgba.length) };
      for (let i = 0; i < d.rgba.length; i += 4) {
        const bad = [0, 1, 2].some(k => Math.abs(ours.rgba[i + k]! - gold.rgba[i + k]!) > 2);
        d.rgba[i] = bad ? 255 : gold.rgba[i]! >> 2; d.rgba[i + 1] = bad ? 0 : gold.rgba[i + 1]! >> 2;
        d.rgba[i + 2] = bad ? 0 : gold.rgba[i + 2]! >> 2; d.rgba[i + 3] = 255;
      }
      savePng(`tests/out/${name}-golden.png`, gold); savePng(`tests/out/${name}-ours.png`, ours); savePng(`tests/out/${name}-diff.png`, d);
    },
  };
}

/** The standard arrow cursor's mask (Mac OS 'CURS' arrow, 16 rows of 16 bits, hotspot (1,1)):
 *  row spans of set bits, so a golden's cursor masks only the pixels the arrow covers. */
const ARROW_MASK = [0xc000, 0xe000, 0xf000, 0xf800, 0xfc00, 0xfe00, 0xff00, 0xff80,
  0xffc0, 0xffe0, 0xfe00, 0xef00, 0xcf00, 0x8780, 0x0780, 0x0380];
export function arrowCursorMask(left: number, top: number): Rect[] {
  const out: Rect[] = [];
  ARROW_MASK.forEach((bits, y) => {
    for (let x = 0; x < 16; x++) {
      if (!((bits >> (15 - x)) & 1)) continue;
      let e = x; while (e + 1 < 16 && (bits >> (15 - (e + 1))) & 1) e++;
      out.push(rect(left + x, top + y, left + e + 1, top + y + 1)); x = e;
    }
  });
  return out;
}

export interface ScreenHarness {
  port: Port; assets: Assets; menuBar: import('../../src/ui/menubar').MenuBar;
  /** The golden's backdrop as a solid colour, the menu bar, then the screen. */
  drawScreen(s: { draw(p: Port): void }): void;
  /** Fraction of differing pixels in screen rect r with `masks` masked (no implicit cursor box). */
  diffScreen(r: Rect, masks?: Rect[]): number;
  dump(name: string, r: Rect): void;
  /** The Game Setup window's content rect on the screen (geom.ts). */
  setupWindowRect(): Rect;
  /** The last string drawSunkenText drew into the screen rect (x,y,w,h) — not OCR: the port's
   *  debugText sink, enabled by the harness. */
  textAt(x: number, y: number, w: number, h: number): string | undefined;
}

/** A 1024x768 screen port with the game's menu bar (picker state) against picker_full.png, or
 *  setup_full.png for `golden = 'setup'`. */
export function screenHarness(golden: 'picker' | 'setup' = 'picker'): ScreenHarness {
  const h = setupHarness(golden === 'setup' ? 'setupScreen' : 'screen');
  const texts: { rect: Rect; s: string }[] = [];
  h.port.debugText = texts;
  const menuBar = new MenuBar(h.menus);
  for (const id of h.menuIdsDisabledAtPicker) menuBar.setEnabled(id, false);
  return {
    port: h.port, assets: h.assets, menuBar,
    drawScreen: s => {
      const p = h.port;
      texts.length = 0;
      p.origin = { x: 0, y: 0 }; p.clip = screenRect();
      p.rgbForeColor(0x8888, 0xaaaa, 0xcccc);   // desktop; only ever under masks or outside a compared window
      p.paintRect(screenRect());
      menuBar.draw(p);
      s.draw(p);
      p.origin = { x: 0, y: 0 }; p.clip = screenRect();
    },
    diffScreen: (r, masks = []) => diffFraction(h.present(), h.golden, r, masks),
    dump: h.dump,
    setupWindowRect,
    textAt: (x, y, w, hh) => {
      for (let i = texts.length - 1; i >= 0; i--) {
        const r = texts[i]!.rect;
        if (r.left === x && r.top === y && r.right === x + w && r.bottom === y + hh) return texts[i]!.s;
      }
      return undefined;
    },
  };
}
