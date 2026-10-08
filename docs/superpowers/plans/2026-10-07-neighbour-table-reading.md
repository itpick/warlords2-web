# The city neighbour table — PPC reading (unblocks the rest of M4)

Date: 2026-10-07. This is the reading the M4 plan's Open Questions asked for before
any step that calls `AINeighbours` / `AINeutralNeighbours` is implementable.

Sources: `warlords2-decompile/tools/ppc_decompiled/PPC_0001.c` (FUN_1001d66c,
FUN_1001d27c, FUN_10020d88) and `PPC_0002.c` (FUN_100448e4, FUN_10043e60's flood
shape, FUN_10044110, FUN_10042ee4, FUN_10043248). Cross-check: `main.c` at the
current decompile HEAD's parent (`AINeighbourBuild`, `AINbPick`, `AIFloodRun`,
`AICityReachCost`), which carries the same reading in readable form; the rejected
commits `80c0b12` and `24f7a29` are **not** taken (see §5).

## 1. The tables (FUN_1001d66c)

`_DAT_2c030000` is 100 cities × 6 bytes of neighbour city indices, and `+600` is
100 × 6 bytes of path distances. The web caps city records at 140 (`AI_CITIES`),
so the web table is `nbIdx[140][6]` / `nbDist[140][6]`; the original only ever
fills indices below its 100-city count, so behaviour is identical for the first
100 and 0xFF beyond.

Build clears every cell to `0xFF` and every distance to 0, then:

