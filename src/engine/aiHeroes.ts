// The computer's heroes (main.c AIStepHeroes and its callees, AIHeroOffer; PPC FUN_100164e4,
// FUN_100151e8, FUN_100159c8, FUN_10015f98, FUN_10015554, FUN_10016344, FUN_10032a24 /
// FUN_1000db10).
import type { World } from '../data/world';
import { MAP_H, MAP_W, T } from '../data/scenario';
import { HERO } from '../data/units';
import type { GameState } from './state';
import type { GameEvent } from './commands';
import { dice } from './rng';
import { terrainAt } from './terrain';
import { cityAt } from './armies';
import { aiDist, armyHasFlightItem } from './move';
import { createHero, heroBringsAllies, pickHeroName } from './heroes';
import {
  AI_CITIES, aiDropInvalidRuin, aiHeroChoose, aiHeroPickItem, aiNearestEnemy, aiRecHasFlyer, aiRecHasHero, aiRecMine,
  aiRuinValid, aiSetOrders, aiSiteAt, aiStackAt, aiStackAtAny, aiStackLead, realCity,
} from './ai';
import { aiMoveStack, aiCityOwner, aiAtWar } from './aiMove';
import { aiWinEstimate } from './aiBattle';
import { aiGarrisonCity } from './aiExpand';
import { aiBlessedAt, aiFreeRoam, aiSearchSite } from './aiRoam';
import { aiSplitSlots, heroTrack } from './aiRecords';
import { QUEST_OCCUPY, QUEST_RAZE, questActive, questCheck, questHeroAttacked, questRec } from './quests';
import { aiRaze } from './aiFront';
import { uidOf, unitTableSync } from './unitTable';

type HeroInfo = {
  rec: number[]; city: number[]; ruin: number[]; flightItem: number[];
  temple: number; templeDist: number; ruin2: number; ruinDist: number; cityT: number; cityDist: number; item: number; itemDist: number;
};

/** main.c AIHeroList (FUN_10014e44): up to six heroes in the order the original walks its unit
 *  table (the hero's unit-table index, highest first), the city / site they stand in;
 *  heroCount. */
function heroList(s: GameState, w: World, p: number): HeroInfo {
  const b = s.ai[p]!;
  const h: HeroInfo = {
    rec: Array(6).fill(-1), city: Array(6).fill(-1), ruin: Array(6).fill(-1), flightItem: Array(6).fill(0),
    temple: -1, templeDist: 100, ruin2: -1, ruinDist: 100, cityT: -1, cityDist: -1, item: -1, itemDist: 100,
  };
  b.heroCount = 0;
  let n = 0;
  // each hero record by its (first) hero's index (main.c AIHeroList's insertion sort)
  unitTableSync(s);
  const recs: { rec: number; u: number }[] = [];
  for (let i = Math.min(s.armies.length, 100) - 1; i >= 0; i--) {
    if (!aiRecMine(s, p, i) || !aiRecHasHero(s.armies[i]!)) continue;
    const k = s.armies[i]!.types.indexOf(HERO);
    recs.push({ rec: i, u: uidOf(s.armies[i]!, k) });
  }
  recs.sort((x, y) => y.u - x.u);
  for (const { rec: i } of recs) {
    if (n >= 6) break;
    const a = s.armies[i]!;
    h.rec[n] = i;
    const t = terrainAt(s, w, a.x, a.y);
    if (t === T.CITY) h.city[n] = cityAt(s, a.x, a.y);
    else if (t === T.RUIN) h.ruin[n] = aiSiteAt(s, a.x, a.y);
    if (armyHasFlightItem(s, i)) h.flightItem[n] = 1;
    n++;
    b.heroCount++;
  }
  return h;
}

/** main.c AIHeroSearchHere (FUN_100151e8): the hero searches the site it stands on. */
function heroSearchHere(s: GameState, w: World, p: number, rec: number, ev: GameEvent[]): void {
  const a = s.armies[rec]!;
  const si = aiSiteAt(s, a.x, a.y);
  if (si < 0 || !aiRuinValid(s, w, p, si, rec)) return;
  const o = s.aiOrders[rec]!;
  const st = aiStackAt(s, p, a.x, a.y, o.front, o.type, 4);
  if (st.units === 0) return;
  aiSetOrders(s, p, st.recs, o.type, o.target, 0);
  aiSearchSite(s, w, p, rec, si, ev);
}

