// DrawSmallShieldIcon (main.c:4676), shared by Game Setup (ui/setup.ts) and the network lobby
// (ui/lobby.ts): the sides' 11x14 shield from PICT 30010 (columns x=112/128 for sides 0-3/4-7,
// rows from y=94 every 14px), transparent on 0xEFEF. Leaves the back colour white, as Game
// Setup's own copy does.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import type { Assets } from '../data/assets';

/** main.c:3821 sMasterSpriteBgColor: PICT 30010's background, transparent for the shields. */
export const SPRITE_BG = 0xefef;

export function drawSmallShield(a: Assets, p: Port, side: number, d: Rect): void {
  const col = Math.trunc(side / 4), row = side % 4;
  const sx = 112 + col * 16, sy = 94 + row * 14;
  p.rgbBackColor(SPRITE_BG, SPRITE_BG, SPRITE_BG);
  p.copyBits(a.pict(30010), rect(sx, sy, sx + 11, sy + 14), d, 'transparent');
  p.rgbBackColor(0xffff, 0xffff, 0xffff);
}
