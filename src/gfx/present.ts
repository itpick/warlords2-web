// Puts the 8-bit Port on a canvas: each pixel's palette index -> its CLUT colour -> the
// display gamma LUT (clut.ts displayLut, the gamma the original's screenshots were taken
// through), as the golden-test harness presents it (tests/util/harness.ts).
import type { Port } from './port';
import { presentRgba } from './gameport';

let cached: { w: number; h: number; img: ImageData } | null = null;

export function present(p: Port, ctx: CanvasRenderingContext2D, lut: Uint8Array): void {
  const w = p.width, h = p.height;
  if (!cached || cached.w !== w || cached.h !== h) cached = { w, h, img: ctx.createImageData(w, h) };
  cached.img.data.set(presentRgba(p, lut).rgba);
  ctx.putImageData(cached.img, 0, 0);
}