/** PPC FUN_100159c8's temple branch (0x10015a9c): with Quests on (gs+0x11e) and the side's quest
 *  record (gs+0x1142 + p*0xC) empty, the hero may take a quest, so a temple within min(range, 11)
 *  is its quest temple (h.temple, AIHeroChoose's choice 1). */
export function aiQuestTempleOpen(s: GameState, p: number): boolean {
  return s.options.quests && !questActive(s, p);
}

/** PPC FUN_100164e4 at 0x1001662c: with Quests on, the quest record live and its hero (+0x1146)
 *  this record, FUN_10015324 (main.c AIHeroQuest) takes the quest stack to the quest; true ends
 *  this hero's step (no ruin, no picks). */
export function aiHeroQuestHook(s: GameState, w: World, p: number, idx: number, heroRec: number, ev: GameEvent[]): boolean {
  void idx;
  const q = questRec(s, p);
  if (!s.options.quests || !q.active || q.hero !== heroRec) return false;
  return aiHeroQuest(s, w, p, heroRec, ev);
}

/** PPC FUN_100164e4's head: with Quests on and the record live with type 4 (occupy) or 5 (raze),
 *  the AI block's questCity (+0x46) is the quest's city (+0x1148), else -1. */
export function aiQuestCityHook(s: GameState, p: number): number {
  const q = questRec(s, p);
  return s.options.quests && q.active && (q.type === QUEST_OCCUPY || q.type === QUEST_RAZE) ? q.target : -1;
}

/** PPC FUN_10015324 (main.c AIHeroQuest): an occupy / raze quest's hero takes the units on its
 *  tile with MP >= 8 (FUN_1001ed3c(x, y, list, 8)) to the quest city, unless the city is marked
 *  (cflags bit 0); it needs one such unit, two once the city is a side's and the turn (at least
 *  1) is past 7; a stack not already ordered there (type 1, target the city) needs a win
 *  estimate of 75 (FUN_1001eff8). Then FUN_1001e160(list, 1, city, 0) and FUN_10018180 to the
 *  lead's destination. */
export function aiHeroQuest(s: GameState, w: World, p: number, rec: number, ev: GameEvent[]): boolean {
  const q = questRec(s, p);
  if (q.type !== QUEST_OCCUPY && q.type !== QUEST_RAZE) return false;
  const target = q.target, b = s.ai[p]!;
  if (target < 0 || target >= Math.min(s.cityCount, AI_CITIES) || (b.cflags[target]! & 1)) return false;
  const turn = s.turn < 2 ? 1 : s.turn;
  const need = aiCityOwner(s, target) !== 0x0f && turn > 7 ? 2 : 1;
  const a = s.armies[rec]!;
  const st = aiStackAtAny(s, p, a.x, a.y, 8);
  if (st.units < need) return false;
  const o = s.aiOrders[rec]!, c = s.cities[target]!;
  if (!(o.type === 1 && o.target === target) && aiWinEstimate(s, w, p, st.recs, c.x, c.y) < 75) return false;
  aiSetOrders(s, p, st.recs, 1, target, 0);
  const lead = aiStackLead(s, p, st.recs);
  const lo = s.aiOrders[lead]!;
  aiMoveStack(s, w, st.recs, lo.destX, lo.destY, ev);
  return true;
}

/** PPC FUN_10012a8c (main.c AIQuestAfterBattle), at the end of every computer battle
 *  (FUN_10030490, after the mover's FUN_1004e384(0)): with Quests on, a live quest whose hero
 *  attacked in the battle, an occupy / raze quest and the battle tile in the quest city (razed or
 *  not, FUN_1002be50): the AI block's questCity is done with (-1; +0x4a, a counter nothing reads,
 *  is not kept); a raze quest razes the city (FUN_1001bbf0(c, 1): no three-neighbours test, still
 *  a sack at 900 or more / razing off), then the raze check (code 2); an occupy quest gets the
 *  occupy check (code 4). */
