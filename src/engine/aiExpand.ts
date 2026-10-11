// The computer's garrisons and expansion (main.c AIGarrison / AIStepGarrisons, AIExpandStack /
// AIExpandCity / AIReleasePool / AIExpandPass / AIStepExpand; PPC FUN_10010b30 / FUN_100114d4,
// FUN_10018800 / FUN_10018b14 / FUN_1001a470 / FUN_1001aa9c).
import type { World } from '../data/world';
import type { Army, GameState } from './state';
import { MAX_ARMIES } from './state';
import type { GameEvent } from './commands';
import { dice } from './rng';
import {
  AI_CITIES, aiGarrisonHold, aiGarrisonItems, aiGarrisonList, aiGarrisonSort, aiGarrisonSurplus, aiGarrisonThin,
  aiIdealGarrison, aiNearestEnemy, aiRecMine, aiSetOrders, aiStackLead, aiTypeFlag, realCity,
} from './ai';
import { aiNeutralNeighbours } from './aiNb';
import { aiMoveStack, aiCityOwner } from './aiMove';
import { aiWinEstimate } from './aiBattle';
import { aiSnapUnit, aiSeparateUnits, aiSplitSlots, type AIUnitRef, type AIUnitSnap, refIndex } from './aiRecords';
import { EMPTY } from './armies';
import { MAP_H, MAP_W } from '../data/scenario';
import { AIO_CONTINUE, AIO_STUCK, aiFreeNeutralNeighbour, aiFreeRoam } from './aiRoam';


/** kAIQuadDX / kAIQuadDY (PEF 0xad20 / 0xad18): q0 (x+1,y) the strike group, q1 (x,y) the pool,
 *  q2 (x,y+1), q3 (x+1,y+1). */
const QDX = [1, 0, 0, 1], QDY = [0, 0, 1, 1];

/** The garrison's placement (FUN_10010b30's tail): the original moves each unit to its quadrant
 *  tile and resets its orders as the garrison does (type / target kept; destination, front, stuck
 *  and group cleared; home the city). The replica's records are the original's units (one unit
 *  each, as production makes them), so a record is placed whole (x / y set: PPC FUN_10010b30
 *  writes the unit's coordinates, no MP, the army bit of the tile); a record holding units bound for
 *  different tiles is split (aiSplitSlots) so that each tile gets its own record. (main.c's
 *  AIRegroup repacks the units four to a record instead, which merges a computer's hero into its
 *  garrison's record: a remake artifact.) */
function placeUnits(s: GameState, w: World, p: number, ci: number, placed: { army: Army; slot: number; x: number; y: number }[]): void {
  const recs: Army[] = [];
  for (const u of placed) if (!recs.includes(u.army)) recs.push(u.army);
  for (const a of recs) {
    let idx = s.armies.indexOf(a);
    if (idx < 0 || a.owner !== p || a.types[0] === EMPTY) continue;
    // the record's live units, in slot order, take the tiles of its entries in their slot order
    const mine = placed.filter(u => u.army === a).sort((x, y) => x.slot - y.slot);
    const live = [0, 1, 2, 3].filter(k => a.types[k] !== EMPTY);
    const tiles = live.map((_, j) => mine[Math.min(j, mine.length - 1)]!);
    const first = tiles[0]!;
    const others: { slots: number[]; x: number; y: number }[] = [];
    live.forEach((k, j) => {
      const t = tiles[j]!;
      if (t.x === first.x && t.y === first.y) return;
      const g = others.find(o => o.x === t.x && o.y === t.y);
      if (g) g.slots.push(k); else others.push({ slots: [k], x: t.x, y: t.y });
    });
    const moves: { rec: number; x: number; y: number }[] = [];
    // split the other tiles' units off, last group first (the slots of the earlier ones stay)
    for (const g of [...others].reverse()) {
      idx = s.armies.indexOf(a);
      const nr = aiSplitSlots(s, w, p, idx, g.slots);
      if (nr >= 0) moves.push({ rec: nr, x: g.x, y: g.y });
    }
    moves.push({ rec: s.armies.indexOf(a), x: first.x, y: first.y });
    for (const m of moves) {
      const r = s.armies[m.rec];
      if (!r) continue;
      r.x = m.x; r.y = m.y;                         // placed, not walked: no MP, no fortify change
      const o = s.aiOrders[m.rec];
      if (o) { o.destX = -1; o.destY = -1; o.front = 0; o.home = ci & 0xff; o.flags &= ~AIO_STUCK; o.group = 0; }
      r.group = 0;
    }
  }
  // the army bit (map +0x100000) of the city's four tiles: cleared, then set where a unit stands
  const c = s.cities[ci]!;
  for (let k = 0; k < 4; k++) {
    const x = c.x + (k & 1), y = c.y + (k >> 1);
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
    const o = y * MAP_W + x;
    const occupied = s.armies.some(a => a.x === x && a.y === y && a.types[0] !== EMPTY);
    s.tileFlags[o] = occupied ? s.tileFlags[o]! | 0x10 : s.tileFlags[o]! & ~0x10;
  }
}

