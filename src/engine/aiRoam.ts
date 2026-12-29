// The computer's free roamers, site searches and expeditions (main.c AISearchSite /
// AIComputerSage / AISageReveal, AIRoamMoveTo / AIRoamFlyerCity / AIRoamTarget / AIRoamAttack /
// AIRoamRuin / AIRoamStep / AIFreeRoam, AIStepRelease, AIExpedition / AIStepExpeditions;
// PPC FUN_10013a10, FUN_100126a4, FUN_1001241c, FUN_10019e00 .. FUN_1001a348, FUN_10013774,
// FUN_10013d0c / FUN_10014214).
import type { World } from '../data/world';
import { MAP_H, MAP_W, T } from '../data/scenario';
import type { GameState } from './state';
import { MAX_ARMIES } from './state';
import type { GameEvent } from './commands';
import { EMPTY, recalcArmyStrength, removeArmy } from './armies';
import { dice } from './rng';
import { addHistoryLine } from './history';
import { terrainAt } from './terrain';
import { fogBit, fogRevealUnit } from './fog';
import { ARMY_EMBARKED_BIT, PMODE_FLYING, PABIL_HILLS, aiDist, cityIsCoastal, pathBuildStack, roadAt } from './move';
import { heroItemBonus } from './battle';
import { ITEM_ST_CARRIED, ITEM_ST_RUIN, addAlliesToStack } from './heroes';
import { SITE_ALLIES, SITE_EMPTY, SITE_GOLD, SITE_ITEM, SITE_SAGE } from './init';
import {
  AI_CITIES, aiCityAttackable, aiDisbandUnit, aiExploredNear, aiTempleRank, aiRecHasFlyer, aiRecHasHero, aiRecMaxMoves, aiRecMine,
  aiSetOrders, aiSiteAt, aiStackAt, aiStackLead, aiTypeFlag, realCity, syncAIOrders,
} from './ai';
import { aiNeighbours, aiNeutralNeighbours } from './aiNb';
import { aiMoveStack, aiCityOwner } from './aiMove';
import { aiWinEstimate } from './aiBattle';
import { questActive, questGenerateAI } from './quests';
import { TRIUMPH_HERO, TRIUMPH_STANDARD, noteTriumph } from './triumphs';

export const AIO_RELEASED = 0x20, AIO_STUCK = 0x40, AIO_CONTINUE = 0x80, AIO_EXPED = 0x100, AIO_DONE = 0x200;

const isSite = (s: GameState, si: number) => si >= 0 && si < Math.min(s.cities.length, AI_CITIES) && s.cities[si]!.sType >= 2;
const isTemple = (s: GameState, si: number) => isSite(s, si) && s.cities[si]!.sType === 2;
/** main.c AISiteSearched: a ruin with nothing searchable left (a temple never is). */
export function aiSiteSearched(s: GameState, si: number): boolean {
  if (isTemple(s, si)) return false;
  const c = s.cities[si]!;
  return c.site.searchable === 0 || c.site.kind === SITE_EMPTY;
}

/** The map's searched bit of a site tile (byte 1 0x40, the PPC's bit 22: FUN_10016bc0,
 *  FUN_10013a10, FUN_10013d0c and FUN_1001241c read it, not the site record). */
export function aiTileSearched(s: GameState, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  return (s.tileFlags[y * MAP_W + x]! & 0x40) !== 0;
}

/** PPC FUN_10016bc0(x, y): the site on a ruin tile (terrain 11) a roamer may visit: a temple, or
 *  a site whose tile is not searched; -1 otherwise. */
function roamSiteAt(s: GameState, w: World, x: number, y: number): number {
  if (terrainAt(s, w, x, y) !== T.RUIN) return -1;
  const si = aiSiteAt(s, x, y);
  if (si < 0) return -1;
  if (!isTemple(s, si) && aiTileSearched(s, x, y)) return -1;
  return si;
}

/** main.c SiteMarkExplored: the ruin is empty for everyone; the map's searched bit (byte 1 0x40,
 *  the PPC's bit 22 that aiRuinValid reads) is set. */
export function siteMarkExplored(s: GameState, si: number): void {
  const c = s.cities[si]!;
  c.site.kind = SITE_EMPTY; c.site.item = 0xff; c.site.guardian = 0; c.site.searchable = 0; c.site.visited = 0xff;
  if (c.x >= 0 && c.y >= 0 && c.x < MAP_W && c.y < MAP_H) s.tileFlags[c.y * MAP_W + c.x] = s.tileFlags[c.y * MAP_W + c.x]! | 0x40;
}

/** Guardian g's strength: the scenario's big-endian word at SCN+0x1006+2g (main.c sGuardStr). */
export function guardianStrength(w: World, g: number): number {
  const scn = w.scenario.scn;
  return g <= 9 ? (((scn[0x1006 + g * 2]! << 8) | scn[0x1007 + g * 2]!) << 16) >> 16 : 0;
}

/** main.c SiteGuardianFight (PPC FUN_1005310c): with n the units of any owner on the hero's tile,
 *  the hero is slain when (short)(3n + (heroStr + battle items - guardian) * 5 + 90) <
 *  Dice(1,100,0). Win: the guardian is gone. Loss: the hero's slot empties, its items drop. */
