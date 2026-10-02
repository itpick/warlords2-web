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

type Kind = 'setup' | 'picker' | 'screen';
const SPEC: Record<Kind, { win: () => Rect; golden: string; background: number | null; cursor: [number, number] }> = {
  setup: { win: setupWindowRect, golden: 'tests/golden/setup_full.png', background: 1001, cursor: [367, 320] },
  picker: { win: pickerWindowRect, golden: 'tests/golden/picker_full.png', background: 3000, cursor: [358, 411] },
  // The whole 1024x768 screen at the picker, nothing drawn (for the menu bar and the desktop).
  screen: { win: screenRect, golden: 'tests/golden/picker_full.png', background: null, cursor: [358, 411] },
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
