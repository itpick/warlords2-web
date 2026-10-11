# Video comparison — web vs original vs remake (11 Oct 2026)

Captures compared (all 1024x768):
- `orig_fullgame.mp4` (decompile repo): the original, full game to victory, 3.6 h, no audio
- `endturns_12_orig/remake.mp4`: the same 12-round script through both (the remake's is a
  static-frame slideshow: recorded before the animated AI turns landed)
- `web-fullgame.mp4` (web): 40 rounds at the original's pacing, sound verified, AI cities 7→47

## Finding 1 — the web's AIs stall in the mid game (the record cap)

The web's own capture log: AI armies climb 14 → 62 by round 15, then freeze at 62-65 for the
last 25 rounds; cities freeze at 47; battles freeze at 47. The cause is known and documented in
the movement ledger: the army-record table holds 100 records, shared with the human's and the
neutral garrisons' ~35 — the computers hit the cap and can no longer produce or split stacks.
The original keeps a 1000-unit capacity (the remake's commit 80c0b12 raised its table; the
web's `s.armies` cap is the 100-record model).

**Fix**: raise the web's army-record table to 1000 with the remake's save v11 layout (records
outside the game state), or the per-unit model the ledger recommends. Until then the AIs play
a strong opening and then go passive — matching "at 100 they mostly stall" in the experiment.

## Finding 2 — everything before the stall matches the original's shape

- The expansion curve (7 → 47 cities over 29 rounds, battles tracking captures) matches the
  original's aggressive early expansion documented in the decompile's replay logs.
- 47 battle windows with the sounds, the WAR intros, the banners and the turn-strip highlights
  all present in the video.
- The web's pacing at the original speed is ~21 s/round vs the original's ~46 s/round — the
  original's longer AI-turn pauses (its `AISetProgress` holds) are shorter in the web; a
  presentation-speed choice, not a rules difference.

## Finding 3 — the comparison set's gaps (recording, not game)

- The original's recording has no audio (a re-record through the devloop's audio tap would fix).
- The remake's 12-round video predates the animated AI turns (a static slideshow); a new
  recording would compare better. The freeze-under-recording-load workarounds are documented
  in docs/2026-10-10-recordings.md.

## Priority

1. The 1000-record capacity — **DONE (11 Oct 2026)**. The web's table is `MAX_ARMIES = 1000`
   (src/engine/state.ts; every producer guards it, every walker reads `s.armies` clamped to it),
   the M4 plan's rejection of commit `80c0b12` is superseded (see the movement ledger's
   divergence 1), and the soak in tests/unit/armycap.test.ts confirms the acceptance criterion:
   at round 33 the computer sides hold **77 cities and 584 armies** with the game still running
   (the old capture froze at 47 cities and 62-65 armies from round 15). The old saves decode
   unchanged (JSON; the records array just rides along), and the per-move whole-table clone in
   the AI's aiShow events went with the raise: an 800-record computer turn costs ~0.5 s
   (it was ~5.4 s with the clone). Priorities 2 and 3 (the re-records) are still open.
2. Re-record the web's capture after it — expect cities to pass 47 and keep climbing.
3. Optional: an original re-record with sound, a remake re-record at the current build.

---

# Same-seed three-way run — original vs remake vs web, seed 12345 (11 Oct 2026)

