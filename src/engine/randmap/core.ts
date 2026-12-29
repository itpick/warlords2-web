// Small functions several phases share.
import { Gen, MAP_W, MAP_H } from './gen';

export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;

/** PPC FUN_10051dc8: the point pulled onto the map. */
export function clamp(x: number, y: number): [number, number] {
  return [Math.min(Math.max(x, 0), MAP_W - 1), Math.min(Math.max(y, 0), MAP_H - 1)];
}

/** PPC FUN_1009ffa4: does any of the 8 neighbours on the map have class `c`? */
export function nextTo(g: Gen, x: number, y: number, c: number): boolean {
  for (let d = 0; d < 8; d++) {
    const nx = x + g.dx(d), ny = y + g.dy(d);
    if (inBounds(nx, ny) && g.cls(nx, ny) === c) return true;
  }
  return false;
}

/** PPC FUN_1009ff14: nextTo class 7. */
export const nextToLand = (g: Gen, x: number, y: number): boolean => nextTo(g, x, y, 7);

/** PPC FUN_1002b83c: the terrain set's 'terrinfo' flag (true unless it starts with '0'). */
export function terrainFlag(g: Gen): boolean { return g.res.terrinfo[0] !== 0x30; }

/** PPC FUN_100a6364: up to 5 clumps of class 8 scattered round (x, y) on class 7. */
export function scatterAround(g: Gen, x: number, y: number): void {
  const n = g.dice(1, 5, 3);
  for (let i = 0; i < n; i++) {
    const d = g.dice(1, 8, -1), k = g.dice(1, 3, 0);
    const px = x + g.dx(d) * k;
    const e = g.dice(1, 8, -1), j = g.dice(1, 3, 0);
    const [cx, cy] = clamp(px, y + g.dy(e) * j);
    if (g.cls(cx, cy) === 7) g.setCls(cx, cy, 8);
  }
}