export function aiQuestAfterBattle(s: GameState, w: World, p: number, x: number, y: number, ev: GameEvent[]): void {
  if (!s.options.quests || p < 0 || p > 7) return;
  const q = questRec(s, p);
  if (!q.active || !questHeroAttacked(s, p)) return;
  if (q.type !== QUEST_OCCUPY && q.type !== QUEST_RAZE) return;
  let c = -1;
  for (let k = 0; k < s.cityCount; k++) {
    const ct = s.cities[k]!;
    if (x >= ct.x && x <= ct.x + 1 && y >= ct.y && y <= ct.y + 1) { c = k; break; }
  }
  if (c < 0 || c !== q.target) return;
  s.ai[p]!.questCity = -1;
  if (q.type === QUEST_RAZE) {
    aiRaze(s, w, p, c, aiStackAtAny(s, p, x, y, 0).recs, true, ev);
    if (questActive(s, p)) questCheck(s, w, p, 2, 0, ev);
  } else if (questActive(s, p)) questCheck(s, w, p, 4, 0, ev);
}

/** PPC FUN_100159c8 (main.c AIHeroPickSites): over the sites in order, those FUN_10015030 accepts
 *  for the hero. A temple (site +0x82a == 1): with a quest to take (aiQuestTempleOpen) the
 *  nearest within min(range, 11) is the temple pick, and that temple is a ruin candidate too
 *  (the branch jumps to the ruin test, 0x10015bec, without the blessing test); otherwise a
 *  temple whose blessing bit (FUN_10015980) the hero carries is skipped. A ruin no other listed
 *  hero is ordered to (type 3, target) is free. The ruin pick: free, within the range (25, 5 when
 *  ordered; passive: min(range, 2 * turn)) and strictly nearer. */
function heroPickSites(s: GameState, w: World, p: number, idx: number, h: HeroInfo): void {
  const b = s.ai[p]!;
  const rec = h.rec[idx]!;
  const range = s.aiOrders[rec]!.type === 0 ? 25 : 5;
  let limit = range;
  if (b.passive) { const turn = s.turn < 2 ? 1 : s.turn; limit = turn * 2; if (range < limit) limit = range; }
  h.temple = -1; h.templeDist = 100; h.ruin2 = -1; h.ruinDist = 100;
  const a = s.armies[rec]!;
  const questTemple = aiQuestTempleOpen(s, p);
  for (let si = 0; si < Math.min(s.cities.length, AI_CITIES); si++) {
    const c = s.cities[si]!;
    if (c.sType < 2 || !aiRuinValid(s, w, p, si, rec)) continue;
    const d = aiDist(c.x, c.y, a.x, a.y);
    let free = true;
    if (c.sType === 2) {
      const lim = limit > 11 ? 11 : limit;
      if (questTemple && d < lim && d < h.templeDist) { h.temple = si; h.templeDist = d; }
      else if (aiBlessedAt(s, rec, si)) continue;
    } else {
      for (let j = 5; j >= 0; j--)
        if (j !== idx && h.rec[j] !== -1 && s.aiOrders[h.rec[j]!]?.type === 3 && s.aiOrders[h.rec[j]!]?.target === si) free = false;
    }
    if (free && d <= limit && d < h.ruinDist) { h.ruin2 = si; h.ruinDist = d; }
  }
}

/** main.c AIHeroPickCity (FUN_10015f98): an enemy city at war for the hero's strike group (units
 *  of base moves >= 12): estimate >= 95 (fewer than 3 units) / 75, the current target +20, the
 *  best estimate, nearer on a tie, within 20 unless it is the current target. */
function heroPickCity(s: GameState, w: World, p: number, idx: number, h: HeroInfo): void {
  const b = s.ai[p]!;
  const rec = h.rec[idx]!;
  const o = s.aiOrders[rec]!, a = s.armies[rec]!;
  const cur = o.type === 1 ? o.target : -1;
  h.cityT = -1; h.cityDist = -1;
  const st = aiStackAt(s, p, a.x, a.y, o.front, o.type, 12);
  if (st.units === 0) return;
  const thr = st.units < 3 ? 95 : 75;
  let best = -1, bestEst = 0, bestD = 20;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || (b.cflags[ci]! & 1)) continue;
    const ow = aiCityOwner(s, ci);
    if (ow === 0x0f || !aiAtWar(s, p, ow)) continue;
    const c = s.cities[ci]!;
    const d = aiDist(c.x, c.y, a.x, a.y);
    if (!(d <= bestD || cur === ci)) continue;
    let est = aiWinEstimate(s, w, p, st.recs, c.x, c.y);
    if (cur === ci) est += 20;
    if (est >= thr && (bestEst < est || (est === bestEst && d < bestD))) { best = ci; bestEst = est; bestD = d; }
  }
  h.cityT = best; h.cityDist = bestD;
}

