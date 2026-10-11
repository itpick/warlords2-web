// The computer's fronts, raids and the spoils of a capture (main.c AIFrontReset ..
// AIStepAttackGroups, AIStepOpenFront, AIRaid / AIStepRaids, AIPillage / AISack / AIRaze,
// AIFeederCandidate / AIPickFeeders / AIClassifyCities; PPC FUN_1000de24 .. FUN_1001d014,
// FUN_1000f410, FUN_10012cc8 / FUN_10013040, FUN_1001b8e0 / FUN_1001ba60 / FUN_1001bbf0,
// FUN_1000f708 / FUN_1000f7bc / FUN_1001fcc0).
import type { World } from '../data/world';
import { MAP_H, MAP_W } from '../data/scenario';
import type { GameState } from './state';
import { MAX_ARMIES } from './state';
import type { GameEvent } from './commands';
import { dice } from './rng';
import { terrainAt } from './terrain';
import { aiDist, ARMY_EMBARKED_BIT } from './move';
import { filledSlots, pillageValue, razeCity, sackValue } from './victory';
import { BLOCK, aiNeighbours } from './aiNb';
import {
  AI_CITIES, aiCityGoodSlot, aiCityProducing, aiChooseProduction, aiDisbandStack, aiRecHasHero, aiRecMine, aiSetOrders,
  aiStackAt, aiStackAtAny, aiStackLead, aiStackMinMP, aiTypeFlag, realCity,
} from './ai';
import { aiMoveStack, aiCityOwner, aiAtWar } from './aiMove';
import { aiFloodForStack, aiReach, aiWinEstimate } from './aiBattle';
import { aiGarrisonCity } from './aiExpand';
import { aiPickTargetPlayer, aiSetProposed, aiHomeCity } from './aiDiplo';
import { AIO_RELEASED } from './aiRoam';
import { citySlotStat } from './production';
import { fogBit } from './fog';

const turnOf = (s: GameState) => (s.turn < 2 ? 1 : s.turn);

function setDefence(s: GameState, ci: number): void {
  s.cities[ci]!.defence = filledSlots(s, ci).length < 3 ? 1 : 2;
}
function addGold(s: GameState, p: number, g: number): void {
  s.players[p]!.gold = Math.max(0, Math.min(30000, s.players[p]!.gold + g));
}

/** main.c AIPillage (PPC FUN_1001b8e0): the last slot for its half price. The Warlord only
 *  pillages a city originally a human's or, one time in two (the die always rolls), worth >= 300. */
export function aiPillage(s: GameState, w: World, p: number, ci: number): void {
  const v = pillageValue(s, w, ci), o = s.aiOrig[ci] ?? 0x0f;
  let ok = s.players[p]!.level !== 2;
  if (o !== 0x0f && s.players[o]?.human) ok = true;
  if (dice(s, 1, 2, -1) !== 0 && v > 299) ok = true;
  if (!ok || v === 0) return;
  addGold(s, p, v);
  const n = filledSlots(s, ci);
  if (n.length > 0) s.cities[ci]!.slots[n.length - 1] = -1;
  setDefence(s, ci);
  s.players[p]!.notoriety += dice(s, 1, 5, 0);
}

/** main.c AISack (PPC FUN_1001ba60): all slots but the first; worth 0: a pillage. The Warlord's
 *  test as the pillage's, with 900. */
export function aiSack(s: GameState, w: World, p: number, ci: number): void {
  const v = sackValue(s, w, ci), o = s.aiOrig[ci] ?? 0x0f;
  let ok = s.players[p]!.level !== 2;
  if (o !== 0x0f && s.players[o]?.human) ok = true;
  if (dice(s, 1, 2, -1) !== 0 && v > 899) ok = true;
  if (!ok) return;
  if (v === 0) { aiPillage(s, w, p, ci); return; }
  const n = filledSlots(s, ci);
  for (let i = 1; i < n.length; i++) s.cities[ci]!.slots[i] = -1;
  setDefence(s, ci);
  s.players[p]!.notoriety += dice(s, 1, 10, 0) + 5;
  addGold(s, p, v);
}

/** main.c AIRaze (PPC FUN_1001bbf0(city, forced)): refused with three own neighbours within 45
 *  (unless forced); a city worth >= 900, or razing off, is sacked instead (-1). A razed city:
 *  notoriety + 1d15+10, then FUN_1001f5e8 picks the city to carry on to: the stack's flood 15 from
 *  the razed city's corner (FUN_100448e4(15, cityX, cityY, mode, flags)) and FUN_1001f220(x, y, 1),
 *  which passes over the side's own cities (main.c flooded from the stack, scored its own cities
 *  +20 / 15 % and set the razed city's role to 0: none of that is in the PPC; FUN_1004f438 only
 *  makes the city neutral). */
export function aiRaze(s: GameState, w: World, p: number, ci: number, recs: number[], forced: boolean, ev: GameEvent[]): number {
  const b = s.ai[p]!;
  const v = sackValue(s, w, ci);
  const nb = aiNeighbours(s, ci);
  let near = 0;
  for (let k = 5; k >= 0; k--) if (nb.idx[k] !== 0xff && aiCityOwner(s, nb.idx[k]!) === p && nb.dist[k]! < 45) near++;
  if (near > 2 && !forced) return -1;
  if (v < 900 && s.options.razing !== 'never') {
    razeCity(s, ci, p);
    ev.push({ type: 'razed', city: ci });
    s.players[p]!.notoriety += dice(s, 1, 15, 0) + 10;
    const n = Math.min(s.cityCount, AI_CITIES), minMP = aiStackMinMP(s, recs);
    const flood = aiFloodForStack(s, w, p, recs, 15, { x: s.cities[ci]!.x, y: s.cities[ci]!.y });
    let best = -1, bestScore = -1;
    for (let k = n - 1; k >= 0; k--) {
      const o = aiCityOwner(s, k);
      if (o === p) continue;                             // FUN_1001f220 param_3 = 1
      if (!realCity(s, w, k) || k === b.questCity || (b.cflags[k]! & 1)) continue;
      if (!(o === 0x0f || aiAtWar(s, p, o))) continue;
      const r = aiReach(s, flood, k);
      if (!r.ok) continue;
      const cost = r.cost, e = aiWinEstimate(s, w, p, recs, s.cities[k]!.x, s.cities[k]!.y);
      const score = (e < 51 || cost >= minMP) ? (e < 11 ? -2 : e * 5 - cost + 100) : e * 10 - cost + 400;
      if (bestScore < score) { bestScore = score; best = k; }
    }
    return best;
  }
  aiSack(s, w, p, ci);
  return -1;
}

