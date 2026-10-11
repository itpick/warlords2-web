# M4 continuation: the computer sides move — progress ledger

**Status:** Working. `aiTurn` (src/engine/ai.ts) now runs all of `ExecuteAITurn`'s steps in the
dispatcher's order (PPC `FUN_1000c9c8` .. `FUN_1000d808`, checked against the PPC step functions
`FUN_1000cafc` .. `FUN_1000d2e8`: same calls, same `FUN_1004039c` progress values), the computer
sides' stacks move, fight and capture with the human's battle engine, and the screen shows each
move as `AIShowStack` / `AIAnimateStep` do. Branch `wip/ai-move`. Where `main.c` and the PPC
disagree the PPC wins; the places checked against the PPC are marked **PPC** below, the rest are
ports of `main.c` (lines ~26700-31690) not yet re-read against the PPC.

**Goal (user):** computer-controlled players move their armies on their turns.

## Architecture

- `src/engine/ai.ts` — the dispatcher `aiTurn` (events: `aiTurn`, `aiProgress` x17, the moves,
  the battles, `aiTurnEnd`) and the earlier helpers (block, roles, production scorers, garrison
  helpers, hero picks). New here: `aiStepHiddenRoles`, `aiRolesNoNeutral`, `aiStepHeroCitiesFull`,
  `aiStepProductionFull`; `aiSetProduction` / the buys write the vector word.
- `src/engine/aiMove.ts` — `aiMoveStack` (main.c `AIMoveStack`, PPC `FUN_10018180` ->
  `FUN_10017cb4`), the tag/untag of the moving stack (`AITagStack` / `AIUntagStack`: the record's
  group byte `0xA1`), the battle on the way (result 3: `FUN_100180d0`; result 5: `FUN_10017ddc` with
  the odds gate `FUN_1001f48c` / `FUN_1001f220`), `aiAfterBattle`, `aiCaptureFollowUp`
  (`FUN_10012324`), the ruin search on arrival, and `aiShowStack` (the `aiShow` event).
- `src/engine/aiBattle.ts` — `aiWinEstimate` (`FUN_1001eff8`: the battle engine's own rounds on
  copies, `winSamples` times), `aiBattleGather`, `aiFloodForStack` (`FUN_100448e4`), `aiReach`.
