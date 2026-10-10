// Heroes: the name pick, the hero record, the Standard, the computer sides' free starting heroes,
// the hero offer (heroOfferCheck), the answer to it (answerHero) and the allies a hero brings.
import type { World } from '../data/world';
import { HERO } from '../data/units';
import type { GameEvent } from './commands';
import { S } from '../data/units';
import { MAP_H, MAP_W } from '../data/scenario';
import type { Army, GameState, HeroOffer } from './state';
import { handle } from './registry';
import { dice } from './rng';
import { EMPTY, capitalOf, capitalXY, cityAt, clearBlessed, newArmy, recalcArmyStrength } from './armies';
import { addHistoryLine } from './history';
import { typeStat } from './production';
import { giveUid } from './unitTable';

export const ITEM_ST_NONE = 0, ITEM_ST_GROUND = 1, ITEM_ST_RUIN = 2, ITEM_ST_CARRIED = 3;

/** PPC FUN_1003302c (main.c PickHeroName): the side's HERONAM list (DAT 30010+p); on turn 1 the
 *  Dice(1,8)th '#' entry, later the Dice(1,100)th. One Random() call. (main.c makes two: a
 *  Random()%20 index into its own name table first, then Random()%count; the original has only
 *  the dice.) */
export function pickHeroName(s: GameState, w: World, p: number): { name: string; female: boolean } {
  const want = s.turn === 1 ? dice(s, 1, 8, 0) : dice(s, 1, 100, 0);
  const e = w.heroNames[p]?.[want - 1];
  return e ? { name: e.name, female: e.female } : { name: '', female: false };
}

/** main.c GiveStartingStandard: a hero hired while turn <= 1 carries its side's Standard (game
 *  item record p, type 8), in its first item slot (1-based record id). */
export function giveStartingStandard(s: GameState, p: number, armyIdx: number): void {
  if (p < 0 || p >= 8 || armyIdx < 0 || s.turn > 1) return;
  const ir = s.items[p];
  if (!ir || ir.name === '' || ir.status !== ITEM_ST_NONE) return;
  ir.status = ITEM_ST_CARRIED;                   // +0x16
  ir.carrier = armyIdx;                          // +0x18
  const a = s.armies[armyIdx]!, k = a.items.indexOf(0);
  if (k >= 0) a.items[k] = p + 1;                // +0x3A
}

/** The hero record of main.c ShowHeroHire's hire (and AIGiveInitialHero; PPC FUN_10033280): one
 *  unit of type 0x1C with the type's strength and moves (GetUnitTypeStat), current moves = moves,
 *  level 1, upkeep 0; the gender in players[p].heroGender (gs+0x594). Returns the record index. */
export function createHero(s: GameState, w: World, p: number, name: string, female: boolean, x: number, y: number): number {
  const a = newArmy();
  a.x = x; a.y = y;                              // +0, +2
  a.name = name.slice(0, 15);                    // +4 (15 chars and a NUL)
  // +0x14: always 0x1C. PPC FUN_10033280 writes 0x1C whatever the gender (kept apart in gs+0x594
  // per hero slot, read only by the hero dialogs), and the map draw (FUN_10004400) blits that byte
  // as it is. Sprite 0x1D of each army sheet is the side's Standard (the banner), not a female
  // hero: main.c's remap (from the 68k CODE_067 blink code) drew a female hero as the flag.
  a.sprite = HERO;
  a.owner = p;                                   // +0x15
  a.types[0] = HERO;                             // +0x16
  a.baseMove[0] = typeStat(w, HERO, 3) || 14;    // +0x1A
  a.strength[0] = typeStat(w, HERO, 0) || 5;     // +0x1E
  a.upkeep[0] = 0;                               // +0x22: a hero's upkeep (FUN_10033280: +0xB = 0)
  recalcArmyStrength(a);
  a.mp = a.baseMove[0]!;                         // +0x2E
  a.heroLevel = 1;                               // +0x31
  s.armies.push(a);
  giveUid(s, a, 0);                              // FUN_10021434: the lowest free unit-table index
  s.players[p]!.heroGender = female ? 1 : 0;     // gs+0x594
  addHistoryLine(s, p, 0, cityAt(s, x, y), 0, a.name);   // FUN_10033280 -> FUN_10038c60: the hero's city
  return s.armies.length - 1;
}

/** main.c AIGiveInitialHero (the original's FUN_10033548 on a computer side's turn 1: the name
 *  pick FUN_1003302c, then FUN_10033280): a free hero at the side's capital with its Standard. */
export function aiGiveInitialHero(s: GameState, w: World, p: number): void {
  if (s.armies.length >= 100) return;
  const { x, y } = capitalXY(s, p);
  if (x <= 0 && y <= 0) return;
  const { name, female } = pickHeroName(s, w, p);
  const i = createHero(s, w, p, name, female, x, y);
  s.armies[i]!.originOwner = p;                  // +0x2F (AIGiveInitialHero writes it; ShowHeroHire does not)
  giveStartingStandard(s, p, i);
  // (gs+0x1422 is the side's history lines, FUN_10038c60: createHero writes the kind-0 line)
}