/** main.c AIVectorOff: the city's vector word (ext+0x3E) clears. */
function vectorOff(s: GameState, ci: number): void { s.cities[ci]!.vector = -1; }

/** main.c AIVectorTo (FUN_1001e564(city, dst)): a producing city sends its units to dst; one that
 *  is not producing has its vector cleared. A city index of 100 or more is vectored to the
 *  Standard (-2/-2; unreachable: the table holds at most 99 cities). */
function vectorTo(s: GameState, w: World, ci: number, dst: number): void {
  if (!aiCityProducing(s, w, ci)) { vectorOff(s, ci); return; }
  s.cities[ci]!.vector = ci < 100 ? dst : -2;
}

/** main.c AIFrontReset (PPC FUN_1001ae14): the front is given up; its staging city and feeders go
 *  back to role 8, then FUN_1000de24 clears it. */
export function aiFrontReset(s: GameState, p: number, f: number): void {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  if (fr.staging >= 0 && fr.staging < AI_CITIES) b.role[fr.staging] = 8;
  for (const c of fr.feeders) if (c >= 0 && c < AI_CITIES) b.role[c] = 8;
  frontClear(s, p, f);
}

/** PPC FUN_1000de24: the front's record cleared (no role changes; FUN_1000f410 calls it alone). */
function frontClear(s: GameState, p: number, f: number): void {
  const fr = s.ai[p]!.fronts[f]!;
  fr.active = 0; fr.targetPlayer = -1; fr.staging = -1; fr.flags = 0; fr.minMoves = 0;
  fr.feeders = [-1, -1, -1, -1]; fr.stacks = [-1, -1, -1, -1];
  fr.targets = [-1, -1, -1, -1, -1, -1]; fr.targetDist = [-1, -1, -1, -1, -1, -1];
  fr.targetNeigh = [-1, -1, -1, -1, -1, -1]; fr.visited = [-1, -1, -1, -1, -1, -1];
}

/** main.c AIResetOldestFront (FUN_1001aea0). */
function resetOldestFront(s: GameState, p: number): void {
  const b = s.ai[p]!;
  let best = -1, bestAge = -1;
  for (let f = b.frontCount - 1; f >= 0; f--) if (b.fronts[f]!.active && bestAge < b.fronts[f]!.active) { best = f; bestAge = b.fronts[f]!.active; }
  if (best !== -1) aiFrontReset(s, p, best);
}

/** main.c AIIsStaging (FUN_1000f6a0). */
function isStaging(s: GameState, p: number, ci: number): boolean {
  const b = s.ai[p]!;
  for (let f = b.frontCount - 1; f >= 0; f--) if (b.fronts[f]!.active && b.fronts[f]!.staging === ci) return true;
  return false;
}

/** main.c AIFrontPolicy (FUN_1000f064): raze / pillage / sack policy of a new front. */
function frontPolicy(s: GameState, p: number, f: number): void {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  const level = s.players[p]!.level;
  let base = b.ownCities * b.pMulCity;
  if (s.players[p]!.human) base += b.pLv0;
  else if (level === 2) base += b.pLv1;
  else if (level === 1) base += b.pLv2;
  else if (level === 0) base += b.pHuman;
  fr.flags = 0;
  if (b.pRaze !== 0 && dice(s, 1, 1000, 0) < b.pRaze + base) { fr.flags |= 1; return; }
  if (s.players[p]!.gold < 100) base += b.pPoor;
  if (b.pPillage !== 0 && dice(s, 1, 1000, 0) < b.pPillage + base) { fr.flags |= 2; return; }
  if (b.pSack !== 0 && dice(s, 1, 1000, 0) < b.pSack + base) fr.flags |= 4;
}

/** main.c AIRemoveFeeder (FUN_1000f258): a new staging city stops feeding other fronts. */
function removeFeeder(s: GameState, p: number, ci: number): void {
  const b = s.ai[p]!;
  for (let f = b.frontCount - 1; f >= 0; f--) {
    const fr = b.fronts[f]!;
    if (!fr.active) continue;
    for (let k = 3; k >= 0; k--) if (fr.feeders[k] === ci) { fr.feeders[k] = -1; vectorOff(s, ci); }
  }
}

/** main.c AIFrontTargetNeigh (FUN_1000f308): how many neighbours of each target its player holds. */
function frontTargetNeigh(s: GameState, p: number, f: number): void {
  const fr = s.ai[p]!.fronts[f]!;
  for (let i = 0; i < 6; i++) {
    if (fr.targets[i] === -1) continue;
    const nb = aiNeighbours(s, fr.targets[i]!).idx;
    fr.targetNeigh[i] = nb.filter(k => k !== 0xff && aiCityOwner(s, k) === fr.targetPlayer).length;
  }
}

/** main.c AISeedCity (FUN_1000e938): the target's city with the most same-owner neighbours (a tie:
 *  Dice(1,2,-1) != 0 takes the later one). */
function seedCity(s: GameState, w: World, t: number): number {
  let best = -1, bestN = 0;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== t) continue;
    const nb = aiNeighbours(s, ci).idx;
    const n = 1 + nb.filter(k => k !== 0xff && aiCityOwner(s, k) === t).length;
    if (bestN < n || (n === bestN && dice(s, 1, 2, -1) !== 0)) { best = ci; bestN = n; }
  }
  return best;
}