export function siteGuardianFight(s: GameState, w: World, rec: number, si: number): boolean {
  const c = s.cities[si]!, g = c.site.guardian ?? 0;
  if (g === 0) return true;
  const a = s.armies[rec]!;
  const slot = a.types.indexOf(0x1c);
  const heroStr = slot >= 0 ? a.strength[slot]! : 0;
  const items = heroItemBonus(s, rec).battle;
  const gStr = guardianStrength(w, g);
  let units = 0;
  for (const o of s.armies) if (o.x === a.x && o.y === a.y) units += o.types.filter(t => t !== EMPTY).length;
  const v = (((3 * units + (heroStr + items - gStr) * 5 + 90) << 16) >> 16);
  if (!(v < dice(s, 1, 100, 0))) { c.site.guardian = 0; return true; }
  if (slot >= 0) {
    // the hero is slain: its items drop at the ruin (FUN_1000fc38's drop), its slot empties and the
    // record's units close up; the original's hero is a unit of its own and leaves the unit list,
    // so a record left empty goes
    // History > Triumphs: the hero and the Standards it carried are the side's losses
    noteTriumph(s, a.owner, 0x0f, TRIUMPH_HERO);
    for (const id of a.items) if (id > 0 && id <= 8) noteTriumph(s, a.owner, 0x0f, TRIUMPH_STANDARD);
    aiDisbandUnit(s, w, rec, slot);
    if (a.types.every(t => t === EMPTY)) removeArmy(s, w, rec);
  }
  return false;
}

/** main.c RankedAllyType: the ally types sorted by score; rank 0xFF the weakest, else the
 *  rank-th from the strongest. */
function rankedAllyType(w: World, rank: number): number {
  const st = (t: number, k: number) => ((w.units[t]?.stats[k] ?? 0) << 16) >> 16;
  const type: number[] = [], score: number[] = [];
  for (let t = 0; t < 29; t++) {
    if (t === 0x1c || t === 5 || st(t, 13) === 0) continue;
    type.push(t);
    score.push(st(t, 0) + 3 * (st(t, 9) + st(t, 10) + st(t, 11) + st(t, 12)) + 2 * st(t, 16) + 2 * st(t, 15) + Math.trunc(st(t, 3) / 5));
  }
  if (type.length === 0) return 0;
  for (let i = 1; i < type.length; i++)
    for (let j = i; j > 0 && score[j]! < score[j - 1]!; j--) {
      [score[j], score[j - 1]] = [score[j - 1]!, score[j]!];
      [type[j], type[j - 1]] = [type[j - 1]!, type[j]!];
    }
  if (rank === 0xff) return type[0]!;
  return type[Math.max(0, type.length - 1 - rank)]!;
}

/** main.c SearchSiteReward: the ruin's reward to the hero's record (item: carried; gold:
 *  3d500+500, a hidden ruin 3d1000+1000, no cap; allies: 1d2 (+2 hidden) of the ranked type join
 *  the stack), then the ruin is explored. */
export function searchSiteReward(s: GameState, w: World, rec: number, si: number): SiteFind {
  let found: SiteFind = null;
  const c = s.cities[si]!, a = s.armies[rec]!, owner = a.owner;
  switch (c.site.kind) {
    case SITE_ITEM: {
      const id = (c.site.item ?? 0xff) + 1;
      const it = s.items[id - 1];
      if (it && it.status === ITEM_ST_RUIN) {
        it.status = ITEM_ST_CARRIED; it.carrier = rec;
        if (!a.items.includes(id)) { const k = a.items.indexOf(0); if (k >= 0) a.items[k] = id; }
      }
      if (a.items.includes(id)) found = { kind: 'item', item: id };
      addHistoryLine(s, owner, 6, c.site.item ?? 0xff, 0, a.name);     // FUN_100539e8: the item's index
      break;
    }
    case SITE_GOLD: {
      const g = c.site.hard ? dice(s, 3, 1000, 1000) : dice(s, 3, 500, 500);
      if (owner >= 0 && owner < 8) s.players[owner]!.gold = (((s.players[owner]!.gold + g) << 16) >> 16);
      found = { kind: 'gold', gold: g };
      addHistoryLine(s, owner, 6, 0x66, 0, a.name);                     // FUN_100539e8: gold
      break;
    }
    case SITE_ALLIES: {
      const n = dice(s, 1, 2, 0) + (c.site.hard ? 2 : 0);
      const unit = rankedAllyType(w, c.site.allyRank ?? 0xff);
      found = { kind: 'allies', unit, count: addAlliesToStack(s, w, rec, unit, n) };
      syncAIOrders(s);             // the allies are new records: each needs its order
      addHistoryLine(s, owner, 6, 100, 0, a.name);                      // FUN_100539e8: allies
      break;
    }
    default: break;
  }
  siteMarkExplored(s, si);
  return found;
}

export type SiteFind =
  | { kind: 'gold'; gold: number }
  | { kind: 'item'; item: number }
  | { kind: 'allies'; unit: number; count: number }
  | null;

/** main.c AISageReveal (PPC FUN_1001241c): the nearest hidden, unknown, unsearched site within
 *  35 - a flying item (closer than 11) or a movement item (closer than 16) while none is chosen,
 *  each scoring d+10, or allies (score d) - becomes known to the side. */