/** main.c AIGarrison (PPC FUN_10010b30) complete: the collect, the hero's pickup and the heroes'
 *  handover, the two hold returns, the role rewrite, the sort, the surplus (not from a front),
 *  the thin, the hidden map's flyer release from a role-11 city, then the placement: the sorted
 *  units stand in quadrant order (roles 2 / 3: all in the pool; else the first `kept` in the
 *  strike group, then the pool, 8 per quadrant; the pool count is quadrant 0's) and each unit
 *  moves to its tile (placeUnits). True unless the city is not one. (A unit of another side
 *  standing in the city, which FUN_10010b30 disbands, is not looked for.) */
export function aiGarrisonCity(s: GameState, w: World, p: number, ci: number, fromFront: boolean, ev: GameEvent[]): boolean {
  const b = s.ai[p];
  const city = ci >= 0 && ci < Math.min(s.cityCount, AI_CITIES) ? s.cities[ci] : undefined;
  if (!b || !city) return false;
  const prevCount = b.unitCount[ci] ?? 0;
  const got = aiGarrisonList(s, w, p, ci);
  if (!got.ok) return false;
  aiGarrisonItems(s, p, ci, got.heroRec, got.heroes);            // FUN_100169c0, FUN_10016df0
  if (aiGarrisonHold(s, w, p, ci, fromFront, prevCount, got.list.length, got.ordered, got.heroes, got.disbanded)) return true;
  b.poolCount[ci] = 0;
  const role = b.role[ci] ?? 0;
  if (role === 4 || role === 5 || role === 8) {
    const ideal = aiIdealGarrison(s, w, p, ci);
    b.role[ci] = got.list.length < 2 ? 4 : got.list.length < ideal ? 5 : 8;
  }
  const listed = got.list.length;
  const { kept, order } = aiGarrisonSort(s, w, p, ci, got.list);
  // the units as they are now (the surplus and the thin disband entries in place; the records'
  // slots slide, the entries do not: the placement takes the entries still standing)
  const snaps: AIUnitSnap[] = order.map(u => aiSnapUnit(s, u.rec, u.slot));
  const refs: AIUnitRef[] = order.map(u => ({ army: s.armies[u.rec] ?? null, slot: u.slot }));
  const r2 = b.role[ci]!;
  if (!fromFront && b.turnsOwned[ci]! > 8 && (r2 === 4 || r2 === 5 || r2 === 6 || r2 === 8))
    aiGarrisonSurplus(s, w, p, ci, order);
  aiGarrisonThin(s, w, p, ci, listed, order);
  // a hidden-map flyer-release city (role 11) frees up to max(1, 2 - (count - flyers)) flyers
  const turn = s.turn < 2 ? 1 : s.turn;
  if (s.options.hiddenMap && b.role[ci] === 11 && b.releasedOther < 5) {
    let flyers = got.flyers;
    const rel = 2 - (listed - flyers);
    if (rel > 0) flyers -= rel;
    if (s.options.quickStart && turn < 3) flyers = 1;
    for (let i = 0; i < listed && flyers > 0; i++) {
      if (order[i]!.rec === -1 || aiTypeFlag(w, snaps[i]!.type, 0) === 0) continue;
      b.releasedOther++;
      const one = aiSeparateUnits(s, w, p, [refs[i]!], refs.filter((_, k) => k !== i));
      if (one.length > 0) aiFreeRoam(s, w, p, one[0]!, -1, ev);
      order[i]!.rec = -1;
      flyers--;
    }
  }
  // placement
  let q: number, per: number;
  const rr = b.role[ci]!;
  if (rr === 3 || rr === 2) { q = 1; per = 8; }
  else { q = kept === 0 ? 1 : 0; per = kept === 0 ? 8 : kept; }
  const placed: { army: Army; slot: number; x: number; y: number }[] = [];
  for (let i = 0; i < listed; i++) {
    if (order[i]!.rec === -1) continue;
    if (q === 0) b.poolCount[ci] = (b.poolCount[ci]! + 1) & 0xff;   // FUN_10010b30: +0x1e6 counts quadrant 0 only
    const a = refs[i]!.army;
    if (a) placed.push({ army: a, slot: refs[i]!.slot, x: city.x + QDX[q & 3]!, y: city.y + QDY[q & 3]! });
    if (--per === 0) { q++; per = 8; }
  }
  placeUnits(s, w, p, ci, placed);
  return true;
}

