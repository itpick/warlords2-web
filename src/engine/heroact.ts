// What a hero does besides moving and fighting: level-ups at the turn start, the movement item's
// extra moves, taking and dropping items (Heroes > Inspect Heroes), and Heroes > Plant Flag.
import type { World } from '../data/world';
import { HERO } from '../data/units';
import { MAP_H, MAP_W } from '../data/scenario';
import type { GameEvent } from './commands';
import type { Army, GameState } from './state';
import { handle } from './registry';
import { EMPTY, recalcArmyStrength } from './armies';
import { terrainAt } from './terrain';
import { heroItemBonus } from './battle';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, ITEM_ST_NONE } from './heroes';

/** The road byte's bit 0x40: a Standard is planted on the tile. */
export const PLANTED = 0x40;
/** XP at which level 1, 2 and 3 are left (PPC FUN_10033b4c); XP stops at 60. */
export const LEVEL_XP = [15, 30, 60] as const;

/** The record's hero slot, -1 for none. */
export const heroSlot = (a: Army | undefined): number => (a ? a.types.indexOf(HERO) : -1);
/** 1..4 (a record from before level-ups may carry 0). */
export const heroLevel = (a: Army): number => Math.max(1, Math.min(4, a.heroLevel));

/** gs+0x594: whether the hero is a woman. A record saved without the flag takes it from the
 *  side's name list. */
export function heroFemale(w: World, a: Army): boolean {
  return a.female ?? w.heroNames[a.owner]?.find(n => n.name === a.name)?.female ?? false;
}

/** Side p's hero records, the last record first (the original walks its unit table downwards). */
export function heroRecords(s: GameState, p: number): number[] {
  const out: number[] = [];
  for (let i = s.armies.length - 1; i >= 0; i--)
    if (s.armies[i]!.owner === p && heroSlot(s.armies[i]) >= 0) out.push(i);
  return out;
}

/** The items (indices into s.items) record `rec` carries. */
export function carriedItems(s: GameState, rec: number): number[] {
  return s.items.flatMap((it, i) => (it.status === ITEM_ST_CARRIED && it.carrier === rec ? [i] : []));
}

/** The items lying on (x, y). */
export function groundItems(s: GameState, x: number, y: number): number[] {
  return s.items.flatMap((it, i) => (it.status === ITEM_ST_GROUND && it.x === x && it.y === y ? [i] : []));
}

/** PPC FUN_10033b4c / FUN_10033600: at its side's turn start a hero whose XP has passed the
 *  next threshold rises one level (one a turn): strength +1 (cap 9) and moves +2. A human gets an
 *  event for View 4020. The computer's run before its income, a human's after its moves are
 *  reset, so his extra moves show from the next turn. */
export function heroLevelUps(s: GameState, p: number, w: World, ev?: GameEvent[]): void {
  for (const rec of heroRecords(s, p)) {
    const a = s.armies[rec]!, k = heroSlot(a), level = heroLevel(a);
    const need = LEVEL_XP[level - 1];
    if (need === undefined || a.xp[k]! < need) continue;
    const strGain = a.strength[k]! < 9 ? 1 : 0;
    a.strength[k] = Math.min(9, a.strength[k]! + 1);
    a.baseMove[k] = Math.min(99, a.baseMove[k]! + 2);
    a.heroLevel = level + 1;
    recalcArmyStrength(a);
    ev?.push({ type: 'heroPromoted', army: rec, name: a.name, female: heroFemale(w, a), level: level + 1,
      str: a.strength[k]!, strGain, move: a.baseMove[k]! });
  }
}

/** PPC FUN_10064f24's second pass: for each hero carrying a movement item, every unit of the
 *  side on its tile gets its moves a second time (cap 99). `limit`: the records whose moves the
 *  turn start reset. */
export function heroMoveBonus(s: GameState, p: number, limit: number): void {
  for (let i = limit - 1; i >= 0; i--) {
    const h = s.armies[i]!;
    if (h.owner !== p || h.x < 0 || heroSlot(h) < 0 || !heroItemBonus(s, i).movement) continue;
    for (let j = 0; j < limit; j++) {
      const a = s.armies[j]!;
      if (a.owner !== p || a.types[0] === EMPTY || a.x !== h.x || a.y !== h.y) continue;
      a.mp = Math.min(99, a.mp + a.baseMove[0]!);
    }
  }
}

/** Heroes > Plant Flag's rule (PPC FUN_1003f6e8, command 0x641): the selected stack's hero who
 *  carries the side's own Standard, on land that is not water, shore, city or ruin and has no
 *  flag yet. -1 when it cannot be planted. */
export function flagBearer(s: GameState, w: World, armies: readonly number[]): number {
  const p = s.current, std = s.items[p];
  if (!std || std.status !== ITEM_ST_CARRIED || !armies.includes(std.carrier)) return -1;
  const a = s.armies[std.carrier];
  if (!a || a.owner !== p || heroSlot(a) < 0 || a.x < 0 || a.y < 0 || a.x >= MAP_W || a.y >= MAP_H) return -1;
  const t = terrainAt(s, w, a.x, a.y);
  if (t === 2 || t === 3 || t === 10 || t === 11 || (s.roadFlags[a.y * MAP_W + a.x]! & PLANTED)) return -1;
  return std.carrier;
}

function ownHero(s: GameState, rec: number): Army {
  const a = s.armies[rec];
  if (!a || a.owner !== s.current || a.x < 0 || heroSlot(a) < 0) throw new Error(`record ${rec} is not the side's hero`);
  return a;
}

// PPC FUN_10033e7c: the Standard is left on the hero's tile with the planted bit.
handle('plantFlag', (s, c, w) => {
  if (flagBearer(s, w, [c.army]) !== c.army) return;
  const a = s.armies[c.army]!;
  a.items = a.items.map(id => (id === s.current + 1 ? 0 : id));
  Object.assign(s.items[s.current]!, { status: ITEM_ST_GROUND, carrier: -1, x: a.x, y: a.y });
  s.roadFlags[a.y * MAP_W + a.x] = s.roadFlags[a.y * MAP_W + a.x]! | PLANTED;
});

// PPC FUN_10033c90: taking a Standard (items 0..7) takes its flag down.
handle('takeItem', (s, c) => {
  const a = ownHero(s, c.army), it = s.items[c.item];
  if (!it || it.status !== ITEM_ST_GROUND || it.x !== a.x || it.y !== a.y) return;
  it.status = ITEM_ST_CARRIED;
  it.carrier = c.army;
  const k = a.items.indexOf(0);
  if (k >= 0) a.items[k] = c.item + 1;
  if (c.item < 8) s.roadFlags[a.y * MAP_W + a.x] = s.roadFlags[a.y * MAP_W + a.x]! & ~PLANTED;
});

// PPC FUN_10033d54: an item dropped on water is sunk for good.
handle('dropItem', (s, c, w) => {
  const a = ownHero(s, c.army), it = s.items[c.item];
  if (!it || it.status !== ITEM_ST_CARRIED || it.carrier !== c.army) return;
  a.items = a.items.map(id => (id === c.item + 1 ? 0 : id));
  const water = terrainAt(s, w, a.x, a.y) === 2;
  Object.assign(it, water ? { status: ITEM_ST_NONE, carrier: -1, x: -1, y: -1 } : { status: ITEM_ST_GROUND, carrier: -1, x: a.x, y: a.y });
});