/** The hero of record `rec` alone in its record: the original's units are separate (one per
 *  unit-table entry), so a hero sent alone never takes along the units a replica record packs
 *  with it; those are split off into a record of their own on the same tile (aiSplitSlots, the
 *  orders kept). The hero stays in `rec`. */
export function aiHeroAlone(s: GameState, w: World, p: number, rec: number): void {
  const a = s.armies[rec];
  if (!a) return;
  const others = [0, 1, 2, 3].filter(k => a.types[k] !== 0xff && a.types[k] !== HERO);
  if (others.length > 0 && a.types.includes(HERO)) aiSplitSlots(s, w, p, rec, others);
}

/** main.c AIHeroGoSite (FUN_10015554(idx, kind, heroes, which)): the hero goes to the temple / ruin
 *  / item with one flyer, or alone when no enemy is near; true on arrival. "Alone" and "with one
 *  flyer" are units: the hero leaves the units its record packs (aiHeroAlone). */
function heroGoSite(s: GameState, w: World, p: number, idx: number, kind: number, h: HeroInfo, temple: boolean, ev: GameEvent[]): boolean {
  const b = s.ai[p]!;
  const rec = h.rec[idx]!;
  let target: number, tx: number, ty: number;
  if (kind === 3 || kind === 0) {
    target = temple ? h.temple : h.ruin2;
    if (target < 0) return false;
    tx = s.cities[target]!.x; ty = s.cities[target]!.y;
  } else {
    const it = s.items[h.item];
    if (!it) return false;
    target = h.item + 1000;
    tx = it.x; ty = it.y;
  }
  const a = s.armies[rec]!, o = s.aiOrders[rec]!;
  const st = aiStackAt(s, p, a.x, a.y, o.front, o.type, 12);
  let n = st.units;
  if (n === 0) return false;
  let go = [...st.recs];
  const city = h.city[idx]!;
  if (city !== -1) {
    const d = aiNearestEnemy(s, p, a.x, a.y);
    let fly = -1;
    for (let i = st.recs.length - 1; i >= 0; i--) if (st.recs[i] !== rec && aiRecHasFlyer(w, s.armies[st.recs[i]!]!)) fly = st.recs[i]!;
    let alone = false;
    if (fly === -1) { if (d > 14) { go = [rec]; n = 1; alone = true; } }
    else { go = [rec, fly]; n = 2; alone = true; }
    if (n === b.unitCount[city] && n < 3 && d < 15) return false;
    if (n === 3) { go = [rec]; alone = true; }
    if (alone) aiHeroAlone(s, w, p, rec);                    // the hero (and its flyer) only
  }
  let r: number;
  if (target < 1000) {
    aiSetOrders(s, p, go, 3, target, 0);
    r = aiMoveStack(s, w, go, tx, ty, ev);
  } else {
    aiSetOrders(s, p, go, 4, 0, 0);
    for (const g of go) { s.aiOrders[g]!.destX = tx; s.aiOrders[g]!.destY = ty; }
    r = aiMoveStack(s, w, go, tx, ty, ev);
  }
  return r === 4;
}

/** main.c AIHeroGoCity (FUN_10016344): the hero's strike group attacks the chosen city (a city's
 *  whole garrison only with no enemy unit within 10, 15 from turn 6). */
function heroGoCity(s: GameState, w: World, p: number, idx: number, h: HeroInfo, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  const rec = h.rec[idx]!, city = h.city[idx]!;
  const a = s.armies[rec]!, o = s.aiOrders[rec]!;
  const st = aiStackAt(s, p, a.x, a.y, o.front, o.type, 12);
  if (st.units === 0 || h.cityT < 0) return;
  if (city !== -1 && st.units === b.unitCount[city]) {
    const d = aiNearestEnemy(s, p, a.x, a.y);
    const turn = s.turn < 2 ? 1 : s.turn;
    if (d < (turn < 6 ? 10 : 15)) return;
  }
  aiSetOrders(s, p, st.recs, 1, h.cityT, 0);
  const L = aiStackLead(s, p, st.recs);
  aiMoveStack(s, w, st.recs, s.aiOrders[L]!.destX, s.aiOrders[L]!.destY, ev);
}

