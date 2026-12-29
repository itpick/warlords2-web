// The start of a side's turn: main.c ProcessStartOfTurn, the milestone-2 subset.
import type { World } from '../data/world';
import { roadTile, MAP_H, MAP_W } from '../data/scenario';
import { terrainAt } from './terrain';
import type { GameState } from './state';
import { MAX_ARMIES } from './state';
import { EMPTY, NEUTRAL, cityAt, clearBlessed, newArmy, recalcArmyStrength, removeArmy } from './armies';
import { fogUpdatePlayer } from './fog';
import { heroLevelUps, heroMoveBonus } from './heroact';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, aiTurnOneHero } from './heroes';
import { TERRAIN_COST, unitFlies } from './move';
import { citySlotStat, slotUpkeep } from './production';
import { questActive, questCheck } from './quests';
import { convergeDiplomacy } from './diplomacy';
import type { GameEvent } from './commands';

/** gs+0xf0+p*2, the +2-strength flag for new units: nothing writes it after the SCN copy, so it is
 *  the SCN's little-endian short at SCN+0xEF+p*2 (gs = SCN + 1 byte); 0 in every shipped scenario. */
export function techFlag(w: World, p: number, s?: Pick<GameState, 'players'>): boolean {
  const set = s?.players[p]?.enhanced;
  if (set !== undefined) return set;
  const o = 0xef + (p & 7) * 2;
  return (w.scenario.scn[o]! | (w.scenario.scn[o + 1]! << 8)) !== 0;
}

const EMBARKED = 0x10;               // army +0x2C bit 0x10 = the status word's 0x1000 (main.c ARMY_EMBARKED_BIT)

/** main.c PlayerIncome (PPC FUN_1002bcd8): city+0x08 over p's cities, plus cities x the gold-item
 *  total (type 7) of the items p's armies carry. */
export function playerIncome(s: GameState, p: number): number {
  let inc = 0, cities = 0, goldItems = 0;
  for (let ci = 0; ci < s.cities.length && ci < 139; ci++) {
    const c = s.cities[ci]!;
    if (c.sType >= 2 || c.owner !== p) continue;
    inc += c.income;
    cities++;
  }
  for (const it of s.items) {
    if (it.status !== ITEM_ST_CARRIED || it.type !== 7) continue;
    const a = s.armies[it.carrier];
    if (a && a.owner === p && it.value > 0) goldItems += it.value;   // GetHeroItemBonus goldB
  }
  return inc + cities * goldItems;
}

/** main.c PlayerUpkeep (PPC FUN_1002bbd4): the units' own upkeep; nothing for a record off the map
 *  (in transit); at least 4 for an embarked unit. */
export function playerUpkeep(s: GameState, p: number): number {
  let sum = 0;
  for (const a of s.armies) {
    if (a.owner !== p || a.x < 0 || a.y < 0) continue;
    for (let k = 0; k < 4; k++) {
      if (a.types[k] === EMPTY) continue;
      let u = a.upkeep[k]!;
      if ((a.status & EMBARKED) && u < 4) u = 4;
      sum += u;
    }
  }
  return sum;
}

/** main.c TransitArrivalTile (FUN_1004a350(city, 0) + FUN_1004a4f4): the first of the
 *  destination city's four tiles with fewer than 8 units, when that city is still the side's. */
function transitArrivalTile(s: GameState, p: number, dst: number): { x: number; y: number } | null {
  if (dst < 0 || dst >= Math.min(s.cityCount, 139)) return null;
  const c = s.cities[dst]!;
  let x = 0, y = 0, t = 0;
  for (; t < 4; t++) {
    x = c.x + (t & 1); y = c.y + (t >> 1);
    let units = 0;
    for (const a of s.armies) if (a.x === x && a.y === y) units += a.types.filter(u => u !== EMPTY).length;
    if (units < 8) break;
  }
  if (t >= 4 || x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) return null;
  if (c.owner !== p) return null;                          // FUN_1004a4f4: the city there is the side's
  return { x, y };
}

/** The vector word of a city vectored to its side's Standard (PPC: the vector tile -2/-2,
 *  FUN_1001e564 for a city index of 100 or more; main.c ext+0x3E = -2). */
