// Stack movement, PPC 1.0.7 model (main.c, the block "Stack movement (PPC 1.0.7" from
// PathDirFromDelta to RunStoredPath; memory note movement-path-core): the stack's mode from all
// its units, the per-tile flag grid, the destination-rooted search, the forward trace, the
// original's 20-slot path cache and the executor's stop rules.
// The human's boats are deferred: a step that would board or land stops the move before it
// (boatsDeferred), and a naval stack does not move (boatsDeferred). The computer's moves board and
// land (PPC FUN_100171d4 / FUN_10017c28). An attack is fought by attack.ts (directAttack);
// a path never attacks.
import type { World } from '../data/world';
import { MAP_W, MAP_H, T } from '../data/scenario';
import { terrainAt, tileAt } from './terrain';
import { HERO, S } from '../data/units';
import type { GameState, PathCacheEntry, Point } from './state';
import { MAX_ARMIES } from './state';
import type { GameEvent } from './commands';
import { EMPTY } from './armies';
import { handle } from './registry';
import { fogBit, fogRevealUnit } from './fog';
import { commitGroups, markVisited, selectGroupOf, selectNextGroup } from './stack';
import { ITEM_ST_CARRIED } from './heroes';

export const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];   // N NE E SE S SW W NW
/** main.c:12938 BuildPathFlagGrid cost by terrain type (FUN_10044110; PPC data 0x17576). */
export const TERRAIN_COST = [1, 1, 1, 2, 4, 6, 0, 2, 5, 2, 1, 2];
const TERRAIN_FLAG = [0, 0x18, 0x08, 0x08, 0x40, 0x20, 0, 0, 0, 0, 0x80, 0];

export const PFLAG_WATER = 0x08, PFLAG_PORT = 0x10, PFLAG_HILLS = 0x20, PFLAG_FOREST = 0x40, PFLAG_CITY = 0x80;
export const PMODE_NAVAL = 0, PMODE_GROUND = 1, PMODE_FLYING = 2;
export const PABIL_HILLS = 1, PABIL_FOREST = 2, PABIL_EMBARKED = 8;
export const ARMY_EMBARKED_BIT = 0x10;    // army +0x2C (status word 0x1000)
const PATH_COST_MAX = 30000, PATH_COST_BLOCK = 30001, PATH_MAX_STEPS = 200, PATH_TRACE_MAX = 198, PATH_CACHE_N = 20;
const ITEM_TYPE_FLYING = 5;
const DIPLO_PEACE = 0;

export type PathMode = { mode: 0 | 1 | 2; flags: number; movers: number[]; owner: number;
  /** internal: the AI neighbour build treats the mover as a computer (main.c sPathForceAI) */
  forceAI?: boolean };   // 0 naval, 1 ground, 2 flying; flags 1 hills, 2 forest, 8 embarked

/** main.c PathDirFromDelta: the direction index of a one-tile delta, or -1. */
export function dirFromDelta(dx: number, dy: number): number {
  for (let d = 0; d < 8; d++) if (DX[d] === dx && DY[d] === dy) return d;
  return -1;
}

const statByte = (w: World, t: number, k: number) => (w.units[t]?.stats[k] ?? 0) & 0xff;
/** main.c UnitTypeFlies / UnitTypeNaval: unit table byte +0x36 / +0x3C (stats 16 / 19). */
export const unitFlies = (w: World, t: number) => statByte(w, t, S.FLY) >= 1;
export const unitNaval = (w: World, t: number) => statByte(w, t, S.NAVAL) >= 1;

/** main.c ArmyHasFlightItem (GetHeroItemBonus over HeroItems): a game item of type 5 carried by
 *  record i. */
export function armyHasFlightItem(s: GameState, i: number): boolean {
  return s.items.some(it => it.status === ITEM_ST_CARRIED && it.carrier === i && it.type === ITEM_TYPE_FLYING);
}

/** main.c PathBuildStack (PPC_0002.c 5398-5438): the movers (lead first, at most 8) and the
 *  stack's mode from ALL their units: embarked -> ground + flag 8; any ship -> naval; flying when
 *  every unit flies, or heroes with flyers only, or a hero carries a flight item; else ground
 *  with the hills/forest abilities OR'ed over the units. */
export function pathBuildStack(s: GameState, w: World, movers: number[]): PathMode {
  const ms = movers.filter((m, k) => m >= 0 && m < s.armies.length && movers.indexOf(m) === k).slice(0, 8);
  const m: PathMode = { mode: PMODE_GROUND, flags: 0, movers: ms, owner: -1 };
  if (ms.length === 0) return m;
  m.owner = s.armies[ms[0]!]!.owner;
  let embarked = false, naval = false, anyUnit = false, anyHero = false, anyNonHero = false,
    allFly = true, nonHeroFly = true, flightItem = false, hills = false, forest = false;
  for (const i of ms) {
    const a = s.armies[i]!;
    if (a.status & ARMY_EMBARKED_BIT) embarked = true;
    if (armyHasFlightItem(s, i)) flightItem = true;
    for (const t of a.types) {
      if (t === EMPTY) continue;
      anyUnit = true;
      const fl = unitFlies(w, t);
      if (unitNaval(w, t)) naval = true;
      if (t === HERO) anyHero = true;
      else { anyNonHero = true; if (!fl) nonHeroFly = false; }
      if (!fl) allFly = false;
      if (statByte(w, t, S.HILLS)) hills = true;      // DAT byte 0x3A
      if (statByte(w, t, S.FOREST)) forest = true;    // DAT byte 0x38
    }
  }
  if (!anyUnit) return m;
  if (embarked) { m.mode = PMODE_GROUND; m.flags = PABIL_EMBARKED; }
  else if (naval) m.mode = PMODE_NAVAL;
  else if (allFly || (anyHero && anyNonHero && nonHeroFly) || (anyHero && flightItem)) m.mode = PMODE_FLYING;
  else m.flags = (hills ? PABIL_HILLS : 0) | (forest ? PABIL_FOREST : 0);
  return m;
}

/** main.c PathMoversMinMP: the stack's MP (the lowest of the movers). */
export function moversMinMP(s: GameState, m: PathMode): number {
  let mp = 999;
  for (const i of m.movers) mp = Math.min(mp, s.armies[i]!.mp);
  return mp === 999 ? 0 : mp;
}

function terr(s: Pick<GameState, 'tiles'>, w: World, x: number, y: number): number {
  return terrainAt(s, w, x, y);   // main.c GetTerrainType (types > 11 read as plains)
}

/** main.c CityIsCoastal (PPC FUN_10042a24): a bridge/water/shore tile in the ring around the 2x2. */
export function cityIsCoastal(s: GameState, w: World, cx: number, cy: number): boolean {
  for (let dy = -1; dy <= 2; dy++)
    for (let dx = -1; dx <= 2; dx++) {
      if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
      const t = terr(s, w, x, y);
      if (t === T.BRIDGE || t === T.WATER || t === T.SHORE) return true;
    }
  return false;
}

