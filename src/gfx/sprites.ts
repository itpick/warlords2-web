// The map's sprite sheets: transparent keys and the army / shield blits
// (main.c DrawArmySpriteAt, DrawArmyGhostAt, DrawSmallShieldIcon, DrawPortAnchor).
// Mode 36 (transparent) CopyBits skips the source pixels that map to the back colour; the map
// code sets the back colour to the sheet's key first, so `drawKeyed` does the same.
import type { Assets } from '../data/assets';
import type { Port } from './port';
import { rect, type Bitmap, type Rect } from './bitmap';
import type { RGB } from './clut';

/** The key colour of a sheet: its pixel (0,0) (main.c GetCPixel(0, 0, &sArmyBgColor[i]),
 *  sRoadBgColor, sHaloKey), except PICT 30024 whose (0,0) is art (key at (310,26)) and PICT
 *  30010 whose key is fixed at 0xEFEFEF (main.c:3725 sMasterSpriteBgColor). */
export function sheetKeyRgb(id: number, b: Bitmap): RGB {
  if (id === 30010) return [0xef, 0xef, 0xef];
  const [x, y] = id === 30024 ? [310, 26] : [0, 0];
  const o = (y * b.width + x) * 4;
  return [b.rgba[o]!, b.rgba[o + 1]!, b.rgba[o + 2]!];
}

/** The transparent index of sheet `id` in `p`'s CLUT (RGBBackColor maps through Color2Index). */
export function sheetKey(p: Port, id: number): number {
  return p.clut.color2Index(sheetKeyRgb(id, p.pictures(id)));
}

/** CopyBits mode 36 from PICT `id`: back colour = the sheet's key, source colours through
 *  Color2Index (the sheets share the game CLUT). */
export function drawKeyed(p: Port, id: number, s: Rect, d: Rect): void {
  const saved = p.backColorIndex();
  p.backIndex(sheetKey(p, id));
  p.copyBits(p.pictures(id), s, d, 'transparent', c => p.clut.color2Index(c));
  p.backIndex(saved);
}

/** The army sheet of an owner: PICT 30000 + owner, neutral (0x0F) and anything else 30008. */
export const armySheet = (owner: number): number => 30000 + (owner >= 0 && owner < 8 ? owner : 8);
const spriteSrc = (idx: number): Rect => {
  const sx = (idx % 16) * 32, sy = Math.trunc(idx / 16) * 30;
  return rect(sx, sy, sx + 32, sy + 29);   // 32x29 cells on a 30-px row stride (68k 0x1D)
};

/** main.c DrawArmySpriteAt (68k CODE_067 FUN_000001c4): sprite `sprite` of the owner's sheet at
 *  (x,y), 32x29, mode 36. `faded` (the stack panel's unselected slots): each non-key pixel goes
 *  half way to white, 0x80 + c/2 per 8-bit channel, set through SetCPixel. main.c's
 *  (c + 0xFFFF) / 2 makes black 0x7F7F, which lands on the 0x77 grey; the original shows 0x87
 *  (select_t1_full.png, Heavy Cav.), as for the disabled icons (ui/game/controlwin.ts).
 *  `sc` shrinks the blit (wide mode's map zoom: 3/4, 1/2) — source pixels thin out evenly. */
export function drawArmySprite(p: Port, a: Assets, owner: number, sprite: number, x: number, y: number, faded = false, sc = 1): void {
  void a;
  const id = armySheet(owner), s = spriteSrc(sprite);
  if (!faded && sc === 1) {
    p.foreIndex(0xff);
    drawKeyed(p, id, s, rect(x, y, x + 32, y + 29));
    return;
  }
  const w = Math.round(32 * sc), h = Math.round(29 * sc);
  if (!faded) {
    p.foreIndex(0xff);
    p.copyBits(p.pictures(id), s, rect(x, y, x + w, y + h), 'transparent', c => p.clut.color2Index(c));
    return;
  }
  const b = p.pictures(id), key = sheetKeyRgb(id, b);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = ((s.top + Math.trunc((j * 29) / h)) * b.width + s.left + Math.trunc((i * 32) / w)) * 4;
    const c: RGB = [b.rgba[o]!, b.rgba[o + 1]!, b.rgba[o + 2]!];
    if (c[0] === key[0] && c[1] === key[1] && c[2] === key[2]) continue;
    const half = (v: number) => 0x80 + (v >> 1);   // (v16 + 0x10000) / 2: see below
    p.setCPixel(x + i, y + j, p.clut.color2Index([half(c[0]), half(c[1]), half(c[2])]));
  }
}

/** The ghost sheet: PICT 30009, ready-made outlines of every army sprite (black outline, a baked
 *  0xEEEEEE checkerboard, white key), drawn on a 32-px row grid. */
export const GHOST_SHEET = 30009;

/** A pending order's destination (the original's ghost; main.c DrawArmyGhostAt synthesises one
 *  from the army sheet with a checkerboard instead): PICT 30009 copied mode 36 on its white key
 *  with the army sheets' cell rect (32x29 on a 30-px row stride), to (x, y - 2) for a sprite
 *  drawn at (x, y). Measured on hover_t2_full.png (hero ghost on (89,11), view (3072,0)): the
 *  figure of 30009's cell (384,32) sits at (506,487) pixel for pixel with its last row (sheet
 *  y 59) not drawn, which is what the 30-px stride rect (384,30)-(416,59) placed at (506,485)
 *  gives; no other cell of PICTs 30000-30009 matches (M2 Task 18 review). The rect is pinned by
 *  that one row-1 sprite; row-0 sprites are unmeasured. `sc` shrinks the blit (the map zoom). */
export function drawArmyGhost(p: Port, sprite: number, x: number, y: number, sc = 1): void {
  const w = Math.round(32 * sc), h = Math.round(29 * sc), dy = Math.round(2 * sc);
  drawKeyed(p, GHOST_SHEET, spriteSrc(sprite), rect(x, y - dy, x + w, y - dy + h));
}

/** main.c DrawSmallShieldIcon (default armies): side f's 11x14 shield from PICT 30010 at
 *  (112 + floor(f/4)*16, 94 + (f%4)*14), mode 36. */
export function drawSmallShield(p: Port, a: Assets, side: number, x: number, y: number): void {
  void a;
  if (side < 0 || side >= 8) return;
  const sx = 112 + Math.trunc(side / 4) * 16, sy = 94 + (side % 4) * 14;
  drawKeyed(p, 30010, rect(sx, sy, sx + 11, sy + 14), rect(x, y, x + 11, y + 14));
}

/** main.c DrawPortAnchor (PPC FUN_1000419c): PICT 30010 (0,0)-(32,30) at the tile's top-left.
 *  `sc` shrinks the blit to the tile's scale (the wide mode's map zoom). */
export function drawPortAnchor(p: Port, x: number, y: number, sc = 1): void {
  const w = Math.round(32 * sc), h = Math.round(30 * sc);
  drawKeyed(p, 30010, rect(0, 0, 32, 30), rect(x, y, x + w, y + h));
}
