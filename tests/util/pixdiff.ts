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