/** main.c AIGraphDijkstra (FUN_1000ea7c): distances over the neighbour graph from seed. */
function graphDijkstra(s: GameState, seed: number): { reach: number[]; dist: number[] } {
  const reach = Array<number>(AI_CITIES).fill(0), dist = Array<number>(AI_CITIES).fill(0), done = Array<number>(AI_CITIES).fill(0);
  reach[seed] = 1;
  let changed: boolean;
  do {
    changed = false;
    for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
      if (!reach[ci] || done[ci]) continue;
      const base = dist[ci]!;
      done[ci] = 1;
      const nb = aiNeighbours(s, ci);
      changed = true;
      for (let k = 5; k >= 0; k--) {
        const n = nb.idx[k]!;
        if (n === 0xff) continue;
        const d = base + nb.dist[k]!;
        if (!reach[n]) { reach[n] = 1; dist[n] = d; }
        else if (d < dist[n]!) dist[n] = d;
      }
    }
  } while (changed);
  return { reach, dist };
}

const STAGING_ROLES = [5, 8, 6, 4, 14];   // PEF 0xace8 / 0xacf8

/** main.c AIPickStaging (FUN_1000ed34) with AIGraphTargets (FUN_1000ec04): the staging city
 *  (the nearest own city of a staging role on the graph from the seed; else by distance, with the
 *  seed the only target) and up to six of the target's explored, reached cities. */
function pickStaging(s: GameState, w: World, p: number, t: number, targets: number[], dists: number[]): number {
  const b = s.ai[p]!;
  for (let k = 0; k < 6; k++) { targets[k] = -1; dists[k] = -1; }
  const seed = seedCity(s, w, t);
  if (seed === -1) return -1;
  let g = graphDijkstra(s, seed);
  let staging = -1, bestD = 10000;
  const cc = Math.min(s.cityCount, AI_CITIES);
  for (let ci = cc - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p || !STAGING_ROLES.includes(b.role[ci]!)) continue;
    if (g.reach[ci] && g.dist[ci]! < bestD) { staging = ci; bestD = g.dist[ci]!; }
  }
  if (staging === -1) {
    if (b.cflags[seed]! & 1) return -1;
    bestD = 10000;
    for (let ci = cc - 1; ci >= 0; ci--) {
      if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p || !STAGING_ROLES.includes(b.role[ci]!)) continue;
      const d = aiDist(s.cities[ci]!.x, s.cities[ci]!.y, s.cities[seed]!.x, s.cities[seed]!.y);
      if (d < bestD) { staging = ci; bestD = d; }
    }
    if (staging !== -1) { targets[0] = seed; dists[0] = 100; }
    return staging;
  }
  g = graphDijkstra(s, staging);
  let n = 0;
  for (let k = 0; k < 6; k++) {
    let best = -1, bd = 10000;
    for (let ci = cc - 1; ci >= 0; ci--) {
      if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== t || (b.cflags[ci]! & 1) || !g.reach[ci]) continue;
      if (g.dist[ci]! < bd) { best = ci; bd = g.dist[ci]!; }
    }
    if (best === -1) break;
    targets[n] = best; dists[n] = bd; n++;
    g.reach[best] = 0;
  }
  // FUN_1000ec04 tests AI+0x11d (the original layout's turnsOwned[99]) after its loop
  if (n === 0 && !(b.turnsOwned[99]! & 1)) { targets[0] = seed; dists[0] = 100; n = 1; }
  if (n === 0) return -1;
  return staging;
}

/** main.c AIFeederCandidate (FUN_1000f708): a city free to feed a front: not staging; role 8 or 5
 *  (or 6 with alsoSix). */
export function aiFeederCandidate(s: GameState, p: number, ci: number, alsoSix: boolean): boolean {
  const b = s.ai[p]!;
  for (let f = b.frontCount - 1; f >= 0; f--) if (b.fronts[f]!.active && b.fronts[f]!.staging === ci) return false;
  const r = b.role[ci];
  if (r === 8 || r === 5) return true;
  return alsoSix && r === 6;
}

/** main.c AIPickFeeders (FUN_1000f7bc(front)): the four feeder cities of a front with the
 *  strongest good slot of enough moves for the front's class; they become role 6. */
export function aiPickFeeders(s: GameState, w: World, p: number, f: number): void {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  const thr = (fr.flags & 0x10) ? 12 : (fr.flags & 8) ? 16 : fr.minMoves;
  const slotStr = [-1, -1, -1, -1];
  fr.feeders = [-1, -1, -1, -1];
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    if (!aiFeederCandidate(s, p, ci, false)) continue;
    const cf = b.cflags[ci]!;
    if ((fr.flags & 0x10) && !(cf & 8)) continue;
    if ((fr.flags & 8) && !(cf & 0x80)) continue;
    if ((fr.flags & 0x20) && !(cf & 0x40)) continue;
    if (!(fr.flags & 0x38) && (cf & 0xc8)) continue;
    const good = aiCityGoodSlotIdx(s, w, p, ci);
    if (good < 0) continue;
    if (slotStat(s, w, ci, good, 3) < thr) continue;     // city +0x1626 + slot
    const st = slotStat(s, w, ci, good, 0);              // city +0x1622 + slot
    let worst = -1, worstV = 100;
    for (let k = 0; k < 4; k++) {
      if (fr.feeders[k] === -1) { worst = k; break; }
      if (slotStr[k]! < worstV) { worst = k; worstV = slotStr[k]!; }
    }
    if (worst !== -1 && (fr.feeders[worst] === -1 || worstV <= st)) { fr.feeders[worst] = ci; slotStr[worst] = st; }
  }
  for (const c of fr.feeders) if (c !== -1) b.role[c] = 6;
}

/** The city's own stat of slot k (city record +0x1E+k strength, +0x22+k moves; PPC reads the
 *  bytes by slot, not by type). A blank slot (strength and moves 0) falls back to the army set,
 *  as citySlotStat does. */
function slotStat(s: GameState, w: World, ci: number, k: number, which: 0 | 3): number {
  const c = s.cities[ci]!, t = c.slots[k] ?? -1;
  if (t < 0) return 0;
  if ((c.slotStrength[k] ?? 0) !== 0 || (c.slotMove[k] ?? 0) !== 0) return which === 0 ? c.slotStrength[k]! : c.slotMove[k]!;
  return citySlotStat(s, w, ci, t, which);
}