1. `*(gs+0x110) = 0` — the current player is temporarily set to **0**.
2. `FUN_10044110(0, 1)` — rebuild the path flag grid **as player 0, ground mode,
   no abilities**. The `1` forces the rebuild even if the grid is current. In the
   web this is `buildFlagGrid(s, w, { mode: PMODE_GROUND, flags: 0, movers: [], owner: 0 })`
   — but with one remake difference that matters: the remake's `sPathForceAI` is
   true during the build, so the "neutral city opens for a computer ground stack"
   rule applies **as if the mover were a computer** even though the owner is 0.
   In the web that rule keys off `players[me].human`, so for `owner: 0` the grid
   would treat player 0 as whatever it is. The web's `buildFlagGrid` opens a
   neutral city for a ground stack when `!human`; the original's build opens it
   because `sPathForceAI` is forced. Same result when player 0 is a computer;
   different when player 0 is human. **The port must force the computer rule**
   (the remake's `sPathForceAI`), not pass `owner: 0` and hope.
3. For each real city `ci` in 0..cityCount-1 (the remake's `AICityCount` counts
   ruins/sites too, but `AIIsCity(ci)` — `sType < 2` and corner terrain 10 —
   skips them):
   - Save the city's owner; **temporarily write owner 0 into the city record**,
     and patch the four tiles of the city's 2×2 on the map view: owner nibble ← 0.
   - Open the 2×2 in the flag grid: each of the four tiles becomes
     `cost 1 | PFLAG_CITY | (coastal ? PFLAG_WATER | PFLAG_PORT : 0)`
     (`CityIsCoastal` = the ring around the 2×2 holds a bridge/water/shore tile).
     **The tiles stay open after the flood** — this is the remake's documented
     behaviour ("each city is then opened in the grid and left open"), which is
     what lets a later city's flood path *through* cities already processed.
   - `PathSetPenalty(cx, cy, cx, cy)` — the destination equals the source, so the
     penalty is 20 when the corner is water/shore, else 30/10 by the squared
     distance rule... actually with `(0,0)` delta: `ddx*ddx + ddy*ddy = 0 < 100`,
     so **penalty 30**, replaced by **20** when the corner tile is water or shore.
     (Penalty only affects land→water landing steps, which the ring cost of a
     coastal city sees.)
   - `FUN_100448e4(0x2d, cx, cy, 1, 0)` — the flood: ground mode, no flags, from
     the city's corner, Chebyshev radius **45**. Then `FUN_1001d27c(ci, ...)` picks
     the neighbours. If it found **0**, reflood with radius **60** and pick again.
   - Restore the city's owner and the four map tiles' owner nibbles.
4. `FUN_1004099c(100)` (progress bar), and restore `gs+0x110`.

## 2. The flood (FUN_100448e4 → FUN_10043e60's flood path)

The flood is Dijkstra from `(sx, sy)` over the flag grid:

- Cost array cleared to **−1** (unlabelled).
- Blocked cells get 30001 by the same rules as `pathSearch` attempt 0: ground
  blocks cost-0 tiles; the fog rule does **not** apply (owner 0 forced-computer,
  and the original checks `gs+0xd0+p*2 == 0` → human only; player 0 forced means
  fog is off for the build).
- The source cell is labelled **0** (not 1!) and pushed into a plain FIFO queue.
- Each popped cell within Chebyshev `radius` of the source expands its 8
  neighbours: `c = PathRelaxCost(cur, nbr, nbrIsSrc=false)`; skip when −1;
  `nv = v + c`; label when `g < 0 || nv < g` (label-correcting; a cell can be
  re-queued). **Note the flood's relax is called with `nbrIsSrc = false` always**
  — the source is pre-labelled 0, so the "src tile costs 1 if reachable" special
  case in `relaxCost` never fires here.
- Cells beyond the radius are still *labelled* if they were reached before the
  pop check — no: the check `if (cx - sx > radius || ...) continue;` happens
  before expansion, so a cell outside the radius is popped but not expanded. Its
  own label exists (it was set by a neighbour inside), so ring reads see it.

This is the web's `pathSearch` shape but not its code: the web's search is
destination-rooted with the two-attempt bbox and the "two passes after reached"
stop. The flood is a plain radius-bounded Dijkstra. **The port adds a flood
function next to `pathSearch`, sharing `relaxCost`**, rather than warping
`pathSearch` to fit.

`PathRelaxCost` differences from the web's `relaxCost`: the port's `nbrIsSrc`
parameter exists in the PPC too (FUN_10043248's `param_5`-shaped test is the
`local_2e` source check), and the flood passes false. The web's version is
already faithful; the flood reuses it.

## 3. The reach cost (FUN_10020d88) and the pick (FUN_1001d27c)

`AICityReachCost(k, big, *ok)` — the remake's name for FUN_10020d88 — reads the
flood cost of a **fixed ring walk** around city k's top-left tile:
directions `{N, E, E, S, S, S, W, W, W, N, N, N}` (PEF 0xae00, 13 entries with
the −1 terminator). Starting at the corner `(kx, ky)`, it walks that direction
list, and on each of the 12 tiles takes the flood cost if it is labelled and not
blocked. The minimum wins; `ok` is true when any tile was labelled. Cap **100**
(ring walk only; the `big` variant's 1000 is used elsewhere, not in the pick).
The walk **breaks** when a step leaves the map (`FUN_10017170` fails), so a city
at an edge reads a partial ring.

`AINbPick(ci)` (FUN_1001d27c) then:

1. **Candidates**: walk all real cities `k` from **last down to 0** (the PPC loops
   `sVar8 = cityCount; do { sVar8--; } while`), skipping `k == ci` and non-cities.
   Reach cost with cap 100; skip when nothing was labelled (`local_9e == -1`).
   `nFound` counts every candidate seen (this is the return value).
   Keep the **50 cheapest** in a 50-slot array: the first free slot takes it;
   otherwise the **costliest** slot is replaced when the new cost is strictly
   lower. `candCost` is a **byte** — costs ≥ 256 cannot occur (cap 100).
2. **Pick 6** (`AI_NB = 6`) from the 50: repeatedly take the candidate with the
   lowest adjusted value `v`, walking the 50 from **i = 49 down to 0** with
   strict `<` (so the lowest index among ties wins, because the walk starts at
   the high end and only replaces on strictly lower). The adjustment: `v = cost + 50`
   when the candidate is lopsided vs. the query city —
   `(nx < cx && cntW > 2) || (cx < nx && cntE > 2) || (ny < cy && cntN > 2) ||
   (cy < ny && cntS > 2)` — where the counts are how many already-picked
   neighbours sit west/east/north/south of the query city. This spreads the six
   around the city. Ties in `v` keep the first walked (highest index).
   Wait — the walk is `for (i = 49; i >= 0; i--)` and replaces on `v < bestV`,
   so the **lowest index** among equal `v`s is chosen last and wins. Verify in
   the port test with a tie case.
3. Write `nbIdx[ci][pickN] = k` (byte) and `nbDist[ci][pickN] = cost` (byte), and
   bump the directional counts. Stop after 6 or when no candidate remains.
4. Return `nFound` — the **candidate count**, not the pick count. The build
   refloods at radius 60 when this is 0.

`FUN_10017170` is the map-walk validity check ("the walk ends at the map edge");
in the web this is simply "the next ring tile is on the map".

## 4. The consumers

- `AINeighbours(ci, outIdx, outDist)` (FUN_1000da14): ensure built, then copy the
  row verbatim.
- `AINeutralNeighbours(ci, outIdx, outDist)` (FUN_10018574): copies only the
  entries that pass: index not 0xFF and not the quest city, the neighbour is a
  real city, its owner (mapped outside 0..7 → 0x0F) is 0x0F, **and**
  (`found == 0 || i < 2 || dist < 20`). `found` counts what was copied. The
  three-clause keep rule is exactly the original's first-found / first-two-slots /
  distance-below-20.
- `AINeighbourEnsure` (FUN_1000c7b4): build once, then never again (the web adds
  `nbValid` to the AIBlock-free module state — but the web's engine is pure and
  `apply` never mutates its input, so **the table must live on GameState** like
  `pathCache` does, rebuilt by the AI turn's step 0 the way `FUN_1000c7b4` is
  called from the dispatcher; the M4 plan's step 0 already calls it).

Determinism: the build rolls nothing, so adding it to step 0 changes no dice
counts.

## 5. Relation to the rejected decompile commits

- `24f7a29` ("neighbour grid built once and left open") is the commit that made
  `AINeighbourBuild` keep the opened cities open and reuse one grid. The PPC
  reading (§1 step 3) confirms that behaviour is the **original's**: one grid,
  each city opened and left open. The M4 plan rejects the *commit* as a source,
  not the behaviour; the behaviour is re-derived here from the PPC directly.
- `80c0b12` (neighbour grid + path changes) is likewise re-derived, not copied.

## 6. Port shape (for the tasks that follow)

```
src/engine/aiNb.ts    the table: GameState.nbIdx / nbDist (number[][] as
                      flat Uint8-like arrays), aiNeighbourBuild(s, w),
                      aiNeighbours(s, ci, out), aiNeutralNeighbours(s, w, p, ci, out),
                      the flood (reusing move.ts's relaxCost), AICityReachCost,
                      AINbPick. Pure; cites FUN_1001d66c / FUN_1001d27c /
                      FUN_10020d88 / FUN_100448e4.
src/engine/state.ts   nbIdx: number[]; nbDist: number[] (140*6 each, 0xFF / 0),
                      nbValid: boolean; save.ts blanks for old saves.
src/engine/ai.ts      aiStep0 calls aiNeighbourEnsure (FUN_1000c7b4's call site).
```

Consumers then unblock: step 7's role 1 → 3/5 rewrite (with `rolesPassCount`),
`AIIdealGarrison`, expansion (step 9), raids, hidden-map role 2→3, and everything
downstream of `AINeighbours`.
