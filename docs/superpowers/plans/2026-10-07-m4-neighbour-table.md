# M4 continuation: the city neighbour table — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Ready. Written from the PPC reading in
`docs/superpowers/plans/2026-10-07-neighbour-table-reading.md` (FUN_1001d66c,
FUN_1001d27c, FUN_10020d88, FUN_100448e4). M4's plan
(`2026-10-03-m4-ai.md`) is complete through Task 49; every step that needs
`AINeighbours` was blocked on this table. Where this plan and `main.c` disagree,
the PowerPC wins.

**Goal:** Port the AI's city neighbour table (one grid, each city opened and
left open, a radius-bounded flood per city, the 50-cheapest candidate pool, the
six-way lopsided pick) and the two readers (`AINeighbours`,
`AINeutralNeighbours`), then wire the call site step 0 already has. Nothing
moves a stack. After it: step 7's role 1 → 3/5 rewrite and `rolesPassCount`
unblock, and the consumers (`AIIdealGarrison`, expansion, raids, hidden-map
role 2→3) become implementable.

**Architecture:** The table lives on `GameState` (`nbIdx`/`nbDist`/`nbValid`)
like `pathCache` does, because `apply` never mutates its input and the engine is
pure. `src/engine/aiNb.ts` owns the build; `src/engine/ai.ts`'s `aiStep0` calls
`aiNeighbourEnsure` first (FUN_1000c7b4's dispatcher call site). The flood is a
new function beside `pathSearch`, sharing `relaxCost` and `buildFlagGrid` — the
flood's shape (FIFO Dijkstra, Chebyshev radius cap, source label 0) is the
PPC's, not `pathSearch`'s.

**Tech Stack:** as M4. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-10-02-warlords2-web-design.md`, milestone 4.
PPC reading: `docs/superpowers/plans/2026-10-07-neighbour-table-reading.md`.

## Global Constraints

- Everything in M1–M4's Global Constraints holds: `src/engine/` free of DOM,
  canvas and timers; `apply` never mutates its input; every roll is `dice()` at
  the original's site (this plan rolls nothing); integer maths with `Math.trunc`;
  citations `// main.c <Name>` and `// PPC FUN_xxxxxxxx`; no AI attribution in
  commits.
- **Rejected commits stay rejected.** The one-grid left-open behaviour is
  re-derived from the PPC (reading §1 step 3 and §5), not copied from `24f7a29`
  or `80c0b12`.
- **The record table stays 100.** The neighbour table is 140 rows (the city-slot
  cap) but `AIIsCity` and the build walk never reach past `cityCount`.
- **No stack moves.** No consumer of the table is called from `aiTurn` beyond
  what is already there. Step 7's role 1 rewrite and `rolesPassCount` are the
  only behavioural change to `aiTurn`'s sequence, and they write roles only.
- **No dice.** The build rolls nothing; End Turn's 29-call count is unchanged.

## Review Focus

1. **The forced-computer grid.** The build's flag grid is player 0, ground, no
   abilities, with the neutral-city rule applied as if the mover were a computer
   (the remake's `sPathForceAI`). Player 0 may be human; the grid must still open
   neutral cities. The port extends `PathMode` with an internal `forceAI` flag
   rather than passing `owner: 0` and hoping.
2. **One grid, cities left open.** City `ci`'s 2×2 is opened (cost 1, PFLAG_CITY,
   coastal bits) and *stays open* for every later city's flood. A city processed
   later paths through the ones processed earlier. This is the PPC's behaviour
   (the owner nibble patch makes the later flood's restore write cost 1) and it
   is observable: two cities 3 tiles apart become mutual neighbours through each
   other's opened tiles.
3. **The flood is not pathSearch.** Source label 0, FIFO label-correcting,
   Chebyshev radius caps *expansion* (a cell outside the radius can be labelled
   but not expanded), no bbox, no two-attempt retry, no fog (owner 0 forced
   computer), no path trace, no cache.
4. **The ring walk.** Directions {N, E, E, S, S, S, W, W, W, N, N, N} from the
   corner tile; the walk **breaks** at the map edge (FUN_10017170's failure), so
   an edge city reads a partial ring. Cap 100, `ok` = any labelled tile seen.
5. **The candidate pool is a byte.** Costs are ≤ 100, so the byte pool is safe.
   The 50-slot insert replaces the *costliest* slot only when the new cost is
   strictly lower; ties in the pool keep the earlier occupant.
6. **The pick's direction counts.** The lopsided +50 test uses counts of
   already-picked neighbours strictly W/E/N/S of the query city, each gated on
   `> 2`. The scan of the 50 runs from index 49 down with strict `<`, so among
   equal values the *lowest index* wins.
7. **AINeutralNeighbours' keep rule.** `found == 0 || i < 2 || dist < 20` —
   slot position, not sorted distance. The quest-city skip uses the block's
   `questCity` (−1 skips nothing).
8. **Determinism.** The build rolls nothing. End Turn stays at 29 added calls.

## File Structure

```
src/engine/aiNb.ts      the table: aiNeighbourBuild, aiNeighbourEnsure,
                        aiNeighbours, aiNeutralNeighbours, aiCityReachCost,
                        aiNbPick, aiFlood (FUN_1001d66c / FUN_1001d27c /
                        FUN_10020d88 / FUN_100448e4)
src/engine/state.ts     nbIdx, nbDist (140*6 each), nbValid
src/engine/init.ts      blanks on a new game
src/engine/save.ts      blanks for a save from before the fields
src/engine/move.ts      export cityIsCoastal; PathMode.forceAI (internal)
src/engine/ai.ts        aiStep0 calls aiNeighbourEnsure; AI_NB exported here
tests/unit/ainb.test.ts (all tasks)
```

---

### Task 1: The state fields and the flood

`GameState` gains `nbIdx: number[]`, `nbDist: number[]` (140*6, 0xFF / 0) and
`nbValid: boolean`. `aiNb.ts` gets the flood (`aiFlood`) and the ring reach cost
(`aiCityReachCost`) with unit tests against hand-built grids.

**Files:**
- Create: `src/engine/aiNb.ts`, `tests/unit/ainb.test.ts`
- Modify: `src/engine/state.ts`, `src/engine/init.ts`, `src/engine/save.ts`, `src/engine/move.ts`

**Interfaces:**
- Produces: `AI_NB = 6`, `NB_ROWS = 140`, `blankNbIdx()`, `blankNbDist()`,
  `aiFlood(s, w, grid, mode, flags, owner, forceAI, src, radius): Int16Array`,
  `aiCityReachCost(flood, x, y): { cost: number; ok: boolean }`.
- `move.ts` exports `cityIsCoastal` and grows `PathMode` with the internal
  `forceAI?: boolean` (the neutral-city rule treats the mover as a computer).

- [ ] **Step 1: Write the failing tests**

`tests/unit/ainb.test.ts`:

```ts
import { describe, expect, test } from 'vitest';
import { aiCityReachCost, AI_NB, NB_ROWS, blankNbIdx, blankNbDist } from '../../src/engine/aiNb';
import { buildFlagGrid, PFLAG_CITY, PFLAG_PORT, PFLAG_WATER, PMODE_GROUND } from '../../src/engine/move';
import { turn1 } from '../util/game';

describe('the neighbour-table state', () => {
  test('a new game carries 140x6 blanks and nbValid false', () => {
    const { s } = turn1();
    expect(s.nbIdx).toHaveLength(NB_ROWS * AI_NB);
    expect(s.nbDist).toHaveLength(NB_ROWS * AI_NB);
    expect(s.nbIdx.every(b => b === 0xff)).toBe(true);
    expect(s.nbDist.every(d => d === 0)).toBe(true);
    expect(s.nbValid).toBe(false);
  });

  test('a save from before the fields decodes as blanks', () => {
    const { w, s } = turn1();
    const doc = JSON.parse(encodeSave(s)) as { state: Record<string, unknown> };
    delete doc.state.nbIdx; delete doc.state.nbDist; delete doc.state.nbValid;
    const back = decodeSave(JSON.stringify(doc), w);
    expect(back.nbIdx.every(b => b === 0xff)).toBe(true);
    expect(back.nbValid).toBe(false);
  });
});

describe('aiCityReachCost (FUN_10020d88)', () => {
  test('the ring walk reads the flood labels and breaks at the map edge', () => {
    // 4x4 grid, source label 0 at (1,1), everything else labelled 5.
    const f = new Int16Array(16).fill(5);
    f[1 * 4 + 1] = 0;
    // ring from the corner (1,1): N (1,0) E (2,0) E (3,0) S (3,1) S (3,2) S (3,3)
    //   W (2,3) W (1,3) W (0,3) N (0,2) N (0,1) N (0,0)
    const a = aiCityReachCost(f, 1, 1, 4, 4);
    expect(a.ok).toBe(true);
    expect(a.cost).toBe(0);
  });

  test('a fully unlabelled ring is not ok and costs the cap', () => {
    const f = new Int16Array(16).fill(-1);
    const a = aiCityReachCost(f, 1, 1, 4, 4);
    expect(a.ok).toBe(false);
    expect(a.cost).toBe(100);
  });

  test('an edge city reads a partial ring (the walk breaks at the map edge)', () => {
    const f = new Int16Array(16).fill(-1);
    f[0 * 4 + 0] = 7;                       // the only labelled tile the walk sees
    const a = aiCityReachCost(f, 0, 0, 4, 4);
    expect(a.ok).toBe(true);
    expect(a.cost).toBe(7);
  });

  test('blocked tiles (30001) are skipped, and the cap is 100', () => {
    const f = new Int16Array(16).fill(30001);
    f[0 * 4 + 1] = 99;                      // N of (1,1)
    f[1 * 4 + 2] = 100;                     // E of (1,1)
    f[2 * 4 + 1] = 101;                     // S of (1,1): above the cap
    const a = aiCityReachCost(f, 1, 1, 4, 4);
    expect(a.cost).toBe(99);
  });
});

describe('the flood (FUN_100448e4)', () => {
  test('labels the source 0 and expands within the radius through the grid costs', () => {
    const { w, s } = turn1();
    const g = buildFlagGrid(s, w, { mode: PMODE_GROUND, flags: 0, movers: [], owner: 0, forceAI: true });
    const f = aiFlood(s, w, g, PMODE_GROUND, 0, 0, true, { x: 87, y: 14 }, 45);
    expect(f[14 * 112 + 87]).toBe(0);
    // an open grass tile next to the source is cost 1
    expect(f[14 * 112 + 88]).toBe(1);
    // radius 0: nothing outside the source expands
    const f0 = aiFlood(s, w, g, PMODE_GROUND, 0, 0, 0, true, { x: 87, y: 14 }, 0);
    expect(f0[14 * 112 + 88]).toBe(-1);
  });
});
```

Run: `npx vitest run tests/unit/ainb.test.ts`
Expected: FAIL (`aiNb` missing, the state fields missing).

- [ ] **Step 2: Make it pass**

`state.ts`, after `aiAllyFlag`:

```ts
  /** The AI's city neighbour table (PPC _DAT_2c030000): 140 rows x 6 of neighbour
   *  city indices (0xFF none) and path distances. Built once per game by aiTurn's
   *  step 0 (FUN_1000c7b4). */
  nbIdx: number[];
  nbDist: number[];
  nbValid: boolean;
```

`aiNb.ts`:

```ts
// The AI's city neighbour table (PPC FUN_1001d66c / FUN_1001d27c / FUN_10020d88 /
// FUN_100448e4; main.c AINeighbourBuild, AINbPick, AICityReachCost, AIFloodRun).
// One flag grid, each city's 2x2 opened and left open, a radius-bounded flood per
// city, the 50 cheapest candidates, the six-way lopsided pick. Rolls nothing.
import type { World } from '../data/world';
import { MAP_H, MAP_W } from '../data/scenario';
import { PFLAG_CITY, PFLAG_PORT, PFLAG_WATER, PMODE_GROUND, buildFlagGrid, relaxCostOf } from './move';
import type { GameState, Point } from './state';

export const AI_NB = 6;
export const NB_ROWS = 140;
const NB_CANDIDATES = 50;
const FLOOD_RADIUS = 45, FLOOD_RADIUS_BIG = 60, REACH_CAP = 100, REACH_CAP_BIG = 1000;
const BLOCK = 30001;

/** FUN_10020d88's ring walk from the corner tile: N, E E, S S S, W W W, N N N. */
const RING_DIRS = [0, 2, 2, 4, 4, 4, 6, 6, 6, 0, 0, 0];

export const blankNbIdx = (): number[] => Array<number>(NB_ROWS * AI_NB).fill(0xff);
export const blankNbDist = (): number[] => Array<number>(NB_ROWS * AI_NB).fill(0);

/** FUN_100448e4 -> FUN_10043e60's flood: Dijkstra from src over the prepared grid,
 *  source label 0, FIFO label-correcting, Chebyshev `radius` caps expansion. No
 *  fog (the build's owner is forced-computer), no cache, no trace. */
export function aiFlood(
  _s: GameState, _w: World, g: Uint8Array, mode: number, flags: number,
  owner: number, forceAI: boolean, src: Point, radius: number,
): Int16Array {
  const cost = new Int16Array(MAP_W * MAP_H).fill(-1);
  if (src.x < 0 || src.y < 0 || src.x >= MAP_W || src.y >= MAP_H) return cost;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const f = g[y * MAP_W + x]!;
      let blocked: boolean;
      if (mode === PMODE_GROUND) blocked = (f & 7) === 0;
      else blocked = false;                      // naval / flying not used by the build
      if (blocked) cost[y * MAP_W + x] = BLOCK;
    }
  const m = { mode, flags, movers: [], owner, forceAI } as const;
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
      const c = relaxCostOf(m, fc, g[ny * MAP_W + nx]!, false, 0);
      if (c < 0) continue;
      const nv = v + c;
      const gv = cost[ny * MAP_W + nx]!;
      if (gv >= 0 && nv >= gv) continue;
      cost[ny * MAP_W + nx] = nv;
      if (tail < MAP_W * MAP_H) { qx[tail] = nx; qy[tail] = ny; tail++; }
    }
  }
  return cost;
}

/** FUN_10020d88: the cheapest labelled tile on the ring walked round the city's
 *  corner; the walk breaks at the map edge. ok = any labelled tile seen. */
export function aiCityReachCost(
  flood: Int16Array, x: number, y: number, w: number, h: number,
): { cost: number; ok: boolean } {
  let cx = x, cy = y, best = REACH_CAP, ok = false;
  for (let i = 0; i < RING_DIRS.length; i++) {
    cx += DX[RING_DIRS[i]!]!; cy += DY[RING_DIRS[i]!]!;
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) break;    // FUN_10017170 fails
    const v = flood[cy * w + cx]!;
    if (v < 0 || v === BLOCK) continue;
    if (v < best) { best = v; ok = true; }
  }
  return { cost: best, ok };
}
```

`move.ts`: rename nothing; export the existing `cityIsCoastal` and split
`relaxCost` so the flood can call it:

```ts
/** main.c PathRelaxCost (PPC FUN_10043248) without the Search wrapper. */
export function relaxCostOf(m: PathMode, fc: number, fn: number, nbrIsSrc: boolean, penalty: number): number { ... }
function relaxCost(sr: Search, fc: number, fn: number, nbrIsSrc: boolean): number {
  return relaxCostOf(sr.m, fc, fn, nbrIsSrc, sr.penalty);
}
```

and in `buildFlagGrid`, the neutral-city open rule becomes
`!(neutral && (!human || m.forceAI) && m.mode === PMODE_GROUND)` (the remake's
`sPathForceAI`).

`init.ts`'s `newGame` literal gains `nbIdx: blankNbIdx(), nbDist: blankNbDist(), nbValid: false`.
`save.ts`'s `decodeSave` blanks all three when missing (as for `aiOrig`).

- [ ] **Step 3: Run the tests**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "AI: the neighbour table's state and the flood"
```

---

### Task 2: The build and the pick

`aiNeighbourBuild` (FUN_1001d66c) and `aiNbPick` (FUN_1001d27c), plus the two
readers. `aiStep0` calls `aiNeighbourEnsure` first.

**Files:**
- Modify: `src/engine/aiNb.ts`, `src/engine/ai.ts`
- Modify: `tests/unit/ainb.test.ts`

**Interfaces:**
- Produces: `aiNeighbourEnsure(s, w)`, `aiNeighbours(s, ci): { idx: number[]; dist: number[] }`,
  `aiNeutralNeighbours(s, w, p, ci): { idx: number[]; dist: number[]; found: number }`.
- `ai.ts`'s `aiStep0` starts with `aiNeighbourEnsure(s, w)` and its doc comment
  loses "without AINeighbourEnsure".

- [ ] **Step 1: Write the failing tests**

The tests build `turn1()`'s Erythea and assert on real cities:

```ts
describe('aiNeighbourBuild (FUN_1001d66c / FUN_1001d27c)', () => {
  test('building rolls nothing and marks nbValid', () => {
    const { w, s } = turn1();
    const calls = s.rngCalls;
    aiNeighbourEnsure(s, w);
    expect(s.nbValid).toBe(true);
    expect(s.rngCalls).toBe(calls);
  });

  test('every real city row holds only real city indices within 60, or 0xFF', () => {
    const { w, s } = turn1();
    aiNeighbourEnsure(s, w);
    const n = Math.min(s.cityCount, NB_ROWS);
    let filled = 0;
    for (let ci = 0; ci < n; ci++) {
      const c = s.cities[ci]!;
      if (c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;
      for (let k = 0; k < AI_NB; k++) {
        const nb = s.nbIdx[ci * AI_NB + k]!;
        if (nb === 0xff) continue;
        filled++;
        expect(nb).toBeLessThan(n);
        const cn = s.cities[nb]!;
        expect(cn.sType).toBeLessThan(2);
        expect(terrainAt(s, w, cn.x, cn.y)).toBe(10);
        expect(cn.x).toBeGreaterThanOrEqual(c.x - 61);
        expect(cn.x).toBeLessThanOrEqual(c.x + 61);
      }
    }
    expect(filled).toBeGreaterThan(0);          // Erythea has dense city clusters
  });

  test('two close cities list each other; the second build is a no-op', () => {
    const { w, s } = turn1();
    aiNeighbourEnsure(s, w);
    // find a mutual pair
    let found = false;
    for (let ci = 0; ci < s.cityCount && !found; ci++) {
      for (let k = 0; k < AI_NB; k++) {
        const nb = s.nbIdx[ci * AI_NB + k]!;
        if (nb === 0xff) continue;
        const back = Array.from({ length: AI_NB }, (_, j) => s.nbIdx[nb * AI_NB + j]!);
        if (back.includes(ci)) { found = true; break; }
      }
    }
    expect(found).toBe(true);
    const before = s.nbIdx.slice();
    aiNeighbourEnsure(s, w);
    expect(s.nbIdx).toEqual(before);
  });

  test('the readers copy the row; the neutral reader filters', () => {
    const { w, s } = turn1();
    aiNeighbourEnsure(s, w);
    const ci = s.cities.findIndex((c, i) => i < s.cityCount && c.sType < 2 && c.owner === 1);
    const all = aiNeighbours(s, ci);
    expect(all.idx.filter(b => b !== 0xff).length).toBeGreaterThan(0);
    const neu = aiNeutralNeighbours(s, w, 1, ci);
    for (let k = 0; k < AI_NB; k++) {
      const nb = neu.idx[k]!;
      if (nb === 0xff) continue;
      const c = s.cities[nb]!;
      const owner = c.owner >= 0 && c.owner <= 7 ? c.owner : 0x0f;
      expect(owner).toBe(0x0f);
    }
  });

  test('the keep rule: the first kept entry, the first two slots, and distance < 20', () => {
    // a synthetic row: slots 0..5 with owners and distances chosen to hit each clause
    const { w, s } = turn1();
    s.nbValid = true;
    const row = 3 * AI_NB;
    s.nbIdx[row + 0] = 0; s.nbDist[row + 0] = 30;   // neutral, slot 0: kept (found == 0)
    s.nbIdx[row + 1] = 1; s.nbDist[row + 1] = 30;   // enemy, slot 1: dropped
    s.nbIdx[row + 2] = 2; s.nbDist[row + 2] = 25;   // neutral, slot 2, dist 25: dropped
    s.nbIdx[row + 3] = 4; s.nbDist[row + 3] = 19;   // neutral, slot 3, dist 19: kept
    s.nbIdx[row + 4] = 5; s.nbDist[row + 4] = 25;   // neutral, slot 4, dist 25: dropped
    s.nbIdx[row + 5] = 6; s.nbDist[row + 5] = 25;   // quest city: dropped
    s.ai[1]!.questCity = 6;
    // cities 0..6 must exist for the owner checks; point them at real cities
    ...
    const neu = aiNeutralNeighbours(s, w, 1, 3);
    expect(neu.idx[0]!).toBe(0);
    expect(neu.idx[3]!).toBe(4);
    expect(neu.found).toBe(2);
  });
});
```

(The synthetic-row test fills `s.cities[0..6]` with real city records so the
owner checks pass; the util already has a city factory.)

Run: `npx vitest run tests/unit/ainb.test.ts`
Expected: FAIL (`aiNeighbourEnsure` missing).

- [ ] **Step 2: Make it pass**

`aiNb.ts` grows:

```ts
/** FUN_1001d66c. One grid; each real city's 2x2 is opened (cost 1, PFLAG_CITY,
 *  coastal bits) and left open; the flood is radius 45, then 60 when nothing was
 *  reachable. Rolls nothing. */
export function aiNeighbourBuild(s: GameState, w: World): void {
  s.nbIdx = blankNbIdx(); s.nbDist = blankNbDist();
  const grid = buildFlagGrid(s, w, { mode: PMODE_GROUND, flags: 0, movers: [], owner: 0, forceAI: true });
  const cc = Math.min(s.cityCount, NB_ROWS);
  for (let ci = 0; ci < cc; ci++) {
    const c = s.cities[ci]!;
    if (c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;
    const coastal = cityIsCoastal(s, w, c.x, c.y);
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        const x = c.x + dx, y = c.y + dy;
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) continue;
        grid[y * MAP_W + x] = 1 | PFLAG_CITY | (coastal ? PFLAG_WATER | PFLAG_PORT : 0);
      }
    const penalty = terrainAt(s, w, c.x, c.y) === T.WATER || terrainAt(s, w, c.x, c.y) === T.SHORE ? 20 : 30;
    let flood = aiFlood(s, w, grid, PMODE_GROUND, 0, 0, true, { x: c.x, y: c.y }, FLOOD_RADIUS);
    if (aiNbPick(s, w, ci, flood) === 0) {
      flood = aiFlood(s, w, grid, PMODE_GROUND, 0, 0, true, { x: c.x, y: c.y }, FLOOD_RADIUS_BIG);
      aiNbPick(s, w, ci, flood);
    }
  }
  s.nbValid = true;
}

export function aiNeighbourEnsure(s: GameState, w: World): void {
  if (!s.nbValid) aiNeighbourBuild(s, w);
}

/** FUN_1000da14: the row verbatim. */
export function aiNeighbours(s: GameState, ci: number): { idx: number[]; dist: number[] } {
  const row = ci * AI_NB;
  return {
    idx: Array.from({ length: AI_NB }, (_, k) => s.nbIdx[row + k]!),
    dist: Array.from({ length: AI_NB }, (_, k) => s.nbDist[row + k]!),
  };
}

/** FUN_10018574: the neutral neighbours as the original filters them. */
export function aiNeutralNeighbours(
  s: GameState, w: World, p: number, ci: number,
): { idx: number[]; dist: number[]; found: number } {
  void w;
  const row = ci * AI_NB;
  const idx = Array<number>(AI_NB).fill(0xff), dist = Array<number>(AI_NB).fill(0);
  const quest = s.ai[p]!.questCity;
  let found = 0;
  for (let k = 0; k < AI_NB; k++) {
    const nb = s.nbIdx[row + k]!;
    if (nb === 0xff || nb === quest) continue;
    const c = s.cities[nb];
    if (!c || c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;
    const owner = c.owner >= 0 && c.owner <= 7 ? c.owner : 0x0f;
    if (owner !== 0x0f) continue;
    if (found === 0 || k < 2 || s.nbDist[row + k]! < 20) { idx[k] = nb; dist[k] = s.nbDist[row + k]!; found++; }
  }
  return { idx, dist, found };
}

/** FUN_1001d27c: the 50 cheapest candidates, then the six-way lopsided pick.
 *  Returns the candidate count (nFound), not the pick count. */
function aiNbPick(s: GameState, w: World, ci: number, flood: Int16Array): number {
  const candIdx = Array<number>(NB_CANDIDATES).fill(-1);
  const candCost = Array<number>(NB_CANDIDATES).fill(0);
  const cc = Math.min(s.cityCount, NB_ROWS);
  const c0 = s.cities[ci]!;
  let nFound = 0;
  for (let k = cc - 1; k >= 0; k--) {
    if (k === ci) continue;
    const ck = s.cities[k]!;
    if (ck.sType >= 2 || terrainAt(s, w, ck.x, ck.y) !== 10) continue;
    const r = aiCityReachCost(flood, ck.x, ck.y, MAP_W, MAP_H);
    if (!r.ok) continue;
    nFound++;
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
```

`ai.ts`'s `aiStep0` begins with `aiNeighbourEnsure(s, w)`; the `aiTurn` sequence
is unchanged otherwise.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all pass. (End Turn's 29-call count is unchanged: no dice.)

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "AI: the city neighbour table"
```

---

### Task 3: Step 7's role 1 rewrite and rolesPassCount

With the table in, `aiStep7` finishes FUN_1001f9e4: role 1 becomes 3 when
`aiNeutralNeighbours` finds one, else 5; and `rolesPassCount` increments when
`ownCities > 0`.

**Files:**
- Modify: `src/engine/ai.ts`
- Modify: `tests/unit/ai.test.ts`

**Interfaces:** `aiStep7` completes. `rolesPassCount` gates nothing yet (its
consumers are later tasks), but the tests pin it.

- [ ] **Step 1: Write the failing tests**

In `tests/unit/ai.test.ts`, a new describe:

```ts
describe('aiStep7 completes FUN_1001f9e4', () => {
  test('role 1 becomes 3 with a neutral neighbour and 5 without; rolesPassCount increments', () => {
    const { w, s } = turn1();
    const t = apply(s, { type: 'endTurn' }, w).state;      // blocks inited, roles tallied once
    const b = t.ai[1]!;
    expect(b.rolesPassCount).toBe(1);
    // a city with a neutral neighbour keeps role 3; an interior one becomes 5.
    // Find both among side 1's cities (Erythea's Sirians hold interior cities).
    const roles: number[] = [];
    for (let ci = 0; ci < t.cityCount; ci++) {
      const c = t.cities[ci]!;
      if (c.owner === 1 && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10) roles.push(b.role[ci]!);
    }
    expect(roles.length).toBeGreaterThan(0);
    expect(roles.every(r => r === 3 || r === 5)).toBe(true);
    // a second End Turn increments again
    const t2 = apply(t, { type: 'endTurn' }, w).state;
    expect(t2.ai[1]!.rolesPassCount).toBe(2);
  });
});
```

Run: `npx vitest run tests/unit/ai.test.ts`
Expected: FAIL (role 1 unchanged, `rolesPassCount` 0).

- [ ] **Step 2: Make it pass**

`aiStep7`, inside `if (b.ownCities !== 0)`:

```ts
    for (let ci = n - 1; ci >= 0; ci--) {
      if (b.role[ci] === 8 && b.enemyUnexplored !== 0 && b.releasedOther < 5 && (b.cflags[ci]! & 2) !== 0)
        b.role[ci] = 11;
      if (b.role[ci] === 1)
        b.role[ci] = aiNeutralNeighbours(s, w, p, ci).found > 0 ? 3 : 5;
    }
    b.rolesPassCount++;
```

(the role-1 line replaces the plan's `FUN_10018574` call; `found > 0` is the
count the original branches on).

- [ ] **Step 3: Run the tests**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all pass. The M4 plan's End Turn tests still pass: no dice changed.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "AI: step 7 classifies role 1 with the neighbour table"
```

---

## Open questions

- **`PathMode.forceAI`** is an internal field; the UI's `pathBuildStack` never
  sets it. If a later task needs a forced-human grid (none does today), extend,
  do not overload.
- The pick's tie behaviour (§ Review Focus 6) is pinned only indirectly by the
  mutual-pair test. If a direct tie test is needed once a consumer exists, add
  it there.
- Consumers (`AIIdealGarrison`, expansion, raids, hidden-map role 2→3, the
  quiet battle) are the next plan, in the port order of
  `warlords2-decompile/docs/ai_port_spec.md` §5, against the PPC.
