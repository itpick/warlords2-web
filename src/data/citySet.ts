// A City Set's PICT 25000 laid into the terrain's own sheets, as PPC FUN_100453f0 does when the
// chosen set is not the standard one: the city cells of PICT 30023 are paved with the grass tile
// (30022 at 360,0) and the set's cities copied over them; its eight towers replace the ones in
// PICT 30021.
import type { Bitmap } from '../gfx/bitmap';

function copy(to: Bitmap): Bitmap { return { width: to.width, height: to.height, rgba: to.rgba.slice() }; }

/** Copies w x h from (sx,sy) to (dx,dy); `keyed` skips the source's pixel (0,0) colour. */
function blit(src: Bitmap, sx: number, sy: number, w: number, h: number, dst: Bitmap, dx: number, dy: number, keyed = false): void {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((sy + y) * src.width + sx + x) * 4;
    if (keyed && src.rgba[s] === src.rgba[0] && src.rgba[s + 1] === src.rgba[1] && src.rgba[s + 2] === src.rgba[2]) continue;
    dst.rgba.set(src.rgba.subarray(s, s + 4), ((dy + y) * dst.width + dx + x) * 4);
  }
}

/** PICT 30023 with the set's neutral city, eight owned ones and eight razed ones. */
export function citySheet(set: Bitmap, scenery0: Bitmap, scenery1: Bitmap): Bitmap {
  const out = copy(scenery1);
  for (const [w, h, top] of [[560, 80, 0], [160, 80, 80], [640, 80, 160]] as const)
    for (let y = 0; y < h; y += 40) for (let x = 0; x < w; x += 40) blit(scenery0, 360, 0, 40, 40, out, x, top + y);
  blit(set, 0, 160, 80, 80, out, 0, 0, true);      // neutral
  blit(set, 0, 0, 480, 80, out, 80, 0, true);      // sides 0-5
  blit(set, 480, 0, 160, 80, out, 0, 80, true);    // sides 6-7
  blit(set, 0, 80, 640, 80, out, 0, 160, true);    // razed
  return out;
}

/** PICT 30021 with the set's towers in the second row from x 192. */
export function towerSheet(set: Bitmap, road: Bitmap): Bitmap {
  const out = copy(road);
  for (let y = 40; y < 80; y++) for (let x = 192; x < 576; x++)
    out.rgba.set(out.rgba.subarray(0, 4), (y * out.width + x) * 4);
  blit(set, 80, 160, 384, 40, out, 192, 40, true);
  return out;
}