function aiSageReveal(s: GameState, w: World, p: number, hx: number, hy: number): boolean {
  let best = -1, bestS = 10000;
  for (let si = 0; si < Math.min(s.cities.length, AI_CITIES); si++) {
    if (!isSite(s, si)) continue;
    const c = s.cities[si]!;
    if (!c.site.hard || ((c.site.known ?? 0) & (1 << p)) || aiTileSearched(s, c.x, c.y)) continue;
    let d = aiDist(c.x, c.y, hx, hy);
    if (d >= 35) continue;
    if (best === -1 && c.site.kind === SITE_ITEM) {
      const t = s.items[c.site.item ?? 0xff]?.type ?? 0;
      if (t === 5) { if (d < 11) { d += 10; if (d < bestS) { best = si; bestS = d; } } }
      else if (t === 6) { if (d < 16) { d += 10; if (d < bestS) { best = si; bestS = d; } } }
    }
    if (c.site.kind === SITE_ALLIES && d < bestS) { best = si; bestS = d; }
  }
  if (best === -1) return false;
  const c = s.cities[best]!;
  c.site.known = (c.site.known ?? 0) | (1 << p);
  fogRevealUnit(s, w, p, c.x, c.y, false);
  return true;
}

/** main.c AIComputerSage (PPC FUN_100126a4): a gem of 3d500+500 is rolled first; a hidden site
 *  shown ends it; else, on a hidden map, the unexplored neutral city next to one of ours with the
 *  most (> 3) other unexplored neutral cities within 20 (a tie: the one farther from our cities)
 *  has a random rectangle round it revealed; else the gold is taken. */
function aiComputerSage(s: GameState, w: World, p: number, hx: number, hy: number): void {
  const b = s.ai[p]!;
  const g = dice(s, 3, 500, 500);
  if (aiSageReveal(s, w, p, hx, hy)) return;
  let bx = -1, by = -1, bestN = -1, bestMin = 0;
  const n = Math.min(s.cityCount, AI_CITIES);
  for (let ci = n - 1; ci >= 0; ci--) {
    const c = s.cities[ci]!;
    if (c.sType >= 2 || aiCityOwner(s, ci) !== 0x0f || !(b.cflags[ci]! & 1)) continue;
    const nb = aiNeighbours(s, ci).idx;
    if (!nb.some(k => k !== 0xff && aiCityOwner(s, k) === p)) continue;
    let cnt = 0, minD = 1000;
    for (let c2 = n - 1; c2 >= 0; c2--) {
      const o = s.cities[c2]!;
      if (o.sType >= 2) continue;
      const d = aiDist(c.x, c.y, o.x, o.y);
      if (aiCityOwner(s, c2) === 0x0f) { if ((b.cflags[c2]! & 1) && d < 20) cnt++; }
      else if (aiCityOwner(s, c2) === p && d < minD) minD = d;
    }
    if (cnt > 3 && (cnt > bestN || (cnt === bestN && bestMin < minD))) { bx = c.x; by = c.y; bestMin = minD; bestN = cnt; }
  }
  if (!s.options.hiddenMap || bx === -1) {
    s.players[p]!.gold = Math.max(0, Math.min(30000, s.players[p]!.gold + g));
    return;
  }
  let x = bx + dice(s, 1, 11, -6), y = by + dice(s, 1, 11, -6);
  if (x < 0) x = 0;
  if (x > 110) x = 111;
  if (y < 0) y = 0;
  if (y > 154) y = 155;
  revealRect(s, w, p, x, y);
}

/** PPC FUN_10054af4: a random rectangle round (x,y) is revealed to side p (the sage's map). */
export function revealRect(s: GameState, w: World, p: number, x: number, y: number): void {
  // FUN_10054af4: a random rectangle round (x,y)
  const ra = dice(s, 1, 5, 8); let x0 = x - ra;
  const rb = dice(s, 1, 5, 8); let y0 = y - rb;
  let ww = dice(s, 1, 10, 15), hh = dice(s, 1, 10, 15);
  if (x0 < 0) x0 = 0;
  if (y0 < 0) y0 = 0;
  if (x0 + ww > 0x6f) ww = 0x6f - x0;
  if (y0 + hh > 0x9b) hh = 0x9b - y0;
  for (let i = x0; i < x0 + ww; i++) for (let j = y0; j < y0 + hh; j++) fogRevealUnit(s, w, p, i, j, false);
}

/** main.c AISearchSite (PPC FUN_10013a10 via FUN_1005447c): the computer's hero on the site
 *  searches it. A temple blesses the side's units there (FUN_10052900; a temple quest is not
 *  modelled); a sage gives +3 XP and the computer's sage; any other site +3 XP, the guardian, then the find
 *  (the allies stand apart). Then the stuck flag of the hero's stack clears and, on a hidden map,
 *  the ally units on an allies site roam. 0 when nothing happened or the hero fell, 2 searched. */