/** main.c PathCityOwnerAt: the owner of the city (not site) whose 2x2 holds (x,y); -2 when none. */
function cityOwnerAt(s: GameState, x: number, y: number): number {
  const n = Math.min(s.cities.length, 139);
  for (let ci = 0; ci < n; ci++) {
    const c = s.cities[ci]!;
    if (c.sType >= 2 || x - c.x < 0 || x - c.x > 1 || y - c.y < 0 || y - c.y > 1) continue;
    return c.owner;
  }
  return -2;
}

/** main.c BuildPathFlagGrid (PPC FUN_10044110 + FUN_10042d2c/FUN_10042bb4): per tile the cost
 *  (bits 0-2; road 1; flyers 1 on road/bridge/city else 2) with 0x08 water, 0x10 port (bridge,
 *  anchor = map byte 1 bit 0x80, coastal city), 0x20 hills, 0x40 forest, 0x80 city. A city not
 *  the mover's costs 0 (blocked unless it is the destination), except a neutral city for a
 *  ground stack of a computer player. 112*156 cells. */
export function buildFlagGrid(s: GameState, w: World, m: PathMode): Uint8Array {
  const g = new Uint8Array(MAP_W * MAP_H);
  const me = m.owner >= 0 ? m.owner : s.current;
  const human = me >= 0 && me < 8 && s.players[me]!.human;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      let type = w.scenario.scn[0x710 + tileAt(s, x, y)]!;
      const road = (w.scenario.roads[y * 112 + x]! & 0x1f) !== 0;
      if (type > 11) type = 7;
      let c = road ? 1 : TERRAIN_COST[type]!;
      if (m.mode === PMODE_FLYING) c = (type === 0 || type === 1 || type === 10 || road) ? 1 : 2;
      let f = TERRAIN_FLAG[type]! | c;
      if (s.tileFlags[y * MAP_W + x]! & 0x80) f |= PFLAG_PORT;     // anchor: +0x10
      g[y * MAP_W + x] = f;
    }
  const n = Math.min(s.cities.length, 139);
  for (let ci = 0; ci < n; ci++) {
    const ct = s.cities[ci]!;
    if (ct.sType >= 2) continue;                                   // ruin / temple
    const owner = ct.owner, neutral = owner < 0 || owner > 7;
    const coastal = cityIsCoastal(s, w, ct.x, ct.y);
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        const x = ct.x + dx, y = ct.y + dy;
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) continue;
        let f = g[y * MAP_W + x]!;
        // FUN_10042d2c: a neutral city is opened (cost 1) for a ground stack of a
        // non-human player; the neighbour build forces that rule (sPathForceAI)
        if (owner !== me && !(neutral && (!human || m.forceAI) && m.mode === PMODE_GROUND)) f &= ~7;
        if (coastal) f |= PFLAG_WATER | PFLAG_PORT;
        g[y * MAP_W + x] = f | PFLAG_CITY;
      }
  }
  return g;
}

/** main.c PathStepCost (PPC FUN_100445fc): the cost of entering (x,y) while executing a path.
 *  trans.v is set when a ground stack steps off a port onto the other element; every later step
 *  then costs 0x80. */
function pathStepCost(g: Uint8Array, m: PathMode, x: number, y: number, trans: { v: number }): number {
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) return 0x80;
  const f = g[y * MAP_W + x]!;
  let c = f & 7;
  if (trans.v) return 0x80;
  if (m.mode === PMODE_FLYING) {
    if ((f & PFLAG_WATER) && !(f & PFLAG_PORT)) return 2;
    if (c === 0) c = 2;
    return c > 2 ? 2 : c;
  }
  if (m.mode !== PMODE_GROUND) return c;
  if (!(f & PFLAG_PORT)) {
    const water = (f & PFLAG_WATER) !== 0;
    if ((m.flags & PABIL_EMBARKED) ? !water : water) trans.v = 1;
  }
  if (m.flags && c > 2 &&
    (((m.flags & PABIL_HILLS) && (f & PFLAG_HILLS)) || ((m.flags & PABIL_FOREST) && (f & PFLAG_FOREST))))
    c = 2;
  return c;
}

/** main.c:13003 PathStepCost for one step from `from` to `to` (flying/ground rules, no trans). */
export function stepCost(grid: Uint8Array, m: PathMode, from: Point, to: Point): number {
  void from;
  return pathStepCost(grid, m, to.x, to.y, { v: 0 });
}

/** The search's working state (main.c sPathCostGrid, sPathRadius, sPathPenalty). */
type Search = { g: Uint8Array; m: PathMode; cost: Int16Array; radius: number; penalty: number };

/** main.c PathRelaxCost (PPC FUN_10043248): the cost charged for labelling nbr from cur; -1 = no.
 *  `nbrIsSrc` is the search's "this neighbour is the unit's own tile" special case; the AI
 *  neighbour flood always passes false (its source is pre-labelled 0). */
export function relaxCostOf(m: PathMode, fc: number, fn: number, nbrIsSrc: boolean, penalty: number): number {
  let c = fn & 7;
  const portOk = (fc & PFLAG_PORT) || (fn & PFLAG_PORT) || ((fn & PFLAG_WATER) === (fc & PFLAG_WATER));
  if (nbrIsSrc) return (m.mode !== PMODE_GROUND || portOk) ? 1 : -1;
  if (m.mode === PMODE_FLYING) {
    if (!(fn & PFLAG_WATER) || (fn & PFLAG_PORT)) { if (c === 0) c = 2; if (c > 2) c = 2; }
    else c = 2;
    return c;
  }
  if (m.mode === PMODE_NAVAL) return ((fn & PFLAG_WATER) || (fn & PFLAG_CITY)) ? c : -1;
  if (!portOk) return -1;
  if (m.flags && c > 2 &&
    (((m.flags & PABIL_HILLS) && (fn & PFLAG_HILLS)) || ((m.flags & PABIL_FOREST) && (fn & PFLAG_FOREST))))
    c = 2;
  // landing from open water onto land / a port: embark penalty (path choice only)
  if ((!(fc & PFLAG_WATER) || (fc & PFLAG_PORT)) && (fn & PFLAG_WATER) && !(fn & PFLAG_PORT)) c += penalty;
  return c;
}

function relaxCost(sr: Search, fc: number, fn: number, nbrIsSrc: boolean): number {
  return relaxCostOf(sr.m, fc, fn, nbrIsSrc, sr.penalty);
}

