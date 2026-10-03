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
  p.cicons = id => a.cicn(id);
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