/** main.c AICityGoodSlot's slot index (FUN_1001f648 *slotOut): -1 when the city has no good slot. */
function aiCityGoodSlotIdx(s: GameState, w: World, p: number, ci: number): number {
  if (!aiCityGoodSlot(s, w, p, ci)) return -1;
  const best = aiChooseProduction(s, w, p, ci, 3);
  let k = s.cities[ci]!.slots.indexOf(best);
  if (k < 0 || k > 3) k = 0;
  return k;
}

/** main.c AIClassifyCities (FUN_1001fcc0): the feeder classes A (strong flyers, 0x40), B (fast,
 *  0x80), C (quick, 0x08) and each front's class and minimum moves. The strengths and moves are
 *  the city's own slot bytes (+0x1622 / +0x1626 + slot; main.c read the army set's). The tail's
 *  switch (jump table, disassembled 0x100204b4-0x10020604): front 0 moves 12 with more than 7
 *  class-C slots (r29), fronts 1-3 the C / B / A flag and moves 12 / 16 / 12 with more than 3. */
export function aiClassifyCities(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  const cc = Math.min(s.cityCount, AI_CITIES);
  let active = 0;
  for (let f = b.frontCount - 1; f >= 0; f--) if (b.fronts[f]!.active) active++;
  b.minSlotStr = b.clsAcnt = b.clsBcnt = b.clsCcnt = 0;
  const top = Array<number>(8).fill(0);
  for (let ci = cc - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    b.cflags[ci] = b.cflags[ci]! & 0x37;
    if (b.role[ci] === 7) continue;
    const slot = aiCityGoodSlotIdx(s, w, p, ci);
    if (slot < 0) continue;
    const t = s.cities[ci]!.slots[slot]!;
    let sv = slotStat(s, w, ci, slot, 0);              // the city's slot strength (+0x1622 + slot)
    if (aiTypeFlag(w, t, 5) === 1) sv += 2;
    let worst = -1, worstV = sv;
    for (let i = 7; i >= 0; i--) {
      if (top[i] === 0) { top[i] = sv; worst = -1; break; }
      if (top[i]! < worstV) { worst = i; worstV = top[i]!; }
    }
    if (worst !== -1) top[worst] = sv;
  }
  let minTop = 100;
  for (let i = 7; i >= 0; i--) if (top[i] !== 0 && top[i]! < minTop) minTop = top[i]!;
  b.minSlotStr = minTop > 4 ? 4 : minTop;
  const slotsOf = (ci: number) => s.cities[ci]!.slots.slice(0, 4);
  if (active === 4) {
    for (let ci = cc - 1; ci >= 0; ci--) {
      if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p || !aiFeederCandidate(s, p, ci, true) || !(b.cflags[ci]! & 2)) continue;
      const ok = slotsOf(ci).some((t, k) => t >= 0 && aiTypeFlag(w, t, 0) !== 0 && slotStat(s, w, ci, k, 0) > 4);
      if (ok) { b.clsAcnt++; b.cflags[ci] = b.cflags[ci]! | 0x40; }
    }
  }
  let budget = b.clsAcnt < 4 ? b.clsAcnt : b.clsAcnt - 4;
  if (active > 2) {
    for (let ci = cc - 1; ci >= 0; ci--) {
      if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p || !aiFeederCandidate(s, p, ci, true)) continue;
      if (b.cflags[ci]! & 0x40) { if (budget === 0) continue; b.cflags[ci] = b.cflags[ci]! & ~0x40; budget--; }
      const ok = slotsOf(ci).some((t, k) => t >= 0 && (aiTypeFlag(w, t, 5) === 1 || b.minSlotStr <= slotStat(s, w, ci, k, 0)) && slotStat(s, w, ci, k, 3) > 15);
      if (ok) { b.clsBcnt++; b.cflags[ci] = b.cflags[ci]! | 0x80; }
    }
  }
  budget = b.clsBcnt < 4 ? b.clsBcnt : b.clsBcnt - 4;
  let slotsC = 0;
  if (active > 1) {
    for (let ci = cc - 1; ci >= 0; ci--) {
      if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p || !aiFeederCandidate(s, p, ci, true)) continue;
      if (b.cflags[ci]! & 0x40) continue;
      if (b.cflags[ci]! & 0x80) { if (budget === 0) continue; b.cflags[ci] = b.cflags[ci]! & ~0x80; budget--; }
      let ok = false;
      for (let i = 3; i >= 0; i--) {
        const t = s.cities[ci]!.slots[i]!;
        if (t < 0) continue;
        const mv = slotStat(s, w, ci, i, 3);
        if ((aiTypeFlag(w, t, 5) === 1 || b.minSlotStr <= slotStat(s, w, ci, i, 0)) && mv > 11) {
          slotsC++;
          if (b.clsBcnt < 8 || mv > 15) ok = true;
        }
      }
      if (ok) { b.clsCcnt++; b.cflags[ci] = b.cflags[ci]! | 8; }
    }
  }
  budget = b.clsCcnt < 4 ? b.clsCcnt : b.clsCcnt - 4;
  for (let ci = cc - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    if (!(b.cflags[ci]! & 0xc0) && (b.cflags[ci]! & 8) && budget !== 0) { b.cflags[ci] = b.cflags[ci]! & ~8; budget--; }
  }
  for (let f = b.frontCount - 1; f >= 0; f--) {
    const fr = b.fronts[f]!;
    if (!fr.active) continue;
    fr.minMoves = 8;
    switch (f) {
      case 0: fr.minMoves = slotsC > 7 ? 12 : 8; break;
      case 1: fr.flags &= ~0x10; if (b.clsCcnt > 3) { fr.flags |= 0x10; fr.minMoves = 12; } break;
      case 2: fr.flags &= ~0x08; if (b.clsBcnt > 3) { fr.flags |= 0x08; fr.minMoves = 16; } break;
      case 3: fr.flags &= ~0x20; if (b.clsAcnt > 3) { fr.flags |= 0x20; fr.minMoves = 12; } break;
    }
  }
}