/** main.c AIStepGarrisons (PPC FUN_100114d4, step 8): every own city not yet garrisoned this
 *  turn (cflags bit 2). */
export function aiStepGarrisons(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    if (b.cflags[ci]! & 4) continue;
    aiGarrisonCity(s, w, p, ci, false, ev);
  }
}

/** The FUN_10018800 statics (main.c sAIExpandLastTarget / sAIExpandLastCity), kept in the state. */
function expandLast(s: GameState): { target: number; city: number } {
  if (!s.aiExpandLast) s.aiExpandLast = { target: -1, city: -1 };
  return s.aiExpandLast;
}

/** main.c AIExpandStack (PPC FUN_10018800): the stack goes for the best neutral neighbour (an
 *  estimate above 74 - every one is 100 with average neutrals; score 1d10 + distance + 10 per
 *  unit already ordered there + 10 past 40 + 30 past 50 - estimate + 100, the lowest); after a
 *  capture it carries on from the new city (not when passive, not with an enemy unit within 10).
 *  `flag` is cleared when an explored neutral neighbour was seen. */
function expandStack(s: GameState, w: World, p: number, ci: number, stackSize: number, ordered: number[], st: number[], flag: { v: number }, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  const last = expandLast(s);
  let city = ci, est = 100;
  for (;;) {
    for (let k = st.length - 1; k >= 0; k--) if (!aiRecMine(s, p, st[k]!)) st.splice(k, 1);
    const nb = aiNeutralNeighbours(s, w, p, city);
    if (nb.found === 0 || st.length === 0) return;
    let best = -1, bestScore = 1000;
    for (let k = 5; k >= 0; k--) {
      const n = nb.idx[k]!;
      if (n === 0xff || (b.cflags[n]! & 1)) continue;
      flag.v = 0;
      if (ordered[n]! >= 3) continue;
      if (s.options.neutral !== 0) est = aiWinEstimate(s, w, p, st, s.cities[n]!.x, s.cities[n]!.y);
      if (est > 74) {
        const d = nb.dist[k]!;
        const score = dice(s, 1, 10, 0) + d + ordered[n]! * 10 + (d >= 41 ? 10 : 0) + (d >= 51 ? 30 : 0) - est + 100;
        if (score < bestScore) { bestScore = score; best = n; }
      }
    }
    if (best === -1) break;
    ordered[best] = (ordered[best]! + stackSize) & 0xff;
    last.target = best; last.city = ci;
    aiSetOrders(s, p, st, 1, best, AIO_CONTINUE);
    const o = s.aiOrders[aiStackLead(s, p, st)]!;
    aiMoveStack(s, w, st, o.destX, o.destY, ev);
    if (st.length === 0) return;
    if (aiCityOwner(s, best) !== p) return;
    // (main.c sets role 1 here too; the PPC leaves it to FUN_10017ddc's capture, which did it)
    if (b.passive) return;
    if (aiNearestEnemy(s, p, s.cities[best]!.x, s.cities[best]!.y) < 10) return;
    city = best;
  }
  if (s.options.hiddenMap && last.city === ci && last.target !== -1 && st.length > 0)
    aiSetOrders(s, p, st, 1, last.target, AIO_CONTINUE);
}