export function aiSearchSite(s: GameState, w: World, p: number, heroRec: number, si: number, ev: GameEvent[]): number {
  const site = s.cities[si];
  const a = s.armies[heroRec];
  if (!site || !a) return 0;
  const kind = site.site.kind ?? 0, sx = site.x, sy = site.y;
  if (a.x !== sx || a.y !== sy || a.mp === 0) return 0;
  if (terrainAt(s, w, sx, sy) !== T.RUIN) return 2;
  if (!isTemple(s, si) && aiTileSearched(s, sx, sy)) return 2;          // FUN_10013a10: the tile's bit
  if (isTemple(s, si)) aiTempleBless(s, p, heroRec);   // TryTempleBlessing
  else if (aiRecHasHero(a)) {
    const k = a.types.indexOf(0x1c);
    if (k >= 0) a.xp[k] = Math.min(60, a.xp[k]! + 3);
    if (kind === SITE_SAGE) {
      addHistoryLine(s, p, 6, 0x65, 0, a.name);                         // FUN_1005447c: a sage
      aiComputerSage(s, w, p, sx, sy);
      siteMarkExplored(s, si);
    } else {
      const before = a.types.filter(t => t !== EMPTY).length;
      const heroName = a.name;
      if (site.site.guardian && !siteGuardianFight(s, w, heroRec, si)) {
        addHistoryLine(s, p, 1, -2, 0, heroName);                       // FUN_100539e8: slain by the guardian
        return 0;
      }
      searchSiteReward(s, w, heroRec, si);
      syncAIOrders(s);
      const added = a.types.filter(t => t !== EMPTY).length - before;
      if (added > 0) splitUnitsOff(s, heroRec, added);
      syncAIOrders(s);
    }
  }
  // FUN_10013a10: after FUN_1005447c, a temple with Quests on (gs+0x11e) and no quest held: the
  // hero takes one (FUN_1004b11c(1))
  if (isTemple(s, si) && s.options.quests && !questActive(s, p) && s.armies[heroRec] && aiRecHasHero(s.armies[heroRec]!))
    questGenerateAI(s, w, p, heroRec);
  const h = s.armies[heroRec];
  if (!h || !aiRecHasHero(h)) return 0;
  const o = s.aiOrders[heroRec]!;
  for (const k of aiStackAt(s, p, h.x, h.y, o.front, o.type, 0).recs) s.aiOrders[k]!.flags &= ~AIO_STUCK;
  if (s.options.hiddenMap && kind === SITE_ALLIES) {
    for (let v = Math.min(s.armies.length, MAX_ARMIES) - 1; v >= 0; v--) {
      if (!aiRecMine(s, p, v)) continue;
      const r = s.armies[v]!;
      if (s.aiOrders[v]!.type === 0 && r.x === sx && r.y === sy && recHasAllyType(w, r)) {
        s.aiOrders[v]!.flags |= AIO_RELEASED;
        aiFreeRoam(s, w, p, v, -1, ev);
      }
    }
  }
  return 2;
}

/** main.c SplitUnitsOff: the last nLeave non-hero units of the record become a new record on its
 *  tile (the hero and its items stay). */
function splitUnitsOff(s: GameState, rec: number, nLeave: number): void {
  const a = s.armies[rec]!;
  const have = a.types.filter(t => t !== EMPTY).length;
  if (s.armies.length >= MAX_ARMIES || nLeave <= 0 || nLeave >= have) return;
  const b = { ...structuredClone(a), types: [EMPTY, EMPTY, EMPTY, EMPTY], baseMove: [0, 0, 0, 0], strength: [0, 0, 0, 0],
    upkeep: [0, 0, 0, 0], xp: [0, 0, 0, 0], medals: [0, 0, 0, 0], items: [0, 0, 0, 0], dest: { x: -1, y: -1 }, name: '' };
  let put = 0;
  for (let k = 3; k >= 0 && put < nLeave; k--) {
    const t = a.types[k]!;
    if (t === EMPTY || t === 0x1c) continue;
    b.types[put] = t; b.baseMove[put] = a.baseMove[k]!; b.strength[put] = a.strength[k]!; b.upkeep[put] = a.upkeep[k]!;
    b.xp[put] = a.xp[k]!; b.medals[put] = a.medals[k]!;
    a.types[k] = EMPTY; a.baseMove[k] = 0; a.strength[k] = 0; a.upkeep[k] = 0; a.xp[k] = 0; a.medals[k] = 0;
    put++;
  }
  if (put === 0) return;
  b.sprite = b.types[0]!;
  recalcArmyStrength(a); recalcArmyStrength(b);
  s.armies.push(b);
  syncAIOrders(s);               // the new record needs its order before the next walk
}

function recHasAllyType(w: World, a: { types: number[] }): boolean {
  return a.types.some(t => t !== EMPTY && t < 29 && aiTypeFlag(w, t, 4) !== 0);
}

/** The blessing bit of a temple (PPC FUN_10015980: the first four temples in table order, bits
 *  2 / 4 / 8 / 0x10 of the unit's status word; the replica's status word for the AI is the order
 *  word's flags). 0 for a later temple. */
export function templeBit(s: GameState, si: number): number {
  const rank = aiTempleRank(s, si);
  return rank >= 0 && rank < 4 ? 2 << rank : 0;
}

/** main.c AIRecBlessedAt / AIHeroBlessedAt: the record (one unit, or a hero's) already blessed at
 *  the temple. */
export function aiBlessedAt(s: GameState, rec: number, si: number): boolean {
  const bit = templeBit(s, si);
  return bit !== 0 && ((s.aiOrders[rec]?.flags ?? 0) & bit) !== 0;
}