/** main.c AIStepOpenFront (PPC FUN_1000f410, step 13): with a free front, a staging-capable city
 *  (role 5 or 8) and (no front yet, or more than two of them), a front opens against the target
 *  player: the staging city (role 7), the policy, War proposed, feeders, classes. */
export function aiStepOpenFront(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  if (b.rolesPassCount === 0) return;
  let S = 0, active = 0, pick = -1;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--)
    if (realCity(s, w, ci) && aiCityOwner(s, ci) === p && (b.role[ci] === 5 || b.role[ci] === 8)) S++;
  for (let f = 3; f >= 0; f--) if (b.fronts[f]!.active) active++;
  if (!(active < b.frontCount && S !== 0 && (active === 0 || S > 2))) return;
  for (let f = b.frontCount - 1; f >= 0; f--) if (!b.fronts[f]!.active) pick = f;
  if (pick === -1) return;
  frontClear(s, p, pick);                              // FUN_1000de24, not FUN_1001ae14
  const target = aiPickTargetPlayer(s, w, p);
  if (target === -1) return;
  const fr = b.fronts[pick]!;
  const staging = pickStaging(s, w, p, target, fr.targets, fr.targetDist);
  if (staging === -1) { frontClear(s, p, pick); return; }
  fr.active = 1; fr.targetPlayer = target; fr.staging = staging;
  b.role[staging] = 7;
  frontPolicy(s, p, pick);
  aiSetProposed(s, p, target, 2);
  removeFeeder(s, p, staging);
  frontTargetNeigh(s, p, pick);
  aiClassifyCities(s, w, p);
}

/** main.c AIFrontValidateTargets (FUN_1001af38): targets lost or the quest city go; the staging
 *  city's explored neighbours of the target player join (over the farthest). Returns the count. */
function frontValidateTargets(s: GameState, p: number, f: number): number {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  let n = 0;
  for (let i = 0; i < 6; i++) {
    if (fr.targets[i] === -1) continue;
    if (fr.targets[i] === b.questCity || aiCityOwner(s, fr.targets[i]!) !== fr.targetPlayer) fr.targets[i] = -1;
    else n++;
  }
  const nb = aiNeighbours(s, fr.staging);
  for (let k = 5; k >= 0; k--) {
    const c = nb.idx[k]!;
    if (c === 0xff || aiCityOwner(s, c) !== fr.targetPlayer || (b.cflags[c]! & 1)) continue;
    if (fr.targets.includes(c)) continue;
    n++;
    let slot = -1, slotD = 0;
    for (let i = 5; i >= 0; i--) {
      if (fr.targets[i] === -1) { slot = i; slotD = -1; break; }
      if (slotD < fr.targetDist[i]!) { slot = i; slotD = fr.targetDist[i]!; }
    }
    if (slot !== -1 && (slotD === -1 || nb.dist[k]! < slotD)) { fr.targets[slot] = c; fr.targetDist[slot] = nb.dist[k]!; }
  }
  return n;
}

/** main.c AIFrontSingleTarget (FUN_1001b198): one target left: its neighbours of the target player
 *  join, and the staging moves next to it. */
function frontSingleTarget(s: GameState, p: number, f: number): void {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  let n = 0, last = -1, cand = -1, stagingAdj = false;
  for (let i = 0; i < 6; i++) if (fr.targets[i] !== -1) { n++; last = fr.targets[i]!; }
  if (n !== 1) return;
  const nb = aiNeighbours(s, last).idx;
  for (let k = 0; k < 6; k++) {
    const c = nb[k]!;
    if (c === 0xff || (b.cflags[c]! & 1)) continue;
    if (aiCityOwner(s, c) === fr.targetPlayer) {
      const i = fr.targets.indexOf(-1);
      if (i >= 0) fr.targets[i] = c;
    } else if (aiCityOwner(s, c) === p) {
      if (fr.staging === c) stagingAdj = true;
      if (!isStaging(s, p, c) && cand === -1) cand = c;
    }
  }
  if (!stagingAdj && cand !== -1) fr.staging = cand;
}

/** main.c AIFrontRepickStaging (FUN_1001b35c): the nearest own non-staging neighbour of the staging
 *  city; none: the front is reset. */
function frontRepickStaging(s: GameState, p: number, f: number): boolean {
  const fr = s.ai[p]!.fronts[f]!;
  const sx = s.cities[fr.staging]!.x, sy = s.cities[fr.staging]!.y;
  const nb = aiNeighbours(s, fr.staging).idx;
  let best = -1, bestD = 1000;
  for (let k = 5; k >= 0; k--) {
    const c = nb[k]!;
    if (c === 0xff || aiCityOwner(s, c) !== p || isStaging(s, p, c)) continue;
    const d = aiDist(s.cities[c]!.x, s.cities[c]!.y, sx, sy);
    if (d < bestD) { best = c; bestD = d; }
  }
  if (best === -1) { aiFrontReset(s, p, f); return false; }
  fr.staging = best;
  return true;
}

/** main.c AIFrontValidateStacks (FUN_1001b4ac): registered stacks still ours and on this front. */
function frontValidateStacks(s: GameState, p: number, f: number): void {
  const fr = s.ai[p]!.fronts[f]!;
  for (let k = 3; k >= 0; k--) {
    const u = fr.stacks[k]!;
    if (u === -1) continue;
    if (u >= s.armies.length || !aiRecMine(s, p, u) || s.aiOrders[u]!.front !== f + 1) fr.stacks[k] = -1;
  }
}

/** main.c AIFrontVisited (FUN_1001bdc8): visited cities with no enemy neighbour within 25 send
 *  their surplus (more than three units of the front's moves on the strike tile) to the staging
 *  city. */