/** main.c ShowHeroHire's offer half (PPC FUN_10032a24): whether side p is offered a hero now, and
 *  the offer. Turn 1 (gs+0x136 <= 1) is the free initial offer at the capital, no dice. Later:
 *  the caps (all hero units < 40, p's < 5, or 6 with more than 39 cities), the cost Dice(1,400,300)
 *  with no hero or Dice(1,600,1000) with one, gold >= cost, Dice(1,30,0) <= 6, then the
 *  Dice(1,cities,0)th own city in city order; the name pick (FUN_1003302c) follows. Random()
 *  calls in that order; a failed test ends the rolls. No offer at all, the turn-1 one included,
 *  once the dominance flag gs+0x15e is set (FUN_10032a24's first test). (The computer's
 *  strongest-city override FUN_1000db10 is aiHeroOffer's.) */
export function heroOfferCheck(s: GameState, w: World, p: number, initial: boolean): HeroOffer | null {
  if (s.dominance) return null;
  if (s.turn <= 1) initial = true;
  let total = 0, mine = 0;
  for (const a of s.armies.slice(0, 100))
    for (let k = 0; k < 4; k++)                              // every hero unit (FUN_10032a24)
      if (a.types[k] === HERO) { total++; if (a.owner === p) mine++; }
  const cc = Math.min(s.cityCount, 139);
  let myCities = 0;
  for (let ci = 0; ci < cc; ci++) if (s.cities[ci]!.sType < 2 && s.cities[ci]!.owner === p) myCities++;
  const cap = myCities > 39 ? 6 : 5;
  if (!initial && (total >= 40 || mine >= cap)) return null;
  let cost = 0, city: number;
  if (initial) city = capitalOf(s, p);                       // GetCapitalXY
  else {
    cost = mine === 0 ? dice(s, 1, 400, 300) : dice(s, 1, 600, 1000);
    if (s.players[p]!.gold < cost) return null;
    if (dice(s, 1, 30, 0) > 6) return null;
    const target = dice(s, 1, myCities, 0);                  // no Random() call when myCities = 0
    let counted = 0;
    city = -1;
    for (let ci = 0; ci < cc; ci++) {
      const c = s.cities[ci]!;
      if (c.sType >= 2 || c.owner !== p) continue;
      counted++; city = ci;
      if (counted === target) break;
    }
    if (city < 0) return null;                               // nowhere to appear: no offer
  }
  const { name, female } = pickHeroName(s, w, p);
  return { player: p, city, name, female, cost, initial };
}

/** main.c HeroAllyType (PPC FUN_10032d4c): the one ally type a hired hero brings, uniform over the
 *  types 0..27 with stat 13 (ally flag) set: Dice(1,n,-1); 0x19 when none. */
export function heroAllyType(s: GameState, w: World): number {
  const allies: number[] = [];
  for (let t = 0; t < 28; t++) if ((w.units[t]?.stats[S.ALLY] ?? 0) !== 0) allies.push(t);
  if (allies.length === 0) return 0x19;
  return allies[dice(s, 1, allies.length, -1)] ?? 0x19;
}

/** main.c AlliesTileUnits (the original's FUN_1002122c count): the units of any owner on (x, y)
 *  and the owner of the first record holding one (0x0F none). */
function alliesTileUnits(s: GameState, x: number, y: number): { units: number; own: number } {
  let units = 0, own = 0x0f;
  for (const a of s.armies.slice(0, 100)) {
    if (a.x !== x || a.y !== y) continue;
    const c = a.types.filter(t => t !== EMPTY).length;
    if (c > 0 && units === 0) own = a.owner;
    units += c;
  }
  return { units, own };
}

/** PPC FUN_10032a24 for a computer side, the turn-1 branch (FUN_100651cc step 1): the free hero at
 *  the capital (FUN_10033548); later turns the paid offer with the AI's city choice (FUN_1000db10,
 *  aiHeroOffer). No offer once the dominance flag gs+0x15e is set (FUN_10032a24's first test,
 *  before the turn-1 branch; set at a round end by FUN_1003d094, roundEndDominance). */
export function aiTurnOneHero(s: GameState, w: World, p: number): void {
  if (s.dominance) return;
  if (s.turn <= 1) aiGiveInitialHero(s, w, p);
  else aiHeroOffer(s, w, p);                 // the paid offer with FUN_1000db10's city
}

import { aiHeroOffer } from './aiHeroes';

/** main.c AddAlliesToStack (PPC FUN_10032e2c calls FUN_10053838 once per ally): from the hero's
 *  tile, a tile with under 8 units that is the side's or empty, else a random walk of
 *  (Dice(1,3,-2), Dice(1,3,-2)) steps; after 10 failed tries THAT ally is lost and the next one
 *  walks again from the hero. Each ally is a new record (FUN_10021434) with the type's strength
 *  and moves, current MP = moves, upkeep 0; only with the 100-record table full does it go into a
 *  free slot of a record of the side on the tile. Returns the number of units added. */