export const VECTOR_STANDARD = -2;

/** PPC FUN_10034074 (main.c StandardPlanted): side p's Standard (game item p) lies on the ground
 *  on a tile whose RD byte has the planted bit 0x40 (Heroes > Plant Flag, FUN_10033e7c); its tile,
 *  else null. */
export function standardPlanted(s: GameState, p: number): { x: number; y: number } | null {
  if (p < 0 || p > 7) return null;
  const it = s.items[p];
  if (!it || it.status !== ITEM_ST_GROUND) return null;
  if (it.x < 0 || it.y < 0 || it.x >= MAP_W || it.y >= MAP_H) return null;
  if (!(s.roadFlags[it.y * MAP_W + it.x]! & 0x40)) return null;
  return { x: it.x, y: it.y };
}

/** PPC FUN_1004a4f4 for a tile that is not a city's: a unit of `type` may land there when no
 *  other side's city holds it and it flies or the terrain's cost is not 0 (main.c
 *  TransitTileOpen; the cost read as FUN_10044110's terrain table). */
function transitTileOpen(s: GameState, w: World, p: number, type: number, x: number, y: number): boolean {
  const ci = cityAt(s, x, y);
  if (ci >= 0 && s.cities[ci]!.owner !== p) return false;
  if (unitFlies(w, type)) return true;
  const t = terrainAt(s, w, x, y);
  return (TERRAIN_COST[t] ?? 0) >= 1;
}

/** main.c ProcessVectorTransit (PPC FUN_1004a854's first pass): FUN_10034130 first, a side
 *  whose Standard is not planted has every own city vectored to it stop vectoring; then the
 *  side's units in transit move on a stage: 'e' (made last turn) becomes 'f'; 'f' lands on the
 *  destination city, or, when it cannot, heads back to its own city ('e' again), or is disbanded
 *  when that was its own city. A unit bound for the Standard (off the map at -2/-1) lands on the
 *  planted Standard's tile when it holds at most 7 units (FUN_1002122c) and FUN_1004a4f4 accepts
 *  it, else it becomes a transit back to its own city (x -1, 'e'; never disbanded there). */
export function processVectorTransit(s: GameState, w: World, p: number): void {
  const list = s.players[p]!.human ? s.produced : undefined;
  const std = standardPlanted(s, p);
  if (!std) {
    for (let ci = 0; ci < Math.min(s.cityCount, 139); ci++) {
      const c = s.cities[ci]!;
      if (c.owner === p && c.vector === VECTOR_STANDARD) c.vector = -1;
    }
  }
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    const tr = a.transit;
    if (a.owner !== p || !tr || (a.x !== -1 && a.x !== -2) || a.y !== -1) continue;
    if (tr.stage === 'e') { tr.stage = 'f'; continue; }
    if (a.x === -2) {
      let units = 0;
      if (std) for (const o of s.armies) if (o.x === std.x && o.y === std.y) units += o.types.filter(u => u !== EMPTY).length;
      if (std && units <= 7 && transitTileOpen(s, w, p, a.types[0]!, std.x, std.y)) {
        a.x = std.x; a.y = std.y;
        list?.push({ kind: 0, type: a.types[0]!, from: tr.org, to: -2 });
        delete a.transit;
        const o = std.y * MAP_W + std.x;
        s.tileFlags[o] = (s.tileFlags[o]! & 0xe0) | 0x10 | (p & 0x0f);
      } else {
        a.x = -1;
        tr.dst = tr.org; tr.stage = 'e';
      }
      continue;
    }
    const at = transitArrivalTile(s, p, tr.dst);
    if (at) {
      a.x = at.x; a.y = at.y;
      list?.push({ kind: 0, type: a.types[0]!, from: tr.org, to: tr.dst });
      delete a.transit;
      const o = at.y * MAP_W + at.x;
      s.tileFlags[o] = (s.tileFlags[o]! & 0xe0) | 0x10 | (p & 0x0f);
    } else if (tr.dst === tr.org) removeArmy(s, w, i);   // nowhere to go: disbanded
    else { tr.dst = tr.org; tr.stage = 'e'; }
  }
}