function frontVisited(s: GameState, w: World, p: number, f: number, ev: GameEvent[]): void {
  const fr = s.ai[p]!.fronts[f]!;
  for (let i = 0; i < 6; i++) {
    const ci = fr.visited[i]!;
    if (ci === -1 || ci === fr.staging || !realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    const nb = aiNeighbours(s, ci);
    let near = 0;
    for (let k = 5; k >= 0; k--) {
      const c = nb.idx[k]!;
      if (c === 0xff) continue;
      const o = aiCityOwner(s, c);
      if (o !== 0x0f && o !== p && nb.dist[k]! < 25) near++;
    }
    if (near !== 0) continue;
    aiGarrisonCity(s, w, p, ci, true, ev);
    const st = aiStackAt(s, p, s.cities[ci]!.x + 1, s.cities[ci]!.y, 0, 0, fr.minMoves);
    if (st.units > 3) {
      aiSetOrders(s, p, st.recs, 1, fr.staging, 0);
      const o = s.aiOrders[aiStackLead(s, p, st.recs)]!;
      aiMoveStack(s, w, st.recs, o.destX, o.destY, ev);
    }
  }
}

/** main.c AIFrontPressure (FUN_1001bfa0's measure): the neighbours of p near the city. */
function frontPressure(s: GameState, ci: number, p: number): number {
  const nb = aiNeighbours(s, ci);
  let n = 0;
  for (let k = 0; k < 6; k++) {
    const c = nb.idx[k]!;
    if (c === 0xff || aiCityOwner(s, c) !== p) continue;
    const d = nb.dist[k]!;
    if (d < 10) n++;
    if (d < 20) n++;
    if (d < 30) n++;
    if (d < 50) n++;
  }
  return n;
}

/** main.c AIFrontAfterCapture (FUN_1001bfa0): a captured city joins the front; the staging may
 *  move to it; no pressure left resets the front. */
function frontAfterCapture(s: GameState, w: World, p: number, f: number, newCity: number, ev: GameEvent[]): boolean {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  let staging = fr.staging;
  if (staging === newCity) return false;
  aiGarrisonCity(s, w, p, newCity, true, ev);
  const i0 = fr.targets.indexOf(newCity);
  if (i0 >= 0) fr.targets[i0] = -1;
  const pNew = frontPressure(s, newCity, fr.targetPlayer), pOld = frontPressure(s, staging, fr.targetPlayer);
  const none = pNew === 0 && pOld === 0;
  if (pOld < pNew) staging = newCity;
  if (!fr.visited.includes(staging)) { const i = fr.visited.indexOf(-1); if (i >= 0) fr.visited[i] = staging; }
  if (none) { aiFrontReset(s, p, f); return false; }
  fr.staging = staging;
  b.role[newCity] = 7;
  frontVisited(s, w, p, f, ev);
  return true;
}

/** main.c AIFrontAttack (FUN_1001c2dc): the attack stack goes for the target (a lost target: the
 *  nearest of the front's from the list's first record) and, when razing, on through the front's
 *  targets; 1 captured, 3 stopped. */
function frontAttack(s: GameState, w: World, p: number, f: number, st: number[], target: number, ev: GameEvent[]): number {
  const fr = s.ai[p]!.fronts[f]!;
  let lead = st.length > 0 ? st[0]! : -1;
  if (lead >= 0 && !realCity(s, w, target)) {
    let best = -1, bestD = 1000;
    for (let i = 0; i < 6; i++) {
      const t = fr.targets[i]!;
      if (t === -1 || !realCity(s, w, t)) continue;
      const d = aiDist(s.armies[lead]!.x, s.armies[lead]!.y, s.cities[t]!.x, s.cities[t]!.y);
      if (d < bestD) { best = t; bestD = d; }
    }
    if (best !== -1) target = best;
  }
  for (;;) {
    const nTargets = fr.targets.filter(t => t !== -1).length;
    for (let i = st.length - 1; i >= 0; i--) if (!aiRecMine(s, p, st[i]!)) st.splice(i, 1);
    if (st.length === 0 || !realCity(s, w, target)) return 3;
    const prevOwner = aiCityOwner(s, target);
    aiSetOrders(s, p, st, 1, target, 0);
    lead = aiStackLead(s, p, st);
    const r = aiMoveStack(s, w, st, s.aiOrders[lead]!.destX, s.aiOrders[lead]!.destY, ev);
    if (r === 1) { aiDisbandStack(s, w, p, st); frontValidateStacks(s, p, f); return 3; }
    frontValidateStacks(s, p, f);
    if (aiCityOwner(s, target) !== p || prevOwner === p) return 3;
    if (aiHomeCity(s, p) === target) break;
    if (nTargets < 2 || !(fr.flags & 1)) {
      if (fr.flags & 2) aiSack(s, w, p, target);
      else if (fr.flags & 4) aiPillage(s, w, p, target);
      break;
    }
    target = aiRaze(s, w, p, target, st, false, ev);
    if (target === -1) return 1;
  }
  frontAfterCapture(s, w, p, f, target, ev);
  return 1;
}

/** main.c AIFieldAttack (FUN_1001b584): the target player's stacks in the field within the radius
 *  (reachable within the stack's MP on its flood, explored, not on a city or water) with an
 *  estimate above 75 and (more than 2 units with strength above 10, or a hero): the best one is
 *  attacked. 2 attacked, 0 none. */
function fieldAttack(s: GameState, w: World, p: number, st: number[], targetPlayer: number, radius: number, flood: Int16Array, ev: GameEvent[]): number {
  const lead = st.length > 0 ? st[0]! : -1;
  if (lead < 0 || (s.armies[lead]!.status & ARMY_EMBARKED_BIT)) return 0;
  const x = s.armies[lead]!.x, y = s.armies[lead]!.y, minMP = aiStackMinMP(s, st);
  let bestX = -1, bestY = -1, bestEst = 0;
  for (let px = x - radius; px < x + radius; px++) {
    for (let py = y - radius; py < y + radius; py++) {
      if (px < 0 || py < 0 || px >= MAP_W || py >= MAP_H) continue;
      // the tile's army stamp (map bit 0x10) of the target player (low nibble)
      const tf = s.tileFlags[py * MAP_W + px]!;
      if (!(tf & 0x10) || (tf & 0x0f) !== targetPlayer) continue;
      // FUN_1001f0ac: every unit on the tile, whoever's
      let units = 0, str = 0, heroes = 0;
      for (let i = 0; i < Math.min(s.armies.length, MAX_ARMIES); i++) {
        const a = s.armies[i]!;
        if (a.x !== px || a.y !== py || a.types[0] === 0xff) continue;
        for (let k = 0; k < 4; k++) if (a.types[k] !== 0xff) { units++; str += a.strength[k]!; if (a.types[k] === 0x1c) heroes++; }
      }
      const t = terrainAt(s, w, px, py);
      if (t === 10 || t === 3 || t === 2) continue;
      let cost = flood[py * MAP_W + px]!;
      if (cost < 0) cost = -cost;                       // FUN_10003768 = abs: an unreached tile is 1
      if (cost === BLOCK || cost > minMP - 1) continue;
      if (!fogBit(s.fogExplored, p, px, py)) continue;  // bit 0x20, not gated on gs+0x124
      const est = aiWinEstimate(s, w, p, st, px, py);
      if (est > 75 && ((units > 2 && str > 10) || heroes) && bestEst < est) { bestX = px; bestY = py; bestEst = est; }
    }
  }
  if (bestX === -1) return 0;
  const saved = s.aiOrders[lead]!.type === 1 ? s.aiOrders[lead]!.target : -1;
  aiSetOrders(s, p, st, 4, 0, AIO_RELEASED);
  for (const r of st) { s.aiOrders[r]!.destX = bestX; s.aiOrders[r]!.destY = bestY; }
  aiMoveStack(s, w, st, bestX, bestY, ev);
  for (const r of st) {
    if (!aiRecMine(s, p, r)) continue;
    if (saved !== -1) { s.aiOrders[r]!.type = 1; s.aiOrders[r]!.target = saved; }
  }
  return 2;
}

/** main.c AIFrontMoveStack (FUN_1001c6fc): the nearest target-player city within a path of 50 and
 *  the stack's MP with an estimate above 75; a field attack first, the city only after one. */
function frontMoveStack(s: GameState, w: World, p: number, f: number, st: number[], targetPlayer: number, flood: Int16Array, ev: GameEvent[]): number {
  let best = -1, bestCost = 1000;
  const minMP = aiStackMinMP(s, st);
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== targetPlayer) continue;
    const r = aiReach(s, flood, ci);
    if (!r.ok || r.cost >= 50 || r.cost >= minMP) continue;
    if (aiWinEstimate(s, w, p, st, s.cities[ci]!.x, s.cities[ci]!.y) <= 75) continue;
    if (r.cost < bestCost) { best = ci; bestCost = r.cost; }
  }
  let r = fieldAttack(s, w, p, st, targetPlayer, 15, flood, ev);
  if (r !== 0 && best !== -1 && st.length > 0) r = frontAttack(s, w, p, f, st, best, ev);
  return r;
}