- `src/engine/attack.ts` — `computerAttack` (the computer's `FUN_10030490` through the shared
  `fight`), `breakTreaty` (`FUN_100300e8`), `aiBattleMemory` (`FUN_1000dc4c`, now after every battle,
  the human's too).
- `src/engine/aiExec.ts` — `aiStepExecute` (**PPC** `FUN_10013484`), `nextOrdered` (`FUN_1005619c`),
  `stackGroup` (`FUN_10055c64`), `continueCapture` (`FUN_10013150`), `aiStepRedispatch`
  (`FUN_1001497c` / `FUN_10014bcc`), `redispatch` (`FUN_100145c8`), `pickCityForStack` (`FUN_100143b8`).
- `src/engine/aiExpand.ts` — `aiGarrisonCity` (`FUN_10010b30` complete, placement **PPC**),
  `aiStepGarrisons` (`FUN_100114d4`), `aiStepExpand` / `expandPass` / `expandCity` / `expandStack` /
  `releasePool` (**PPC** `FUN_1001aa9c` / `FUN_1001a864` / `FUN_10018b14` / `FUN_10018800`;
  `FUN_1001a470`).
- `src/engine/aiRoam.ts` — free roam (`FUN_1001a348`, `FUN_1001a12c`, `FUN_10019174`,
  `FUN_10019718`, `FUN_10019a40`, `FUN_10019e00`, `FUN_10019f14`), `aiStepRelease` (`FUN_10013774`),
  `aiExpedition` / `aiStepExpeditions` (`FUN_10013d0c` / `FUN_10014214`), `aiSearchSite`
  (`FUN_10013a10`) with the guardian (`FUN_1005310c`), the reward and the computer's sage
  (`FUN_100126a4`, `FUN_1001241c`).
- `src/engine/aiFront.ts` — fronts (`FUN_1000de24` .. `FUN_1001d014`, `FUN_1000f410`), raids
  (`FUN_10012cc8` / `FUN_10013040`), pillage / sack / raze (`FUN_1001b8e0` / `FUN_1001ba60` /
  `FUN_1001bbf0`), feeders and classes (`FUN_1000f708`, `FUN_1000f7bc`, `FUN_1001fcc0`), vectoring
  (`FUN_1001e564`, `FUN_1000d6a0`).
- `src/engine/aiDiplo.ts` — `aiPickTargetPlayer` (`FUN_1000df58`), `aiStepDiplomacy` (`FUN_10011804`).
- `src/engine/aiHeroes.ts` — `aiStepHeroes` (`FUN_100164e4` and callees), `aiHeroOffer`
  (`FUN_10032a24` / `FUN_1000db10`, from turn 2, at the side's start of turn like the turn-1 hero).
- `src/engine/aiRecords.ts` — splitting records (`AISplitSlots`, `AISeparateUnits`; unit lists by
  object identity, as `sAITrack` follows `RemoveArmy`), the hero the hero step follows.
- `src/engine/turnstart.ts` — vectoring transit (`ProcessVectorTransit`, PPC `FUN_1004a854`), the
  vectored city's unit off the map; the done / stuck bits cleared at turn start (**PPC**
  `FUN_100558f8`).
- `src/ui/game/flow.ts` — the computer turn on screen: `aiStart` (strip at 5), `aiProgress`,
  `aiShow` (the halo on the shown stack over the armies as they stood, `RevealTile`, 1 tick),
  `aiStep` (one tile, 1 tick), `aiBattle` ("you are being attacked" 15 ticks, the battle window,
  closing itself 50 ticks after the result), `aiEnd` (strip at 100, the 105 / 60 tick hold).
  `GameController.drawState` steps the shown stack over the `aiShow` snapshot.

## Ported (dispatcher order)

| Step | PPC | Function | Notes |
|---|---|---|---|
| prelude | `FUN_10020ae8` | `initAIBlock`, `ensureAIOrig`, `syncAIOrders`, `AITurnTotals` | totals moved to main.c's place (before the steps) |
| hero offer | `FUN_10032a24` | `aiTurnOneHero` -> `aiHeroOffer` | turn 1 free hero (earlier work); later turns the paid offer with `FUN_1000db10`'s city, at the start of turn |
| 0 | `FUN_1000c9c8` | `aiStep0` | earlier work |
| 1 | `FUN_1000cafc` | `aiStepDiplomacy`, `aiStepHeroes` | quests not modelled (no quest city, no quest stack) |
| 2 | `FUN_1000cb54` | `aiStepRelease` (hidden map) | |
| 3 | `FUN_1000cbb8` | `aiStepExpeditions` | |
| 4 | `FUN_1000cc08` | `aiStepAttackGroups` | fronts, field attacks, raze / sack / pillage policy |
| 5, 10 | `FUN_1000cc58` | `aiStepExecute` | **PPC** |
| 6, 16 | `FUN_1000cca8` / `FUN_1000d334` | `aiStepRedispatch` | |
| 7 | `FUN_1000ccf8` | `aiStep7` | earlier work |
| 8 | `FUN_1000cd54` | `aiStepGarrisons` | placement **PPC** |
| 9 | `FUN_1000cda4` | `aiStepExpand` | **PPC** |
| 11 | `FUN_1000ce44` | `aiStepRaids` | |
| 12 | `FUN_1000ce88` | `aiStepHiddenRoles` | |
| 13 | `FUN_1000ced8` | `aiStepOpenFront` | |
| 14 | `FUN_1000cf28` | `aiStepHeroCitiesFull` | the expedition is sent (earlier: role 13 only) |
| 15 | `FUN_1000d2e8` | `aiStepBuyProduction` | earlier work; vector off |
| 17 | `FUN_1000d654` | `aiStepProductionFull` | feeders, `AIRolesNoNeutral`, the per-city choice |
| 18 | `FUN_1000d7bc` | `aiStepVectoring` | feeders vector to the staging city |
| 19 | `FUN_1000d808` | `syncAIOrders`, `notorietyOnStanceDrop` | |

## Known divergences

1. **The 100-record table — LIFTED (11 Oct 2026, superseding the M4 rejection).** The M4 plan's
   "the record table stays 100; commit `80c0b12` (1000 records) rejected" is superseded by the
   owner's decision: raising the cap IS the fix for the mid-game stall. The web's table is now
   `MAX_ARMIES = 1000` records (src/engine/state.ts, the remake's `80c0b12`), and every walker,
   gather, garrison collector, nearest-enemy scan and producer reads the table instead of the
   M3-era 100. The PPC's unit table is 1000 units (`FUN_10021434`). The old divergence text:
   on Erythea with eight sides the table filled around turn 8-10; from then on no city produced
   (`FUN_1004a350` found no record), the fronts' staging cities stopped filling and the computer
   sides mostly stood still — the AI itself was not the limit; the cap was. The uncommitted
   1000-record experiment (Erythea, the human passing, sides 1-2 only) is now the shipped
   behaviour; see docs/superpowers/plans/2026-10-11-video-comparison.md Priority 1 for the soak
   numbers (round 33: 77 AI cities, 584 AI armies, growth past the old 47/65 freeze).
2. **Records are units.** `main.c`'s `AIRegroup` repacks a garrison four units to a record (which
   merges a computer's hero into its garrison's record). The replica's records are the original's
   units, so the placement moves each record to its quadrant tile as `FUN_10010b30` writes each
   unit's tile; a record bound for two tiles is split.
3. **The order word.** The original keeps the AI's type / target / front / flags in the unit's
   status word (`unit+0xC`); the replica keeps them in `aiOrders` beside the record. The done
   (0x200) and stuck (0x40) bits clear with the status word at the side's turn start (PPC
   `FUN_100558f8`); `main.c` keeps its `AIO_STUCK` forever. The `FUN_1005619c` reference is the
   side's Next Group reference (`players[p].nextRef`, the capital at turn start), not `main.c`'s
   single `sAILastX/Y`. The temple blessing bits are the status word's 2 / 4 / 8 / 0x10 (PPC
   `FUN_10052900` / `FUN_10015980`), kept in the same order flags (main.c: ext+0x3500).
