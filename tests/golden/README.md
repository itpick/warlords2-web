# Golden screenshots

Full-screen (1024×768) shots of the original Warlords II on Mac OS 8.6 in the emulator,
converted to RGB. Tests crop them to a window with `tests/util/geom.ts` and compare
window-local rects (`tests/util/harness.ts`).

| File | Source | Window (geom.ts) | Mouse cursor box (masked, 11×16) |
|---|---|---|---|
| `setup_full.png` | `$DEC/.devloop/shots/3200/screens_fixorig_11_setup.png` (Game Setup, View 3024, Erythea, taken while clicking the Sirians radio: rating 25%) | `setupWindowRect()` = (334,250) 353×286, main.c:7507 | screen (367,320); arrow mask origin (370,324) |
| `picker_full.png` | `$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png` (scenario picker, View 3000) | `pickerWindowRect()` = (271,213) 482×362, main.c:6247-6251 | screen (358,411) |
| `heroes_menu_full.png` | `$DEC/.devloop/shots/3200/fg_heroesmenu.png` (Isles of Sorcery, Heroes menu open: Inspect Heroes… ⇧⌘H and Hero Levels… ⇧⌘L enabled, Plant Flag ⇧⌘P and Search… ⇧⌘S disabled; Edit disabled in the bar) | whole screen; `menus.test.ts` compares the title highlight and pull-down (227,0)-(403,86) | arrow mask origin (254,9) (tip on the Heroes title) |
| `map_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_18_sound_erythea.map.png` (Erythea turn 1 after the city window closed: map window "untitled" active, overview/control/info floaters; Control Strip expanded over the map window's bottom-left) | whole screen; `chrome.test.ts` compares the map window frame, scroll bars, grow box and the floaters' frames, with `MAC_OS_MASKS` (`tests/util/masks.ts`); `mapwin.test.ts` (via `tests/util/gamescreen.ts`) the map view, the scroll bars (the whole v bar (786,39)-(802,751), under the floaters) and the grow box; `panels.test.ts` the control window (Next, the pad, Help, Move All, Inspect Heroes, End Turn lit) and the treasury; `overview.test.ts` the overview floater, unmasked: 0 differing pixels (the replica draws Erythea's own PICT 10001, as the original's FUN_1002869c does; while it rolled its own hill pool, PPC FUN_10063af8, the hill/mountain pixels were masked with `hillMask(w)`) | arrow mask origin (718,455) (on the map, outside the compared frames) |
| `banner_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_09_sound_erythea.splash.png` (turn banner up: the map window inactive, the floaters still active) | whole screen; `chrome.test.ts` compares the inactive map window frame, title bar and scroll bars; `panels.test.ts` the control window (every button disabled) and the info window (plain marble) | on the map near (607,510) (not compared) |
| `banner_t2_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_43_end_turn.t20s.png` (the Sirians' turn 2 banner) | the banner's frame rect (`banner.test.ts`) | on the map near (939,448) (not compared) |
| `banner_t3_full.png` | `$DEC/.devloop/shots/3200/screens2_83_t3_banner.png` (turn 3 banner, the 11:48 AM run) | the banner's frame rect (`banner.test.ts`) | on the map near (939,448) (not compared) |
| `cityprod_t1_full.png` | `$DEC/.devloop/shots/3200/o_cityprod.png` (Erythea turn 1, 4:17 PM run: Mirea's city window up with Heavy Inf. chosen, so the map window is inactive; the one shot with the Control Strip collapsed, its tab at (0,744)-(16,767), so the turn strip shows: "Turn 1", eight shields, Sirians boxed) | whole screen; `mapwin.test.ts` compares the turn strip (10,750)-(205,765); `citywin.test.ts` compares `softShadowFrame(CITY_CONTENT)` = (249,150)-(774,507) with Heavy Inf. chosen (0.12%), masked: the cursor and the overview's hills (`hillMask` at (269,170)) | arrow at about (520,265) over the city window |
| `city_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_15_sound_erythea.city.png` (Erythea turn 1: Mirea's city window on the Production pane, nothing produced ("Current:" empty ring, "-"), STOP disabled) | `softShadowFrame(CITY_CONTENT)` = (249,150)-(774,507) in `citywin.test.ts` (0.08%); masked: the cursor and the overview's hills (`hillMask` at (269,170)); the remaining ~126 px are the Vectoring tab's oranges (cicn 3303, the Color2Index model's one known miss) | arrow at about (705,475) |
| `hero_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_12_sound_erythea.hero.png` (Erythea turn 1: the free hero offer, "Sir Gregor" (male) in Mirea, over the map before the hire) | `softShadowFrame(HERO_CONTENT)` = (257,150)-(766,507) in `herowin.test.ts`; masked: the cursor and the overview's hills (`hillMask` at (277,170)); the knight over Mirea (445,180)-(461,195) (PPC FUN_10061980) is compared, 0 px | arrow at about (512,325) |

| `select_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_22_select_army.selected.png` (8:43 PM run: Mirea's stack selected — Sir Gregor 14 MP checked, Heavy Cav. 16 MP faded with the X, Group Move 14) | whole screen; `panels.test.ts` compares the control window (`CONTROL`) and the info window (`INFO`) | the map cursor at (398,380) |
| `step3_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_36_step_east.e3.png` (same run: the hero walked to (89,11), one ring, "01", orders pending so Move and Cancel Path are lit, Grp pressed) | whole screen; `panels.test.ts` compares `CONTROL` and `INFO` | on the map (not compared) |
| `ai_t3s_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_39_end_turn.t3s.png` (same run, 3 s after End Turn: Stone Giants' AI strip complete) | whole screen; `panels.test.ts` compares `INFO` | arrow over the control window, `cursorBox(939,448)` |
| `ai_t10s_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_41_end_turn.t10s.png` (same run, 10 s after End Turn: Kingdoms' AI strip complete) | whole screen; `panels.test.ts` compares `INFO` | arrow over the control window, `cursorBox(939,448)` |
| `move_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_27_move_army.after4s.png` (8:43-8:44 PM run of the `full_t1_t3` script: Mirea's stack selected, then a click at (398,500): Sir Gregor walked down the road to (86,11), still selected) | whole screen; `interaction.test.ts` compares the map view, `CONTROL`, `INFO` and `OVERVIEW` (with `hillMask`) | cursor `cursorBox(398,500)`; the selected stack's halo (its frame depends on timing) |
| `step1_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_30_step_east.e1.png` (same run: click at (438,500), one step east to (87,11)) | as above | `cursorBox(438,500)`, halo |
| `step2_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_33_step_east.e2.png` (same run: click at (478,500), to (88,11)) | as above | `cursorBox(478,500)`, halo |
| `t2_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_46_hover_path.turn2.png` (same run, turn 2 after End Turn and the AI turns: centred on Mirea, nothing selected, treasury) | as above | `cursorBox(512,330)` |
| `hover_t2_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_52_hover_path.hover.png` (same run: the hero at (88,11) selected, the pointer over (91,13) with the button up: no path is drawn, only the turn-1 order's ghost at (89,11)) | as above | `cursorBox(598,580)`, halo |
| `armydrag_mid_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_60_drag_test.armydrag_mid.png` (same run: press on the hero, held over (90,13): one ring and the ghost) | as above | `cursorBox(558,580)`, halo |
| `armydrag_end_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_63_drag_test.armydrag_end.png` (same run: released, the hero on (90,13) with "08") | as above | `cursorBox(558,580)`, halo |
| `mapdrag_mid_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_70_drag_test.mapdrag_mid.png` (same run: press at (300,660), held at (200,660): the path past Myre, Move and Cancel Path lit) | as above | `cursorBox(200,660)`, halo |
| `mapdrag_end_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_73_drag_test.mapdrag_end.png` (same run: released; the hero stopped short at (89,15), deselected; the view scrolled 50 px down) | as above | `cursorBox(200,660)` |
| `minidrag_end_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_83_drag_test.minidrag_end.png` (same run: overview press at (900,150) dragged to (960,210): the map centred on the tile under the release) | as above | `cursorBox(960,210)` |
| `map_s2_full.png` | `$DEC/.devloop/shots/3200/screens2_35_map.png` (the `screens2` script's 11:45-11:48 AM run: turn 1 after the city window, as `map_t1_full.png`) | whole screen; `tests/e2e/replay.spec.ts` | `cursorBox` at the last click (718,455) |
| `t2_banner_s2_full.png` | `$DEC/.devloop/shots/3200/screens2_49_t2_banner.png` (same run: the turn-2 banner after the AI turns) | whole screen; `replay.spec.ts` | `cursorBox(939,448)` |
| `t2_s2_full.png` | `$DEC/.devloop/shots/3200/screens2_52_t2.png` (same run: turn 2, centred on Mirea, treasury) | whole screen; `replay.spec.ts` | `cursorBox(512,330)` |
| `t3_s2_full.png` | `$DEC/.devloop/shots/3200/screens2_86_t3.png` (same run: turn 3 after the banner) | whole screen; `replay.spec.ts` | `cursorBox(512,330)` |
| `t3sel_s2_full.png` | `$DEC/.devloop/shots/3200/screens2_89_t3sel.png` (same run: the hero selected on turn 3, its pending path drawn as rings to the ghost) | whole screen; `replay.spec.ts` | `cursorBox(518,660)` |

`tests/e2e/replay.spec.ts` replays `tests/scripts/full_t1_t3.json` and `tests/scripts/screens2.json` (copied from
`$DEC/tools/infinitemac/devloop/scripts/`) in the browser with the smallest seed whose random outcomes agree with
what the shots show (the runs' own seeds were not recorded): a male turn-1 hero, a treasury of 234 with Mirea's
Heavy Cav. at 16 moves, and the hidden / plain sites around Mirea as drawn (`replaySeed`; seed 1 met these until
the Begin Game computer blocks moved the setup stream, now it is a later seed), and compares every shot it maps
(see the file for the skipped ones) with the whole screen, masked: `MAC_OS_MASKS`, a `cursorBox` at the last pointer
position and the hero name field (the overview's hill pixels are compared: Erythea's PICT 10001 matches them). `DUMP=1` writes ours, the golden and the diff of each shot to `tests/out/replay-*`.

The `full_t1_t3` folder also holds a second run's turn-2 shots (8:15-8:16 PM: numbers 48, 51, 54, 62, 65, 72, 75, 82, 85); they are not used (in that run the overview drag did not recentre).

`setupHarness('screen')` uses `picker_full.png` uncropped (the whole screen, nothing pre-drawn), e.g. for the menu bar (rows 0-19).
`screenHarness('setup')` (harness kind `setupScreen`) does the same with `setup_full.png`.

`gameScreen(w, s, golden, prep?)` (`tests/util/gamescreen.ts`) draws the game windows from a `GameController` on a 1024×768 port; its `diff` redraws first and always masks `MAC_OS_MASKS`; callers add `cursorBox(x, y)` for the mouse cursor (any 16×16 game cursor with its hotspot at (x, y)).

`$DEC` = `/Users/lucaspick/workspace/itpick/warlords2-decompile`. Made once with:

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'screens_fixorig_02_picker.png').convert('RGB').save('tests/golden/picker_full.png')
Image.open(S+'screens_fixorig_11_setup.png').convert('RGB').save('tests/golden/setup_full.png')
Image.open(S+'fg_heroesmenu.png').convert('RGB').save('tests/golden/heroes_menu_full.png')
Image.open(S+'full_t1_t3_18_sound_erythea.map.png').convert('RGB').save('tests/golden/map_t1_full.png')
Image.open(S+'full_t1_t3_09_sound_erythea.splash.png').convert('RGB').save('tests/golden/banner_t1_full.png')
Image.open(S+'o_cityprod.png').convert('RGB').save('tests/golden/cityprod_t1_full.png')
Image.open(S+'full_t1_t3_12_sound_erythea.hero.png').convert('RGB').save('tests/golden/hero_t1_full.png')
Image.open(S+'full_t1_t3_15_sound_erythea.city.png').convert('RGB').save('tests/golden/city_t1_full.png')
for src, dst in [('full_t1_t3_22_select_army.selected', 'select_t1_full'), ('full_t1_t3_36_step_east.e3', 'step3_t1_full'),
                 ('full_t1_t3_39_end_turn.t3s', 'ai_t3s_full'), ('full_t1_t3_41_end_turn.t10s', 'ai_t10s_full'),
                 ('full_t1_t3_27_move_army.after4s', 'move_t1_full'), ('full_t1_t3_30_step_east.e1', 'step1_t1_full'),
                 ('full_t1_t3_33_step_east.e2', 'step2_t1_full'), ('full_t1_t3_46_hover_path.turn2', 't2_full'),
                 ('full_t1_t3_52_hover_path.hover', 'hover_t2_full'), ('full_t1_t3_60_drag_test.armydrag_mid', 'armydrag_mid_full'),
                 ('full_t1_t3_63_drag_test.armydrag_end', 'armydrag_end_full'), ('full_t1_t3_70_drag_test.mapdrag_mid', 'mapdrag_mid_full'),
                 ('full_t1_t3_73_drag_test.mapdrag_end', 'mapdrag_end_full'), ('full_t1_t3_83_drag_test.minidrag_end', 'minidrag_end_full')]:
    Image.open(S + src + '.png').convert('RGB').save('tests/golden/' + dst + '.png')
for src, dst in [('screens2_35_map', 'map_s2_full'), ('screens2_49_t2_banner', 't2_banner_s2_full'), ('screens2_52_t2', 't2_s2_full'),
                 ('screens2_86_t3', 't3_s2_full'), ('screens2_89_t3sel', 't3sel_s2_full')]:
    Image.open(S + src + '.png').convert('RGB').save('tests/golden/' + dst + '.png')
PY
```

## Known differences (in-game shots)

What is left after the masks in `tests/e2e/replay.spec.ts` (measured with `DUMP=1`, 3 Oct 2026; the
masked diff images `tests/out/replay-*-diff.png` mark only counted pixels in red). Each replay shot's
limit is its measured value plus 0.05% (~390 px), so anything beyond these shows up as a failure.

- **The "1-px row" at x 808-1023, y 478 (and y 348): not a difference that counts.** The unmasked diff
  of every in-game shot shows a full row between the floaters (it was first reported as "x 820-1020,
  y ≈ 460-479"). It is the Mac OS desktop (0x8CB7DC) showing through the 1-px gap between the control
  window's shadow (ends row 477) and the info window's frame (row 479), and likewise row 348 between the
  overview and the control window, plus column 1023; the replica's desktop is black there. They are
  `MAC_OS_MASKS` (`rect(808, 478, 1024, 479)`, `rect(808, 348, 1024, 349)`, `rect(1023, 22, 1024, 623)`)
  and contribute 0 counted pixels. If they ever count, a mask was lost.
- **Baseline, every in-game shot: 13 px** (0.0018%; 33 px / 0.0045% in the `screens2` run): (290,5) in
  the menu bar (221 vs 231), five pixels of the map window's title bar at (385-428, 30-32) (193 vs 218),
  and seven corner pixels of a frame in the control window at (966-1011, 369-414). The `screens2` run
  adds 20 px at (816-818, 5-13), the edge of its clock (masked from x 820).
- **Inactive map window title bar: 10 px** at (382-427, 24-32) (206-212 vs 231) whenever a banner or
  window is up (`sound_erythea.splash/hero/city`, `end_turn.t20s`, `t2_banner`, `t3_banner`); the
  baseline pixels above do not differ in these shots, so they measure 11-31 px (with the clock edge).
- **Hero and city shots: ~55 px of the window's soft-shadow frame corners** around (240-280, 480-500)
  and (740-780, 480-519), and a few inside the window around (580-680, 340-360).
- **City shot: ~95 px at (640-693, 440-479)**, the Vectoring tab's oranges (cicn 3303, the Color2Index
  model's one known miss; see `city_t1_full.png` above).
- **Shots with a selected stack: up to ~0.02% (~160 px) varies run to run**: the halo frame
  (`sHaloFrame`, one frame per 6 ticks) depends on timing; the limits use the largest of three runs.

- **Turn-3 battle shots (`battle_c09`, `battle_victory`, `battle_pillage`, `battle_after`):** the
  result text names Sir Roger where the 20:45 original names Sir Gregor (the hero-offer window masks
  that name, so earlier shots never compared it). That line is most of `battle.c09` (~1700 px around
  y 416-430) and `battle.victory` (~2800 px around y 250-270, the mercy line). `battle.pillage` and
  `battle.after` are the 13 px baseline plus the halo. The fight samples `fight00`..`c08` are not
  compared; `[460, 565]` is delivered because it is the attack (WAR is `battle.b00`), not a click
  on an already-open result window.