/** main.c AIFrontMoveStacks (FUN_1001c854): every registered stack k = 3..0 moves; 0 (no field
 *  attack) sends it on to the city ordered for its list's last record, 2 tries the same stack
 *  again. */
function frontMoveStacks(s: GameState, w: World, p: number, f: number, ev: GameEvent[]): void {
  const fr = s.ai[p]!.fronts[f]!;
  let k = 3, guard = 0;
  while (k >= 0) {
    frontValidateStacks(s, p, f);
    const u = fr.stacks[k]!;
    const st = u === -1 ? null : aiStackAt(s, p, s.armies[u]!.x, s.armies[u]!.y, s.aiOrders[u]!.front, s.aiOrders[u]!.type, 0);
    if (!st || st.units === 0) { k--; guard = 0; continue; }
    const flood = aiFloodForStack(s, w, p, st.recs, 15);
    const r = frontMoveStack(s, w, p, f, st.recs, fr.targetPlayer, flood, ev);
    if (r === 2 && st.recs.length > 0 && ++guard < 32) continue;
    if (r === 0 && st.recs.length > 0) {
      const last = st.recs[st.recs.length - 1]!;
      if (aiRecMine(s, p, last) && s.aiOrders[last]!.type === 1) frontAttack(s, w, p, f, st.recs, s.aiOrders[last]!.target, ev);
    }
    guard = 0;
    k--;
  }
}

/** main.c AIFrontRegisterStack (FUN_1001ca30): the strongest non-hero record of the stack. */
function frontRegisterStack(s: GameState, p: number, f: number, st: number[]): void {
  const fr = s.ai[p]!.fronts[f]!;
  let k = 3;
  for (; k >= 0; k--) if (fr.stacks[k] === -1) break;
  if (k < 0) return;
  let best = -1, bestStr = -1;
  for (let i = st.length - 1; i >= 0; i--) {
    const a = s.armies[st[i]!]!;
    if (aiRecHasHero(a)) break;
    if (bestStr < a.strength[0]!) { best = st[i]!; bestStr = a.strength[0]!; }
  }
  if (best !== -1) fr.stacks[k] = best;
}

/** main.c AIFrontLaunch (FUN_1001cb24): a new attack stack from the staging city's strike tile
 *  toward the best target (score: turns to reach, estimate, neighbours, 1d4; a one-turn target
 *  +100; an estimate above 75 or more than 7 units). */
function frontLaunch(s: GameState, w: World, p: number, f: number, ev: GameEvent[]): boolean {
  const fr = s.ai[p]!.fronts[f]!;
  const c = s.cities[fr.staging]!;
  const got = aiStackAtAny(s, p, c.x + 1, c.y, 0);
  const n = got.units, st = got.recs;
  if (n === 0) return false;
  const minMP = aiStackMinMP(s, st);
  let best = -1, bestScore = -1;
  for (let i = 0; i < 6; i++) {
    const t = fr.targets[i]!;
    if (t === -1) continue;
    let div = minMP - 2; if (div < 1) div = 1;
    const turns = Math.trunc(fr.targetDist[i]! / div) + 1;
    const est = aiWinEstimate(s, w, p, st, s.cities[t]!.x, s.cities[t]!.y);
    let sc = 10 - turns; if (sc < 0) sc = 0;
    sc = sc + est + fr.targetNeigh[i]! + dice(s, 1, 4, 0);
    if (turns === 1) sc += 100;
    if ((est > 75 || n > 7) && bestScore < sc) { best = t; bestScore = sc; }
  }
  if (best === -1) return false;
  frontRegisterStack(s, p, f, st);
  for (const r of st) s.aiOrders[r]!.front = f + 1;
  frontAttack(s, w, p, f, st, best, ev);
  return true;
}

