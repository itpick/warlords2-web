// The computer executes its orders and re-dispatches idle stacks (main.c AINextOrdered /
// AIStackGroup / AIContinueCapture / AIStepExecute, AIPickCityForStack / AIRedispatch /
// AIStepRedispatch; PPC FUN_1005619c / FUN_10055c64 / FUN_10013150 / FUN_10013484,
// FUN_100143b8 / FUN_100145c8 / FUN_1001497c / FUN_10014bcc).
import type { World } from '../data/world';
import type { GameState } from './state';
import { MAX_ARMIES } from './state';
import type { GameEvent } from './commands';
import { cityAt } from './armies';
import { aiDist } from './move';
import { terrainAt } from './terrain';
import {
  AI_CITIES, aiCityAttackable, aiClearOrders, aiCompactEmpty, aiDisbandStack, aiDisbandUnit, aiNearestCity,
  aiRecMaxMoves, aiRecMine, aiRetarget, aiSetOrders, aiStackAtAny, aiStackHasHero, aiStackLead, aiTypeFlag, realCity,
} from './ai';
import { aiNeutralNeighbours } from './aiNb';
import { aiMoveStack, aiCityOwner, aiAtWar } from './aiMove';
import { aiFloodForStack, aiReach, aiWinEstimate } from './aiBattle';
import { aiSplitSlots } from './aiRecords';
import { AIO_CONTINUE, AIO_DONE, AIO_RELEASED, AIO_STUCK, aiFreeRoam } from './aiRoam';

/** PPC FUN_1005619c (main.c AINextOrdered): the side's next record with orders, not stuck or
 *  done, nearest (Manhattan) to the reference, a zero distance counting 9000, scanned from the
 *  last record down; the reference moves to it. The reference is the side's Next Group one
 *  (players[p].nextRef, the capital at turn start: FUN_100558f8), which the original shares with
 *  Move All (main.c's single sAILastX/Y is the remake's). */
function nextOrdered(s: GameState, p: number): number {
  const ref = s.players[p]!.nextRef;
  let best = -1, bestD = 10000;
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    if (!aiRecMine(s, p, i)) continue;
    if (s.aiOrders[i]!.flags & (AIO_STUCK | AIO_DONE)) continue;
    const a = s.armies[i]!;
    let d = Math.abs(a.y - ref.y) + Math.abs(a.x - ref.x);
    if (d === 0) d = 9000;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best >= 0) s.players[p]!.nextRef = { x: s.armies[best]!.x, y: s.armies[best]!.y };
  return best;
}

/** FUN_10055c64(unit)'s stack (main.c AIStackGroup): the side's records on the unit's tile with
 *  its group id when that is nonzero, else the unit alone (highest index first, at most 8). */
function stackGroup(s: GameState, p: number, u: number): number[] {
  const a = s.armies[u]!;
  const g = s.aiOrders[u]!.group;
  const out: number[] = [];
  let haveU = false;
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    if (!aiRecMine(s, p, i)) continue;
    const b = s.armies[i]!;
    if (b.x !== a.x || b.y !== a.y) continue;
    if (!((g !== 0 && s.aiOrders[i]!.group === g) || i === u)) continue;
    if (out.length < 8) { out.push(i); if (i === u) haveU = true; }
  }
  if (!haveU) { if (out.length < 8) out.push(u); else out[7] = u; }
  return out;
}

/** main.c AIContinueCapture (PPC FUN_10013150): a capture-and-continue stack re-aims at the start
 *  of its move. Target already ours: the nearest neutral neighbour (of the city the stack stands
 *  in, else of the target) with an estimate > 74 (100 with average neutrals); none, on a hidden
 *  map before turn 10: the units roam. Target no longer attackable: orders cleared. True when the
 *  stack should move. */