/** main.c PathSetPenalty (FUN_10042ee4): 30 near (< 10 tiles), 10 far, 20 to water/shore. */
function setPenalty(sr: Search, s: GameState, w: World, src: Point, dst: Point): void {
  sr.penalty = 0;
  if (sr.m.mode === PMODE_GROUND) {
    const ddx = dst.x - src.x, ddy = dst.y - src.y, dt = terr(s, w, dst.x, dst.y);
    sr.penalty = ddx * ddx + ddy * ddy < 100 ? 30 : 10;
    if (dt === T.WATER || dt === T.SHORE) sr.penalty = 20;
  }
}

/** main.c PathSearch (PPC FUN_10042ee4 init + FUN_10043248 search): cost-to-destination labels,
 *  30000 unlabelled, 30001 blocked, negative = labelled but not yet expanded. Each pass expands
 *  the open cells within Chebyshev radius R of the destination (x-major), clamped to the box
 *  bbox(unit, dest) +-6 (attempt 0) or +-50 (attempt 1, continuing the same grid and radius);
 *  ends two passes after the unit's tile is expanded, or when a pass changes nothing (failure if
 *  the unit was never reached); at most 400 passes. A human's unexplored tiles are impassable
 *  with Hidden Map, except the destination tile (ground) or the destination's row or column
 *  (naval and flying). The source tile is not exempt. Ships are blocked only by a missing
 *  water bit, so a cost-0 coastal city stays open. A blocked city destination is opened
 *  (FUN_10043e60). */
function pathSearch(s: GameState, sr: Search, src: Point, dst: Point, attempt: number): boolean {
  const { g, m } = sr, cost = sr.cost, me = m.owner;
  const R = attempt === 0 ? 6 : 50;
  const bx0 = Math.max(0, Math.min(src.x, dst.x) - R), by0 = Math.max(0, Math.min(src.y, dst.y) - R);
  const bx1 = Math.min(MAP_W - 1, Math.max(src.x, dst.x) + R), by1 = Math.min(MAP_H - 1, Math.max(src.y, dst.y) + R);
  if (attempt === 0) {
    cost.fill(PATH_COST_MAX);
    const fog = s.options.hiddenMap && me >= 0 && me < 8 && s.players[me]!.human;   // human: fog is impassable
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++) {
        const f = g[y * MAP_W + x]!;
        let blocked: boolean;
        if (m.mode === PMODE_GROUND) blocked = (f & 7) === 0;
        else if (m.mode === PMODE_NAVAL) blocked = !(f & PFLAG_WATER);   // cost-0 coastal cities stay open
        else blocked = (f & PFLAG_CITY) !== 0 && (f & 7) === 0;
        // ground: the destination tile. naval and flying: its row or column (x != dst || y != dst fails both)
        if (fog && !fogBit(s.fogExplored, me, x, y)) {
          const exempt = m.mode === PMODE_GROUND ? x === dst.x && y === dst.y : x === dst.x || y === dst.y;
          if (!exempt) blocked = true;
        }
        if (blocked) cost[y * MAP_W + x] = PATH_COST_BLOCK;
      }
    const di = dst.y * MAP_W + dst.x;
    if (cost[di] === PATH_COST_BLOCK && (g[di]! & PFLAG_CITY)) cost[di] = PATH_COST_MAX;
    if (cost[di] === PATH_COST_BLOCK) return false;
    cost[di] = -1;                                         // open (FUN_10043e60: 0xffff)
    sr.radius = 0;
  }
  let left = 3, passes = 0, reached = false, ok = true, changed: boolean;
  do {
    const xlo = Math.max(dst.x - sr.radius, bx0), xhi = Math.min(dst.x + sr.radius, bx1);
    const ylo = Math.max(dst.y - sr.radius, by0), yhi = Math.min(dst.y + sr.radius, by1);
    changed = false;
    for (let x = xlo; x <= xhi; x++)
      for (let y = ylo; y <= yhi; y++) {
        const v = cost[y * MAP_W + x]!;
        if (v >= 1) continue;                              // expanded, unlabelled or blocked
        cost[y * MAP_W + x] = -v;
        changed = true;
        const fc = g[y * MAP_W + x]!;
        for (let d = 0; d < 8; d++) {
          const nx = x + DX[d]!, ny = y + DY[d]!;
          if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
          let gv = cost[ny * MAP_W + nx]!;
          if (gv === PATH_COST_BLOCK) continue;
          const c = relaxCost(sr, fc, g[ny * MAP_W + nx]!, nx === src.x && ny === src.y);
          if (c < 0) continue;
          const nv = (-v + c) << 16 >> 16;
          if (gv < 0) gv = -gv;
          if (nv < gv) cost[ny * MAP_W + nx] = -nv;
        }
        if (x === src.x && y === src.y) reached = true;
      }
    if (reached && left !== 0) left--;
    sr.radius++;
    if (!changed) { left = 0; if (!reached) ok = false; }
    if (++passes > 400) break;
  } while (left !== 0);
  return ok;
}

/** main.c PathDirToward (PPC FUN_100184dc): the direction from 1 toward 2; 0xFF = same tile. */
function dirToward(x1: number, y1: number, x2: number, y2: number): number {
  if (x1 !== x2) {
    if (y1 === y2) return x2 < x1 ? 6 : 2;
    if (x1 <= x2) return y2 < y1 ? 1 : 3;
    return y2 < y1 ? 7 : 5;
  }
  if (y1 === y2) return 0xff;
  return y2 < y1 ? 0 : 4;
}

/** main.c PathTrace (PPC FUN_100439a4): forward from the unit, at each step the strictly lowest
 *  label, ties to the first in the order base = dir(cur -> dest), offsets 0,7,1,6,2,5,3,4; a
 *  ground stack never steps land <-> water unless one of the two tiles is a port. At most
 *  PATH_TRACE_MAX (198) steps. */
function pathTrace(sr: Search, src: Point, dst: Point, maxSteps: number): number[] {
  const kOff = [0, 7, 1, 6, 2, 5, 3, 4];
  const { g, m, cost } = sr, out: number[] = [];
  let cx = src.x, cy = src.y;
  while (out.length < maxSteps && !(cx === dst.x && cy === dst.y)) {
    let base = dirToward(cx, cy, dst.x, dst.y), bestDir = -1, bestX = cx, bestY = cy;
    let bestV = cost[cy * MAP_W + cx]!;
    if (bestV < 0) bestV = -bestV;
    const fc = g[cy * MAP_W + cx]!;
    if (base === 0xff) base = 0;
    for (let k = 0; k < 8; k++) {
      const d = (base + kOff[k]!) & 7, nx = cx + DX[d]!, ny = cy + DY[d]!;
      if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
      let v = cost[ny * MAP_W + nx]!;
      if (v >= PATH_COST_MAX) continue;                    // unlabelled or blocked
      if (v < 0) v = -v;                                   // open cell (FUN_10003768 abs)
      const fn = g[ny * MAP_W + nx]!;
      if (m.mode === PMODE_GROUND && !(fc & PFLAG_PORT) && !(fn & PFLAG_PORT) &&
        (fc & PFLAG_WATER) !== (fn & PFLAG_WATER)) continue;
      if (v < bestV) { bestV = v; bestDir = d; bestX = nx; bestY = ny; }   // strictly lower
    }
    if (bestDir < 0) break;
    out.push(bestDir);
    cx = bestX; cy = bestY;
  }
  return out;
}

