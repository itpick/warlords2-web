// The AI's city neighbour table (PPC FUN_1001d66c / FUN_1001d27c / FUN_10020d88 /
// FUN_100448e4; main.c AINeighbourBuild, AINbPick, AICityReachCost, AIFloodRun).
// One flag grid, each city's 2x2 opened and left open, a radius-bounded flood per
// city, the 50 cheapest candidates, the six-way lopsided pick. Rolls nothing.
// The reading is docs/superpowers/plans/2026-10-07-neighbour-table-reading.md.
import type { World } from '../data/world';
import { MAP_H, MAP_W, T } from '../data/scenario';
import { DX, DY, PFLAG_CITY, PFLAG_PORT, PFLAG_WATER, PMODE_GROUND, buildFlagGrid, cityIsCoastal, relaxCostOf } from './move';
import { terrainAt } from './terrain';
import type { GameState, Point } from './state';

export const AI_NB = 6;
export const NB_ROWS = 140;
const NB_CANDIDATES = 50;
const FLOOD_RADIUS = 45, FLOOD_RADIUS_BIG = 60, REACH_CAP = 100, REACH_CAP_BIG = 1000;
export const BLOCK = 30001;

/** FUN_10020d88's ring walk from the corner tile: N, E E, S S S, W W W, N N N. */
const RING_DIRS = [0, 2, 2, 4, 4, 4, 6, 6, 6, 0, 0, 0];

export const blankNbIdx = (): number[] => Array<number>(NB_ROWS * AI_NB).fill(0xff);
export const blankNbDist = (): number[] => Array<number>(NB_ROWS * AI_NB).fill(0);

/** FUN_100448e4 -> FUN_10043e60's flood: Dijkstra from src over the prepared grid,
 *  source label 0, FIFO label-correcting, Chebyshev `radius` caps expansion (a cell
 *  outside can be labelled but not expanded). No fog (the build's owner is forced
 *  computer), no cache, no trace. */
export function aiFlood(
  s: GameState, w: World, g: Uint8Array, mode: number, flags: number,
  owner: number, forceAI: boolean, src: Point, radius: number, penalty = 0,
): Int16Array {
  const cost = new Int16Array(MAP_W * MAP_H).fill(-1);
  if (src.x < 0 || src.y < 0 || src.x >= MAP_W || src.y >= MAP_H) return cost;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const f = g[y * MAP_W + x]!;
      // the build is ground; ground blocks cost-0 tiles (foreign and neutral cities)
      const blocked = mode === PMODE_GROUND ? (f & 7) === 0
        : mode === 0 ? (f & PFLAG_WATER) === 0
        : (f & PFLAG_CITY) !== 0 && (f & 7) === 0;
      if (blocked) cost[y * MAP_W + x] = BLOCK;
    }
  const m: { mode: 0 | 1 | 2; flags: number; movers: number[]; owner: number; forceAI: boolean } =
    { mode: mode as 0 | 1 | 2, flags, movers: [], owner, forceAI };
  cost[src.y * MAP_W + src.x] = 0;
  const qx = new Int16Array(MAP_W * MAP_H), qy = new Int16Array(MAP_W * MAP_H);
  let head = 0, tail = 0;
  qx[tail] = src.x; qy[tail] = src.y; tail++;
  while (head < tail) {
    const cx = qx[head]!, cy = qy[head]!; head++;
    if (cx - src.x > radius || src.x - cx > radius || cy - src.y > radius || src.y - cy > radius) continue;
    const v = cost[cy * MAP_W + cx]!, fc = g[cy * MAP_W + cx]!;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d]!, ny = cy + DY[d]!;
      if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
      if (cost[ny * MAP_W + nx] === BLOCK) continue;
      const c = relaxCostOf(m, fc, g[ny * MAP_W + nx]!, false, penalty);
      if (c < 0) continue;
      const nv = v + c;
      const gv = cost[ny * MAP_W + nx]!;
      if (gv >= 0 && nv >= gv) continue;
      cost[ny * MAP_W + nx] = nv;
      if (tail < MAP_W * MAP_H) { qx[tail] = nx; qy[tail] = ny; tail++; }
    }
  }
  void s; void w;
  return cost;
}