/** PPC FUN_10052900 (main.c TryTempleBlessing) for a computer side: every unit of the side on the
 *  temple not yet blessed there gains 1 strength (FUN_10021200, at most 9), a hero also 1 XP
 *  (FUN_1003357c), and is marked. Returns the count blessed (the human's notice is the UI's). */
export function aiTempleBless(s: GameState, p: number, rec: number): number {
  const a = s.armies[rec];
  if (!a) return 0;
  const si = aiSiteAt(s, a.x, a.y);
  if (si < 0 || !isTemple(s, si)) return 0;
  const bit = templeBit(s, si);
  if (bit === 0) return 0;
  let blessed = 0;
  const x = a.x, y = a.y;
  for (let i = 0; i < Math.min(s.armies.length, MAX_ARMIES); i++) {
    const r = s.armies[i]!, o = s.aiOrders[i];
    if (r.owner !== p || r.x !== x || r.y !== y || r.types[0] === EMPTY || !o) continue;
    if (o.flags & bit) continue;
    o.flags |= bit;
    for (let k = 0; k < 4; k++) {
      if (r.types[k] === EMPTY) continue;
      if (r.strength[k]! < 9) r.strength[k]!++;
      if (r.types[k] === 0x1c) r.xp[k] = Math.min(60, r.xp[k]! + 1);
      blessed++;
    }
    recalcArmyStrength(r);
  }
  return blessed;
}

/** main.c AIRoamMoveTo (PPC FUN_10019e00): the unit roams to (tx,ty); afterwards it is stuck,
 *  its destination and group cleared; no path (1) also ends the release and the orders. */
function roamMoveTo(s: GameState, w: World, p: number, rec: number, tx: number, ty: number, ev: GameEvent[]): void {
  const o = s.aiOrders[rec]!;
  o.destX = tx; o.destY = ty;
  const st = [rec];
  const r = aiMoveStack(s, w, st, tx, ty, ev);
  if (st.length === 0) return;
  const q = s.aiOrders[st[0]!]!;
  if (r === 1) { q.flags &= ~AIO_RELEASED; q.type = 0; q.target = 0; }
  q.flags |= AIO_STUCK;
  q.destX = -1; q.destY = -1;
  q.group = 0;
}

/** main.c AIRoamFlyerCity (PPC FUN_10019f14): the nearest unexplored city (+1d10) for a flyer;
 *  the tile left of and above its corner. */
function roamFlyerCity(s: GameState, w: World, p: number, rec: number): { x: number; y: number } | null {
  const b = s.ai[p]!, a = s.armies[rec]!;
  let best = -1, bestV = 10000;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || !(b.cflags[ci]! & 1)) continue;
    const c = s.cities[ci]!;
    const v = aiDist(c.x, c.y, a.x, a.y) + dice(s, 1, 10, 0);
    if (v < bestV) { best = ci; bestV = v; }
  }
  if (best === -1) return null;
  return { x: s.cities[best]!.x - 1, y: s.cities[best]!.y - 1 };
}

/** main.c AIRoamTarget (PPC FUN_10019174): within 5 of the unit, an attackable city nearby
 *  (kind 1, FUN_10018f00) or a ruin (kind 2, FUN_10019080), and the best unexplored frontier
 *  tile (hidden map only; a random 1d10 each). */
export function roamTarget(s: GameState, w: World, p: number, rec: number): { t: { x: number; y: number } | null; kind: number; e: { x: number; y: number } } {
  const a = s.armies[rec]!;
  const x = a.x, y = a.y;
  let embarked = (a.status & ARMY_EMBARKED_BIT) !== 0;
  const home = s.aiOrders[rec]!.home;
  let hx = x, hy = y;
  if (home < Math.min(s.cityCount, AI_CITIES) && realCity(s, w, home)) { hx = s.cities[home]!.x; hy = s.cities[home]!.y; }
  const m = pathBuildStack(s, w, [rec]);
  if (dice(s, 1, 4, -1) === 0 && terrainAt(s, w, x, y) === T.CITY && cityIsCoastal(s, w, x, y) && !aiRecHasHero(a)) embarked = true;
  let kind = 0, e = { x: -1, y: -1 }, best = 0, t: { x: number; y: number } | null = null;
  const hidden = s.options.hiddenMap;
  for (let px = x - 5; px < x + 5; px++) {
    for (let py = y - 5; py < y + 5; py++) {
      if (px < 0 || py < 0 || px >= MAP_W || py >= MAP_H) continue;
      const tt = terrainAt(s, w, px, py);
      // FUN_10019174: the tile's owner nibble (map byte 1), not the city record
      if (tt === T.CITY && (s.tileFlags[py * MAP_W + px]! & 0x0f) !== p) {
        const d = m.mode === PMODE_FLYING ? 2 : aiDist(x, y, px, py);
        if (d < 4 && (!(a.status & ARMY_EMBARKED_BIT) || cityIsCoastal(s, w, px, py)) && aiExploredNear(s, p, px, py)) { kind = 1; e = { x: px, y: py }; }
      }
      if (tt === T.RUIN && kind === 0 && !(a.status & ARMY_EMBARKED_BIT) && aiExploredNear(s, p, px, py)) { kind = 2; e = { x: px, y: py }; }
      if (tt === T.CITY) continue;
      // a hills tile is open to a flyer, a hill walker, or along a road (FUN_10019174)
      const road = roadAt(w, px, py);
      if (!(m.mode === PMODE_FLYING || road || (m.flags & PABIL_HILLS) || tt !== 5)) continue;
      if (hidden && fogBit(s.fogExplored, p, px, py)) continue;
      if (!hidden) continue;
      if (!(m.mode === PMODE_FLYING || tt !== 6)) continue;
      let unexp = 0;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          if (px + dx >= 0 && py + dy >= 0 && px + dx < MAP_W && py + dy < MAP_H && !fogBit(s.fogExplored, p, px + dx, py + dy)) unexp++;
      if (unexp < 2) continue;
      let bonus = 0;
      if (embarked) { if (tt === 2 || tt === 3) bonus = 200; }
      else if (tt !== 2 && tt !== 3) { if (tt !== 5) bonus = 100; if (road) bonus += 200; }   // FUN_10019174: +200 on a road
      const dU = aiDist(px, py, x, y), dH = aiDist(px, py, hx, hy);
      let sc = dice(s, 1, 10, 0) + dU * 2 + dH + unexp * 10 + bonus;
      if (embarked && bonus !== 0) sc += (dH > 50 ? 50 : dH) * 10;
      if (best < sc) { t = { x: px, y: py }; best = sc; }
    }
  }
  return { t, kind, e };
}