function continueCapture(s: GameState, w: World, p: number, st: number[], ev: GameEvent[]): boolean {
  const b = s.ai[p]!;
  const lead = aiStackLead(s, p, st);
  const target = s.aiOrders[lead]!.target;
  const L = s.armies[lead]!;
  const x = L.x, y = L.y;
  if (!realCity(s, w, target)) return true;
  const here = cityAt(s, x, y);
  if (aiCityOwner(s, target) === p) {
    let nb = here >= 0 ? aiNeutralNeighbours(s, w, p, here) : null;
    if (!nb || nb.found === 0) nb = aiNeutralNeighbours(s, w, p, target);
    let best = -1, bestD = 1000, est = 100;
    for (let k = 5; k >= 0; k--) {
      const n = nb.idx[k]!;
      if (n === 0xff || (b.cflags[n]! & 1)) continue;
      const c = s.cities[n]!;
      if (s.options.neutral !== 0) est = aiWinEstimate(s, w, p, st, c.x, c.y);
      if (est <= 74) continue;
      const d = aiDist(x, y, c.x, c.y);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (best === -1) {
      const turn = s.turn < 2 ? 1 : s.turn;
      if (s.options.hiddenMap && turn < 10) {
        // FUN_1001a348: the units roam
        const objs = st.map(r => s.armies[r]!);
        for (const o of objs) {
          const r = s.armies.indexOf(o);
          if (r >= 0 && aiRecMine(s, p, r)) aiFreeRoam(s, w, p, r, -1, ev);
        }
        st.length = 0;
        return false;
      }
      return true;
    }
    aiRetarget(s, p, st, 1, best, true);            // type / target / dest only: 0x80 stays
    return true;
  }
  if (!aiCityAttackable(s, p, target)) {
    aiClearOrders(s, st, true, 0);
    return false;
  }
  return true;
}

/** main.c AIStepExecute (PPC FUN_10013484, steps 5 and 10): every record's done flag is reset
 *  (set again with under 2 MP); then, nearest first, each ordered record's stack (its group on
 *  its tile) is marked done and moved toward its destination: orders with no type, or for a
 *  city that is gone / the quest city, are dropped (stuck); a capture-and-continue stack re-aims
 *  first; an own city's target is its far corner. */
export function aiStepExecute(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  const cc = Math.min(s.cityCount, AI_CITIES);
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    if (!aiRecMine(s, p, i)) continue;
    const o = s.aiOrders[i]!;
    o.flags &= ~AIO_DONE;
    if ((s.armies[i]!.mp & 0xff) < 2) o.flags |= AIO_DONE;
  }
  let guard = 0;
  for (;;) {
    const u = nextOrdered(s, p);
    if (u < 0 || ++guard > 400) break;
    const ou = s.aiOrders[u]!;
    ou.flags |= AIO_DONE;
    if (ou.destX < 0 || (s.armies[u]!.mp & 0xff) < 2) continue;
    const type = ou.type, target = ou.target;
    const st = stackGroup(s, p, u);
    for (const r of st) s.aiOrders[r]!.flags |= AIO_DONE;
    if (type === 0 || (type === 1 && (target >= cc || target === b.questCity || !realCity(s, w, target)))) {
      aiClearOrders(s, st, true, AIO_STUCK);
      continue;
    }
    if ((ou.flags & AIO_CONTINUE) && !continueCapture(s, w, p, st, ev)) continue;
    if (st.length === 0) continue;
    const lead = aiStackLead(s, p, st);
    const tc = s.aiOrders[u]!.target;
    if (s.aiOrders[u]!.type === 1 && tc < cc && aiCityOwner(s, tc) === p) {
      s.aiOrders[lead]!.destX = s.cities[tc]!.x + 1; s.aiOrders[lead]!.destY = s.cities[tc]!.y + 1;
    }
    aiMoveStack(s, w, st, s.aiOrders[lead]!.destX, s.aiOrders[lead]!.destY, ev);   // FUN_10018180
  }
}

/** main.c AIPickCityForStack (PPC FUN_100143b8(n)): the cheapest city on the stack's flood: an
 *  own one +10 when staging (role 7), else +30, +100 more for a stack of more than three; a
 *  foreign one (neutral or at war) needs an estimate of 75; unexplored and the quest city never. */
function pickCityForStack(s: GameState, w: World, p: number, st: number[], nUnits: number, flood: Int16Array): number {
  const b = s.ai[p]!;
  let best = -1, bestCost = 1000;
  for (let k = Math.min(s.cityCount, AI_CITIES) - 1; k >= 0; k--) {
    if (!realCity(s, w, k) || (b.cflags[k]! & 1) || k === b.questCity) continue;
    const owner = aiCityOwner(s, k);
    if (!(owner === 0x0f || owner === p || aiAtWar(s, p, owner))) continue;
    const r = aiReach(s, flood, k);
    if (!r.ok) continue;
    let cost = r.cost;
    if (owner === p) {
      cost += b.role[k] === 7 ? 10 : 30;
      if (nUnits > 3) cost += 100;
    } else if (aiWinEstimate(s, w, p, st, s.cities[k]!.x, s.cities[k]!.y) < 75) continue;
    if (cost < bestCost) { bestCost = cost; best = k; }
  }
  return best;
}

