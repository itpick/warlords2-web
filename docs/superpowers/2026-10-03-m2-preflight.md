# Pre-flight scan: M2 map and turn flow (18 tasks)

Plan: docs/superpowers/plans/2026-10-03-m2-map-turn-flow.md. Spec: docs/superpowers/specs/2026-10-02-warlords2-web-design.md.
Checked against the current code (main @ fb8b75a, M1 merged), the assets, the original's resource forks, the step scripts in
`$DEC/tools/infinitemac/devloop/scripts/` and `$DEC/src/main.c` where a test depends on remake behaviour.

Verified while scanning (no problem): Erythea SCN/MAP/RD sizes 12001/34944/17472; DAT 30000 = 1798 B, DAT 30020 = 1200 B;
crsr 1000-1012 all present; DAT 30010-30017 and DAT 1011 present; every PICT/cicn the UI tasks name is in the manifest
(1001-1008, 1012, 3100, 3200/3201, 3300, 10004, 30010/30011, 30021-30024, 30030-30037; cicn 1000-1020, 2000-2025, 3300-3303, 3310);
Heroes menu = id 6 with commands 1600-1603 (Plant Flag/Search shifted); viewport maths (Mirea -> origin (3072,0); script clicks ->
(86,8), (86,11), (89,11)); turn-1 MP walk 14 -> 11 -> 6 -> 1 with TERRAIN_COST; button commands Path and Delete both 0x57C
(main.c HandleMouseDown, as the plan says); setProduction costs nothing (main.c:22839, 23754); rng expectations (rnd(1,100)=7,
rollDie=8); test counts in Tasks 1, 5, 8, 11, 12, 13, 14, 17. Neither replay script sets production, so slot jitter never reaches
a compared shot.

Problem ids (P1..P29) refer to the list at the end, which gives each one's ruling.

## A. Task pairs sharing a file or interface

