// The AI's stack movement (main.c AIMoveStack; PPC FUN_10018180 -> FUN_10017cb4
// -> FUN_10043e60 / FUN_10017844 / FUN_100171d4), the battles on the way
// (FUN_100180d0 for an army, FUN_10017ddc for a city with the odds gate
// FUN_1001f48c / FUN_1001f220), their aftermath (FUN_10017ddc's tail,
// FUN_10012324) and the display of a computer stack's move (main.c
// AIShowStack / AIAnimateStep: the stack selected, the view on it, one tick per
// tile; the engine emits aiShow / aiStep and the screen plays them).
import type { World } from '../data/world';
import { MAP_W, MAP_H } from '../data/scenario';
import type { GameState, Point } from './state';
import { MAX_ARMIES } from './state';
import type { GameEvent } from './commands';
import { cityAt } from './armies';
import { pathBuildStack, moversMinMP, wavefrontPath, executeAIPathSteps } from './move';
import { computerAttack } from './attack';
import { terrainAt } from './terrain';
import { dice } from './rng';
import {
  AI_CITIES, aiGroundPickup, aiRecHasHero, aiRetarget, aiClearOrders, aiSiteAt, aiStackAtAny,
  aiStackHasHero, aiStackLead, aiStackMinMP, realCity,
} from './ai';
import { aiFloodForStack, aiReach, aiWinEstimate } from './aiBattle';
import { AIO_STUCK, aiSearchSite } from './aiRoam';
import { aiRaze, aiSack } from './aiFront';
import { sackValue } from './victory';

/** main.c sAIGroupTag: the a[0x11] tag marking the moving AI stack. */
export const AI_GROUP_TAG = 0xa1;

/** main.c AIMovesShown without the speed (the screen's): a computer stack's move is shown
 *  unless the map is hidden. */
export function aiMovesShown(s: GameState): boolean {
  return !s.options.hiddenMap;
}

/** main.c AIShowStack (PPC FUN_100651cc / FUN_10055c64): the stack led by `lead` is selected
 *  (halo), RevealTile keeps it in view and the map is redrawn, one tick. The event carries the
 *  armies and city owners as they stand, which the screen draws until the next aiShow. At 1000
 *  records the whole-table clone per shown stack dominated a computer turn (measured ~80%), so
 *  the event carries a sparse array: the shown stack's records at their own indexes, holes
 *  elsewhere (the screen fills them from the live state; src/ui/game/flow.ts aiFrame). */
export function aiShowStack(s: GameState, p: number, lead: number, ev: GameEvent[]): void {
  if (!aiMovesShown(s) || lead < 0 || !s.armies[lead]) return;
  const shown = s.aiOrders[lead]?.group === AI_GROUP_TAG
    ? s.armies.map((a, i) => (a.group === AI_GROUP_TAG && a.owner === p ? a : i === lead ? a : undefined))
    : s.armies.map((a, i) => (i === lead ? a : undefined));
  ev.push({
    type: 'aiShow', player: p, lead,
    armies: structuredClone(shown) as typeof s.armies, owners: s.cities.map(c => c.owner),
  });
}

/** The city owner as the AI reads it (main.c AICityOwner): 0..7, else 0x0F. */
export function aiCityOwner(s: GameState, ci: number): number {
  const o = s.cities[ci]?.owner ?? 0x0f;
  return o >= 0 && o < 8 ? o : 0x0f;
}

/** main.c AIAtWar: the effective state toward p (diplomacy bits 0-1) is War. */
export function aiAtWar(s: GameState, me: number, p: number): boolean {
  if (p < 0 || p > 7 || p === me) return false;
  return (s.diplomacy[me * 8 + p]! & 3) === 2;
}

/** main.c AITagStack: the side's records carrying the tag lose it; the stack's records get it. */
function tagStack(s: GameState, p: number, recs: number[]): void {
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.owner === p && a.group === AI_GROUP_TAG) a.group = 0;
  }
  for (const r of recs) if (s.armies[r]) s.armies[r]!.group = AI_GROUP_TAG;
}

