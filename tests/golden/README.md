# Golden screenshots

Full-screen (1024×768) shots of the original Warlords II on Mac OS 8.6 in the emulator,
converted to RGB. Tests crop them to a window with `tests/util/geom.ts` and compare
window-local rects (`tests/util/harness.ts`).

| File | Source | Window (geom.ts) | Mouse cursor box (masked, 11×16) |
|---|---|---|---|
| `setup_full.png` | `$DEC/.devloop/shots/3200/screens_fixorig_11_setup.png` (Game Setup, View 3024, Erythea, taken while clicking the Sirians radio: rating 25%) | `setupWindowRect()` = (334,250) 353×286, main.c:7507 | screen (367,320); arrow mask origin (370,324) |
| `picker_full.png` | `$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png` (scenario picker, View 3000) | `pickerWindowRect()` = (271,213) 482×362, main.c:6247-6251 | screen (358,411) |
| `heroes_menu_full.png` | `$DEC/.devloop/shots/3200/fg_heroesmenu.png` (Isles of Sorcery, Heroes menu open: Inspect Heroes… ⇧⌘H and Hero Levels… ⇧⌘L enabled, Plant Flag ⇧⌘P and Search… ⇧⌘S disabled; Edit disabled in the bar) | whole screen; `menus.test.ts` compares the title highlight and pull-down (227,0)-(403,86) | arrow mask origin (254,9) (tip on the Heroes title) |
| `map_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_18_sound_erythea.map.png` (Erythea turn 1 after the city window closed: map window "untitled" active, overview/control/info floaters; Control Strip expanded over the map window's bottom-left) | whole screen; `chrome.test.ts` compares the map window frame, scroll bars, grow box and the floaters' frames, with `MAC_OS_MASKS` (`tests/util/masks.ts`); `mapwin.test.ts` (via `tests/util/gamescreen.ts`) the map view, the scroll bars (the whole v bar (786,39)-(802,751), under the floaters) and the grow box; `panels.test.ts` the control window (Next, the pad, Help, Move All, Inspect Heroes, End Turn lit) and the treasury; `overview.test.ts` the overview floater with `hillMask(w)` (the hill/mountain pixels come from the original's own pool roll, PPC FUN_10063af8; 0 differing pixels outside them) | arrow mask origin (718,455) (on the map, outside the compared frames); overview hill pixels |
| `banner_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_09_sound_erythea.splash.png` (turn banner up: the map window inactive, the floaters still active) | whole screen; `chrome.test.ts` compares the inactive map window frame, title bar and scroll bars; `panels.test.ts` the control window (every button disabled) and the info window (plain marble) | on the map near (607,510) (not compared) |
| `cityprod_t1_full.png` | `$DEC/.devloop/shots/3200/o_cityprod.png` (Erythea turn 1, 4:17 PM run: Mirea's city window up with Heavy Inf. chosen, so the map window is inactive; the one shot with the Control Strip collapsed, its tab at (0,744)-(16,767), so the turn strip shows: "Turn 1", eight shields, Sirians boxed) | whole screen; `mapwin.test.ts` compares the turn strip (10,750)-(205,765) | over the city window (not compared) |

| `select_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_22_select_army.selected.png` (8:43 PM run: Mirea's stack selected — Sir Gregor 14 MP checked, Heavy Cav. 16 MP faded with the X, Group Move 14) | whole screen; `panels.test.ts` compares the control window (`CONTROL`) and the info window (`INFO`) | the map cursor at (398,380) |
| `step3_t1_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_36_step_east.e3.png` (same run: the hero walked to (89,11), one ring, "01", orders pending so Move and Cancel Path are lit, Grp pressed) | whole screen; `panels.test.ts` compares `CONTROL` and `INFO` | on the map (not compared) |
| `ai_t3s_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_39_end_turn.t3s.png` (same run, 3 s after End Turn: Stone Giants' AI strip complete) | whole screen; `panels.test.ts` compares `INFO` | arrow over the control window, `cursorBox(939,448)` |
| `ai_t10s_full.png` | `$DEC/.devloop/shots/3200/full_t1_t3_41_end_turn.t10s.png` (same run, 10 s after End Turn: Kingdoms' AI strip complete) | whole screen; `panels.test.ts` compares `INFO` | arrow over the control window, `cursorBox(939,448)` |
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
for src, dst in [('full_t1_t3_22_select_army.selected', 'select_t1_full'), ('full_t1_t3_36_step_east.e3', 'step3_t1_full'),
                 ('full_t1_t3_39_end_turn.t3s', 'ai_t3s_full'), ('full_t1_t3_41_end_turn.t10s', 'ai_t10s_full')]:
    Image.open(S + src + '.png').convert('RGB').save('tests/golden/' + dst + '.png')
PY
```
