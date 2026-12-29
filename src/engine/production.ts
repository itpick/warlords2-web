// City production: the per-city slot stats and the production choice (setProduction).
import type { World } from '../data/world';
import type { GameState } from './state';
import { S, HERO } from '../data/units';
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

/** FUN_100496c8's city-slot half, this city only: stable by |stat 4|, empties
 *  last, stats riding with the slot. Not the new-game jitter, and not the
 *  naval filter. */
export function sortCitySlotsByPrice(c: { slots: number[]; slotStrength: number[]; slotTurns: number[]; slotMove: number[]; slotCost: number[] }, w: World): void {
  const idx = [0, 1, 2, 3];
  const keyOf = (k: number): [number, number] => {
    const t = c.slots[k] ?? -1;
    if (t < 0) return [1, k];
    return [0, Math.abs(w.units[t]!.stats[S.PRICE]!)];
  };
  for (let i = 1; i < 4; i++) {
    const key = idx[i]!;
    const kk = keyOf(key);
    let j = i - 1;
    while (j >= 0) {
      const a = idx[j]!;
      const ak = keyOf(a);
      const before = kk[0] < ak[0] || (kk[0] === ak[0] && kk[1] < ak[1]) || (kk[0] === ak[0] && kk[1] === ak[1] && key < a);
      if (!before) break;
      idx[j + 1] = a;
      j--;
    }
    idx[j + 1] = key;
  }
  const slots = idx.map(k => c.slots[k]!);
  const str = idx.map(k => c.slotStrength[k]!);
  const turns = idx.map(k => c.slotTurns[k]!);
  const move = idx.map(k => c.slotMove[k]!);
  const cost = idx.map(k => c.slotCost[k]!);
  for (let k = 0; k < 4; k++) {
    if (slots[k]! < 0) {
      c.slots[k] = -1;
      c.slotStrength[k] = c.slotTurns[k] = c.slotMove[k] = c.slotCost[k] = 0;
    } else {
      c.slots[k] = slots[k]!;
      c.slotStrength[k] = str[k]!;
      c.slotTurns[k] = turns[k]!;
      c.slotMove[k] = move[k]!;
      c.slotCost[k] = cost[k]!;
    }
  }
}

/** View 3310's list: every type with a price, the hero aside, in the army file's order (20 at most). */
export function buyableTypes(w: World): number[] {
  return w.units.map((u, t) => ({ u, t }))
    .filter(({ u, t }) => u.stats[S.PRICE]! >= 0 && t !== HERO)
    .sort((a, b) => (a.u.order ?? a.t) - (b.u.order ?? b.t))
    .map(x => x.t).slice(0, 20);
}

/** Dimmed in the shop: too dear, already in a slot, or a ship for an inland city (the city could
 *  never show or build it). */
export function canBuy(s: GameState, w: World, ci: number, t: number): boolean {
  const c = s.cities[ci];
  if (!c || c.owner !== s.current || !buyableTypes(w).includes(t) || c.slots.includes(t)) return false;
  if ((c.flags & 0x08) === 0 && (w.units[t]!.stats[S.NAVAL]! & 0xff) >= 1) return false;
  return s.players[s.current]!.gold >= w.units[t]!.stats[S.PRICE]!;
}

// main.c ShowBuildProduction (PPC FUN_10049930 / FUN_10049aec): the bought type takes the chosen
// slot with its plain stats; replacing the type in production stops production.
handle('buySlot', (s, c, w) => {
  if (c.slot < 0 || c.slot > 3 || !canBuy(s, w, c.city, c.unitType)) throw new Error(`buySlot: type ${c.unitType} cannot be bought for city ${c.city}`);
  const city = s.cities[c.city]!, u = w.units[c.unitType]!;
  if (city.production >= 0 && city.production === city.slots[c.slot]) { city.production = -1; city.progress = -1; }
  city.slots[c.slot] = c.unitType;
  city.slotStrength[c.slot] = u.stats[S.STRENGTH]! & 0xff;
  city.slotTurns[c.slot] = u.stats[S.TURNS]! & 0xff;
  city.slotCost[c.slot] = (u.stats[S.COST]! << 24) >> 24;
  city.slotMove[c.slot] = u.stats[S.MOVE]! & 0xff;
  s.players[s.current]!.gold -= u.stats[S.PRICE]!;
  city.defence = city.slots.filter(t => t >= 0).length < 3 ? 1 : 2;
});

handle('doneBuying', (s, c, w) => {
  const city = s.cities[c.city];
  if (city && city.owner === s.current) sortCitySlotsByPrice(city, w);   // FinalizeCitySlots
});