/** FUN_10020d88: the cheapest labelled tile on the ring walked round the city's
 *  corner; the walk breaks at the map edge (FUN_10017170's failure). ok = any
 *  labelled tile seen. The cap is 100 (1000 with big, unused by the pick). */
export function aiCityReachCost(
  flood: Int16Array, x: number, y: number, w: number, h: number, big = false,
): { cost: number; ok: boolean } {
  const cap = big ? REACH_CAP_BIG : REACH_CAP;
  let cx = x, cy = y, best = cap, ok = false;
  for (let i = 0; i < RING_DIRS.length; i++) {
    cx += DX[RING_DIRS[i]!]!; cy += DY[RING_DIRS[i]!]!;
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) break;    // FUN_10017170 fails: the walk ends
    const v = flood[cy * w + cx]!;
    if (v < 0 || v === BLOCK) continue;
    if (v < best) { best = v; ok = true; }
  }
  return { cost: best, ok };
}

/** FUN_1001d66c. One grid; each real city's 2x2 is opened (cost 1, PFLAG_CITY,
 *  coastal bits) and left open for every later city's flood; the flood is radius
 *  45, then 60 when nothing was reachable. Rolls nothing. */
export function aiNeighbourBuild(s: GameState, w: World): void {
  s.nbIdx = blankNbIdx(); s.nbDist = blankNbDist();
  const grid = buildFlagGrid(s, w, { mode: PMODE_GROUND, flags: 0, movers: [], owner: 0, forceAI: true });
  const cc = Math.min(s.cityCount, NB_ROWS);
  for (let ci = 0; ci < cc; ci++) {
    const c = s.cities[ci]!;
    if (c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== T.CITY) continue;
    const coastal = cityIsCoastal(s, w, c.x, c.y);
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        const x = c.x + dx, y = c.y + dy;
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) continue;
        grid[y * MAP_W + x] = 1 | PFLAG_CITY | (coastal ? PFLAG_WATER | PFLAG_PORT : 0);
      }
    const wet = terrainAt(s, w, c.x, c.y);
    const penalty = wet === T.WATER || wet === T.SHORE ? 20 : 30;
    void penalty;   // the flood's relax penalty rides relaxCostOf's parameter; the build passes 0
    let flood = aiFlood(s, w, grid, PMODE_GROUND, 0, 0, true, { x: c.x, y: c.y }, FLOOD_RADIUS);
    if (aiNbPick(s, w, ci, flood) === 0) {
      flood = aiFlood(s, w, grid, PMODE_GROUND, 0, 0, true, { x: c.x, y: c.y }, FLOOD_RADIUS_BIG);
      aiNbPick(s, w, ci, flood);
    }
  }
  s.nbValid = true;
}

/** PPC FUN_1001db60: the scenario's 'AI  ' 10000 is the table as is: 100 rows of six neighbour
 *  indices, then 100 rows of six distances; rows 100 and up stay empty (0xFF / 0). */
export function aiNeighbourLoad(s: GameState, res: Uint8Array): void {
  s.nbIdx = blankNbIdx(); s.nbDist = blankNbDist();
  for (let ci = 0; ci < 100; ci++)
    for (let k = 0; k < AI_NB; k++) {
      s.nbIdx[ci * AI_NB + k] = res[ci * AI_NB + k]!;
      s.nbDist[ci * AI_NB + k] = res[600 + ci * AI_NB + k]!;
    }
  s.nbValid = true;
}

/** FUN_1000c7b4: once per game. The scenario's own table when it has one (FUN_1001db60; every
 *  shipped scenario does), else the computed one (FUN_1001d66c, a map without the resource). */
export function aiNeighbourEnsure(s: GameState, w: World): void {
  if (s.nbValid) return;
  if (w.aiNb && w.aiNb.length >= 1200) aiNeighbourLoad(s, w.aiNb);
  else aiNeighbourBuild(s, w);
}

/** FUN_1000da14: the row verbatim. */
export function aiNeighbours(s: GameState, ci: number): { idx: number[]; dist: number[] } {
  const row = ci * AI_NB;
  return {
    idx: Array.from({ length: AI_NB }, (_, k) => s.nbIdx[row + k]!),
    dist: Array.from({ length: AI_NB }, (_, k) => s.nbDist[row + k]!),
  };
}

