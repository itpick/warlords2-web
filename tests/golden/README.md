# Golden screenshots

Full-screen (1024×768) shots of the original Warlords II on Mac OS 8.6 in the emulator,
converted to RGB. Tests crop them to a window with `tests/util/geom.ts` and compare
window-local rects (`tests/util/harness.ts`).

| File | Source | Window (geom.ts) | Mouse cursor box (masked, 11×16) |
|---|---|---|---|
| `setup_full.png` | `$DEC/.devloop/shots/3200/screens_fixorig_11_setup.png` (Game Setup, View 3024, Erythea, taken while clicking the Sirians radio: rating 25%) | `setupWindowRect()` = (334,250) 353×286, main.c:7507 | screen (367,320); arrow mask origin (370,324) |
| `picker_full.png` | `$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png` (scenario picker, View 3000) | `pickerWindowRect()` = (271,213) 482×362, main.c:6247-6251 | screen (358,411) |
| `heroes_menu_full.png` | `$DEC/.devloop/shots/3200/fg_heroesmenu.png` (Isles of Sorcery, Heroes menu open: Inspect Heroes… ⇧⌘H and Hero Levels… ⇧⌘L enabled, Plant Flag ⇧⌘P and Search… ⇧⌘S disabled; Edit disabled in the bar) | whole screen; `menus.test.ts` compares the title highlight and pull-down (227,0)-(403,86) | arrow mask origin (254,9) (tip on the Heroes title) |

`setupHarness('screen')` uses `picker_full.png` uncropped (the whole screen, nothing pre-drawn), e.g. for the menu bar (rows 0-19).
`screenHarness('setup')` (harness kind `setupScreen`) does the same with `setup_full.png`.

`$DEC` = `/Users/lucaspick/workspace/itpick/warlords2-decompile`. Made once with:

```bash
uv run --with pillow python - <<'PY'
from PIL import Image
S='/Users/lucaspick/workspace/itpick/warlords2-decompile/.devloop/shots/3200/'
Image.open(S+'screens_fixorig_02_picker.png').convert('RGB').save('tests/golden/picker_full.png')
Image.open(S+'screens_fixorig_11_setup.png').convert('RGB').save('tests/golden/setup_full.png')
Image.open(S+'fg_heroesmenu.png').convert('RGB').save('tests/golden/heroes_menu_full.png')
PY
```
