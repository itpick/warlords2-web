// Victory (FUN_1004653c Occupy, FUN_10046d7c Pillage, FUN_1004702c Sack, FUN_10047190 Raze).
// This applies the choice the battle stored, then the side's quest (FUN_1004e384: 4 an
// occupation, 1 the gold of a pillage or sack, 2 a raze).
import type { World } from '../data/world';
import { MAP_W } from '../data/scenario';
import { S } from '../data/units';
import type { GameState } from './state';
import { handle } from './registry';
import { dice } from './rng';
import { questActive, questCheck } from './quests';

/** Walks `slots` and stops at the first -1, as main.c CitySlots does. */
export function filledSlots(s: GameState, ci: number): number[] {
  const out: number[] = [];
  for (const t of s.cities[ci]!.slots) { if (t < 0) break; out.push(t); }
  return out;
}

/** The full signed short, the abs of FUN_10003768, then / 2 toward zero. Not typeStat. */
export function priceHalf(w: World, type: number): number {
  return Math.trunc(Math.abs(w.units[type]!.stats[S.PRICE]!) / 2);
}

export function pillageValue(s: GameState, w: World, ci: number): number {
  const n = filledSlots(s, ci);
  return n.length > 0 ? priceHalf(w, n[n.length - 1]!) : 0;     // FUN_1004645c
}
export function sackValue(s: GameState, w: World, ci: number): number {
  const n = filledSlots(s, ci);
  if (n.length < 2) return 0;
  let g = 0;
  for (let i = 1; i < n.length; i++) g += priceHalf(w, n[i]!);   // FUN_1004639c
  return g;
}

/** FUN_10048c90, the same rule newGame uses: filled >= 3 is 2, else 1. */
function setDefence(s: GameState, ci: number): void {
  s.cities[ci]!.defence = filledSlots(s, ci).length >= 3 ? 2 : 1;
}

function addGold(s: GameState, g: number): void {
  const p = s.players[s.current]!;
  const gain = p.gold + g;
  p.gold = gain > 30000 ? 30000 : gain;
}

/** main.c ClearCityToRuin (PPC FUN_1004f438, one raze routine): the city is no one's and its 2x2
 *  becomes the razer's ruin tiles (0xA0 + 2 * owner + dx + dy * 0x10), owner nibble 0x0F; the
 *  cities vectored to it stop producing; its zone (city+0x2f, aiOrig) is no one's. */
export function razeCity(s: GameState, ci: number, capturer: number): void {
  const city = s.cities[ci]!;
  city.owner = 0x0f;
  if (ci < s.aiOrig.length) s.aiOrig[ci] = 0x0f;        // FUN_1004f438: city+0x2f = 0x0F
  // FUN_1004f438: the razed city's vector clears; a city vectored to it stops producing
  city.vector = -1;
  for (const o of s.cities) if (o.vector === ci) { o.progress = 0; o.production = -1; o.vector = -1; }
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const o = (city.y + dy) * MAP_W + (city.x + dx);
      s.tiles[o] = 0xa0 + 2 * capturer + dx + dy * 0x10;
      s.tileFlags[o] = (s.tileFlags[o]! & 0xf0) | 0x0f;
    }
  }
}

handle('answerVictory', (s, c, w, ev) => {
  const d = s.decision;
  if (!d || d.kind !== 'victory') throw new Error('answerVictory: no victory decision waits');
  const choice = c.choice;
  if (choice < 0 || choice > 3 || !d.enabled[choice]) throw new Error('answerVictory: that choice is disabled');
  const ci = d.city;
  const city = s.cities[ci]!;
  const quest = (code: number, gold: number) => {
    if (questActive(s, s.current)) questCheck(s, w, s.current, code, gold, ev, d.questIn === true);
  };
  if (choice === 0) {
    quest(4, 0);                                            // before the city window
    ev.push({ type: 'occupy', city: ci });
  } else if (choice === 1) {
    const n = filledSlots(s, ci);
    const last = n.length > 0 ? n[n.length - 1]! : -1;
    const gold = pillageValue(s, w, ci);
    addGold(s, gold);
    if (n.length > 0) city.slots[n.length - 1] = -1;
    setDefence(s, ci);
    const kept = filledSlots(s, ci).length;
    ev.push({ type: 'pillageReport', sack: false, city: ci, gold, types: last >= 0 ? [last] : [], kept });
    s.players[s.current]!.notoriety += dice(s, 1, 5, 0);
    quest(1, gold);
  } else if (choice === 2) {
    const n = filledSlots(s, ci);
    const lost = n.slice(1);
    const gold = sackValue(s, w, ci);
    addGold(s, gold);
    for (let i = 1; i < n.length; i++) city.slots[i] = -1;
    setDefence(s, ci);
    const kept = filledSlots(s, ci).length;
    ev.push({ type: 'pillageReport', sack: true, city: ci, gold, types: lost, kept });
    s.players[s.current]!.notoriety += dice(s, 1, 10, 0) + 5;
    quest(1, gold);
  } else {
    const capturer = city.owner >= 0 && city.owner < 8 ? city.owner : s.current;
    razeCity(s, ci, capturer);
    ev.push({ type: 'razed', city: ci });
    s.players[s.current]!.notoriety += dice(s, 1, 15, 0) + 10;
    quest(2, 0);
  }
  s.decision = null;
});
