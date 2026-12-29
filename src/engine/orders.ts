// The Orders menu's commands that change the game beyond moving: Defend, Disband Group, Fight
// Order, Change Signpost and Resign. What each does is read from the PPC handlers of menu
// commands 0x57F and 0x583..0x586.
import type { World } from '../data/world';
import { MAP_H, MAP_W } from '../data/scenario';
import { handle } from './registry';
import type { GameState } from './state';
import { EMPTY, removeArmy } from './armies';
import { selectNextGroup } from './stack';
import { terrainAt } from './terrain';
import { razeCity } from './victory';
import { FOG_BYTES_PER_PLAYER } from './fog';
import { SIGN_LINE, SIGN_TERRAIN, signsOf } from './signposts';

/** The records a command names, when every one of them is the current side's and on the map. */
function ownRecords(s: GameState, armies: number[]): number[] {
  const out = [...new Set(armies)];
  return out.every(i => { const a = s.armies[i]; return !!a && a.owner === s.current && a.x >= 0; }) ? out : [];
}

/** Sides' cities still standing (the original's per-side count: Resign needs one). */
export function citiesOf(s: GameState, w: World, p: number): number[] {
  const out: number[] = [];
  for (let ci = 0; ci < s.cityCount; ci++) {
    const c = s.cities[ci]!;
    if (c.owner === p && c.sType < 2 && terrainAt(s, w, c.x, c.y) === 10) out.push(ci);
  }
  return out;
}

/** Removes records (highest first, so the indices hold) and takes the army and tower bits off
 *  the tiles left empty (FUN_1002b91c restamps the map from the unit table). */
function removeRecords(s: GameState, w: World, armies: number[]): void {
  const tiles = armies.map(i => ({ x: s.armies[i]!.x, y: s.armies[i]!.y }));
  for (const i of [...armies].sort((a, b) => b - a)) removeArmy(s, w, i);
  for (const t of tiles) {
    if (t.x < 0 || t.x >= MAP_W || t.y < 0 || t.y >= MAP_H) continue;
    if (s.armies.some(a => a.x === t.x && a.y === t.y && a.types[0] !== EMPTY)) continue;
    const o = t.y * MAP_W + t.x;
    s.tileFlags[o] = s.tileFlags[o]! & ~0x30;
  }
}

/** FUN_1005641c: each selected unit's status bit 1 cleared (defending) and its group tag set to
 *  1, then Next Group. Stored orders are not touched. */
handle('defend', (s, c, w, ev) => {
  const armies = ownRecords(s, c.armies);
  if (!armies.length) return;
  for (const i of armies) { s.armies[i]!.defending = true; s.armies[i]!.group = 1; }
  const sel = selectNextGroup(s, w, s.current);
  ev.push(sel.length ? { type: 'nextGroupSelected', armies: sel } : { type: 'nothingToSelect' });
});

/** FUN_10021848, the Disband question's OK: the selected units leave the game; a hero's items
 *  drop on the tile. */
handle('disband', (s, c, w) => {
  removeRecords(s, w, ownRecords(s, c.armies));
});

/** The Fight Order window's Done: the current side's row (gs+0x60C + side * 29), which must
 *  hold the same 29 places as before. */
handle('fightOrder', (s, c) => {
  const at = s.current * 29, old = s.fightOrder.slice(at, at + 29);
  const same = c.order.length === 29 && [...c.order].sort((a, b) => a - b).join() === [...old].sort((a, b) => a - b).join();
  if (!same) throw new Error('fightOrder: not a reordering of the side\'s row');
  s.fightOrder = s.fightOrder.slice();
  for (let t = 0; t < 29; t++) s.fightOrder[at + t] = c.order[t]!;
});

/** FUN_1005bdb8: the signpost under the stack gets two new lines. */
handle('signpost', (s, c, w) => {
  const [lead] = ownRecords(s, [c.army]);
  if (lead === undefined) return;
  const { x, y } = s.armies[lead]!;
  if (terrainAt(s, w, x, y) !== SIGN_TERRAIN) return;
  const signs = signsOf(s, w).map(g => ({ ...g }));
  const sign = signs.find(g => g.x === x && g.y === y);
  if (!sign) return;                                    // the original edits an existing record only
  sign.line1 = c.line1.slice(0, SIGN_LINE);
  sign.line2 = c.line2.slice(0, SIGN_LINE);
  s.signs = signs;
});

/** FUN_1002b230: gracious or not, every city of the side is razed and every unit removed (heroes
 *  drop their items); with Hidden Map the whole map is then shown. The side is struck out at
 *  the round's end (eliminateDeadPlayers). */
handle('resign', (s, _c, w) => {
  const p = s.current, cities = citiesOf(s, w, p);
  if (!cities.length) return;
  for (const ci of cities) razeCity(s, ci, p);
  const own: number[] = [];
  s.armies.forEach((a, i) => { if (a.owner === p && a.types[0] !== EMPTY) own.push(i); });
  removeRecords(s, w, own);
  if (s.options.hiddenMap) {
    const from = p * FOG_BYTES_PER_PLAYER, to = from + FOG_BYTES_PER_PLAYER;
    s.fogExplored.fill(0xff, from, to);
    s.fogVisible.fill(0xff, from, to);
  }
});