4. **Not modelled:** the Begin Game set-up of all eight AI blocks (PPC `FUN_1005a6ac` ->
   `FUN_1000c67c`, sides 7..0 with their personality dice right after the helmet die): ported on
   `backup/ai-todos-with-blocks` but left out, because its 24 early dice shift the hidden-site
   rolls and `full_t1_t3 drag_test.minidrag_end` then shows a hidden site where the original's shot
   has a ruin (0.19 % against a 0.067 % limit) - the user decides; the blocks still start at each
   side's first computer turn (main.c). The human's boats (the human's move still stops before
   boarding), the human's quest (no Quest button, View 4110 / 4200), the History windows, the
   game-won flag gs+0x15c and the Offer of Peace (View 4500), the diplomacy convergence
   `FUN_10027150` (`TODO(M4)` in turnstart: proposed War / Peace never becomes effective), the hero
   name-slot tables (gs+0x224..0x5e4), Plant Flag (`FUN_10033e7c`: nothing plants the Standard yet,
   so the -2 vector cannot be reached in play).
5. **The battle on a path.** The attackers fight from their own tile and only a win advances them
   (the human's established `FUN_1002d3ac` reading); `main.c` moves the stack onto the tile first.
   The attack's cost is the human's max(2, terrain cost) (`main.c` reads a stale `sAttackCost`).
6. **Display conditions.** A computer battle is shown when a human defends or the moves are shown
   (no Hidden Map): `main.c`'s rule. The PPC (`FUN_10030490`) shows it when gs+0x15a (set per
   side at `FUN_100651cc`) or a human defends, and with one human and Hidden Map only on tiles that
   human has explored. Fast speed (a dev mode) shows only a human defender's battle and waits for
   nothing. The `aiShow` snapshot carries armies and city owners only (a raze's tiles show at the
   next turn).