| Tasks | Shared file / interface | Producer gives | Consumer uses | Agree? |
|---|---|---|---|---|
| 1 ↔ 6 | `tools/convert.py`, `tools/test_convert.py`, manifest | 1: `main(argv)` sets global `OUT` from `--out` / `$WL2_ASSETS_OUT`; temp `A`; `test_output_equals_committed_assets` | 6: `write_bin`/`cursors` write under `OUT`; manifest keys `bin`, `scenarioDirs`, `cursors`; extends the equality test | yes |
| 1 ↔ 18 | `npm run test:tools` | 1: script in package.json | 18 Step 6 runs it | yes |
| 2 ↔ 3 | `src/ui/app.ts`, `src/main.ts` | 2: `this.port = makeGamePort(a)`; `loadAssets(BASE_URL+'assets')` | 3: rewrites App around `WindowManager`; rewrites pointer/key handlers | yes (3 must keep 2's lines) |
| 2 ↔ 4, 5, 11-17 | `makeGamePort(a, w?, h?)`, `presentRgba(p, lut, area?)` | 2 | 4/5 tests call `makeGamePort(testAssets())`, `presentRgba(p, displayLut())`; 11 gamescreen builds a 1024×768 game port | yes |
| 2 ↔ harness | `tests/util/harness.ts setupHarness` | 2: `makeGamePort(assets, w, h)` + `clip`, `presentRgba(port, lut)` | M1 golden tests through `setupHarness`/`screenHarness` | yes |
| 3 ↔ 4 | `MouseEv`, `KeyEv`, App routing | 3: `App.mouseDown/Move/Up(e)`, `key(e)` forward to `wm` | 4: App offers presses to `MenuTracker` first; `keyEquivalent(e: KeyEv)` | yes |
| 3 ↔ 7 | `src/ui/setup.ts`, `tests/unit/setupScreen.test.ts` | 3: `SetupScreen implements Win`, `mouseDown(e)`, `key(e)`; test calls rewritten to `ev()`/`kev()` | 7: replaces direct writes with `applySetup`; test `st.` -> `s.state.` | yes; see P3 (rewrite rule incomplete) |
| 3 ↔ 11-17 | `Win` (`name`, `layer`, `frame()`, `draw(p, active)`, `mouseDown?/Move?/Up?`, `key?`, `takesText?`) | 3 | `MapWindow`, `OverviewWindow`, `ControlWindow`, `InfoWindow` (floating), `BannerWindow`, `HeroWindow`, `CityWindow` (modal) | yes |
| 3 ↔ 15 | key guard | 3: "a window ignores keys until it has been drawn once" | 15 test: `k.key!(kev(' '))` on an undrawn banner, awaits `done` | **no** (P21) |
| 3 ↔ 18 | `App.screenName` | 3: "the top modal's `name`" | 18: `screenName === 'game'` while the banner (a modal) is up | **no** (P24) |
| 4 ↔ 5 | `src/gfx/platinum.ts`, `tools/liftart.py` | 4 creates (menu art, `CMD_GLYPH`, `SHIFT_GLYPH`) | 5 adds window art; 16 adds soft-shadow art | yes |
| 4 ↔ 18 | `App.commandEnabled(cmd)`, `App.command(cmd)`, `MenuBar` enabled state | 4: stubs (all disabled); `MenuTracker` needs "menu enabled && enabled(cmd)" | 18: fills from `menuTitles`/`commandEnabled`; *adds* `MenuBar.isEnabled(id)` | **no**: 4 needs the getter 18 adds (P5) |
| 5 ↔ 11 | `src/gfx/chrome.ts`, geometry, `tests/util/masks.ts` | 5: `docFrame`, `drawDocWindow(p, content, title, active)`, `drawScrollBar(p, r, vertical, s|null)`, `drawGrowBox(p, r, active)`; MAP (10,40)-(801,765), VBAR/HBAR/GROW; `MAC_OS_MASKS`, `inGameMasks()` | 11: `MAP_CONTENT`, `MAP_VIEW_W/H` 776×710, `MapWindow.draw` calls them; adds `cursorBox` to masks.ts | yes; masks unused by 5 and 11-17 tests (P6) |
| 5 ↔ 12, 13 | `floatFrame`, `drawFloatWindow(p, content, active)` | 5 | Overview/Control/Info windows | yes |
| 5 ↔ 15 | `src/gfx/chrome.ts` + `src/ui/setup.ts` | 15 moves altDBox out of setup.ts into `drawAltDBox`/`altDBoxFrame` | setup.ts must call it | yes, but setup.ts missing from 15's Files (P20) |
| 16 ↔ 17 | `drawSoftShadow`, `softShadowFrame` | 16 | 17 test `softShadowFrame(CITY_CONTENT)` | yes |
| 6 ↔ 7 | `World` | 6: `{ scenario, units, heroNames, mapColor, items }` | 7: `apply(state, c, w: World)`, registry handler type | yes |
| 6 ↔ 8 | `S`, `HERO`, `NAVY`, `SCOUTS`, `scnCities`, `scnSides`, `w.units[t].stats` | 6 | 8: hero stats [5,0,0,14], upkeep `stats[2]/2`, Navy strip, slots [1,4,10] | numbers agree; `S.UPKEEP` name misleading (P8); `ScnCity.slots` index alignment (P7) |
| 6 ↔ 11 | `TILE`, `MAP_W`, `MAP_H`, `tileIndex`, `roadTile`, `tileByte1` | 6 | 11 `centerOn`, terrain/road drawing | yes |
| 6 ↔ 12 | `w.mapColor` (1200 B) | 6 | 12 `buildOverviewBase` reads `[1024+col*2]`, `[1120+q*20+idx]` | yes (1200 covers both) |
| 6 ↔ 14, 18 | `Assets.cursor(id) -> {image, hotX, hotY}` | 6 | 14 `onCursor` CSS cursor, 18 main.ts | yes |
| 7 ↔ 8 | `GameState`, `Army`, `City`, `Player`, `HeroOffer`, `handle()`, `Applied`, `answerHero`/`setProduction` commands | 7 (incl. `fightOrder`) | 8 fills them; File Structure says "+ fightOrder Task 8" but 7 already declares it | yes (8 only fills it) |
| 7 ↔ 9 | `move`, `setPath`, `runOrders`, `cancelPath`, `step` (dir 0..7 N..NW), `skip`, `select`, `nextGroup`; events `moved`, `moveRefused`, `stoppedShort`, `attackDeferred`, `boatsDeferred`, `nextGroupSelected`, `nothingToSelect` | 7 | 9 handlers and tests; `DX/DY` in the same order | yes |
| 7 ↔ 10 | `endTurn`, `aiTurn`, `turnBegins`, `heroOffer`, `heroHired` | 7 | 10 handler/tests; order aiTurn×7, turnBegins, heroOffer | yes |
| 7 ↔ 18 | `SetupState` from Game Setup | 7: SetupScreen resolves `done` with its new `this.state`; App untouched | 18: `newGame(world, setup, seed)` "after Game Setup" | **no**: App still holds the stale `st` (P10) |
| 8 ↔ 9 | `fogRevealUnit(s, w, p, x, y, naval)`, `armiesAt`, `cityAt`, `newArmy`, `tests/util/game.ts turn1()` | 8 | 9 executor and tests | yes |
| 8 ↔ 10 | `src/engine/heroes.ts`, `processStartOfTurn(s, w, p)` | 8: free offer + `answerHero` initial; §2 production spawn | 10: `heroOfferCheck(s, w, p, initial)`, paid branch; production test | production spawn merges into an existing record (main.c, PPC FUN_1004a350), which 10's test ignores (P13) |
| 8 ↔ 16, 18 | `newGame(...).state.pending: HeroOffer` | 8 | 16 `offerScreen()` spreads `s.pending`; 18 e2e `replaySeed()` reads `pending.female` | yes |
| 9 ↔ 11, 13, 14 | `StackSlot`, `stackLeadAt(s, w, x, y, p)`, `buildStack(s, w, lead)`, `previewPath(...)` | 9 | 11 `Selection`, 13 tests, 14 selection and preview | yes |
| 9 ↔ 14 | selection rulings | 9: `moveRefused{noMoves}` keeps orders; deselect only after `stoppedShort` | 14 keeps the selection after refusal, clears after stoppedShort | yes |
| 10 ↔ 14 | turn-2 positions | 10: (90,13) with 8 MP; stoppedShort at (89,15), orders (81,15) | 14 armydrag/mapdrag tests | yes |
| 10 ↔ 18 | `endTurn` events | 10 | 18 `GameFlow.play` walks aiTurn -> turnBegins -> heroOffer | yes |
| 11 ↔ 12, 13, 14, 16, 17, 18 | `GameController` (`view`, `selection`, `preview`, `haloFrame`, `phase`, `controlsLive`, `ai`, `centerOn`, `reveal`, `tileAt`, `send`), `openGameWindows(wm, ctl)` | 11 | 12/13 add windows; 13 adds `panelState()`; 14 adds `cursorId`, `onCursor`, `animating`; 18 owns phase | yes |
| 11 ↔ 13-17 | `tests/util/gamescreen.ts` `gameScreen(w, s, golden, prep?) -> {ctl, wm, port, draw, diff, dump}` | 11: "draws, and compares" | 14 tests call `diff` after clicks with no `draw()`; 15-17 call `g.draw()` first | ambiguous (P15) |
| 12 ↔ 16, 17 | `drawOverview(p, ctl, left, top, mode)` with `'dialog'`/`'cityPane'` | 12 | 16 hero offer, 17 city window | yes |
| 13 ↔ 14 | `buttonAt`, `buttonEnabled`, `BUTTON_COMMANDS`, `stackPanelHit` | 13 | 14 control/info clicks | yes |
| 13 ↔ 18 | `ctl.ai = {player, progress}`, AI strip in the info window | 13 | 18 flow sets 5 -> 100, holds | yes |
| 14 ↔ 18 | human turn start, halo, End Turn keys | 14: `endTurnForTest()` = "Task 18's human turn-start UI rules"; halo "through `wait()`"; Tab/Return/Enter "(Task 18 wires it)" | 18: `GameFlow.play(turnBegins)` does the same; halo `setInterval` in main.ts | duplicated logic (P19); conflicting halo mechanism (P18) |
| 15 ↔ 18 | `BannerWindow(a, side, turn)`, `done: Promise<void>` | 15 | 18 `wm.run(banner, banner.done)` | yes |
| 16 ↔ 18 | `HeroWindow(a, ctl, offer)`, `done -> {hire, name, female}` | 16 | 18 sends `answerHero` with it | yes; 16's own `now` option missing from its Interfaces (P22) |
| 17 ↔ 18 | `CityWindow(a, ctl, city)`, `done -> {unitType} | null` | 17 (null = cancelled or unchanged) | 18 sends `setProduction` only on a choice | yes |
| 18 ↔ e2e | `window.__wl.idle` | 18: "adds phase, idle and seed" | `replay()` waits `__wl.idle === true` on every `wait` step, including the picker/setup ones before a game exists | **no** unless idle defaults true (P25) |

## B. Each task on its own

| Task | Tests vs code / files / signatures | References to APIs that do not exist (now or earlier tasks) | Problems |
|---|---|---|---|
| 1 Tools `--out` | Consistent: 12 convert + 4 font tests counted correctly; manifest probe planted in the temp dir. `test_writes_only_into_out_dir` asserts only that the temp output exists, not that `assets/` was left alone; `assets:smooth` (replay.sh) still writes into `assets/` | none | P28 |
| 2 Port factory | `presentRgba` test expects 0xCD for pltt 0xBBBB; `displayLut()[0xBB]` is 0xCE, so it fails as written. The warn "in development builds and tests" is coded unconditionally. Test 1 draws text and asserts nothing about it | none (`attachFonts`, `Clut`, `smoothSet/smoothBlend`, `drawPicture`, `foreIndex` all exist) | P1, P2, P29 |
| 3 Window stack | WM code satisfies every WM test (draw order, capture, hover, beep, keys, `run`). The test rewrite list names only `s.key('Enter')`; M1 tests also call `s.key('ArrowUp'/'ArrowDown'/'Escape')` and `s.key('Enter', {repeat:true})`, and `App.selectScenario` calls `s.key('ArrowUp')` internally. How the placeholder is shown (no `done`) is left open | none | P3 |
| 4 Menus | Step 1 measures white pull-downs (0000/FFFF and 7777/FFFF sets); Step 4 says "0000 on DDDD … 7777 on DDDD". `MenuTracker` needs each menu's enabled state, but `MenuBar` keeps `enabled` private and the getter (`isEnabled`) comes only in Task 18 | `MenuBar.titleRect`/`menu` are produced here (fine); `MenuBar.isEnabled` is not | P4, P5 |
| 5 Platinum chrome | 5 tests counted right. The frame-band test compares the bottom/left bands of the map window in `map_t1_full.png`, where the expanded Control Strip ((0,744)-(~152,768)) covers them, with no masks, although the task defines `MAC_OS_MASKS` | `drawPaletteArt` exists (controls.ts) | P6 |
| 6 Data | Python and TS tests match the stated layouts; sizes verified. `scnCities`: "0xFF slots dropped from `slots` but kept in the parallel arrays by index" misaligns `slots[i]` and `turns[i]`. `S.UPKEEP = 2` but stat 2 is the cost the city window shows ("Cost: 5"); upkeep is cost/2 (Tasks 8, 13) | `TextDecoder('macintosh')` needs full ICU (Node 20 default: yes) | P7, P8 |
| 7 State + apply | rng/applySetup tests agree with the code given. "apply never mutates its input" calls a command with no handler: `apply` throws before cloning, so the test passes whatever `apply` does. `SetupScreen` stops mutating `st`, but `App.run` (not in Files) still uses `st` | none | P9, P10 |
| 8 New game | 13 tests counted right; numbers agree with Task 6 and the memory notes (capitals, 72 garrisons, 234 gold). `AIGiveInitialHero` makes 7 `Random()` calls and AI heroes, against the Global Constraint's wording. Test comment cites `docs/RE_starting_armies.md`, which is in `$DEC`, not this repo (cosmetic) | none | P11 |
| 9 Movement | Tests agree with the code list and Task 7 types; walk costs check out | none | — |
| 10 End turn | `'turn 3: 302 gold'` computes `end(w, end(w, t2).state)`: t2 is already turn 2, so that is turn 4. The production test looks for a new record in `armies.slice(before)` with the slot's MP, but the C remake merges the unit into an own record with an empty slot on the city's 2×2 (the hero and Heavy Cav. are both at Mirea), so it finds nothing. Paid-offer test title says 301..700 but asserts 1001..1600 | none | P12, P13, P14 |
| 11 Map window | 6 tests counted right; viewport numbers verified. `gameScreen`'s redraw rule is unstated (see P15). Its VIEW diff includes the Control Strip rows y 744-750 unmasked (within budget but against the Global Constraint) | none | P6, P15 |
| 12 Overview | consistent (2 tests) | none | — |
| 13 Control/info | consistent (9 tests); button table matches main.c | none | — |
| 14 Interaction | Tests use `use`, `move`, `endTurnForTest` (added in the text after the tests: fine). Hover preview with the button up is tested but the bullets specify only press/drag preview. "Press on the stack's own tile with a pending path cancels it" contradicts main.c TrackMouse (cancel only on a click without a drag) and breaks its own army-drag test, which presses on the hero's tile while the turn-1 orders to (89,11) are still stored. Halo "through `wait()`" contradicts Task 18. `endTurnForTest` re-implements Task 18's turn-start rules. Tests never call `g.draw()` after clicks | none | P15, P16, P17, P18, P19 |
| 15 Banner | Files omit `src/ui/setup.ts`, which the task changes. The key test sends a key to a never-drawn banner whose keys are guarded ("events flushed first"; Task 3 rule) | `drawSunkenTextColor(p, v, s, family, size, just, col)` exists with that signature | P20, P21 |
| 16 Hero offer | Text asks for an optional `now` (and speed) injection and a guard test in original speed; the Interfaces constructor is `(a, ctl, offer)` and the expected count (5) excludes that test | none | P22 |
| 17 City window | Test 2 clicks with `mouseDown`+`mouseUp`; test 3 presses Done with `mouseDown` only, so the expected result depends on press- vs release-activation | none | P23 |
| 18 Flow + replay | `screenName` is `'game'` here but the top modal's name under Task 3. `__wl.idle` is defined only through `app.game.flow`. `MenuBar.isEnabled` is added here but needed in Task 4 | `App` options arg and `MenuBar.isEnabled` are added here (fine except P5) | P5, P24, P25 |

## C. Spec and Global Constraints

| Item | Finding | Problem |
|---|---|---|
| Spec "Commands": `engine.apply(state, command)`; examples `setProduction {city, slot}`, `answer {dialog, choice}` | Plan: `apply(state, command, world)`, `setProduction {city, unitType}`, `answerHero`. The spec gives examples only; the `World` argument is argued in Review Focus 6 | P27 (accept, note) |
| GC "AI is stubbed: no `Random()` calls … no AI hero offers" | Task 8 ports `AIGiveInitialHero` (7 `Random()%20`, a hero at each AI capital) inside the human's `answerHero` | P11 |
| GC "In-game goldens mask the Mac OS parts with `inGameMasks()`" | Only the Task 18 e2e uses it; the unit golden tests in Tasks 5 and 11-17 pass at most a cursor box. Task 5's frame bands fail without the Control Strip mask | P6 |
| GC "each ruling … listed in the M2 ledger" | Ledger seed covers the 10 main rulings but not the remake-only behaviour the plan drops (Escape-starts-game quirk 35688, defend indicator, signposts/SGN labels, city labels, extra keys and edge hand cursor, Ctrl-click inspector) | P26 |
| GC "`apply` never mutates its input" | Required by the plan, but its only test is vacuous | P9 |
| GC "UI never writes `GameState`" | Holds: tests mutate only clones (`fresh`, `unjittered`, `rich`) and UI state (`selection`, `controlsLive`, `ai`) | — |
| GC speed mode / engine without timers | Holds; halo and step animation are UI-side. Halo mechanism conflicts between Tasks 14 and 18 | P18 |
| Reviewer-defect checks | Vacuous test: P9. Weak or misnamed tests: P28, P29, P14. Duplicated logic: P19 | — |

## D. Problems and proposed rulings

| # | Task(s) | Severity | Problem | Proposed ruling |
|---|---|---|---|---|
| P1 | 2 | Important | `presentRgba` test expects `[0xcd,0xcd,0xcd,255]`; `displayLut()[0xBB]` = 0xCE, so the test fails | Expect `[0xce, 0xce, 0xce, 255]` (or `const v = displayLut()[0xbb]`) |
| P2 | 2 | Minor | Blend-miss warning is specified for development builds and tests only, but coded unconditionally | Guard `warnBlendMiss` with `import.meta.env.DEV` (true under Vitest) |
| P3 | 3 | Minor | Test rewrite rule covers only `key('Enter')`; M1 tests also use Arrow/Escape keys and `{repeat:true}`, and `App.selectScenario` calls `s.key('ArrowUp')` on `this.screen`, which Task 3 removes | General rule: `key(k, {repeat})` -> `key(kev(k, {}, repeat))`, everywhere including `App.selectScenario`, which finds the picker via `wm.topModal()` |
| P4 | 4 | Important | Pull-down text colours are contradictory: Step 1 measures a white menu (0000/FFFF, 7777/FFFF); Step 4 says DDDD | Follow Step 1's measurement: enabled 0000-on-FFFF, disabled 7777-on-FFFF (both sets are captured); fix the Step 4 sentence |
| P5 | 4, 18 | Important | `MenuTracker` needs to know whether a menu is enabled; `MenuBar` hides it and `isEnabled(id)` arrives only in Task 18 | Add `MenuBar.isEnabled(id)` in Task 4; Task 18 only uses it |
| P6 | 5, 11-17 | Important | The frame bands in Task 5's test lie under the Control Strip in `map_t1_full.png` and are compared with no masks. The Global Constraint requires `inGameMasks()` for in-game goldens | Task 5 passes `MAC_OS_MASKS` to every band diff. Task 11's `gameScreen.diff` always appends `MAC_OS_MASKS` (callers add cursor/halo boxes) |
| P7 | 6 | Minor | `scnCities` drops 0xFF from `slots` but keeps the parallel arrays by index, so `slots[i]` and `turns[i]` can disagree | `slots` keeps 4 entries with 0xFF -> -1 (as `City.slots`); the Mirea expectation `[1,4,5,10]` is unchanged |
| P8 | 6, 8, 13 | Minor | `S.UPKEEP = 2` names the cost (the city window's "Cost: 5"; memory note: stat[2] = gold cost; upkeep = cost/2) | Rename it `S.COST: 2` and compute upkeep as `Math.trunc(stats[S.COST] / 2)` with a comment; `PRICE: 4` stays |
| P9 | 7 | Important | "apply never mutates its input" is vacuous: with no handler, `apply` throws before cloning | In the test, register a probe handler with `handle('nextGroup', s => { s.turn = 99; random(s); })` and assert the input unchanged, `result.state.turn === 99` and `rngCalls` advanced only in the result |
| P10 | 7, 18 | Important | `SetupScreen` stops mutating the `st` it was given, but `App.run` keeps using `st` (`this.setup`, the placeholder), and Task 18 builds `newGame` "after Game Setup" | Task 7 also modifies `src/ui/app.ts`: `this.setup = r2.state` and use `r2.state` downstream; add a test for the scenario index and a clicked side reaching `app.setup` |
| P11 | 8, GC | Minor | The Global Constraint ("no `Random()` calls … no AI hero offers") reads as forbidding Task 8's `AIGiveInitialHero` (7 `Random()` calls, AI heroes) | Keep Task 8. Reword the constraint: the stub governs the AI side's turn; the turn-1 initial heroes in the human's `answerHero` are part of game start and are ported |
| P12 | 10 | Important | `'turn 3: 302 gold'` ends the turn twice from turn 2 (that is turn 4, 336 gold) | `const t3 = end(w, t2).state;` |
| P13 | 10, 8 | Important | The production test expects a new record (`armies.slice(before)`) with the slot's MP; the remake (main.c ProcessStartOfTurn §2, PPC FUN_1004a350) merges a produced unit into an own record with an empty slot on the city's 2×2, and both turn-1 records are in Mirea | Assert that exactly one type-1 unit appears in the `types` of own records on Mirea's 2×2 after `slotTurns[k]` end turns, and that `progress` is reloaded. Drop the per-record MP check, or assert the merged record's MP as main.c leaves it. Task 8's `processStartOfTurn` ports the merge |
| P14 | 10 | Minor | Paid-offer test title says "301..700", but the test (correctly) asserts 1001..1600 | Retitle: "… an offer of 1001..1600 (a hero is owned) …" |
| P15 | 11, 14 | Minor | Whether `gameScreen.diff` redraws is not specified: Task 14 compares after clicks without `draw()`; Tasks 15-17 call `g.draw()` first | Define in Task 11: `diff()` (and `dump()`) draw the current WM state before comparing; `draw()` stays for explicit use |
| P16 | 14 | Minor | Hover preview with the button up is tested (`hover_t2_full.png`) but not specified in the interaction rules | Add the rule: with a selection, `mouseMove` (button up) over the map sets `ctl.preview = previewPath(...)` for the tile under the pointer (main.c:13229 TracePreviewPath) |
| P17 | 14 | Important | "Press on the stack's own tile with a pending path cancels it" contradicts main.c TrackMouse (decided at release: a click without a drag on the own tile cancels, elsewhere it runs the stored path; a drag sets a new destination). It also breaks the army-drag test, which presses on the hero's tile while the turn-1 orders are still stored | Follow main.c: at release, no drag on the own tile -> `cancelPath`; no drag elsewhere with orders -> `runOrders`; a drag -> `move` to the release tile |
| P18 | 14, 18 | Minor | Halo: Task 14 advances it "through `wait()`" and says fast mode still animates; Task 18 uses `setInterval(…, 100)` in main.ts. Fast-mode `wait()` resolves at once, so it cannot pace the halo | Task 18's `setInterval` in main.ts is the mechanism; Task 14 only exposes `haloFrame` (tests set it) |
| P19 | 14, 18 | Minor (reviewer: duplicated logic) | `endTurnForTest` re-implements Task 18's turn-start UI rules (clear selection, centre on capital, controls live) | Task 14 adds `GameController.beginHumanTurn(player)` with those rules; `endTurnForTest` = `send(endTurn)` + `beginHumanTurn`; Task 18's `GameFlow` calls the same method before the banner |
| P20 | 15 | Minor | Files omit `src/ui/setup.ts`, which must call the moved `drawAltDBox` | Add `src/ui/setup.ts` to Modify |
| P21 | 15, 3 | Important | The "closes on a key" test sends a key to a banner that was never drawn; under the plan's guard ("events flushed first", Task 3's draw-before-keys rule) the key is dropped and `await k.done` hangs | Keep the guard; the test calls `k.draw(port, true)` (or `g.draw()`) before `k.key!(...)`; add an assertion that a key before the first draw is ignored |
| P22 | 16 | Minor | The 30-tick key guard test (original speed, injected `now`) is required by the text but not written, and the constructor in Interfaces has no option for it; expected count 5 | Constructor `(a, ctl, offer, opts?: { speed?: Speed; now?: () => number })`; add the guard test; expect 6 passed |
| P23 | 17 | Minor | Test 3 presses Done (and the slot) with `mouseDown` only; test 2 and Tasks 16/18 send press+release | Buttons act on release inside their rect (TrackControl); add `mouseUp` after each `mouseDown` in test 3 |
| P24 | 18, 3 | Important | `screenName` must be `'game'` with the banner up, but Task 3 defines it as the top modal's name | Task 18 redefines it: `'game'` while `app.game` is set, else the top modal's name; `drawnName` follows; update the `ScreenName` union |
| P25 | 18 | Important | `__wl.idle` exists only through `app.game.flow`; the replay's `wait` steps at the picker and setup would wait forever | `idle = app.game?.flow.idle ?? true` (as the flow unit test's `settle()` already assumes) |
| P26 | ledger | Minor | The ledger seed lacks the remake-only behaviour M2 does not port (Escape-starts-game 35688, defend indicator 9152, signposts/SGN 9404-9600, city labels, extra keys and edge hand cursor, Ctrl-click inspector) | Add one seed item: "remake-only, not ported in the web — mirror (remove from the C remake) or confirm on the original" |
| P27 | spec | Info | `apply` takes a third `World` argument, and command names differ from the spec's examples | Accept (the spec's commands are examples; `World` keeps `structuredClone` cheap, Review Focus 6); note it in the M2 ledger as a spec refinement |
| P28 | 1 | Minor | `test_writes_only_into_out_dir` does not check what its name says; `assets:smooth` still writes only into `assets/` | Hash `assets/manifest.json` and `assets/data/*.json` before `setup_module`'s run and assert them unchanged afterwards; leave replay.sh as is and record it as a known gap |
| P29 | 2 | Minor | The first gameport test draws "Turn 1" and asserts nothing about it | Drop the text lines, or assert one ink pixel of the string differs from the picture's pixel there |

Totals: 42 pair rows (section A), 18 task rows (section B), 8 spec/constraint rows (section C); 29 problems (12 Important, 16 Minor, 1 Info).