// ---- the path cache (PPC FUN_100424e4 / FUN_1004248c / FUN_100427cc / FUN_100426b4 /
// FUN_100425c0 / FUN_10043c84): slot 0 for a destination under 15 away, slots 1-19 for far ones.

/** FUN_1004248c / FUN_100423a0: 20 cleared entries. */
export function newPathCache(): PathCacheEntry[] {
  return Array.from({ length: PATH_CACHE_N }, () => ({ state: 0, mode: 0, flags: 0, sx: 0, sy: 0, dx: 0, dy: 0, dirs: [] }));
}

/** main.c AIDist / PathIntDist (FUN_1000a884): (int)sqrt of the squared distance.
 *  Review A1-13's unread threshold is not applied: a point and itself is 0. */
export function aiDist(x1: number, y1: number, x2: number, y2: number): number {
  const d2 = (x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2);
  let r = 0;
  while ((r + 1) * (r + 1) <= d2) r++;
  return r;
}

const cacheDir = (e: PathCacheEntry, i: number) => (i < e.dirs.length ? e.dirs[i]! : 0xff);

/** main.c PathCacheHit: same destination, mode and flags and the unit's tile on the cached path;
 *  returns the rest of the path, or null. */
function cacheHit(s: GameState, slot: number, m: PathMode, src: Point, dst: Point): number[] | null {
  const e = s.pathCache[slot]!;
  if (dst.x !== e.dx || dst.y !== e.dy || m.mode !== e.mode || m.flags !== e.flags) return null;
  let cx = e.sx, cy = e.sy, i: number;
  for (i = 0; i < PATH_MAX_STEPS; i++) {
    const d = cacheDir(e, i);
    if (d === 0xff) return null;
    if (cx === src.x && cy === src.y) break;
    if (d > 7) return null;
    cx += DX[d]!; cy += DY[d]!;
    if (cx < 0 || cy < 0 || cx === 112 || cy === 156) return null;
  }
  if (i >= PATH_MAX_STEPS) return null;
  const out: number[] = [];
  for (; i < PATH_MAX_STEPS && cacheDir(e, i) !== 0xff; i++) out.push(cacheDir(e, i));
  e.state = 2;
  return out;
}

/** main.c PathCacheStore (FUN_10043c84). */
function cacheStore(s: GameState, m: PathMode, dirs: number[], dist: number, src: Point, dst: Point): void {
  let slot = -1;
  if (dist < 15) slot = 0;
  else {
    let minSlot = -1, minSpan = 10000;
    for (let k = 1; k < PATH_CACHE_N; k++) {
      const c = s.pathCache[k]!;
      if (c.state === 0) { slot = k; break; }
      const span = aiDist(c.dx, c.dy, c.sx, c.sy);
      if (span < minSpan) { minSpan = span; minSlot = k; }
    }
    if (slot < 0 && minSlot >= 0 && minSpan < dist) slot = minSlot;
    if (slot < 0) return;
  }
  s.pathCache[slot] = { state: 2, mode: m.mode, flags: m.flags, sx: src.x, sy: src.y, dx: dst.x, dy: dst.y, dirs: dirs.slice(0, PATH_MAX_STEPS) };
}

const onMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < MAP_W && p.y < MAP_H;

/** main.c ComputeWavefrontPath (PPC FUN_10043e60): the directions from the lead's tile to dst for
 *  the stack; [] when already there, null when unreachable. The cache first; an adjacent
 *  destination is one step without a search when the stack flies or both tiles are on the same
 *  element and the tile's cost is not 0 (FUN_100428dc). */
function wavefront(s: GameState, w: World, m: PathMode, src: Point, dst: Point): number[] | null {
  if (!onMap(src) || !onMap(dst)) return null;
  if (src.x === dst.x && src.y === dst.y) return [];
  if (m.movers.length === 0) return null;
  const g = buildFlagGrid(s, w, m);
  const dist = aiDist(dst.x, dst.y, src.x, src.y);
  let hit = cacheHit(s, 0, m, src, dst);
  if (hit) return hit;
  if (dist > 14) for (let k = 1; k < PATH_CACHE_N; k++) if ((hit = cacheHit(s, k, m, src, dst))) return hit;
  const ddx = dst.x - src.x, ddy = dst.y - src.y;
  if (ddx >= -1 && ddx <= 1 && ddy >= -1 && ddy <= 1) {
    const ts = terr(s, w, src.x, src.y), td = terr(s, w, dst.x, dst.y);
    let ok = true;
    if (m.mode !== PMODE_FLYING) {
      const wet = (t: number) => (t === T.WATER || t === T.SHORE ? 1 : 0);
      if (wet(ts) !== wet(td)) ok = false;
      else if (TERRAIN_COST[td] === 0) ok = false;
    }
    if (ok) return [dirFromDelta(ddx, ddy)];
  }
  const sr: Search = { g, m, cost: new Int16Array(MAP_W * MAP_H), radius: 0, penalty: 0 };
  setPenalty(sr, s, w, src, dst);
  if (!pathSearch(s, sr, src, dst, 0) && !pathSearch(s, sr, src, dst, 1)) return null;
  const dirs = pathTrace(sr, src, dst, PATH_TRACE_MAX);
  cacheStore(s, m, dirs, dist, src, dst);
  return dirs.length > 0 ? dirs : null;
}

function dirsToSteps(src: Point, dirs: number[]): Point[] {
  const out: Point[] = [];
  let x = src.x, y = src.y;
  for (const d of dirs) { x += DX[d]!; y += DY[d]!; out.push({ x, y }); }
  return out;
}

/** 13282 ComputeWavefrontPath: steps from the lead's tile to dst; [] = already there, null = unreachable.
 *  (Runs on a copy: the path cache it fills belongs to the state a command changes.) */
export function computePath(s: GameState, w: World, movers: number[], dst: Point): Point[] | null {
  const lead = s.armies[movers[0] ?? -1];
  if (!lead) return null;
  const c = { ...s, pathCache: s.pathCache.map(e => ({ ...e })) };
  const dirs = wavefront(c, w, pathBuildStack(s, w, movers), { x: lead.x, y: lead.y }, dst);
  return dirs ? dirsToSteps(lead, dirs) : null;
}