/** main.c AIRedispatch (PPC FUN_100145c8(unit)): an idle unit outside a city. The record's first
 *  unit is the original's unit: a weak one (strength < 3 or moves < 8) that does not fly is
 *  disbanded; else the units here with MP >= 8 form the stack (with flyers, heroes and land
 *  units together, the land non-heroes stay behind), a weak lone unit is disbanded, and the stack
 *  goes for the city FUN_100143b8 picks within its range (50 with a hero, else strength/2*10,
 *  at most 10 past the nearest own city) - none: the stack is disbanded. */
function redispatch(s: GameState, w: World, p: number, u: number, ev: GameEvent[]): void {
  const a = s.armies[u]!;
  const dOwn = aiNearestCity(s, w, a.x, a.y, p);
  const str = a.strength[0]! & 0xff, maxMv = a.baseMove[0]! & 0xff;
  const weak = str < 3 || maxMv < 8;
  if (aiTypeFlag(w, a.types[0]!, 0) === 0 && weak) { aiDisbandUnit(s, w, u, 0); aiCompactEmpty(s, w, p); return; }
  const got = aiStackAtAny(s, p, a.x, a.y, 8);
  const nUnits = got.units;
  if (nUnits === 0) return;
  const st = got.recs;
  let fly = 0, hero = 0, land = 0;
  for (const r of st) for (const t of s.armies[r]!.types) {
    if (t === 0xff) continue;
    if (aiTypeFlag(w, t, 0) !== 0) fly++; else if (t === 0x1c) hero++; else land++;
  }
  if (fly && hero && land) {
    for (let i = st.length - 1; i >= 0; i--) {
      const r = st[i]!;
      const ra = s.armies[r]!;
      const slots: number[] = [];
      let all = 0;
      for (let k = 0; k < 4; k++) {
        const t = ra.types[k]!;
        if (t === 0xff) continue;
        all++;
        if (aiTypeFlag(w, t, 0) === 0 && t !== 0x1c) slots.push(k);
      }
      if (slots.length === 0) continue;
      if (slots.length === all) st.splice(i, 1);
      else aiSplitSlots(s, w, p, r, slots);           // the land units become their own record
    }
  }
  if (nUnits < 2 && weak) { aiDisbandUnit(s, w, u, 0); aiCompactEmpty(s, w, p); return; }
  if (st.length === 0) return;
  let limit = aiStackHasHero(s, st) ? 50 : Math.trunc(str / 2) * 10;
  if (dOwn + 10 < limit) limit = dOwn + 10;
  const flood = aiFloodForStack(s, w, p, st, limit);
  const target = pickCityForStack(s, w, p, st, nUnits, flood);
  if (target === -1) { aiDisbandStack(s, w, p, st); return; }
  aiSetOrders(s, p, st, 1, target, 0);
  const o = s.aiOrders[aiStackLead(s, p, st)]!;
  aiMoveStack(s, w, st, o.destX, o.destY, ev);
}

/** main.c AIStepRedispatch (PPC FUN_1001497c step 6 / FUN_10014bcc step 16): the side's records
 *  outside cities. Early: a record that has not moved this turn; orders for a city that is gone
 *  are dropped for every record of that order on its tile; an idle, unreleased one is
 *  re-dispatched. Late: a record with at least its base moves + 2 MP left loses its orders and is
 *  re-dispatched. */
export function aiStepRedispatch(s: GameState, w: World, p: number, late: boolean, ev: GameEvent[]): void {
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    if (i >= s.armies.length) continue;
    if (!aiRecMine(s, p, i)) continue;
    const a = s.armies[i]!;
    if (terrainAt(s, w, a.x, a.y) === 10) continue;
    const o = s.aiOrders[i]!;
    if (!late) {
      if (aiRecMaxMoves(a) > (a.mp & 0xff)) continue;          // has moved
      if (o.type === 1 && !realCity(s, w, o.target)) {
        const tgt = o.target;
        for (let j = Math.min(s.armies.length, MAX_ARMIES) - 1; j >= 0; j--) {
          const b2 = s.armies[j]!;
          const oj = s.aiOrders[j]!;
          if (aiRecMine(s, p, j) && b2.x === a.x && b2.y === a.y && oj.type === 1 && oj.target === tgt) { oj.type = 0; oj.front = 0; }
        }
      }
      if (!(o.flags & AIO_RELEASED) && o.type === 0) redispatch(s, w, p, i, ev);
    } else {
      if (aiRecMaxMoves(a) + 2 > (a.mp & 0xff)) continue;
      o.flags &= ~(AIO_CONTINUE | AIO_RELEASED);
      o.type = 0; o.destX = -1; o.destY = -1;
      redispatch(s, w, p, i, ev);
    }
  }
}
