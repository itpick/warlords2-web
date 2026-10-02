// Puts the 8-bit Port on a canvas: each pixel's palette index -> its CLUT colour -> the
// display gamma LUT (clut.ts displayLut, the gamma the original's screenshots were taken
// through), as the golden-test harness presents it (tests/util/harness.ts).
import type { Port } from './port';

let cached: { w: number; h: number; img: ImageData } | null = null;

export function present(p: Port, ctx: CanvasRenderingContext2D, lut: Uint8Array): void {
  const w = p.width, h = p.height;
  if (!cached || cached.w !== w || cached.h !== h) cached = { w, h, img: ctx.createImageData(w, h) };
  const out = cached.img.data, px = p.pixels;
  // one presented colour per palette entry
  const pal = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const c = p.clut.rgb(i);
    pal[i * 3] = lut[c[0]]!; pal[i * 3 + 1] = lut[c[1]]!; pal[i * 3 + 2] = lut[c[2]]!;
  }
  for (let i = 0, o = 0; i < w * h; i++, o += 4) {
    const k = px[i]! * 3;
    out[o] = pal[k]!; out[o + 1] = pal[k + 1]!; out[o + 2] = pal[k + 2]!; out[o + 3] = 255;
  }
  ctx.putImageData(cached.img, 0, 0);
}