/** main.c ProcessStartOfTurn(p), milestone 2: capital recalculation, income and upkeep,
 *  production countdown and spawn, record cleanup, moves reset, fortify, status clear and fog. */
export function processStartOfTurn(s: GameState, w: World, p: number, ev?: GameEvent[]): void {
  const pl = s.players[p]!;
  const human = pl.human;
  const cc = Math.min(s.cities.length, 139);
  // PPC FUN_100651cc step 1: a computer side's hero offer comes first (turn 1: the free hero)
  if (!human) aiTurnOneHero(s, w, p);

  // --- 0. Capital recalculation (68k CODE_080 FUN_00000714)
  {
    const home = pl.home, cap = pl.capital;
    let homeOwned = false;
    for (let i = 0; i < cc; i++) {
      const c = s.cities[i]!;
      if (c.x === home.x && c.y === home.y && c.owner === p) { homeOwned = true; break; }
    }
    if (homeOwned) pl.capital = { x: home.x, y: home.y };
    else {
      let best = 99999, bx = cap.x, by = cap.y, found = false;
      for (let i = 0; i < cc; i++) {
        const c = s.cities[i]!;
        if (c.sType !== 0 && c.sType !== 1) continue;
        if (c.owner !== p) continue;
        const dx = c.x - cap.x, dy = c.y - cap.y, d = dx * dx + dy * dy;
        if (d < best) { best = d; bx = c.x; by = c.y; found = true; }
      }
      if (found) pl.capital = { x: bx, y: by };
    }
  }
  // --- 0c. Diplomacy: proposals take effect (PPC FUN_10027150)
  convergeDiplomacy(s, p, ev);
  if (human) s.produced = [];

  // --- 0c2. Land embarked stacks standing in a city (PPC FUN_1006616c), before income
  // and the MP reset. Combat can set the embarked bit; a stack that took a coastal city
  // therefore starts the next turn on land movement.
  for (const a of s.armies) {
    if (a.owner !== p || a.x < 0 || a.y < 0) continue;
    if ((a.status & EMBARKED) === 0) continue;
    if (cityAt(s, a.x, a.y) >= 0) a.status &= ~EMBARKED;
  }

  // --- 0d. Hero level-ups, the computer's before income (a human's: turn.ts beginHumanTurn)
  if (!human) heroLevelUps(s, p, w);

  // --- 1. Income (PPC FUN_10064e84): gold = clamp(gold + income - upkeep, 0, 30000)
  {
    let g = pl.gold + playerIncome(s, p) - playerUpkeep(s, p);
    if (g < 0) g = 0;
    if (g > 30000) g = 30000;
    pl.gold = g;                                            // gs+0x186+p*0x14
  }

  // --- 2a. Vectoring transit (main.c ProcessVectorTransit, PPC FUN_1004a854's first pass)
  processVectorTransit(s, w, p);

  // The human's production runs after its MP reset (FUN_10065b2c), the computer's before
  // (FUN_100651cc): the records that exist before production
  const preProduction = s.armies.length;

  // --- 2. Production
  for (let i = 0; i < cc; i++) {
    const city = s.cities[i]!;
    if (city.sType !== 0 && city.sType !== 1) continue;
    if (city.owner !== p) continue;
    const t = city.production;                              // ext+0x02
    if (t < 0) continue;
    let timer = city.progress;                              // ext+0x58
    if (timer <= 0) continue;                               // a stalled production stays stalled
    timer--;
    if (timer <= 0) {
      if (pl.gold < 1) { city.progress = 0; continue; }    // no gold: stalls (68k CODE_080 668-670)
      // PPC FUN_1004a854: a vectored city's unit goes into transit (FUN_1004a5f0 with a
      // destination) whether or not the city has room; the destination is checked when it lands
      const vt = city.vector ?? -1;
      if ((vt >= 0 && vt < s.cityCount) || vt === VECTOR_STANDARD) {
        let made = false;
        if (s.armies.length < MAX_ARMIES) {
          const a = newArmy();
          a.x = vt === VECTOR_STANDARD ? -2 : -1; a.y = -1;  // off the map (FUN_1004a5f0: -2 for the Standard, p + 100)
          a.name = (w.units[t]?.name ?? '').slice(0, 15);
          a.owner = p; a.originOwner = p;
          a.types[0] = t;
          a.sprite = w.units[t]?.id ?? t;
          a.baseMove[0] = citySlotStat(s, w, i, t, 3);
          let st = citySlotStat(s, w, i, t, 0);
          if (techFlag(w, p, s)) { st += 2; if (st > 9) st = 9; }
          a.strength[0] = st;
          a.upkeep[0] = slotUpkeep(s, w, i, t);
          a.mp = a.baseMove[0]!;
          a.transit = { stage: 'e', dst: vt, org: i };      // +0x30 'e', +0x31, +0x27
          recalcArmyStrength(a);
          s.armies.push(a);
          made = true;
          if (human) s.produced!.push({ kind: 1, type: t, from: i, to: vt === VECTOR_STANDARD ? -2 : vt });
        }
        city.progress = made && human ? citySlotStat(s, w, i, t, 1) : 0;
        continue;
      }
      // PPC FUN_1004a350(city, 0): the first tile of the city's 2x2 with fewer than 8 units
      // (FUN_1002122c counts every unit on the tile); none: nothing is made and the countdown
      // stays 0 (FUN_1004af7c re-arms only a city that produced)
      let tx = -1, ty = -1;
      for (let ti = 0; ti < 4 && tx < 0; ti++) {
        const x = city.x + (ti & 1), y = city.y + (ti >> 1);
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) continue;
        let units = 0;
        // every record on the tile, not only the first 100: the table can hold fillers past
        // index 99, and a tile of 8 units must still produce nothing (FUN_1002122c)
        for (const a of s.armies) if (a.x === x && a.y === y) units += a.types.filter(u => u !== EMPTY).length;
        if (units < 8) { tx = x; ty = y; }
      }
      const str = (): number => {
        let v = citySlotStat(s, w, i, t, 0);
        if (techFlag(w, p, s)) { v += 2; if (v > 9) v = 9; }   // 68k CODE_080 FUN_00001858
        return v;
      };
      let made = false;
      if (tx >= 0 && s.armies.length < MAX_ARMIES) {
        // FUN_1004a5f0: a new unit record
        const a = newArmy();
        a.x = tx; a.y = ty;
        a.name = (w.units[t]?.name ?? '').slice(0, 16);     // +4: the type's name
        a.owner = p;                                        // +0x15
        a.types[0] = t;
        a.sprite = w.units[t]?.id ?? t;                     // +0x14: unit table byte 0
        a.baseMove[0] = citySlotStat(s, w, i, t, 3);
        a.strength[0] = str();
        a.upkeep[0] = slotUpkeep(s, w, i, t);               // FUN_1004a5f0: slot cost / 2
        recalcArmyStrength(a);
        a.originOwner = p;                                  // +0x2F
        a.mp = a.baseMove[0]!;                              // current = the unit's moves
        s.armies.push(a);
        made = true;
      } else if (tx >= 0) {
        // the record table is full: into a free slot of an own record on the city's 2x2
        for (let ti = 0; ti < 4 && !made; ti++) {
          const x = city.x + (ti & 1), y = city.y + (ti >> 1);
          for (const a of s.armies) {
            if (a.x !== x || a.y !== y || a.owner !== p) continue;
            const k = a.types.indexOf(EMPTY);
            if (k < 0) continue;
            a.types[k] = t; a.baseMove[k] = citySlotStat(s, w, i, t, 3); a.strength[k] = str();
            a.upkeep[k] = slotUpkeep(s, w, i, t); a.xp[k] = 0; a.medals[k] = 0;
            clearBlessed(a, k);
            recalcArmyStrength(a);
            made = true;
            break;
          }
        }
      }
      if (made && human) s.produced!.push({ kind: 2, type: t, from: i, to: i });
      // FUN_1004a5f0 leaves the countdown at 0; only the human path restarts it (FUN_1004af7c)
      timer = made && human ? citySlotStat(s, w, i, t, 1) : 0;
    }
    city.progress = timer;
  }

  // --- 2b. Cleanup of records with no living unit (68k CODE_080 FUN_00000098)
  for (const a of s.armies) {
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    let live = 0;
    for (let k = 0; k < 4; k++) if (a.types[k] !== EMPTY && a.strength[k]! > 0) live++;
    if (live === 0) { a.types = [EMPTY, EMPTY, EMPTY, EMPTY]; a.owner = NEUTRAL; }
  }
  // --- 2c. Disband single-member groups (PPC FUN_10021e20): tags 2..254 only (1 is a
  // defending group), on-map records only, counted per unit. A tag one unit carries is cleared.
  {
    const count = new Array<number>(256).fill(0);
    for (const a of s.armies) {
      if (a.owner !== p || a.types[0] === EMPTY || a.x < 0) continue;
      if (a.group < 2 || a.group > 254) continue;
      for (let k = 0; k < 4; k++) if (a.types[k] !== EMPTY) count[a.group]!++;
    }
    for (const a of s.armies) {
      if (a.owner !== p || a.types[0] === EMPTY || a.x < 0) continue;
      if (a.group >= 2 && a.group <= 254 && count[a.group] === 1) a.group = 0;
    }
  }

  // --- 3. Moves reset (PPC FUN_10064f24, 68k CODE_080 FUN_000029ba): carry = min(left, 2);
  // base + carry, or 20 + carry when embarked; cap 99. The computer's new records are included.
  const limit = human ? preProduction : s.armies.length;
  for (let i = 0; i < limit; i++) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    if (a.x < 0) continue;                                  // in transit
    const carry = Math.min(a.mp, 2);
    let mv = (a.status & EMBARKED) ? 20 + carry : a.baseMove[0]! + carry;
    if (mv > 99) mv = 99;
    a.mp = mv;                                              // +0x2E
    a.moved = 0;                                            // +0x30
    if (a.dest.x === a.x && a.dest.y === a.y) { a.dest = { x: -1, y: -1 }; a.orders = 0; }
  }
  // --- 3b. Movement items (FUN_10064f24's second pass): the same records as the reset
  heroMoveBonus(s, p, limit);

  // --- 3c. Fortify (PPC FUN_100557b8): an own unit with cur >= base moves on terrain 7, 4, 5,
  // 1, 8 or 9 or on a road sets its tile's tower bit (map byte+1 0x20)
  for (let i = limit - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    if (a.mp < a.baseMove[0]!) continue;
    if (a.x < 0 || a.x >= MAP_W || a.y < 0 || a.y >= MAP_H) continue;
    const tt = terrainAt(s, w, a.x, a.y);
    const fortify = tt === 7 || tt === 4 || tt === 5 || tt === 1 || tt === 8 || tt === 9 ||
      roadTile(w.scenario, a.x, a.y) !== 0;
    const o = a.y * MAP_W + a.x;
    if (fortify) s.tileFlags[o] = s.tileFlags[o]! | 0x20;
  }

  // --- 3d. PPC FUN_100558f8: status word 0x0240 cleared (+0x2C bit 0x02, +0x2D bit 0x40); the
  // Next Group reference goes back to the capital
  for (const [i, a] of s.armies.entries()) {
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    a.status &= ~0x02;
    a.fortify &= ~0x40;
    a.visited = false;                                      // 0x200, Next Group (main.c NextGroupTurnSync)
    // the same status word carries the computer's done (0x200) and stuck (0x40) bits (PPC
    // FUN_10013484 sets them on unit+0xC): they clear here too, every turn (main.c keeps its
    // AIO_STUCK in a separate order word that never clears)
    const o = s.aiOrders[i];
    if (o) o.flags &= ~0x240;
  }
  pl.nextRef = { x: pl.capital.x, y: pl.capital.y };
  // a computer side's quest at its turn start (PPC FUN_100651cc: FUN_1004e384(-1) after
  // FUN_100558f8); a human's is checked once its banner has closed (beginHumanTurn)
  if (!pl.human && questActive(s, p)) questCheck(s, w, p, -1, 0, []);

  // --- 4. Fog
  fogUpdatePlayer(s, p);
  // TODO(M3): SiteTilesFor(p) (the site tiles as p knows them; quests)
}