/** main.c AIRoamAttack (PPC FUN_10019718): a roamer next to an attackable city (within 3 of the
 *  found tile, explored) attacks when its estimate reaches the threshold (75 with a hero or a
 *  strong unit; 50 when neutrals are under a tenth of the cities; else 75 / 40 by turn). */
function roamAttack(s: GameState, w: World, p: number, rec: number, ex: number, ey: number, ev: GameEvent[]): boolean {
  const b = s.ai[p]!;
  let found = -1;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) === p || ci === b.questCity) continue;
    const c = s.cities[ci]!;
    if (aiDist(c.x, c.y, ex, ey) >= 3) continue;
    if (!aiCityAttackable(s, p, ci)) continue;
    if (b.cflags[ci]! & 1) {
      let seen = false;
      for (let dx = -1; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) if (fogBit(s.fogExplored, p, c.x + dx, c.y + dy)) seen = true;
      if (seen) b.cflags[ci] = b.cflags[ci]! & ~1;
      if (b.cflags[ci]! & 1) continue;
    }
    found = ci; break;
  }
  if (found === -1) return false;
  const st = [rec];
  aiSetOrders(s, p, st, 4, 0, AIO_RELEASED);
  const c = s.cities[found]!;
  const est = aiWinEstimate(s, w, p, st, c.x, c.y);
  const a = s.armies[rec]!;
  let thr: number;
  if (aiRecHasHero(a) || a.strength[0]! > 3) thr = 75;
  else if (b.neutralCities < Math.trunc(Math.min(s.cityCount, AI_CITIES) / 10)) thr = 50;
  else { const turn = s.turn < 2 ? 1 : s.turn; let h = Math.trunc(turn / 2); if (h > 10) h = 10; thr = h < b.ownCities ? 75 : 40; }
  if (est < thr) return false;
  s.aiOrders[rec]!.flags &= ~AIO_RELEASED;
  aiSetOrders(s, p, st, 1, found, AIO_CONTINUE);
  const o = s.aiOrders[rec]!;
  aiMoveStack(s, w, st, o.destX, o.destY, ev);
  return true;
}

/** main.c AIRoamRuin (PPC FUN_10019a40): a roamer visits the ruin / temple at (ex,ey). */
export function roamRuin(s: GameState, w: World, p: number, rec: number, ex: number, ey: number, ev: GameEvent[]): boolean {
  const si = roamSiteAt(s, w, ex, ey);                    // FUN_10016bc0
  if (si < 0) return false;
  const kind = s.cities[si]!.site.kind ?? 0;
  const a = s.armies[rec]!;
  if (a.status & ARMY_EMBARKED_BIT) return false;
  if (isTemple(s, si) && aiBlessedAt(s, rec, si)) return false;
  if (!aiRecHasHero(a) && !isTemple(s, si)) return false;
  // the tile's owner nibble (map byte 1): another side's mark, even left by an army that has
  // gone, keeps the roamer away; 0x0F or our own lets it go (FUN_10019a40)
  const nib = s.tileFlags[ey * MAP_W + ex]! & 0x0f;
  if (nib !== 0x0f && nib !== p) return false;
  const st = [rec];
  aiSetOrders(s, p, st, 4, 0, 0);
  s.aiOrders[rec]!.destX = ex; s.aiOrders[rec]!.destY = ey;
  const r = aiMoveStack(s, w, st, ex, ey, ev);
  if (st.length === 0) return true;
  rec = st[0]!;
  if (r === 1) return false;
  const b2 = s.armies[rec]!;
  if (b2.x === ex && b2.y === ey) {
    if (aiRecHasHero(b2)) aiSearchSite(s, w, p, rec, si, ev);
    else aiTempleBless(s, p, rec);                       // TryTempleBlessing
    if (kind === SITE_ALLIES)
      for (let v = Math.min(s.armies.length, MAX_ARMIES) - 1; v >= 0; v--) {
        if (!aiRecMine(s, p, v)) continue;
        const r2 = s.armies[v]!;
        if (s.aiOrders[v]!.type === 0 && r2.x === ex && r2.y === ey && recHasAllyType(w, r2)) s.aiOrders[v]!.flags |= AIO_RELEASED;
      }
    if (rec >= s.armies.length) return true;
  } else {
    // short of a temple, an embarked roamer is marked blessed there all the same (FUN_10019a40
    // ORs FUN_10015980's bit into the status word when 0x1000 is set)
    if (isTemple(s, si) && (s.armies[rec]!.status & ARMY_EMBARKED_BIT)) s.aiOrders[rec]!.flags |= templeBit(s, si);
    s.aiOrders[rec]!.flags |= AIO_STUCK;
  }
  const o = s.aiOrders[rec]!;
  o.flags |= AIO_RELEASED;
  o.type = 0; o.target = 0;
  o.destX = -1; o.destY = -1;
  return true;
}