/** main.c AIUntagStack: after a move (records may have died or shifted) the tagged survivors,
 *  in index order, at most eight; the first record with a hero goes first. The tags clear. */
function untagStack(s: GameState, p: number, recs: number[]): void {
  recs.length = 0;
  let hero = -1;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.group !== AI_GROUP_TAG) continue;
    a.group = 0;
    if (a.types[0] === 0xff) continue;
    if (recs.length < 8) {
      if (hero < 0 && aiRecHasHero(a)) hero = recs.length;
      recs.push(i);
    }
  }
  if (hero > 0) { const t = recs[0]!; recs[0] = recs[hero]!; recs[hero] = t; }
}

/** main.c AIRecheckTarget (PPC FUN_1001f48c): may the stack attack city ci from (tx,ty)? The
 *  estimate first; neutrals and sides at war are allowed, a human's city one time in four
 *  (Dice(1,4,-1) == 0, rolled only for a human owner); allowed with >= 51 % keeps ci. Else
 *  FUN_1001f220: flood 15 and the best city by score (own cities +20 cost and 15 %, others
 *  their estimate; 10 * est - cost + 400 when est >= 51 and the cost fits the MP, else
 *  5 * est - cost + 100, -2 under 11 %); ci when none. */
export function aiRecheckTarget(s: GameState, w: World, p: number, recs: number[], ci: number, tx: number, ty: number): number {
  const b = s.ai[p]!;
  const est = aiWinEstimate(s, w, p, recs, tx, ty);
  const owner = aiCityOwner(s, ci);
  let allowed = owner === 0x0f || aiAtWar(s, p, owner);
  if (owner !== 0x0f && s.players[owner]!.human && dice(s, 1, 4, -1) === 0) allowed = true;
  if (allowed && est >= 51) return ci;
  const n = Math.min(s.cityCount, AI_CITIES), minMP = aiStackMinMP(s, recs);
  const flood = aiFloodForStack(s, w, p, recs, 15);
  let best = -1, bestScore = -1;
  for (let k = n - 1; k >= 0; k--) {
    if (!realCity(s, w, k)) continue;
    const o = aiCityOwner(s, k);
    if (allowed && o === p) continue;
    if (k === b.questCity || (b.cflags[k]! & 1)) continue;
    if (!(o === 0x0f || o === p || aiAtWar(s, p, o))) continue;
    const r = aiReach(s, flood, k);
    if (!r.ok) continue;
    let cost = r.cost, e: number;
    if (o === p) { cost += 20; e = 15; }
    else e = aiWinEstimate(s, w, p, recs, s.cities[k]!.x, s.cities[k]!.y);
    const score = (e < 51 || cost >= minMP) ? (e < 11 ? -2 : e * 5 - cost + 100) : e * 10 - cost + 400;
    if (bestScore < score) { bestScore = score; best = k; }
  }
  return best === -1 ? ci : best;
}

/** main.c AIAttackGate (FUN_10017ddc's pre-battle part): the stack about to fight for the city at
 *  (bx,by). A neutral or own city, or the quest city with a hero in the stack, is fought; else the
 *  odds gate may send the stack to another city: only the type/target bits change (flags and
 *  group stay) and the new city comes back (-1: fight). */
export function aiAttackGate(s: GameState, w: World, p: number, recs: number[], bx: number, by: number): number {
  const b = s.ai[p];
  if (!b) return -1;
  const ci = cityAt(s, bx, by);
  if (ci < 0) return -1;
  const owner = aiCityOwner(s, ci);
  if (owner === 0x0f || owner === p) return -1;
  if (ci === b.questCity && aiStackHasHero(s, recs)) return -1;
  const nc = aiRecheckTarget(s, w, p, recs, ci, bx, by);
  if (nc === ci) return -1;
  aiRetarget(s, p, recs, 1, nc, false);
  return nc;
}

/** main.c AICaptureFollowUp (PPC FUN_10012324): a computer side that took a human's city, with
 *  warlordRaze, before turn 10 and not the quest city, razes it when the sack value is under 200,
 *  else sacks it. */
