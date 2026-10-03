// City production: the per-city slot stats and the production choice (setProduction).
import type { World } from '../data/world';
import type { GameState } from './state';
import { handle } from './registry';

/** main.c CitySlotOf: the slot k of city ci that holds type t, or -1. */
export function citySlotOf(s: GameState, ci: number, t: number): number {
  if (ci < 0 || ci >= s.cities.length || t < 0) return -1;
  return s.cities[ci]!.slots.indexOf(t);
}

/** main.c GetUnitTypeStat: the stat's low byte (entry+0x16+k*2 read as an unsigned char). It
 *  differs from the LE short `stats[k]` for stat 4 >= 256 or negative stats. */
export function typeStat(w: World, t: number, k: number): number {
  const u = w.units[t];
  return u ? u.stats[k]! & 0xff : 0;
}

/** main.c CitySlotStat (which: 0 strength, 1 turns, 2 cost, 3 moves): the city's own slot value
 *  (the original's city record +0x1A..+0x29, filled and jittered at new game by FUN_1003b9f8),
 *  else the army set's (GetUnitTypeStat). Cost is a signed byte. */
export function citySlotStat(s: GameState, w: World, ci: number, t: number, which: number): number {
  const k = citySlotOf(s, ci, t);
  if (k >= 0) {
    const c = s.cities[ci]!;
    if (c.slotStrength[k] !== 0 || c.slotMove[k] !== 0) {
      switch (which) {
        case 0: return c.slotStrength[k]!;
        case 1: return c.slotTurns[k]!;
        case 2: return c.slotCost[k]!;
        case 3: return c.slotMove[k]!;
      }
    }
  }
  return typeStat(w, t, which);
}

/** main.c SlotUpkeep (PPC FUN_1004a5f0): a produced unit's upkeep = the slot cost / 2, toward zero,
 *  as a signed byte. */
export function slotUpkeep(s: GameState, w: World, ci: number, t: number): number {
  const c = (citySlotStat(s, w, ci, t, 2) << 24) >> 24;
  return Math.trunc(c / 2);
}

// main.c ShowCityWindow's Done path (the city window's production choice): production = the slot's
// type and the countdown = its slot turns (CitySlotStat(ci, t, 1)); setting production costs
// nothing (stat 4 is the price of buying a type into a slot). -1 (STOP + Done) clears both to -1.
handle('setProduction', (s, c, w) => {
  const city = s.cities[c.city];
  if (!city || c.city >= s.cityCount || city.owner !== s.current) throw new Error(`setProduction: city ${c.city} is not the current player's`);
  if (c.unitType === -1) { city.production = -1; city.progress = -1; return; }   // ext+0x02, ext+0x58
  if (c.unitType < 0 || !city.slots.includes(c.unitType)) throw new Error(`setProduction: type ${c.unitType} is not a slot of city ${c.city}`);
  // the countdown restarts only when the production changes (closing the window must not reset a
  // running countdown)
  if (city.production !== c.unitType || city.progress < 0)
    city.progress = citySlotStat(s, w, c.city, c.unitType, 1);      // ext+0x58
  city.production = c.unitType;                                     // ext+0x02
});