/** The reserve R of FUN_10018b14 / FUN_1001a470: 2 with an enemy unit within 5, 1 more within
 *  15, 2 when passive, plus the city battles won against us (at most 2). */
function reserve(s: GameState, p: number, ci: number): number {
  const b = s.ai[p]!, c = s.cities[ci]!;
  const d = aiNearestEnemy(s, p, c.x, c.y);
  let R = (d < 5 ? 2 : 0) + (d < 15 ? 1 : 0) + (b.passive ? 2 : 0);
  let sumWins = 0;
  for (let q = 0; q < 8; q++) sumWins += b.battleMem[5]![q]!;
  R += sumWins > 2 ? 2 : sumWins;
  return R;
}

/** The pool's free units: own records on the city corner with no front, not stuck, no orders;
 *  the first R stay; at most 8, sorted by base moves, descending (0 never goes; a tie keeps the
 *  higher index). */
function poolUnits(s: GameState, w: World, p: number, ci: number, R: number, keep: (t: number) => boolean): AIUnitRef[] {
  const c = s.cities[ci]!;
  const cand: { rec: number; slot: number }[] = [];
  let skip = R;
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0 && cand.length < 8; i--) {
    if (!aiRecMine(s, p, i)) continue;
    const a = s.armies[i]!;
    if (a.x !== c.x || a.y !== c.y) continue;
    const o = s.aiOrders[i]!;
    if (o.front !== 0 || (o.flags & AIO_STUCK) || o.type !== 0) continue;
    for (let k = 0; k < 4 && cand.length < 8; k++) {
      const t = a.types[k]!;
      if (t === 0xff || !keep(t)) continue;
      if (skip > 0) { skip--; continue; }
      cand.push({ rec: i, slot: k });
    }
  }
  const sorted: AIUnitRef[] = [];
  for (;;) {
    let best = -1, bestMv = 0;
    for (let i = cand.length - 1; i >= 0; i--) {
      const u = cand[i]!;
      if (u.rec === -1) continue;
      const mv = s.armies[u.rec]!.baseMove[u.slot]! & 0xff;
      if (mv > bestMv) { best = i; bestMv = mv; }
    }
    if (best === -1) break;
    sorted.push({ army: s.armies[cand[best]!.rec]!, slot: cand[best]!.slot });
    cand[best]!.rec = -1;
  }
  void w;
  return sorted;
}

/** main.c AIExpandCity (PPC FUN_10018b14(city, ordered)): the pool units beyond the reserve go
 *  out in groups (of up to 8 with strong neutrals, gs+0x11a, else single units), each its own
 *  records, toward the neutral neighbours. Returns the flag (1 on a hidden map until an explored
 *  neutral neighbour is seen; 0 with no free pool units). */
function expandCity(s: GameState, w: World, p: number, ci: number, ordered: number[], ev: GameEvent[]): number {
  const c = s.cities[ci]!;
  const flag = { v: s.options.hiddenMap ? 1 : 0 };
  const maxStack = s.options.neutral !== 0 ? 8 : 1;
  const R = reserve(s, p, ci);
  const sorted = poolUnits(s, w, p, ci, R, () => true);
  if (sorted.length === 0) return 0;
  for (;;) {
    const group: AIUnitRef[] = [];
    for (const u of sorted) {
      if (group.length >= maxStack) break;
      if (u.army && refIndex(s, u) >= 0) { group.push({ ...u }); u.army = null; }
    }
    if (group.length === 0) break;
    if (R === 0 && s.options.hiddenMap && aiNearestEnemy(s, p, c.x, c.y) < 15) break;
    const st = aiSeparateUnits(s, w, p, group, sorted);
    if (st.length === 0) break;
    expandStack(s, w, p, ci, group.length, ordered, st, flag, ev);
  }
  return flag.v;
}