/** The tracked hero's record now (main.c sHeroTrackRec), -1 when it is gone. */
function tracked(s: GameState, p: number): number {
  const a = heroTrack.army;
  if (!a) return -1;
  const r = s.armies.indexOf(a);
  if (r < 0 || r >= 100 || !aiRecMine(s, p, r) || !aiRecHasHero(a)) return -1;
  return r;
}

/** PPC FUN_100164e4 (main.c AIStepHeroes, step 1; the choice switch read from the disassembly,
 *  0x10016800-0x10016994, Ghidra drops its jump table): each hero (the last six, from the highest
 *  record) searches the site it stands on, garrisons its city, keeps going for its ordered ruin
 *  (an invalid one clears the ruin orders on its tile), then with MP >= 4 picks a temple / item /
 *  ruin / city - up to twice, a second pass only after arriving at a temple, item or ruin
 *  (FUN_10016344, the city attack, always returns 0). A pass that finds nothing after an item /
 *  ruin / city pass releases a lone hero on a hidden map (gs+0x124) before turn 10. The quest
 *  parts go through the QUEST HOOKs (aiQuestCityHook, aiHeroQuestHook, aiQuestTempleOpen). */
export function aiStepHeroes(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  b.questCity = aiQuestCityHook(s, p);
  const h = heroList(s, w, p);
  for (let i = 5; i >= 0; i--) {
    let rec = h.rec[i]!;
    if (rec < 0 || rec >= Math.min(s.armies.length, 100) || !aiRecMine(s, p, rec) || !aiRecHasHero(s.armies[rec]!)) continue;
    heroTrack.army = s.armies[rec]!;
    heroSearchHere(s, w, p, rec, ev);
    rec = tracked(s, p);
    if (rec < 0) continue;
    h.rec[i] = rec;
    if (h.city[i]! >= 0) {
      aiGarrisonCity(s, w, p, h.city[i]!, true, ev);
      rec = tracked(s, p);
      if (rec < 0) continue;
      h.rec[i] = rec;
    }
    // QUEST HOOK: PPC FUN_100164e4 0x1001662c-0x10016678 (FUN_10015324, main.c AIHeroQuest)
    if (aiHeroQuestHook(s, w, p, i, rec, ev)) continue;
    if (s.aiOrders[rec]!.type === 3) {
      if (!aiRuinValid(s, w, p, s.aiOrders[rec]!.target, rec)) aiDropInvalidRuin(s, w, p, rec);
      else {
        h.ruin2 = s.aiOrders[rec]!.target;
        heroGoSite(s, w, p, i, 3, h, false, ev);
        rec = tracked(s, p);
        if (rec < 0) continue;
        h.rec[i] = rec;
      }
    }
    if ((s.armies[rec]!.mp & 0xff) >= 4) {
      let iter = 0, acted = false, r: boolean;
      do {
        iter++;
        heroPickSites(s, w, p, i, h);
        const pi = aiHeroPickItem(s, w, p, h.rec, i);
        h.item = pi.item; if (pi.dist !== null) h.itemDist = pi.dist; else h.itemDist = 100;
        heroPickCity(s, w, p, i, h);
        const choice = aiHeroChoose(s, p, h.city[i]!, {
          temple: h.temple, templeDist: h.templeDist, ruin: h.ruin2, ruinDist: h.ruinDist,
          city: h.cityT, cityDist: h.cityDist, item: h.item, itemDist: h.itemDist,
        });
        switch (choice) {
          case 1: r = heroGoSite(s, w, p, i, 0, h, true, ev); break;
          case 2: case 3: r = heroGoSite(s, w, p, i, choice, h, false, ev); acted = true; break;
          case 4: heroGoCity(s, w, p, i, h, ev); r = false; acted = true; break;
          default: {
            const a = s.armies[rec];
            const turn = s.turn < 2 ? 1 : s.turn;
            if (a && acted && s.options.hiddenMap && turn < 10 && aiStackAtAny(s, p, a.x, a.y, 8).units === 1)
              aiFreeRoam(s, w, p, rec, -1, ev);
            r = false;
          }
        }
        rec = tracked(s, p);
        if (rec < 0) r = false;
        else h.rec[i] = rec;
      } while (r && iter < 2 && (s.armies[rec]!.mp & 0xff) >= 4);
    }
  }
  heroTrack.army = null;
}