/** FUN_10018574: the neutral neighbours of a city, as the original filters them:
 *  the neighbour is a real city, its owner (mapped outside 0..7 to 0x0F) is
 *  neutral, not the quest city, and (first found, or one of the first two slots,
 *  or distance < 20). found counts what was copied. */
export function aiNeutralNeighbours(
  s: GameState, w: World, p: number, ci: number,
): { idx: number[]; dist: number[]; found: number } {
  const row = ci * AI_NB;
  const idx = Array<number>(AI_NB).fill(0xff), dist = Array<number>(AI_NB).fill(0);
  const quest = s.ai[p] ? s.ai[p]!.questCity : -1;
  let found = 0;
  for (let k = 0; k < AI_NB; k++) {
    const nb = s.nbIdx[row + k]!;
    if (nb === 0xff || nb === quest) continue;
    const c = s.cities[nb];
    if (!c || c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== T.CITY) continue;
    const owner = c.owner >= 0 && c.owner <= 7 ? c.owner : 0x0f;
    if (owner !== 0x0f) continue;
    if (found === 0 || k < 2 || s.nbDist[row + k]! < 20) {
      idx[k] = nb; dist[k] = s.nbDist[row + k]!; found++;
    }
  }
  return { idx, dist, found };
}

/** FUN_1001d27c: the 50 cheapest candidates, then the six-way lopsided pick.
 *  Returns the candidate count (nFound), not the pick count; the build refloods
 *  at the big radius when it is 0. */
function aiNbPick(s: GameState, w: World, ci: number, flood: Int16Array): number {
  const candIdx = Array<number>(NB_CANDIDATES).fill(-1);
  const candCost = Array<number>(NB_CANDIDATES).fill(0);
  const cc = Math.min(s.cityCount, NB_ROWS);
  const c0 = s.cities[ci]!;
  let nFound = 0;
  for (let k = cc - 1; k >= 0; k--) {
    if (k === ci) continue;
    const ck = s.cities[k]!;
    if (ck.sType >= 2 || terrainAt(s, w, ck.x, ck.y) !== T.CITY) continue;
    const r = aiCityReachCost(flood, ck.x, ck.y, MAP_W, MAP_H);
    if (!r.ok) continue;
    nFound++;
    // the 50 cheapest: the first free slot, else the costliest slot when the
    // new cost is strictly lower
    let slot = -1, worst = r.cost;
    for (let j = 0; j < NB_CANDIDATES; j++) {
      if (candIdx[j] === -1) { slot = j; break; }
      if (candCost[j]! > worst) { slot = j; worst = candCost[j]!; }
    }
    if (slot !== -1 && (candIdx[slot] === -1 || r.cost < candCost[slot]!)) {
      candIdx[slot] = k; candCost[slot] = r.cost;
    }
  }
  const row = ci * AI_NB;
  let pickN = 0, cntW = 0, cntE = 0, cntN = 0, cntS = 0;
  do {
    // the scan runs from the high index down with strict <, so among equal
    // values the lowest index wins
    let best = -1, bestV = 10000;
    for (let i = NB_CANDIDATES - 1; i >= 0; i--) {
      if (candIdx[i] === -1) continue;
      const cn = s.cities[candIdx[i]!]!;
      let v = candCost[i]!;
      if ((cn.x < c0.x && cntW > 2) || (c0.x < cn.x && cntE > 2) ||
          (cn.y < c0.y && cntN > 2) || (c0.y < cn.y && cntS > 2)) v += 50;
      if (v < bestV) { best = i; bestV = v; }
    }
    if (best === -1) break;
    const nb = candIdx[best]!;
    s.nbIdx[row + pickN] = nb;
    s.nbDist[row + pickN] = candCost[best]!;
    const cn = s.cities[nb]!;
    if (cn.x < c0.x) cntW++;
    if (c0.x < cn.x) cntE++;
    if (cn.y < c0.y) cntN++;
    if (c0.y < cn.y) cntS++;
    candIdx[best] = -1;
    pickN++;
  } while (pickN !== AI_NB);
  return nFound;
}