/** 13229/13244 hover preview (ComputePathGridOnly + TracePreviewPath): the bounded search per
 *  destination (no cache, no adjacent shortcut) and the cumulative execution cost of each step,
 *  capped at 255. null when there is no path (or dst is the lead's tile). */
export function previewPath(s: GameState, w: World, movers: number[], dst: Point): { steps: Point[]; cum: number[] } | null {
  const lead = s.armies[movers[0] ?? -1];
  if (!lead || lead.x < 0 || lead.y < 0 || !onMap(lead) || !onMap(dst)) return null;
  const src = { x: lead.x, y: lead.y };
  if (src.x === dst.x && src.y === dst.y) return null;
  const m = pathBuildStack(s, w, movers);
  if (m.movers.length === 0) return null;
  const sr: Search = { g: buildFlagGrid(s, w, m), m, cost: new Int16Array(MAP_W * MAP_H), radius: 0, penalty: 0 };
  setPenalty(sr, s, w, src, dst);
  if (!pathSearch(s, sr, src, dst, 0) && !pathSearch(s, sr, src, dst, 1)) return null;
  const dirs = pathTrace(sr, src, dst, PATH_TRACE_MAX);
  const steps = dirsToSteps(src, dirs), cum: number[] = [], trans = { v: 0 };
  let total = 0;
  for (const p of steps) { total += pathStepCost(sr.g, m, p.x, p.y, trans); cum.push(Math.min(total, 255)); }
  return { steps, cum };
}

/** main.c PathUnitsAt: the units on (x,y) not in the stack, and the owner of a foreign record
 *  there (-1 when none). */
function unitsAt(s: GameState, m: PathMode, x: number, y: number): { units: number; foreign: number } {
  let units = 0, foreign = -1;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.x !== x || a.y !== y || a.types[0] === EMPTY) continue;
    if (m.movers.includes(i)) continue;
    if (a.owner !== m.owner) foreign = a.owner;
    units += a.types.filter(t => t !== EMPTY).length;
  }
  return { units, foreign };
}

/** main.c PathArmyBlocks (FUN_10017844's army test): a foreign army blocks unless its side is at
 *  Peace with the mover (effective state, bits 0-1); neutral armies always block. */
function armyBlocks(s: GameState, m: PathMode, owner: number): boolean {
  if (owner < 0 || owner > 7 || m.owner < 0 || m.owner > 7) return true;
  return (s.diplomacy[m.owner * 8 + owner]! & 3) !== DIPLO_PEACE;
}

export function roadAt(w: World, x: number, y: number): boolean {
  if (x < 0 || x >= 112 || y < 0 || y >= 156) return false;
  return (w.scenario.roads[y * 112 + x]! & 0x1f) !== 0;
}

/** main.c PathOneMPUseful (PPC FUN_10017618): with exactly 1 MP the stack is not spent on a
 *  temple or an unsearched ruin, or with a city, a foreign army or a road in the 3x3 around it. */
function oneMPUseful(s: GameState, w: World, m: PathMode, mp: number, x: number, y: number): boolean {
  if (mp !== 1) return false;
  if (terr(s, w, x, y) === T.RUIN) {
    const n = Math.min(s.cities.length, 139);
    for (let ci = 0; ci < n; ci++) {
      const st = s.cities[ci]!;
      if (st.sType < 2 || st.x !== x || st.y !== y) continue;
      if (st.sType === 2) return true;                                      // temple
      if (st.site.searchable !== 0 && st.site.kind !== 0) return true;      // not searched
      break;
    }
  }
  for (let ix = x - 1; ix <= x + 1; ix++)
    for (let iy = y - 1; iy <= y + 1; iy++) {
      if (ix < 0 || iy < 0 || ix >= 112 || iy >= 156) continue;
      if (terr(s, w, ix, iy) === T.CITY) return true;
      const n = Math.min(s.armies.length, MAX_ARMIES);
      for (let i = 0; i < n; i++) {
        const a = s.armies[i]!;
        if (a.types[0] === EMPTY || a.x !== ix || a.y !== iy) continue;
        if (a.owner !== m.owner) return true;
        break;
      }
      if (roadAt(w, ix, iy)) return true;
    }
  return false;
}

/** main.c PathMoveStackTo: every mover to (nx,ny), fortify (+0x2D) cleared; a tile left with no
 *  record loses its army (0x10) and tower (0x20) bits (PPC FUN_10021364); the new tile is stamped
 *  (b & 0xE0) | 0x10 | owner (main.c GameInit's army stamp); fog revealed (FogRevealUnit: 5x5 for
 *  a flying stack). */
export function moveStackTo(s: GameState, w: World, m: PathMode, nx: number, ny: number): void {
  const old: Point[] = [];
  for (const i of m.movers) {
    const a = s.armies[i]!;
    if (!old.some(p => p.x === a.x && p.y === a.y)) old.push({ x: a.x, y: a.y });
    a.x = nx; a.y = ny;
    a.fortify &= 0x40;      // main.c +0x2D = 0; the turn's skip bit 0x40 (FUN_100562e0) survives a move
  }
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (const p of old) {
    if (!onMap(p)) continue;
    let i = 0;
    for (; i < n; i++) { const o = s.armies[i]!; if (o.x === p.x && o.y === p.y && o.types[0] !== EMPTY) break; }
    if (i === n) s.tileFlags[p.y * MAP_W + p.x] = s.tileFlags[p.y * MAP_W + p.x]! & ~0x30;
  }
  const o = ny * MAP_W + nx;
  s.tileFlags[o] = (s.tileFlags[o]! & 0xe0) | 0x10 | (m.owner >= 0 && m.owner < 8 ? m.owner : 0x0f);
  // FogRevealUnit / PPC FUN_1000931c: nothing without Hidden Map
  fogRevealUnit(s, w, m.owner, nx, ny, m.mode === PMODE_FLYING);
}

/** What one ExecutePathSteps run did. result: 0 on its way / arrived, 2 spent or boarded /
 *  landed (FUN_10017cb4), 3 stopped by an army, 5 stopped by a city; boat = the tile a boarding /
 *  landing step would have entered (the human's move stops before it, boats being deferred for
 *  the human); boarded: 1 the stack boarded, 2 it landed (the AI's moves, PPC FUN_100171d4). */
type ExecResult = { steps: Point[]; result: number; block: Point | null; boat: Point | null; budget: number; boarded: number };

/** PPC FUN_100171d4's tail and FUN_10017c28 (main.c PathBoardOrLand): after a ground stack's
 *  move, on the lead's tile. Not embarked (path flag 8 clear) on Water / Shore (terrain 2 / 3):
 *  every record with a unit that neither flies nor is a hero boards (status 0x10, the unit's
 *  0x1000), a hero record too unless the stack has fliers and no such unit (it rides with the
 *  fliers; such a stack is normally a flying one); embarked on any land but Bridge / Water /
 *  Shore: every record lands. FUN_10017c28 then zeroes the MP of the records that boarded (the
 *  embarked ones) or of every record (landed). Returns 1 boarded, 2 landed, 0 neither; the flag
 *  turns the move's result into 2 (FUN_10017cb4), so the stack stops there this turn. */