export function aiCaptureFollowUp(s: GameState, w: World, p: number, ci: number, oldOwner: number, recs: number[], ev: GameEvent[]): void {
  const b = s.ai[p]!;
  if (s.players[p]!.human) return;
  if (oldOwner < 0 || oldOwner > 7 || !s.players[oldOwner]!.human) return;
  const turn = s.turn < 2 ? 1 : s.turn;
  if (b.warlordRaze === 0 || turn >= 10 || ci === b.questCity) return;
  if (sackValue(s, w, ci) < 200) aiRaze(s, w, p, ci, recs, false, ev);
  else aiSack(s, w, p, ci);
}

/** main.c AIAfterBattle (FUN_10017ddc's tail): a neutral city now ours becomes role 1; another
 *  side's city we took gets the follow-up; the battle ends the stack's orders (type / target 0,
 *  the destination kept). */
export function aiAfterBattle(s: GameState, w: World, p: number, recs: number[], ci: number, oldOwner: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  if (ci >= 0 && ci < Math.min(s.cityCount, AI_CITIES) && aiCityOwner(s, ci) === p) {
    if (oldOwner === 0x0f) b.role[ci] = 1;
    else if (oldOwner !== p) aiCaptureFollowUp(s, w, p, ci, oldOwner, recs, ev);
  }
  aiClearOrders(s, recs, false, 0);
}

/** main.c AIMoveStack (PPC FUN_10018180(destX, destY), 0x10018180-0x100184bc): path and move the
 *  stack toward (dx,dy). `recs` is the caller's stack and is rewritten with the survivors (none
 *  when the stack died), as main.c's AIStack *s. The loop: the first hero record (else the lead)
 *  picks up on the lead's tile (FUN_100169c0); off the target the stack is tagged and shown, the
 *  path computed from the lead (none: 1) and executed, every mover picking up on each step:
 *    3 a foreign army in the way: the battle (FUN_100180d0); while units survive, on again;
 *    5 a foreign city in the way (terrain 10): a neutral one is fought; another side's goes
 *      through the odds gate (FUN_1001f48c), which may send the stack on to another city (the
 *      loop paths again to that city's corner), else the battle and its aftermath, and the loop
 *      stops;
 *  then the lead on the target: the AI destination of the stack clears and the result is 4;
 *  with the task read at the start being 3 (ruin), the stack's hero searches the site there
 *  (FUN_10013a10) and the stack's type and front clear. A stack with no MP does not move (0,
 *  FUN_10017cb4's spend result). Returns 0 bad destination / no move, 1 no path, else the last
 *  result (2 spent, 3, 4, 5; 0 when the move just went on; a 2 marks the movers stuck,
 *  FUN_100562e0). The stack is shown again at the end
 *  when it lives. */
