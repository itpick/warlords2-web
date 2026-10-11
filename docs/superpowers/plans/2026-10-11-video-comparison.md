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