function boardOrLand(s: GameState, w: World, m: PathMode, x: number, y: number): number {
  if (m.mode !== PMODE_GROUND) return 0;
  const t = terr(s, w, x, y);
  if (m.flags & PABIL_EMBARKED) {
    if (t === T.BRIDGE || t === T.WATER || t === T.SHORE) return 0;
    for (const i of m.movers) { const a = s.armies[i]!; a.status &= ~ARMY_EMBARKED_BIT; a.mp = 0; }
    m.flags &= ~PABIL_EMBARKED;
    return 2;
  }
  if (t !== T.WATER && t !== T.SHORE) return 0;
  let anyFlier = false, groundNonHero = false;
  for (const i of m.movers)
    for (const u of s.armies[i]!.types) {
      if (u === EMPTY) continue;
      if (unitFlies(w, u)) anyFlier = true;
      else if (u !== HERO) groundNonHero = true;
    }
  const heroStays = anyFlier && !groundNonHero;
  let any = false;
  for (const i of m.movers) {
    const a = s.armies[i]!;
    let boards = false;
    for (const u of a.types) {
      if (u === EMPTY || unitFlies(w, u)) continue;
      if (u !== HERO || !heroStays) boards = true;
    }
    if (!boards) continue;
    a.status |= ARMY_EMBARKED_BIT;
    a.mp = 0;                                             // FUN_10017c28: the embarked units' MP
    any = true;
  }
  if (!any) return 0;
  m.flags |= PABIL_EMBARKED;
  return 1;
}

/** main.c ExecutePathSteps (PPC FUN_10017844 / FUN_10044728 / FUN_100171d4): runs `dirs` for the
 *  movers. Budget = the steps whose cumulative cost fits the stack's MP; a foreign city tile
 *  (5) or a tile with an army of a side not at Peace (3) stops the stack in front; a tile is a
 *  valid stop only with at most 8 units and no other side's army (the stack passes through and is
 *  cut back to the last valid stop). Every mover moves and pays the cumulative cost; arriving on
 *  the stored target clears the orders. A path never attacks. */
/** main.c ComputeWavefrontPath (PPC FUN_10043e60) for the AI caller: the same
 *  search the human's path uses, exposed without the event wrapper. */
export function wavefrontPath(s: GameState, w: World, m: PathMode, src: Point, dst: Point): number[] | null {
  return wavefront(s, w, m, src, dst);
}

/** main.c ExecutePathSteps (FUN_10017844) for the AI caller: the budget, the
 *  stop rules and the MP deduction, without the human's Army.orders arrival
 *  write (the AI's dest is the aiOrders word; aiMoveStack clears it). After
 *  each committed step `onStep` runs (main.c: FUN_100169c0 for every mover
 *  of a computer player, then PathAnimateStep / AIAnimateStep). Returns
 *  { steps, result, budget, block }: 0 on the way, 2 spent, 3 blocked by an
 *  army, 5 blocked by a foreign city (block = that tile), 4 arrived (the lead
 *  on the target). */
export function executeAIPathSteps(
  s: GameState, w: World, m: PathMode, dirs: number[], target: Point,
  onStep?: (at: Point) => void,
): { steps: Point[]; result: number; budget: number; block: Point | null; boarded: number } {
  const r = executePathSteps(s, w, m, dirs, onStep, true);
  const lead = s.armies[m.movers[0]!]!;
  if (lead.x === target.x && lead.y === target.y) return { steps: r.steps, result: 4, budget: r.budget, block: null, boarded: r.boarded };
  return { steps: r.steps, result: r.result, budget: r.budget, block: r.block, boarded: r.boarded };
}

/** `boats`: the stack boards / lands on its path as the original's FUN_100171d4 does (the
 *  computer's moves); without it the move stops before that step (the human's, boats deferred). */
function executePathSteps(s: GameState, w: World, m: PathMode, dirs: number[], onStep?: (at: Point) => void, boats = false): ExecResult {
  const out: ExecResult = { steps: [], result: 0, block: null, boat: null, budget: 0, boarded: 0 };
  if (dirs.length === 0 || m.movers.length === 0) return out;
  const lead = s.armies[m.movers[0]!]!;
  const g = buildFlagGrid(s, w, m);
  const mp = moversMinMP(s, m);
  let stackUnits = 0;
  for (const i of m.movers) stackUnits += s.armies[i]!.types.filter(t => t !== EMPTY).length;

  // --- budget (FUN_10044728)
  const cumBuf: number[] = [], trans = { v: 0 };
  let x = lead.x, y = lead.y, cum = 0, budget = 0, pathN = 0, transStep = -1;
  for (let i = 0; i < dirs.length && i < PATH_MAX_STEPS; i++) {
    x += DX[dirs[i]!]!; y += DY[dirs[i]!]!;
    if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) break;
    const had = trans.v;
    cum += pathStepCost(g, m, x, y, trans);
    if (!had && trans.v) transStep = i;
    cumBuf[i] = Math.min(cum, 255);
    if (cum <= mp) budget++;
    pathN++;
  }
  // The human's boarding / landing (PathBoardOrLand) is deferred: the move stops before that
  // step. The computer's move takes it: the step costs its tile, every later one 0x80, so the
  // budget ends on it (FUN_10044728) and the stack boards or lands there (FUN_100171d4).
  let boatCut = false;
  if (!boats && transStep >= 0 && transStep < budget) { budget = transStep; boatCut = true; }
  out.budget = budget;

  // --- stop rules (FUN_10017844)
  let committed = 0, pending = 0, result = 0;
  x = lead.x; y = lead.y;
  for (let i = 0; i < budget; i++) {
    x += DX[dirs[i]!]!; y += DY[dirs[i]!]!;
    const co = cityOwnerAt(s, x, y);
    if (co !== -2 && co !== m.owner) { result = 5; out.block = { x, y }; break; }
    const { units, foreign } = unitsAt(s, m, x, y);
    if (foreign >= 0 && armyBlocks(s, m, foreign)) { result = 3; out.block = { x, y }; break; }
    if (stackUnits + units <= 8 && foreign < 0) { committed += pending + 1; pending = 0; }
    else pending++;
  }
  if (boatCut && result === 0 && committed === budget) {
    const t = dirsToSteps(lead, dirs.slice(0, transStep + 1));
    out.boat = t[t.length - 1]!;
  }

  // --- move (FUN_100171d4)
  if (committed > 0) {
    x = lead.x; y = lead.y;
    for (let i = 0; i < committed; i++) {
      x += DX[dirs[i]!]!; y += DY[dirs[i]!]!;
      moveStackTo(s, w, m, x, y);
      out.steps.push({ x, y });
      // FUN_100169c0 ground item pickup per step, computer players only (the AI caller's onStep)
      if (onStep) onStep({ x, y });
    }
    for (const i of m.movers) {
      const a = s.armies[i]!;
      a.mp = Math.max(0, a.mp - cumBuf[committed - 1]!);
    }
    if (boats) out.boarded = boardOrLand(s, w, m, x, y);
  }

  // --- the result (FUN_10017844's tail, FUN_10017cb4)
  const left = moversMinMP(s, m);
  if ((left < 2 && !oneMPUseful(s, w, m, left, lead.x, lead.y)) ||
    (committed !== 0 && result !== 5 && result !== 3 && committed < pathN &&
      cumBuf[committed] !== 0xff && left < cumBuf[committed]!))
    result = 2;
  if (out.boarded) result = 2;                       // FUN_10017cb4: boarded or landed
  out.result = result;
  if (result !== 3 && result !== 5) out.block = null;
  if (committed === 0) return out;

  // reached the stored target: the orders are done and the destination cleared
  // (FUN_100419b0 PPC_0002.c:5213-5217 / FUN_10018180 PPC_0001.c:12520-12523: unit[9]/[10] = -1)
  if (lead.x === lead.dest.x && lead.y === lead.dest.y) arrived(s, m.movers);
  return out;
}

