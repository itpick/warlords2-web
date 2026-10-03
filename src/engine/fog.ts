// Fog of war (main.c:1402-1520): one bit per tile per player, bit y*112+x, LSB first,
// 2184 bytes per player in s.fogExplored / s.fogVisible.
import type { World } from '../data/world';
import { T } from '../data/scenario';
import type { GameState } from './state';
import { terrainAt } from './terrain';

export const FOG_MAP_W = 112, FOG_MAP_H = 156;
export const FOG_BYTES_PER_PLAYER = (FOG_MAP_W * FOG_MAP_H + 7) >> 3;   // 2184
const FOG_SIGHT_MIN = -2, FOG_SIGHT_MAX = 3;

// main.c FogSetBit
function fogSetBit(map: Uint8Array, p: number, x: number, y: number): void {
  if (x < 0 || x >= FOG_MAP_W || y < 0 || y >= FOG_MAP_H) return;
  const idx = y * FOG_MAP_W + x;
  const o = p * FOG_BYTES_PER_PLAYER + (idx >> 3);
  map[o] = map[o]! | (1 << (idx & 7));
}

// main.c FogGetBit
export function fogBit(map: Uint8Array, p: number, x: number, y: number): boolean {
  if (x < 0 || x >= FOG_MAP_W || y < 0 || y >= FOG_MAP_H) return false;
  const idx = y * FOG_MAP_W + x;
  return (map[p * FOG_BYTES_PER_PLAYER + (idx >> 3)]! & (1 << (idx & 7))) !== 0;
}

/** main.c FogReveal (68k CODE_067 FUN_00002ab4): the turn-start sight, [-2,+3] (6x6). */
export function fogReveal(s: GameState, p: number, cx: number, cy: number): void {
  if (p < 0 || p > 7) return;
  for (let dy = FOG_SIGHT_MIN; dy <= FOG_SIGHT_MAX; dy++)
    for (let dx = FOG_SIGHT_MIN; dx <= FOG_SIGHT_MAX; dx++) {
      fogSetBit(s.fogExplored, p, cx + dx, cy + dy);
      fogSetBit(s.fogVisible, p, cx + dx, cy + dy);
    }
}

/** main.c FogRevealUnit (PPC FUN_1000931c, 68k FUN_00002c20): the sight while moving, [-1,+1]
 *  (3x3), or [-2,+2] (5x5) for a flying stack (move mode 2, PPC FUN_10041de8) or on a city tile.
 *  (The brief named the flag `naval`; the current main.c, after the movement review, gives the
 *  wider sight to flying stacks, not naval ones.) */
export function fogRevealUnit(s: GameState, w: World, p: number, cx: number, cy: number, flying: boolean): void {
  if (p < 0 || p > 7) return;
  if (!s.options.hiddenMap) return;   // PPC FUN_1000931c (PPC_0001.c:4283): returns at once when gs+0x124 == 0
  let extended = flying;
  if (!extended && cx >= 0 && cy >= 0 && cx < FOG_MAP_W && cy < FOG_MAP_H) {
    extended = terrainAt(s, w, cx, cy) === T.CITY;   // city tile -> 5x5
  }
  const r0 = extended ? -2 : -1, r1 = extended ? 2 : 1;
  for (let dy = r0; dy <= r1; dy++)
    for (let dx = r0; dx <= r1; dx++) {
      fogSetBit(s.fogExplored, p, cx + dx, cy + dy);
      fogSetBit(s.fogVisible, p, cx + dx, cy + dy);
    }
}

/** Without Hidden Map every tile is known to every side: 68k CODE_067 FUN_00002ab4 fills the
 *  explored map with 0xFF when gs+0x124 == 0, and PPC FUN_10009630 answers "seen" for every tile. */
export function fogAllKnown(s: GameState): void {
  s.fogExplored.fill(0xff);
  s.fogVisible.fill(0xff);
}

/** main.c FogUpdatePlayer: clear p's visible map, then FogReveal around each of p's armies that is
 *  on the map (cities give no sight). */
export function fogUpdatePlayer(s: GameState, p: number): void {
  if (p < 0 || p > 7) return;
  if (!s.options.hiddenMap) return;   // the original's fog code does nothing without Hidden Map (gs+0x124 == 0)
  s.fogVisible.fill(0, p * FOG_BYTES_PER_PLAYER, (p + 1) * FOG_BYTES_PER_PLAYER);
  for (const a of s.armies.slice(0, 100)) {
    if (a.owner === p && a.x >= 0) fogReveal(s, p, a.x, a.y);   // not in transit
  }
}
