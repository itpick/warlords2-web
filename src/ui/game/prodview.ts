// main.c DrawProdView, moved out of CityWindow so the battle and pillage windows draw the same slot.
import type { Port } from '../../gfx/port';
import { rect } from '../../gfx/bitmap';
import type { Assets } from '../../data/assets';
import { drawArmySprite, drawKeyed } from '../../gfx/sprites';

const ABITS = 10004;

/** The ABITS ring (owner*32, 0) 31×30 (the empty ring (512, 0) for no type or a neutral owner),
 *  mode 36, then the type's sprite 32×29 on it. */
export function drawProdView(p: Port, a: Assets, L: number, T: number, owner: number, t: number, nTypes: number): void {
  const own = owner >= 0 && owner < 8;
  const sx = t >= 0 && own ? owner * 32 : 512;
  p.foreIndex(0xff);
  drawKeyed(p, ABITS, rect(sx, 0, sx + 31, 30), rect(L, T, L + 31, T + 30));
  if (t >= 0 && t < nTypes) drawArmySprite(p, a, owner, t, L, T);
}

/** The selected build item: the ring from ABITS owner 1 (white outer, lavender inner — the golden
 *  cityprod_t1_full.png's selected ring), then the sprite on it. */
export function drawSelectedRing(p: Port, a: Assets, L: number, T: number, owner: number, t: number, nTypes: number): void {
  p.foreIndex(0xff);
  drawKeyed(p, ABITS, rect(32, 0, 32 + 31, 30), rect(L, T, L + 31, T + 30));
  if (t >= 0 && t < nTypes) drawArmySprite(p, a, owner, t, L, T);
}
