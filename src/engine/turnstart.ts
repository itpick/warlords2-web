// The start of a side's turn: main.c ProcessStartOfTurn, the milestone-2 subset.
import type { World } from '../data/world';
import { roadTile, terrainType, MAP_H, MAP_W } from '../data/scenario';
import type { GameState } from './state';
import { EMPTY, NEUTRAL, newArmy, recalcArmyStrength } from './armies';
import { fogUpdatePlayer } from './fog';
import { ITEM_ST_CARRIED } from './heroes';
import { citySlotStat, slotUpkeep } from './production';

/** gs+0xf0+p*2, the +2-strength flag for new units: nothing writes it after the SCN copy, so it is
 *  the SCN's little-endian short at SCN+0xEF+p*2 (gs = SCN + 1 byte); 0 in every shipped scenario. */
export function techFlag(w: World, p: number): boolean {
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
  for (const a of s.armies.slice(0, 100)) {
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

/** main.c ProcessStartOfTurn(p), milestone 2: capital recalculation, income and upkeep,
 *  production countdown and spawn, record cleanup, moves reset, fortify, status clear and fog. */
export function processStartOfTurn(s: GameState, w: World, p: number): void {
  const pl = s.players[p]!;
  const human = pl.human;
  const cc = Math.min(s.cities.length, 139);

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
  // TODO(M4): 0b/0c diplomacy notification and convergence (main.c ProcessStartOfTurn §0b/0c)
  // TODO(M3): 0d hero level-ups, the computer's before income (main.c HeroLevelUps, PPC FUN_10033b4c)

  // --- 1. Income (PPC FUN_10064e84): gold = clamp(gold + income - upkeep, 0, 30000)
  {
    let g = pl.gold + playerIncome(s, p) - playerUpkeep(s, p);
    if (g < 0) g = 0;
    if (g > 30000) g = 30000;
    pl.gold = g;                                            // gs+0x186+p*0x14
  }

  // TODO(M3): 2a vectoring transit (main.c ProcessVectorTransit, PPC FUN_1004a854's first pass)

  // The human's production runs after its MP reset (FUN_10065b2c), the computer's before
  // (FUN_100651cc): the records that exist before production
  const preProduction = Math.min(s.armies.length, 100);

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
      // TODO(M3): a vectored city's unit goes into transit (ext+0x3E, PPC FUN_1004a854)
      let merge = -1, created = -1;
      // merge into an own record with an empty slot on the city's 2x2 (PPC FUN_1004a350)
      for (let ti = 0; ti < 4 && merge < 0; ti++) {
        const tx = city.x + (ti & 1), ty = city.y + (ti >> 1);
        if (tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) continue;
        for (let ai = 0; ai < Math.min(s.armies.length, 100); ai++) {
          const a = s.armies[ai]!;
          if (a.x === tx && a.y === ty && a.owner === p && a.types.includes(EMPTY)) { merge = ai; break; }
        }
      }
      const str = (): number => {
        let v = citySlotStat(s, w, i, t, 0);
        if (techFlag(w, p)) { v += 2; if (v > 9) v = 9; }   // 68k CODE_080 FUN_00001858
        return v;
      };
      if (merge >= 0) {
        const a = s.armies[merge]!, k = a.types.indexOf(EMPTY);
        a.types[k] = t;                                     // +0x16+k
        a.baseMove[k] = citySlotStat(s, w, i, t, 3);        // +0x1A+k: the slot's moves (FUN_1004a5f0)
        a.strength[k] = str();                              // +0x1E+k
        a.upkeep[k] = slotUpkeep(s, w, i, t);               // +0x22+k
        a.xp[k] = 0;                                        // +0x26+k
        recalcArmyStrength(a);
      } else if (s.armies.length < 100) {
        // a new record on the first free tile of the city's own 2x2 (PPC FUN_1004a350(city, 0))
        let sx = city.x, sy = city.y;
        for (let ti = 0; ti < 4; ti++) {
          const tx = city.x + (ti & 1), ty = city.y + (ti >> 1);
          if (tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) continue;
          const occupied = s.armies.some(a => a.x === tx && a.y === ty);
          // main.c also treats a tile of terrain 0..8 that the type cannot enter as occupied
          // (sMoveCostTable); a city's own tiles are terrain 10, so the test never applies here.
          // TODO(Task 9): the movement-cost check once the cost table exists.
          if (!occupied) { sx = tx; sy = ty; break; }
        }
        const a = newArmy();
        a.x = sx; a.y = sy;
        a.name = (w.units[t]?.name ?? '').slice(0, 16);     // +4: the type's name
        a.owner = p;                                        // +0x15
        a.types[0] = t;
        a.sprite = w.units[t]?.id ?? t;                     // +0x14: unit table byte 0
        a.baseMove[0] = citySlotStat(s, w, i, t, 3);
        a.strength[0] = str();
        a.upkeep[0] = slotUpkeep(s, w, i, t);               // FUN_1004a5f0: slot cost / 2
        recalcArmyStrength(a);
        a.originOwner = p;                                  // +0x2F
        a.mp = a.baseMove[0]!;                              // FUN_1004a5f0: current = the unit's moves
        s.armies.push(a);
        created = s.armies.length - 1;
      }
      // FUN_1004a5f0 leaves the countdown at 0; only the human path restarts it (FUN_1004af7c)
      timer = (merge >= 0 || created >= 0) && human ? citySlotStat(s, w, i, t, 1) : 0;
    }
    city.progress = timer;
  }

  // --- 2b. Cleanup of records with no living unit (68k CODE_080 FUN_00000098)
  for (const a of s.armies.slice(0, 100)) {
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    let live = 0;
    for (let k = 0; k < 4; k++) if (a.types[k] !== EMPTY && a.strength[k]! > 0) live++;
    if (live === 0) { a.types = [EMPTY, EMPTY, EMPTY, EMPTY]; a.owner = NEUTRAL; }
  }
  // --- 2c. Disband single-record groups (68k CODE_080 FUN_00000098; main.c 2c): a tag 1..8 that
  // only one of p's records carries is cleared
  {
    const count = new Array<number>(9).fill(0);
    for (const a of s.armies.slice(0, 100))
      if (a.owner === p && a.types[0] !== EMPTY && a.group >= 1 && a.group <= 8) count[a.group]!++;
    for (const a of s.armies.slice(0, 100))
      if (a.owner === p && a.types[0] !== EMPTY && a.group >= 1 && a.group <= 8 && count[a.group]! <= 1) a.group = 0;
  }

  // --- 3. Moves reset (PPC FUN_10064f24, 68k CODE_080 FUN_000029ba): carry = min(left, 2);
  // base + carry, or 20 + carry when embarked; cap 99. The computer's new records are included.
  const limit = human ? preProduction : Math.min(s.armies.length, 100);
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
  // TODO(M3): 3b hero movement-item bonus (main.c §3b, type-6 items)

  // --- 3c. Fortify (PPC FUN_100557b8): an own unit with cur >= base moves on terrain 7, 4, 5,
  // 1, 8 or 9 or on a road sets its tile's tower bit (map byte+1 0x20)
  for (let i = limit - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    if (a.mp < a.baseMove[0]!) continue;
    if (a.x < 0 || a.x >= MAP_W || a.y < 0 || a.y >= MAP_H) continue;
    const tt = terrainType(w.scenario, a.x, a.y);
    const fortify = tt === 7 || tt === 4 || tt === 5 || tt === 1 || tt === 8 || tt === 9 ||
      roadTile(w.scenario, a.x, a.y) !== 0;
    const o = a.y * MAP_W + a.x;
    if (fortify) s.tileFlags[o] = s.tileFlags[o]! | 0x20;
  }

  // --- 3d. PPC FUN_100558f8: status word 0x0240 cleared (+0x2C bit 0x02, +0x2D bit 0x40); the
  // Next Group reference goes back to the capital
  for (const a of s.armies.slice(0, 100)) {
    if (a.owner !== p || a.types[0] === EMPTY) continue;
    a.status &= ~0x02;
    a.fortify &= ~0x40;
    a.visited = false;                                      // 0x200, Next Group (main.c NextGroupTurnSync)
  }
  pl.nextRef = { x: pl.capital.x, y: pl.capital.y };
  // TODO(M3): the human's hero level-ups come here (main.c, after the reset; PPC_0002.c:21649)

  // --- 4. Fog
  fogUpdatePlayer(s, p);
  // TODO(M3): SiteTilesFor(p) (the site tiles as p knows them; quests)
}