7. **Re-read against the PPC (feat/ai-todos):** fronts, raids, pillage / sack / raze, feeders and
   vectoring (`aiFront.ts`; fixed: slot stats per city, the raze's next city, the field attack's
   tile stamp, the front opening), roaming and redispatch (`aiRoam.ts`, `aiExec.ts`; fixed: roads on
   the frontier, the owner nibble, the tile's searched bit, an embarked roamer's temple bit),
   diplomacy (`aiDiplo.ts`: matches) and the hero step's callees (`aiHeroes.ts`: the quest temple).
   Still from `main.c`: the win estimate's sample count and the flood penalty; the flood's path
   mode and the stack MP are taken from the lead record (the PPC reads globals the last
   `FUN_10041de8` / `FUN_1001ed3c` left). The battle itself: both `FUN_1002d93c` and
   `FUN_10030490` call `FUN_1002d3ac` before the rounds (divergence 5 is unchanged).
8. **Ported on feat/ai-todos:** boats on the computer's paths (`FUN_100171d4`'s tail,
   `FUN_10017c28`, result 2), the stuck mark on a result-2 move (`FUN_10018180` case 2 ->
   `FUN_100562e0`), the computer's quests (`src/engine/quests.ts`: `FUN_1004b11c(1)`,
   `FUN_1004e384`, `FUN_1004dc94` / `FUN_1004e0f4`, `FUN_10015324`, `FUN_10012a8c`), the dominance
   gate on hero offers (`FUN_1003d094` / `FUN_10032a24`), `AISetupZones` (`FUN_1001db60` at Begin
   Game), a stranger's unit in a computer's city disbanded (`FUN_10010b30`), the Standard's -2
   vectoring (`FUN_1004a5f0`, `FUN_10034074`, `FUN_10034130`, `FUN_1001e564`), the history lines and
   round records (`src/engine/history.ts`: `FUN_10038c60`, `FUN_10038890`), `FUN_10064850` (a
   redraw only). The computer's steal-gold quest cannot complete: its pillage / sack
   (`FUN_1001b8e0` / `FUN_1001ba60`) never call `FUN_1004e384(1)`, as in the PPC.

## Tests

- `tests/unit/aibattle.test.ts` — the computer's battle, treaty break, battle memory, estimate,
  gather, flood, the battle units after removals.
- `tests/unit/aisteps.test.ts` — the move and its battles, the shown events, the odds gate,
  execute, garrison placement, expansion, redispatch, fronts, raids, spoils, diplomacy, heroes and
  the paid offer, roaming, the ruin search, records, the dispatcher's progress values, vectoring.
- `tests/unit/aiturn.test.ts` — Erythea, ten rounds (Knights): armies move, neutral cities are
  taken with battles, every computer turn's events, state consistency; Intermediate (Lords,
  Warlords, Diplomacy) 15 rounds; Advanced (Hidden Map) shows nothing and still moves.
- `tests/unit/aiflow.test.ts` — the screen: the halo on computer stacks only, in view, 1 tick per
  shown stack and tile, the battle window closing itself, fast speed.
- `tests/e2e/aimove.spec.ts` — the browser: five fast End Turns move the computer armies and take
  cities; at the original pacing the shown stack is a computer's, in view.
- `tests/unit/aiboats.test.ts`, `quests.test.ts`, `dominance.test.ts`, `history.test.ts`,
  `aifront.test.ts`, `airoam.test.ts`; `tests/e2e/aimove.spec.ts` also finds a computer boat in a
  fast seed-2 game.
- The End Turn Random() count on turn 1 is now 323 (`END_TURN_T1_CALLS`: 313 before the zones'
  dice; 29 with the prelude-only stub): a ratchet of this replica, not a count from the original.

## Open questions

- (Answered) The PPC runs the computer's hero offer in `FUN_100651cc`'s start of turn, before
  the level-ups (`FUN_10033b4c`), income (`FUN_10064e84`) and production (`FUN_1004a854`):
  `FUN_10032a24` then `FUN_10033548`, as this port does; `main.c` runs it inside `ExecuteAITurn`.
- `FUN_10018180`'s result switch (jump table at 0x100184c0) is read from `main.c`'s disassembly
  note; Ghidra's listing stops at it.
- (Resolved 11 Oct 2026) The record cap (divergence 1): lifted to `MAX_ARMIES` = 1000.
