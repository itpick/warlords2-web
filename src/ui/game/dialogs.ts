// Shared dialog placement and the marble the city and hero windows already draw (main.c
// NewMacAppWindow, the edge-pict loop of ShowCityWindow / ShowHeroHire).
import type { Port } from '../../gfx/port';
import { rect } from '../../gfx/bitmap';
import type { Point } from '../../engine/state';

/** main.c NewMacAppWindow on the 1024×768 desk with a 20px menu bar. */
export function placeDialog(w: number, h: number): Point {
  const left = Math.trunc((1024 - (w + 6)) / 2);
  const top = 20 + Math.trunc((768 - 20 - (h + 6) + 1) / 3);
  return { x: left, y: top };
}

/** The first `%s` and the first `%d`. Anything else in the DAT string is left alone, and a
 *  line with neither is unchanged. The engine stores DAT indices; the UI builds the string. */
export function formatLine(dat: string, name?: string, n?: number): string {
  let s = dat;
  if (name !== undefined) {
    const i = s.indexOf('%s');
    if (i >= 0) s = s.slice(0, i) + name + s.slice(i + 2);
  }
  if (n !== undefined) {
    const i = s.indexOf('%d');
    if (i >= 0) s = s.slice(0, i) + String(n) + s.slice(i + 2);
  }
  return s;
}

/** [PICT, left, top, right, bottom], clipped to that strip. The city window's table is the pattern. */
export type MarbleEdge = [number, number, number, number, number];

/** PICT 1001 at (7, 7) and the four edge picts. PICT 1008's top corner is outside its clip
 *  region, so the top 7 rows are keyed and PICT 1004 shows through (hero_t1_full.png). */
export function drawMarble(p: Port, w: number, h: number, edges: readonly MarbleEdge[]): void {
  p.rgbBackColor(0xffff, 0xffff, 0xffff);
  p.clip = rect(7, 7, w - 7, h - 7);
  p.drawPicture(1001, 7, 7);
  for (const [id, l, t, r, b] of edges) {
    p.clip = rect(l, t, r, b);
    // 1008 and 1009 store the picture's clipped-out corners as (0xCF,0xFF,0xFF). Key the whole
    // pict on that colour so the edge underneath shows (1008's top is hero_t1_full.png; 1009's
    // top and bottom are the notice).
    if (id !== 1008 && id !== 1009) { p.drawPicture(id, l, t); continue; }
    const pic = p.pictures(id), saved = p.backColorIndex();
    p.backIndex(p.clut.color2Index([0xcf, 0xff, 0xff]));
    p.copyBits(pic, rect(0, 0, pic.width, pic.height), rect(l, t, l + pic.width, t + pic.height), 'transparent', c => p.clut.color2Index(c));
    p.backIndex(saved);
  }
  p.clip = rect(0, 0, w, h);
}

