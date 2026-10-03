// Army records and the city lookups the turn code shares (main.c gs+0x1604 records, sCityData).
import type { Army, GameState } from './state';

export const EMPTY = 0xff;           // an empty unit slot (+0x16..0x19)
export const NEUTRAL = 0x0f;         // the neutral owner byte of an army record (+0x15)

/** A cleared record: every field zero, no units, no destination (main.c: `for (j = 0; j < 0x42; j++) a[j] = 0`,
 *  types 0xFF, dest -1/-1 as AIGiveInitialHero writes it). */
export function newArmy(): Army {
  return {
    x: 0, y: 0, name: '', sprite: 0, owner: 0,
    types: [EMPTY, EMPTY, EMPTY, EMPTY], baseMove: [0, 0, 0, 0], strength: [0, 0, 0, 0],
    upkeep: [0, 0, 0, 0], xp: [0, 0, 0, 0], power: 0,
    status: 0, fortify: 0, mp: 0, originOwner: 0, moved: 0, heroLevel: 0, orders: 0,
    dest: { x: -1, y: -1 }, items: [0, 0, 0, 0], visited: false, group: 0, defending: false,
  };
}

/** The number of filled unit slots. */
export function unitCount(a: Army): number {
  return a.types.filter(t => t !== EMPTY).length;
}

// main.c RecalcArmyStrength: +0x2A = SUM(strength * 2) over the filled slots
export function recalcArmyStrength(a: Army): void {
  let str = 0;
  for (let i = 0; i < 4; i++) if (a.types[i] !== EMPTY) str += a.strength[i]! * 2;
  a.power = str;
}

/** The records with at least one unit standing on (x, y), in record order. */
export function armiesAt(s: GameState, x: number, y: number): number[] {
  const out: number[] = [];
  s.armies.forEach((a, i) => { if (a.x === x && a.y === y && a.types[0] !== EMPTY) out.push(i); });
  return out;
}

/** The city (not site) whose 2x2 footprint holds tile (x, y), or -1 (main.c PathCityIndexAt). */
export function cityAt(s: GameState, x: number, y: number): number {
  for (let i = 0; i < s.cityCount; i++) {
    const c = s.cities[i]!;
    if (x >= c.x && x <= c.x + 1 && y >= c.y && y <= c.y + 1) return i;
  }
  return -1;
}

// main.c GetCapitalXY: pstat+0x0E/0x10 (the home city GameInit wrote)
export function capitalXY(s: GameState, p: number): { x: number; y: number } {
  return s.players[p]!.home;
}

/** The index of player p's capital city (its home city record), or -1. */
export function capitalOf(s: GameState, p: number): number {
  const { x, y } = capitalXY(s, p);
  for (let i = 0; i < s.cityCount; i++) if (s.cities[i]!.x === x && s.cities[i]!.y === y) return i;
  return -1;
}