export function addAlliesToStack(s: GameState, w: World, armyIdx: number, type: number, count: number): number {
  const army = s.armies[armyIdx];
  if (!army) return 0;
  const owner = army.owner;
  let hp = typeStat(w, type, 0), mv = typeStat(w, type, 3);
  if (hp < 1) hp = 3;
  if (mv < 1) mv = 10;
  let added = 0;
  for (let n = 0; n < count; n++) {
    let x = army.x, y = army.y, tries = 10, placed = true;
    for (;;) {
      const t = x >= 0 && x < MAP_W && y >= 0 && y < MAP_H ? alliesTileUnits(s, x, y) : { units: 99, own: 0x0f };
      if (t.units < 8 && (t.units === 0 || t.own === owner)) break;
      x += dice(s, 1, 3, -2); y += dice(s, 1, 3, -2);
      if (--tries === 0) { placed = false; break; }
    }
    if (!placed) continue;
    let dst: Army | null = null, ds = 0;
    if (s.armies.length < 100) {
      dst = newArmy();
      dst.x = x; dst.y = y;
      dst.owner = owner;                                  // +0x15
      dst.originOwner = army.originOwner;                 // +0x2F
      s.armies.push(dst);
    } else {
      for (const a of s.armies.slice(0, 100)) {           // the table is full: a free slot of ours there
        if (a.x !== x || a.y !== y || a.owner !== owner) continue;
        const k = a.types.indexOf(EMPTY);
        if (k >= 0) { dst = a; ds = k; break; }
      }
      if (!dst) continue;
    }
    dst.types[ds] = type;                                 // +0x16+k
    dst.baseMove[ds] = mv;                                // +0x1A+k
    dst.strength[ds] = hp;                                // +0x1E+k
    dst.upkeep[ds] = 0;                                   // +0x22+k
    dst.xp[ds] = 0;                                       // +0x26+k
    dst.medals[ds] = 0;
    giveUid(s, dst, ds);                                  // FUN_10021434
    clearBlessed(dst, ds);
    if (ds === 0) { dst.sprite = w.units[type]?.id ?? type; dst.mp = mv; }   // FUN_10053838: cur = moves
    recalcArmyStrength(dst);
    const o = y * MAP_W + x;
    s.tileFlags[o] = (s.tileFlags[o]! & 0xe0) | 0x10 | (owner & 0x0f);
    added++;
  }
  return added;
}

/** main.c HeroBringsAllies (PPC FUN_10032e2c): from turn 2 on, the ally type (FUN_10032d4c), then
 *  Dice(1,100,0): < 70 one, < 95 two, else three, joining the hero's stack. Returns the count
 *  added (the human's "And the hero brings N allies!" notice, DAT 462/463, is the UI's). */
export function heroBringsAllies(s: GameState, w: World, heroIdx: number): number {
  if (heroIdx < 0 || s.turn < 2) return 0;
  const type = heroAllyType(s, w);
  const r = dice(s, 1, 100, 0);
  const n = r < 70 ? 1 : r < 95 ? 2 : 3;
  return addAlliesToStack(s, w, heroIdx, type, n);
}

/** The cities whose production window the original opens on turn 1 (main.c:36980-36990). */
function turnOneProduction(s: GameState, p: number, ev: GameEvent[]): void {
  for (let ci = 0; ci < s.cityCount; ci++)
    if (s.cities[ci]!.sType < 2 && s.cities[ci]!.owner === p) ev.push({ type: 'cityProduction', city: ci });
}

// main.c ShowHeroHire's hire path ("Process hire": gold, the hero record, the Standard, then HeroBringsAllies) and the turn-1 sequence after it (36968-36990).
handle('answerHero', (s, c, w, ev) => {
  const o = s.pending;
  if (!o) throw new Error('answerHero: no pending hero offer');
  if (!c.hire && o.initial) throw new Error('answerHero: the initial offer has no Don\'t Hire button');
  s.pending = null;
  if (!c.hire) return;
  s.players[o.player]!.gold -= o.cost;                       // gs+0x186+p*0x14
  const city = s.cities[o.city]!;
  // turn 1: the capital (GetCapitalXY); later the offer's city
  const at = o.initial ? capitalXY(s, o.player) : { x: city.x, y: city.y };
  const army = createHero(s, w, o.player, c.name, c.female, at.x, at.y);
  giveStartingStandard(s, o.player, army);
  // PPC FUN_10032e2c: the allies (turn >= 2) follow the hire window
  const allies = heroBringsAllies(s, w, army);
  ev.push({ type: 'heroHired', army, allies });
  if (o.initial) turnOneProduction(s, o.player, ev);
});
