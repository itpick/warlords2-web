// The terrain layer the game changes (Raze writes ruin tiles: main.c ApplyVictoryChoice), read
// through the scenario's terrain-type table (SCN+0x710 = the original's gs+0x711).
import type { World } from '../data/world';
import { MAP_H, MAP_W, T, type ScenarioData } from '../data/scenario';
import type { GameState } from './state';

export function tileAt(s: Pick<GameState, 'tiles'>, x: number, y: number): number {
  return s.tiles[y * MAP_W + x]!;
}
export function terrainAt(s: Pick<GameState, 'tiles'>, w: World, x: number, y: number): number {
  const t = w.scenario.scn[0x710 + tileAt(s, x, y)]!;
  return t > 11 ? T.PLAINS : t;
}
export function scenarioTiles(sc: ScenarioData): Uint8Array {
  const out = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) out[y * MAP_W + x] = sc.map[y * 0xe0 + x * 2]!;
  return out;
}

/** A razed city keeps its record but its tiles are ruins, no longer terrain class 10
 *  (main.c: GetTerrainType(cx, cy) != 10, "razed"). */
export function isRazed(s: Pick<GameState, 'tiles'>, w: World, c: { x: number; y: number }): boolean {
  return terrainAt(s, w, c.x, c.y) !== T.CITY;
}