/** Runs a computed path and reports it: `moved` with the committed steps, then boatsDeferred
 *  (stopped before boarding / landing), stoppedShort (stopped before `target`) or moveRefused
 *  noMoves (not one step affordable); nothing more when the stack arrived. */
function runPath(s: GameState, w: World, m: PathMode, dirs: number[], target: Point, ev: GameEvent[]): void {
  const r = executePathSteps(s, w, m, dirs);
  if (r.steps.length > 0) ev.push({ type: 'moved', armies: [...m.movers], path: r.steps });
  const lead = s.armies[m.movers[0]!]!;
  if (r.boat) { ev.push({ type: 'boatsDeferred', armies: [...m.movers], at: r.boat }); return; }
  if (lead.x === target.x && lead.y === target.y) return;
  if (r.steps.length === 0 && r.block === null && r.budget === 0) { ev.push({ type: 'moveRefused', reason: 'noMoves' }); return; }
  ev.push({ type: 'stoppedShort', armies: [...m.movers] });
}

/** main.c IsAdjacentAttackTarget (map cursor 8/10, PPC FUN_1003b4a4): (tx,ty) is one step from
 *  the record and holds a foreign city or a foreign army. */
export function isAdjacentAttackTarget(s: GameState, armyIdx: number, tx: number, ty: number): boolean {
  const a = s.armies[armyIdx];
  if (!a) return false;
  const dx = tx - a.x, dy = ty - a.y;
  if (dx < -1 || dx > 1 || dy < -1 || dy > 1 || (dx === 0 && dy === 0)) return false;
  const co = cityOwnerAt(s, tx, ty);
  if (co !== -2 && co !== a.owner) return true;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const o = s.armies[i]!;
    if (o.types[0] === EMPTY || o.owner === a.owner) continue;
    if (o.x === tx && o.y === ty) return true;
  }
  return false;
}

import { directAttack } from './attack';

/** The naval stack: boats are M3 (boatsDeferred, nothing moves). */
function navalRefused(m: PathMode, at: Point, ev: GameEvent[]): boolean {
  if (m.mode !== PMODE_NAVAL || m.movers.length === 0) return false;
  ev.push({ type: 'boatsDeferred', armies: [...m.movers], at: { x: at.x, y: at.y } });
  return true;
}

/** The stack stands on its destination: orders done, destination -1/-1 (FUN_100419b0 /
 *  FUN_10018180 after FUN_10017cb4: `if (unit[0]==unit[9] && unit[1]==unit[10]) unit[9] =
 *  unit[10] = -1`). */
function arrived(s: GameState, movers: number[]): void {
  for (const i of movers) {
    const a = s.armies[i];
    if (a && a.x === a.dest.x && a.y === a.dest.y) { a.orders = 0; a.dest = { x: -1, y: -1 }; }
  }
}

function setOrders(s: GameState, movers: number[], to: Point): void {
  for (const i of movers) {
    const a = s.armies[i]!;
    a.orders = 1; a.dest = { x: to.x, y: to.y };
    a.fortify &= 0x40;                                 // clear fortification when given orders (not the turn's skip bit)
  }
}

/** main.c RunStoredPath: the lead's pending orders (+0x32, target +0x34/36), path + execution.
 *  On the target: orders cleared. Unreachable: the beep, the orders stay. */
function runStoredPath(s: GameState, w: World, movers: number[], ev: GameEvent[]): void {
  const a = s.armies[movers[0] ?? -1];
  if (!a || a.orders === 0) return;
  const t = { x: a.dest.x, y: a.dest.y };
  if (a.x === t.x && a.y === t.y) { arrived(s, movers); return; }
  const m = pathBuildStack(s, w, movers);
  if (navalRefused(m, t, ev)) return;
  const dirs = wavefront(s, w, m, { x: a.x, y: a.y }, t);
  if (dirs === null) { ev.push({ type: 'moveRefused', reason: 'noPath' }); return; }   // FUN_10017cb4
  if (dirs.length === 0) return;
  runPath(s, w, m, dirs, t, ev);
}

const own = (s: GameState, movers: number[]) => movers.length > 0 && s.armies[movers[0]!]?.owner === s.current;

// ---- commands

handle('select', (s, c) => { markVisited(s, c.armies); });

/** main.c HandleMouseDown, a click / drag release with a stack selected (map cursor 6/2): an
 *  adjacent foreign city or army is the attack (cursor 8/10, no path); otherwise the orders are
 *  set for every mover and, with MP left, the path is computed and run. Unreachable: orders
 *  cleared, the beep. */
handle('move', (s, c, w, ev) => {
  if (!own(s, c.armies)) return;
  const lead = s.armies[c.armies[0]!]!;
  if (isAdjacentAttackTarget(s, c.armies[0]!, c.to.x, c.to.y)) { directAttack(s, w, c.armies, c.to, ev); return; }
  const m = pathBuildStack(s, w, c.armies);
  if (navalRefused(m, c.to, ev)) return;
  setOrders(s, m.movers, c.to);
  if (lead.mp <= 0) { ev.push({ type: 'moveRefused', reason: 'noMoves' }); return; }
  const dirs = wavefront(s, w, m, { x: lead.x, y: lead.y }, c.to);
  if (dirs === null) {
    for (const i of m.movers) s.armies[i]!.orders = 0;   // unreachable: cancel orders
    ev.push({ type: 'moveRefused', reason: 'noPath' });   // FUN_10017cb4: no path (human)
    return;
  }
  if (dirs.length === 0) return;
  runPath(s, w, m, dirs, c.to, ev);
  if (lead.x === c.to.x && lead.y === c.to.y) arrived(s, m.movers);
});