/** main.c AIReleasePool (PPC FUN_1001a470(city, flyersOnly)): the pool units beyond the reserve
 *  are released as free roamers (heroes stay while a front is active); with no reserve on a
 *  hidden map an enemy unit within 15 stops the release. */
function releasePool(s: GameState, w: World, p: number, ci: number, flyersOnly: boolean, ev: GameEvent[]): void {
  const b = s.ai[p]!, c = s.cities[ci]!;
  const anyFront = b.fronts.some(f => f.active !== 0);
  const R = reserve(s, p, ci);
  const sorted = poolUnits(s, w, p, ci, R, t => !(t === 0x1c && anyFront) && !(flyersOnly && aiTypeFlag(w, t, 0) === 0));
  for (let j = 0; j < sorted.length; j++) {
    const u = sorted[j]!;
    const rec = refIndex(s, u);
    if (rec < 0 || !aiRecMine(s, p, rec) || s.armies[rec]!.types[u.slot] === 0xff) continue;
    if (R === 0 && s.options.hiddenMap && aiNearestEnemy(s, p, c.x, c.y) < 15) break;
    const one = aiSeparateUnits(s, w, p, [{ ...u }], sorted.slice(j + 1));
    u.army = null;
    if (one.length > 0) aiFreeRoam(s, w, p, one[0]!, ci, ev);
  }
}

/** main.c AIExpandPass: pass 0 garrisons the role-1 cities (role 3) and expands from every own
 *  city with a neutral neighbour; a later pass only from the cities captured since (role 1).
 *  Returns the number of cities that expanded. */
function expandPass(s: GameState, w: World, p: number, pass: number, ordered: number[], ev: GameEvent[]): number {
  const b = s.ai[p]!;
  const turn = s.turn < 2 ? 1 : s.turn;
  let n = 0;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    if (pass === 0) {
      if (b.role[ci] === 1) { aiGarrisonCity(s, w, p, ci, true, ev); b.role[ci] = 3; }
    } else {
      if (b.role[ci] !== 1) continue;
      aiGarrisonCity(s, w, p, ci, true, ev); b.role[ci] = 3;
    }
    if (aiNeutralNeighbours(s, w, p, ci).found === 0) {
      if (b.role[ci] === 3 || b.role[ci] === 2) b.role[ci] = 4;
      if (!(!s.options.quickStart && b.role[ci] === 5 && turn < 6)) continue;
    }
    n++;
    if (expandCity(s, w, p, ci, ordered, ev) === 0) {
      b.role[ci] = aiFreeNeutralNeighbour(s, w, p, ci, ordered) === 0xff ? 4 : 3;
    } else {
      releasePool(s, w, p, ci, turn > 10, ev);
      b.role[ci] = 2;
    }
  }
  return n;
}

/** main.c AIStepExpand (PPC FUN_1001aa9c, step 9): the units already ordered to each city are
 *  counted, then up to 10 passes while a pass expands. */
export function aiStepExpand(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const ordered = Array<number>(AI_CITIES).fill(0);
  const cc = Math.min(s.cityCount, AI_CITIES);
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    if (!aiRecMine(s, p, i)) continue;
    const o = s.aiOrders[i]!;
    if (o.type === 1 && o.target < cc) ordered[o.target] = (ordered[o.target]! + s.armies[i]!.types.filter(t => t !== 0xff).length) & 0xff;
  }
  for (let pass = 0; pass < 10; pass++) if (expandPass(s, w, p, pass, ordered, ev) === 0) break;
}