/** main.c AIFrontStep (FUN_1001cd68): one front's turn. */
function frontStep(s: GameState, w: World, p: number, f: number, ev: GameEvent[]): boolean {
  const b = s.ai[p]!, fr = b.fronts[f]!;
  const home = aiHomeCity(s, p);
  if (home >= 0) {
    const holder = aiCityOwner(s, home);
    if (holder !== 0x0f && holder !== p) {
      let targeted = false;
      for (let g = b.frontCount - 1; g >= 0; g--) if (b.fronts[g]!.active && b.fronts[g]!.targetPlayer === holder) targeted = true;
      if (!targeted) { resetOldestFront(s, p); return false; }
    }
  }
  if (frontValidateTargets(s, p, f) === 0) { aiFrontReset(s, p, f); return false; }
  frontSingleTarget(s, p, f);
  let shared = false;
  for (let g = b.frontCount - 1; g >= 0; g--) if (b.fronts[g]!.active && g !== f && b.fronts[g]!.staging === fr.staging) shared = true;
  if ((shared || aiCityOwner(s, fr.staging) !== p) && !frontRepickStaging(s, p, f)) return false;
  frontMoveStacks(s, w, p, f, ev);
  if (!fr.active) return false;
  aiGarrisonCity(s, w, p, fr.staging, true, ev);
  if (frontLaunch(s, w, p, f, ev) && fr.staging >= 0) aiGarrisonCity(s, w, p, fr.staging, true, ev);
  if (!fr.active) return false;
  frontVisited(s, w, p, f, ev);
  return true;
}

/** main.c AIStepAttackGroups (PPC FUN_1001d014, step 4): the classes, the staging roles, then each
 *  active front's turn (a front that went on ages by one). */
export function aiStepAttackGroups(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  if (b.rolesPassCount === 0) return;
  aiClassifyCities(s, w, p);
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--)
    if (realCity(s, w, ci) && aiCityOwner(s, ci) === p && b.role[ci] === 7) b.role[ci] = 8;
  for (let f = 0; f < b.frontCount; f++) {
    const fr = b.fronts[f]!;
    if (!fr.active) continue;
    if (fr.staging >= 0 && fr.staging < AI_CITIES) b.role[fr.staging] = 7;
    if (frontStep(s, w, p, f, ev)) fr.active++;
  }
}

const RAID_ROLES = [5, 8, 6, 4, 14, 7];   // PEF 0xad28

/** main.c AIRaid (PPC FUN_10012cc8): a city's strike group (a staging city's whole garrison of 12
 *  or more) raids the neighbour it reaches soonest with an estimate of 85 (65 when poor); a
 *  neighbour it cannot beat at all, near and with few units, calls it off. */
function raid(s: GameState, w: World, p: number, ci: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  const c = s.cities[ci]!;
  let x = c.x;
  const y = c.y;
  if (b.role[ci] === 7) { if (b.unitCount[ci]! < 12) return; }
  else x++;
  const thr = s.players[p]!.gold < 40 && b.incomeAt < b.upkeepAt ? 65 : 85;
  const got = aiStackAtAny(s, p, x, y, 8);
  const n = got.units, st = got.recs;
  if (n === 0 || !(n > 3 || (b.role[ci] !== 6 && b.role[ci] !== 7))) return;
  const minMP = aiStackMinMP(s, st);
  const nb = aiNeighbours(s, ci);
  let best = -1, bestTurns = 100, bestEst = 0, abort = false;
  for (let k = 5; k >= 0; k--) {
    const t = nb.idx[k]!;
    if (t === 0xff || (b.cflags[t]! & 1)) continue;
    const o = aiCityOwner(s, t);
    if (o === p || !realCity(s, w, t) || t === b.questCity) continue;
    if (!(o === 0x0f || aiAtWar(s, p, o))) continue;
    const wv = aiWinEstimate(s, w, p, st, s.cities[t]!.x, s.cities[t]!.y) & 0xff;
    if (wv === 0) {
      if ((n < 4 && nb.dist[k]! < 25) || (n < 6 && nb.dist[k]! < 15)) abort = true;
    } else if (wv >= thr) {
      let div = minMP - 2; if (div < 1) div = 1;
      const turns = Math.trunc(nb.dist[k]! / div) + 1;
      if (turns < bestTurns || (turns === bestTurns && bestEst < wv)) { best = t; bestTurns = turns; bestEst = wv; }
    }
  }
  if (abort || best === -1) return;
  aiSetOrders(s, p, st, 1, best, 0);
  const o = s.aiOrders[aiStackLead(s, p, st)]!;
  aiMoveStack(s, w, st, o.destX, o.destY, ev);
}

/** main.c AIStepRaids (PPC FUN_10013040, step 11): not when passive; every own city of a raiding
 *  role with 4 or more units. */
export function aiStepRaids(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  if (b.passive) return;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    if (!RAID_ROLES.includes(b.role[ci]!) || b.unitCount[ci]! < 4) continue;
    raid(s, w, p, ci, ev);
  }
}

/** main.c AIStepVectoring (PPC FUN_1000d6a0, step 18): each active front's staging city is role 7
 *  and its feeders (role 6) vector their production there. */
export function aiStepVectoring(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  for (let f = b.frontCount - 1; f >= 0; f--) {
    const fr = b.fronts[f]!;
    if (!fr.active || fr.staging === -1 || !realCity(s, w, fr.staging) || aiCityOwner(s, fr.staging) !== p) continue;
    b.role[fr.staging] = 7;
    for (let k = 3; k >= 0; k--)
      if (fr.feeders[k] !== -1 && b.role[fr.feeders[k]!] === 6) vectorTo(s, w, fr.feeders[k]!, fr.staging);
  }
}