export function aiMoveStack(
  s: GameState, w: World, recs: number[], dx: number, dy: number, ev: GameEvent[],
): number {
  if (recs.length === 0) return 0;
  if (dx < 0 || dy < 0 || dx >= MAP_W || dy >= MAP_H) return 0;
  const p = aiStackSide(s, recs);
  const firstLead = aiStackLead(s, p, recs);
  if (firstLead < 0 || !s.armies[firstLead]) return 0;
  const task = s.aiOrders[firstLead]?.type ?? 0;      // (status >> 12) & 0xF, read once
  let r = 0, guard = 0, again: boolean;
  do {
    again = false;
    if (recs.length === 0) break;
    let lead = aiStackLead(s, p, recs);
    // FUN_100169c0 at the lead's tile: the stack's first hero record picks up
    let pick = lead;
    for (const i of recs) if (s.armies[i] && aiRecHasHero(s.armies[i]!)) { pick = i; break; }
    aiGroundPickup(s, pick);
    const x = s.armies[lead]!.x, y = s.armies[lead]!.y;
    r = 0;
    if (x !== dx || y !== dy) {
      const order = [lead, ...recs.filter(i => i !== lead)];
      const m = pathBuildStack(s, w, order);
      if (m.movers.length === 0) return 0;
      if (moversMinMP(s, m) <= 0) return 0;          // FUN_10017cb4: nothing moves this turn
      tagStack(s, p, recs);
      aiShowStack(s, p, lead, ev);
      const dirs = wavefrontPath(s, w, m, { x, y }, { x: dx, y: dy });
      if (dirs === null) { untagStack(s, p, recs); return 1; }
      const shown = aiMovesShown(s);
      const ex = executeAIPathSteps(s, w, m, dirs, { x: dx, y: dy }, at => {
        for (const k of m.movers) aiGroundPickup(s, k);   // FUN_100169c0 per step, computer only
        if (shown) ev.push({ type: 'aiStep', player: p, armies: [...m.movers], at: { ...at } });
      });
      r = ex.result;
      // the result switch (jump table at 0x100184c0, case 2 at 0x100182bc): a spent, boarded or
      // landed stack gets FUN_100562e0, the status word's 0x40 on every path mover - the bit the
      // computer's steps read as stuck (FUN_1005619c and the expansion pass it over this turn;
      // main.c names the call but does not make it)
      if (r === 2) for (const k of m.movers) { const o = s.aiOrders[k]; if (o) o.flags |= AIO_STUCK; }
      const blk = ex.block;
      if (r === 3 && blk) {
        // FUN_100180d0: the battle; while units survive FUN_10041de8 rebuilds the stack
        computerAttack(s, w, m.movers, blk, ev);
        untagStack(s, p, recs);
        again = recs.length > 0;
      } else if (r === 5 && blk && terrainAt(s, w, blk.x, blk.y) === 10) {
        const ci = cityAt(s, blk.x, blk.y);
        const owner = ci >= 0 ? aiCityOwner(s, ci) : p;
        if (ci >= 0 && owner !== p) {
          const nc = owner !== 0x0f ? aiAttackGate(s, w, p, m.movers, blk.x, blk.y) : -1;
          if (nc >= 0) {
            // FUN_10017ddc returned 1: on to the new city
            untagStack(s, p, recs);
            dx = s.cities[nc]!.x; dy = s.cities[nc]!.y;
            again = recs.length > 0;
          } else {
            computerAttack(s, w, m.movers, blk, ev);
            untagStack(s, p, recs);
            aiAfterBattle(s, w, p, recs, ci, owner, ev);   // FUN_10017ddc's tail
          }
        } else untagStack(s, p, recs);
      } else untagStack(s, p, recs);
      if (recs.length === 0) break;
      lead = aiStackLead(s, p, recs);
    }
    const L = s.armies[lead]!;
    if (!again && L.x === dx && L.y === dy) {
      for (const k of recs) { const o = s.aiOrders[k]; if (o) { o.destX = -1; o.destY = -1; } }
      r = 4;
      if (task === 3) {
        let hero = -1;
        for (const k of recs) if (s.armies[k] && aiRecHasHero(s.armies[k]!)) { hero = k; break; }
        const si = hero >= 0 ? aiSiteAt(s, s.armies[hero]!.x, s.armies[hero]!.y) : -1;
        if (hero >= 0 && si >= 0) {
          tagStack(s, p, recs);
          aiSearchSite(s, w, p, hero, si, ev);           // FUN_10013a10
          untagStack(s, p, recs);
        }
        for (const k of recs) { const o = s.aiOrders[k]; if (o) { o.type = 0; o.front = 0; } }
      }
    }
  } while (again && ++guard < 100);
  if (recs.length > 0) aiShowStack(s, p, aiStackLead(s, p, recs), ev);
  return r;
}

/** The stack's side (main.c sAIMe, set from the moving records): the first listed record's
 *  owner, 0x0F when none is alive. */
function aiStackSide(s: GameState, recs: number[]): number {
  for (const r of recs) {
    const a = s.armies[r];
    if (a && (a.types[0] ?? 0xff) !== 0xff) return a.owner;
  }
  return 0x0f;
}

/** The survivors of a stack on (x,y) after an action that may have shifted its records (the
 *  AIStackAtAny gather the original's callers redo). */
export function aiRegather(s: GameState, p: number, at: Point): number[] {
  return aiStackAtAny(s, p, at.x, at.y, 0).recs;
}