The definitive same-seed fidelity pass: all three engines playing the **Erythea Campaign** with
the launch seed pinned at **12345** and the same scripted input (the devloop's
`endturns_12.json` for the emulators; the record harness's own scripted flow for the web), 12
End-Turn rounds.

## Method

- **Original**: `tools/patch_orig_seed.py 12345` (patches `FUN_1005f32c`'s `GetDateTime` seed in
  a copy of the app), staged and launched on bridge :3200 (`relaunch_seeded.sh`'s staging recipe).
- **Remake**: `make PLATFORM=powerpc FIXED_SEED=12345 AI_TRACE=1` + `MakePEF` + the app assembly
  (push_remake.sh's exact chain), staged and launched on bridge :3201. The `AI_TRACE=1` build
  dumps `aitrace4_r<n>.txt` per round to The Outside World:Uploads; the pulled r2–r5 pass
  `tools/ai_trace_checks.py` (the economy ledger holds on every side).
- **Web**: `?seed=12345`; the lockstep harness `tests/e2e/lockstep.spec.ts` (new) drives 12
  rounds at fast speed and dumps the engine's AI-trace records (the new
  `src/engine/aiTrace.ts`, a line-exact mirror of the C's `WL2TraceAITurn` record format, emitted
  as an optional `trace` field on `turnBegins` / `aiTurnEnd` and hooked out via `__wl.flow.onAiTrace`).
  The video harness ran with `WL_SEED=12345 WL_SPEED=original WL_ROUNDS=12` →
  `videos/web-seed12345-12r.mp4` (479.6 s, 1024x768, video+audio, 44 battles, 56 AI turns,
  AI cities 7 → 49, AI armies 14 → 111).
- **Verification was numeric throughout** (no image viewing): `pixdiff`-style pixel counts over
  the info-panel rect (797,362)-(1021,486), per-cell ink counts, and the text traces.

## Seed pins (verified)

- Original: the patched copy's `randSeed` is fixed at 12345 (0x3039) — patch tool output.
- Remake: `aitrace4_r2..r5`'s `SEED` fields all descend from the 12345 stream
  (the r2 boundary seed is 1850 `Random()` calls from 12345; both emulators' shots are
  pixel-identical wherever the UI is static — the game-setup screen diffs 0.00 %).
- Web: the lockstep trace's `SEED` fields descend from 12345 (turn-1 records are 1457–1854
  calls in; `__wl.rng`/`rngCalls` logged per round: 1854 → 13646 over 12 rounds).

## Panel diff, remake vs original (the info panel per round, 224x124 px, |dRGB| > 40)

The four number cells (cities/gold/income/upkeep, rows y376–402 and y432–458) and the stack
list were counted separately. The number cells are the same-seed fidelity signal; the stack
list and the frame edges carry UI noise.

| round | number cells (px of 5 632) | note |
|---|---|---|
| setup | 0 | the game-setup screen is pixel-exact |
| t2 banner | 0 | identical |
| t3 banner | 0 | identical |
| t4 banner | 0 | identical |
| t5 banner | 0 | identical |
| t6 banner | 0 | identical |
| t7 banner | 0 | identical |
| t8 banner | 0 | identical |
| t9 banner | 0 | identical |
| t10 banner | 0 | identical |
| t11 banner | 0 | identical |
| t12 banner | 0 | identical |
| t3/t4/t5/t8/t11 armies | 0–3 | antialiasing noise only |
| map / t2 / t6 / t7 / t9 armies | ~3 100 | the remake's panel was mid-redraw (its gold/income/upkeep cells empty at the shot instant); the cities number matched (ink 154 vs 152) |
| t10 / t12 armies | ~5 000–5 900 | a window overlapped the remake's panel at the shot instant (the cell region shows another dialog's texture); not a numbers mismatch |

**Verdict**: wherever both panels are fully drawn, the same-seed info panels agree to 0–3 px of
5 632 (≤ 0.05 %) — the gold/income/upkeep/cities numbers are identical for all 12 rounds.

## Lockstep, web vs remake (the AI traces)

The C's per-round files hold one world snapshot per round (taken at the round boundary, all
seven AI sides with the same `SEED`); the web's mirror dumps one record per side at the end of
that side's turn. Matched phases: the web's end-of-round-t state (its side-7 dump) vs the C's
boundary-(t+1) snapshot.

- **Rounds 1–2: full agreement.** All 80 city owners identical (0 diffs), the whole gold stream
  identical per side (e.g. side 2: 177 → 204 → 231 on both engines), incomes/upkeeps identical.
- **Round 3: the first game-state divergence** — 3 of 80 city owners:
  - city 7: the C's side 7 (Lich King) captured it during round 3; the web's during round 4.
  - cities 64/65 (a neutral pair): the C's side 1 captured 65, the web's side 1 captured 64.
- **Round 4**: 8 of 80 owners differ (the divergence propagates).

**The first trace-level divergence is earlier and structural**: at the end of round 1 the C's
side-3 garrison record at Ussyrus holds **two units** (LI + the free turn-1 hero merged into
one record, types `7,28`), while the web holds the hero as its own record (`7,255` + a separate
type-28 record). This is `main.c` `AIRegroup`'s four-units-per-record repack (documented in the
movement ledger's divergence 2 as a deliberate remake-vs-original modelling choice — the web's
records are the original's units). The differing record layout feeds the AI chooser different
stack shapes, and the RNG streams drift apart in call count (round 1: the web is 4 calls ahead;
round 2: 37; by round 3 the visible state diverges). The sub-roll source of the capture flip
(cities 64/65) would need a per-call trace on both engines — out of scope for this pass.

**No web fix was needed**: the divergence is the documented records-are-units modelling choice,
not a bug. The web's 813 unit tests stayed green throughout (the `trace` event field is optional
and stripped by the new `stripTrace` helper in `tests/util/game.ts`).

## The three videos

- `.devloop/movies/endturns_12_orig.mp4` (decompile repo) — the original, 405 s.
- `.devloop/movies/endturns_12_remake.mp4` (decompile repo) — the remake, 536 s (its recorder
  tail runs past t12; the banner shot mtimes matched the original's to ±1 s: t2 +26 s →
  t12 +394 s from rec start on both).
- `videos/web-seed12345-12r.mp4` (web repo) — the web at the original's pacing, 479.6 s;
  round n's completion at 20/33/66/99/139/153/181/226/270/348/407/480 s (log.txt).
- Side-by-side of the emulators: `.devloop/movies/endturns_12_sbs.mp4`.

## Commits (local only)

- warlords2-decompile: `tools/paneldump.py` (the panel digits as text, for numeric verification).
- warlords2-web: `src/engine/aiTrace.ts` + the trace event field + `tests/e2e/lockstep.spec.ts`
  + `lockstep.config.ts` + the doc's same-seed section.