/** Command-click (map cursor 11): the orders only. */
handle('setPath', (s, c, w) => {
  if (!own(s, c.armies)) return;
  setOrders(s, pathBuildStack(s, w, c.armies).movers, c.to);
});

/** A plain click with a pending path, Orders > Move Group (main.c MoveSelectedGroup). */
handle('runOrders', (s, c, w, ev) => {
  if (!own(s, c.armies)) return;
  runStoredPath(s, w, c.armies, ev);
});

/** Cancel Path (command 0x57C, the 'dele' button) and a click on the stack's own tile with a
 *  pending path (main.c TrackMouse): orders cleared and the destination -1/-1. The 0x57C DoIt is
 *  not recoverable from the PPC; every place the original cancels a unit's orders sets
 *  +0x12/+0x14 = 0xFFFF (FUN_10014bcc PPC_0001.c:10620-10626, FUN_10019e00 13420-13424,
 *  FUN_10019174's fail path 13549-13556). Those also zero the group tag +0x11; the human cancel
 *  keeps it here (no evidence that 0x57C ungroups the stack). */
handle('cancelPath', (s, c) => {
  for (const i of c.armies) {
    const a = s.armies[i];
    if (a) { a.orders = 0; a.dest = { x: -1, y: -1 }; }
  }
});

/** main.c MoveSelectedArmyBy (PPC FUN_100a0b08): a pending path runs first (and the step is
 *  dropped while orders remain or the stack is spent); then one step: the attack on an adjacent
 *  foreign city / army, else through the pathfinder and the executor. Never auto-selects. */
handle('step', (s, c, w, ev) => {
  if (!own(s, c.armies) || c.dir < 0 || c.dir > 7) return;
  const lead = s.armies[c.armies[0]!]!;
  if (lead.orders !== 0) {
    runStoredPath(s, w, c.armies, ev);
    if (lead.orders !== 0 || lead.mp === 0) return;   // path still pending or spent
  }
  const to = { x: lead.x + DX[c.dir]!, y: lead.y + DY[c.dir]! };
  if (!onMap(to)) return;
  if (isAdjacentAttackTarget(s, c.armies[0]!, to.x, to.y)) { directAttack(s, w, c.armies, to, ev); return; }
  const m = pathBuildStack(s, w, c.armies);
  if (navalRefused(m, to, ev)) return;
  const dirs = wavefront(s, w, m, { x: lead.x, y: lead.y }, to);
  if (dirs === null) { ev.push({ type: 'moveRefused', reason: 'noPath' }); return; }
  if (dirs.length === 0) return;
  runPath(s, w, m, dirs, to, ev);
});

/** Orders > Leave Group / Tab (command 0x57E, PPC FUN_1008330c key 9): FUN_1003fd90 ->
 *  FUN_1005638c -> FUN_100562e0 ORs the turn's skip bit 0x40 into every record of the selected
 *  group (MP unchanged), then Next Group (FUN_10055f30); with nothing selected, Next Group only.
 *  (The S / 5 key is not this: FUN_100418d8('5') -> FUN_1003fe04 centres the view on the stack;
 *  main.c's "S = skip, MP 0" is the remake's own.) */
handle('leaveGroup', (s, c, w, ev) => {
  if (c.armies.length > 0 && !own(s, c.armies)) return;
  for (const i of c.armies) if (s.armies[i]) s.armies[i]!.fortify |= 0x40;
  nextGroup(s, w, ev);
});

/** Orders > Group Stack / the stack panel's commit (main.c StackCommitGroups): writes the tags. */
handle('setGroups', (s, c) => { commitGroups(s, c.slots); });

function nextGroup(s: GameState, w: World, ev: GameEvent[]): void {
  const sel = selectNextGroup(s, w, s.current);
  ev.push(sel.length ? { type: 'nextGroupSelected', armies: sel } : { type: 'nothingToSelect' });
}

handle('nextGroup', (s, _c, w, ev) => nextGroup(s, w, ev));

/** main.c MoveAllRunOrders: a group's stored orders run once; a stack that stops short gets the
 *  turn's skip bit 0x40 (FUN_100562e0), so Next Group and Move All pass it over this turn. */
function moveAllRun(s: GameState, w: World, movers: number[], ev: GameEvent[]): void {
  const from = ev.length;
  runStoredPath(s, w, movers, ev);
  for (const e of ev.slice(from))
    if (e.type === 'stoppedShort') for (const i of e.armies) if (s.armies[i]) s.armies[i]!.fortify |= 0x40;
}

/** PPC FUN_1005619c: side `p`'s nearest record to the Next Group reference (Manhattan, 0 counted
 *  as 9000; scanned from the last record down, the first strictly nearer wins) that is on the map,
 *  not left to Defend, not skipped (0x40) and not visited (0x200); the reference moves to it.
 *  -1 when none. */
function moveAllPick(s: GameState, p: number): number {
  const ref = s.players[p]!.nextRef;
  let best = -1, bestD = 10000;
  for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.x < 0 || a.types[0] === EMPTY) continue;
    if (a.defending || (a.fortify & 0x40)) continue;
    let d = Math.abs(a.y - ref.y) + Math.abs(a.x - ref.x);
    if (d === 0) d = 9000;
    if (!a.visited && d < bestD) { best = i; bestD = d; }
  }
  if (best >= 0) s.players[p]!.nextRef = { x: s.armies[best]!.x, y: s.armies[best]!.y };
  return best;
}

/** Orders > Move All Armies (command 1403; PPC FUN_10041cf8, main.c MoveAllArmies): the selected
 *  stack runs its orders when it has a destination (FUN_100419b0(dest, 1)); then each record
 *  FUN_1005619c picks is marked visited and, with a destination, its group is selected
 *  (FUN_10055c64: `moveAllGroup`, with the tile it starts from) and runs its orders once. */
handle('moveAll', (s, c, w, ev) => {
  const p = s.current;
  const sel = s.armies[c.armies[0] ?? -1];
  if (sel && own(s, c.armies) && sel.dest.x >= 0) moveAllRun(s, w, c.armies, ev);
  for (let i = moveAllPick(s, p); i >= 0; i = moveAllPick(s, p)) {
    const a = s.armies[i]!;
    a.visited = true;
    if (a.dest.x < 0) continue;
    const group = selectGroupOf(s, w, p, i);
    ev.push({ type: 'moveAllGroup', armies: group, from: { x: a.x, y: a.y } });
    moveAllRun(s, w, group, ev);
  }
});