/** main.c AIFreeNeutralNeighbour (PPC FUN_1001a0a0): a neutral neighbour with fewer than three
 *  units ordered to it, 0xFF none. */
export function aiFreeNeutralNeighbour(s: GameState, w: World, p: number, ci: number, ordered: number[]): number {
  const nb = aiNeutralNeighbours(s, w, p, ci);
  if (nb.found === 0) return 0xff;
  for (let i = 5; i >= 0; i--) if (nb.idx[i] !== 0xff && ordered[nb.idx[i]!]! < 3) return nb.idx[i]!;
  return 0xff;
}

/** main.c AIRoamStep (PPC FUN_1001a12c): one roam decision. */
function roamStep(s: GameState, w: World, p: number, rec: number, cityCtx: number, ev: GameEvent[]): void {
  const t = roamTarget(s, w, p, rec);
  if (!t.t) {
    const fc = aiRecHasFlyer(w, s.armies[rec]!) ? roamFlyerCity(s, w, p, rec) : null;
    if (!fc) {
      let nb = 0xff;
      if (cityCtx !== -1) nb = aiFreeNeutralNeighbour(s, w, p, cityCtx, Array<number>(AI_CITIES).fill(0));
      if (cityCtx === -1 || nb === 0xff) {
        const o = s.aiOrders[rec]!;
        o.type = 0; o.target = 0; o.flags &= ~AIO_RELEASED; o.destX = -1; o.destY = -1; o.group = 0;
      } else roamMoveTo(s, w, p, rec, s.cities[nb]!.x, s.cities[nb]!.y, ev);
    } else roamMoveTo(s, w, p, rec, fc.x, fc.y, ev);
    return;
  }
  if (t.kind === 0 || (t.kind === 1 && !roamAttack(s, w, p, rec, t.e.x, t.e.y, ev)) || (t.kind === 2 && !roamRuin(s, w, p, rec, t.e.x, t.e.y, ev)))
    roamMoveTo(s, w, p, rec, t.t.x, t.t.y, ev);
}

/** main.c AIFreeRoam (PPC FUN_1001a348(unit, city)): the unit is released as a free roamer and
 *  roams up to MP/5+1 times this turn while it keeps moving with 4 MP or more. */
export function aiFreeRoam(s: GameState, w: World, p: number, rec: number, cityCtx: number, ev: GameEvent[]): void {
  const a0 = s.armies[rec];
  if (!a0) return;
  aiSetOrders(s, p, [rec], 4, 0, AIO_RELEASED);
  let n = Math.trunc((a0.mp & 0xff) / 5) + 1;
  if ((a0.mp & 0xff) < 2) return;
  let guard = 0;
  const me = a0;
  for (;;) {
    const x = me.x, y = me.y, before = s.armies.length;
    roamStep(s, w, p, rec, cityCtx, ev);
    if (s.armies.length !== before || rec >= s.armies.length || s.armies[rec] !== me || !aiRecMine(s, p, rec)) return;
    if (x === me.x && y === me.y) return;
    if ((me.mp & 0xff) < 4 || n === 0 || !(s.aiOrders[rec]!.flags & AIO_RELEASED)) return;
    n--;
    if ((me.mp & 0xff) < 2 || ++guard > 20) return;
  }
}

/** main.c AIStepRelease (PPC FUN_10013774, step 2, hidden map only): the released units roam,
 *  heroes first; a hero while a staging city exists, or a weak flyer once more than 7 others are
 *  out, is called back instead. */
export function aiStepRelease(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  let staging = false;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--)
    if (realCity(s, w, ci) && aiCityOwner(s, ci) === p && b.role[ci] === 7) staging = true;
  b.releasedLand = 0; b.releasedOther = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
      if (i >= s.armies.length || !aiRecMine(s, p, i) || !(s.aiOrders[i]!.flags & AIO_RELEASED)) continue;
      const a = s.armies[i]!;
      const hero = aiRecHasHero(a);
      if ((pass === 0) !== hero) continue;
      if ((hero && staging) || (aiRecHasFlyer(w, a) && b.releasedOther > 7 && a.strength[0]! < 4)) {
        const o = s.aiOrders[i]!;
        o.type = 0; o.target = 0; o.flags &= ~AIO_RELEASED;
        continue;
      }
      aiFreeRoam(s, w, p, i, -1, ev);
      if (i < s.armies.length && aiRecMine(s, p, i)) {
        if (!aiRecHasFlyer(w, s.armies[i]!)) b.releasedLand++; else b.releasedOther++;
      }
    }
  }
}