/** main.c HeroPlaceOnCity (FUN_1004a350(city, 1)): the first of the city's four tiles with fewer
 *  than 8 units of anyone; all full: up to 20 tries of city + Dice(1,3,-2) on each axis until a
 *  tile without an army (the last try kept). */
function heroPlaceOnCity(s: GameState, ci: number): { x: number; y: number } {
  const c = s.cities[ci]!;
  const dx = [0, 1, 0, 1], dy = [0, 0, 1, 1];
  for (let t = 0; t < 4; t++) {
    const x = c.x + dx[t]!, y = c.y + dy[t]!;
    let units = 0;
    for (const a of s.armies.slice(0, 100)) if (a.x === x && a.y === y) units += a.types.filter(u => u !== 0xff).length;
    if (units < 8) return { x, y };
  }
  let x = c.x, y = c.y;
  for (let tries = 0; tries < 20; tries++) {
    x = c.x + dice(s, 1, 3, -2); y = c.y + dice(s, 1, 3, -2);
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
    if ((s.tileFlags[y * MAP_W + x]! & 0x10) === 0) break;
  }
  return { x, y };
}

/** main.c AIHeroOffer (PPC FUN_10032a24 for a computer side) after turn 1: the caps (40 hero units
 *  in all; 5 per side, 6 with 40 cities), the cost Dice(1,400,300) (Dice(1,600,1000) with a hero),
 *  the gold, Dice(1,30,0) <= 6, the Dice(1,cities)-th own city, which FUN_1000db10 replaces by the
 *  best-rolled city of role 7 (1d100+100), 2 (1d100+50) or 3 (1d100); the name (FUN_1003302c);
 *  then FUN_10033548: the hero placed in the city (FUN_1004a350), paid, and its allies
 *  (FUN_10032e2c). PPC FUN_100651cc runs it first in the side's start of turn, before income. */
export function aiHeroOffer(s: GameState, w: World, p: number): void {
  const cc = Math.min(s.cityCount, 139);
  let cnt = 0, totalH = 0, myH = 0;
  for (let ci = 0; ci < cc; ci++) if (s.cities[ci]!.sType < 2 && s.cities[ci]!.owner === p) cnt++;
  const cap = cnt >= 40 ? 6 : 5;
  for (let r = Math.min(s.armies.length, 100) - 1; r >= 0; r--)
    for (const t of s.armies[r]!.types) if (t === HERO) { totalH++; if (s.armies[r]!.owner === p) myH++; }
  if (totalH >= 40 || myH >= cap) return;
  const cost = myH ? dice(s, 1, 600, 1000) : dice(s, 1, 400, 300);
  if (s.players[p]!.gold < cost) return;
  if (dice(s, 1, 30, 0) > 6) return;
  const kth = dice(s, 1, cnt, 0);
  let pick = -1, n = 1;
  for (let ci = 0; ci < cc; ci++) {
    if (s.cities[ci]!.sType >= 2 || s.cities[ci]!.owner !== p) continue;
    pick = ci;
    if (n++ === kth) break;
  }
  if (pick === -1) return;
  const b = s.ai[p];
  let best = 0;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (s.cities[ci]!.sType >= 2 || aiCityOwner(s, ci) !== p) continue;
    let v = 0;
    switch (b?.role[ci]) {
      case 7: v = dice(s, 1, 100, 100); break;
      case 2: v = dice(s, 1, 100, 50); break;
      case 3: v = dice(s, 1, 100, 0); break;
    }
    if (best < v) { pick = ci; best = v; }
  }
  // FUN_10032a24 picks the name (FUN_1003302c) with the offer, as for a human; FUN_10033548 then
  // places the hero (FUN_1004a350(city, 1)) and makes it (FUN_10033280)
  const { name, female } = pickHeroName(s, w, p);
  const at = heroPlaceOnCity(s, pick);
  if (s.armies.length >= 100) return;
  const army = createHero(s, w, p, name, female, at.x, at.y);
  s.armies[army]!.originOwner = p;
  s.players[p]!.gold -= cost;
  heroBringsAllies(s, w, army);
}