/** main.c AIExpedition (PPC FUN_10013d0c): a hero with a flyer sets off to the best ruin (within
 *  14: 215 - d, within 40: 90 - d) or, with none, the best own city 3 or more away (staging -80);
 *  0 no hero (or no target), 1 a hero without a flyer, 2 searched. */
export function aiExpedition(s: GameState, w: World, p: number, recs: number[], ev: GameEvent[]): number {
  const b = s.ai[p]!;
  let hero = -1, fly = -1;
  for (const r of recs) {
    const a = s.armies[r]!;
    if (hero === -1 && aiRecHasHero(a)) hero = r;
    if (fly === -1 && aiRecHasFlyer(w, a)) fly = r;
  }
  if (hero === -1) return 0;
  if (fly === -1) return 1;
  const hx = s.armies[hero]!.x, hy = s.armies[hero]!.y;
  const pair = fly !== hero ? [hero, fly] : [hero];
  // the flyer's orders pass to the hero: both end with type / target 0
  s.aiOrders[fly]!.type = 0; s.aiOrders[hero]!.type = 0;
  s.aiOrders[fly]!.target = 0; s.aiOrders[hero]!.target = 0;
  let bestRuin = -1, bestRuinScore = -1, bestCity = -1, bestCityScore = -1;
  for (let si = Math.min(s.cities.length, AI_CITIES) - 1; si >= 0; si--) {
    if (!isSite(s, si)) continue;
    let other = false;
    for (let j = Math.min(s.armies.length, MAX_ARMIES) - 1; j >= 0; j--)
      if (j !== hero && aiRecMine(s, p, j) && aiRecHasHero(s.armies[j]!) && s.aiOrders[j]!.type === 3 && s.aiOrders[j]!.target === si) other = true;
    const c = s.cities[si]!;
    if (other || !aiExploredNear(s, p, c.x, c.y)) continue;
    if (terrainAt(s, w, c.x, c.y) !== T.RUIN || isTemple(s, si) || aiTileSearched(s, c.x, c.y)) continue;
    const d = aiDist(hx, hy, c.x, c.y);
    if (d <= 14) { if (bestRuinScore < 215 - d) { bestRuin = si; bestRuinScore = 215 - d; } }
    else if (d < 40 && bestRuinScore < 90 - d) { bestRuin = si; bestRuinScore = 90 - d; }
  }
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || aiCityOwner(s, ci) !== p) continue;
    const c = s.cities[ci]!;
    let d = aiDist(hx, hy, c.x, c.y);
    if (b.role[ci] === 7) d -= 80;
    if (d <= 14) { if (bestCityScore < 115 - d) { bestCity = ci; bestCityScore = 115 - d; } }
    else if (d < 40 && bestCityScore < 40 - d) { bestCity = ci; bestCityScore = 40 - d; }
  }
  if (bestRuin === -1) {
    if (bestCity === -1) return 0;
    const c = s.cities[bestCity]!;
    if (aiDist(hx, hy, c.x, c.y) < 3) return 0;
    aiSetOrders(s, p, pair, 1, bestCity, 0);
    const o = s.aiOrders[aiStackLead(s, p, pair)]!;
    aiMoveStack(s, w, pair, o.destX, o.destY, ev);
    return 0;
  }
  aiSetOrders(s, p, pair, 3, bestRuin, AIO_EXPED);
  const o = s.aiOrders[aiStackLead(s, p, pair)]!;
  aiMoveStack(s, w, pair, o.destX, o.destY, ev);
  if (pair.length === 0) return 0;
  let h = -1;
  for (const r of pair) if (aiRecHasHero(s.armies[r]!)) { h = r; break; }
  if (h < 0) return 0;
  return aiSearchSite(s, w, p, h, bestRuin, ev);
}

/** main.c AIStepExpeditions (PPC FUN_10014214, step 3): every hero record still marked for an
 *  expedition sets off again while it keeps going. */
export function aiStepExpeditions(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    if (i >= s.armies.length || !aiRecMine(s, p, i) || !(s.aiOrders[i]!.flags & AIO_EXPED)) continue;
    s.aiOrders[i]!.flags &= ~AIO_EXPED;
    if (!aiRecHasHero(s.armies[i]!)) continue;
    let go = true;
    for (;;) {
      const a = s.armies[i]!;
      const x = a.x, y = a.y;
      const st = aiStackAt(s, p, x, y, s.aiOrders[i]!.front, s.aiOrders[i]!.type, 0);
      if (st.units === 0 || (a.mp & 0xff) < 3) break;
      const r = aiExpedition(s, w, p, st.recs, ev);
      if (r === 1 || r === 0) go = false;
      if (i >= s.armies.length || !aiRecMine(s, p, i)) break;
      const b2 = s.armies[i]!;
      if ((x === b2.x && y === b2.y && (b2.mp & 0xff) < aiRecMaxMoves(b2)) || !go) break;
    }
  }
}

