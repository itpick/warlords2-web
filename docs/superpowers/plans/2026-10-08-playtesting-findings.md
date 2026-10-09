# Playtesting findings — 8 Oct 2026 (live play, fast mode, Erythea)

From the owner's first real session on the dev server. Each item cites what the
original does (the PPC / the C remake as reference).

## Fixed this session

1. **WAR graphic drawn whole** (magenta box with explosion + skull + question mark
   all visible): `showWar` blitted the entire PICT 10003. The original draws only
   the keyed 128×120 explosion-with-WAR sub-rect (main.c DrawBattleWarOnMap:
   src (0,0) 128×120, dst tile−40,−40, mode 36, key = pixel (0,0)). Fixed and
   pinned by a test.
2. **Turn-strip highlight frozen on the human's shield**: the strip read
   `state.current`, which the engine has already advanced past the AI turns. The
   strip now highlights `ctl.ai.player` while a computer turn plays (the
   original's gs+0x110 behaviour).

## Open

3. **City window, Build pane: no selection ring** — the owner expects a white
   circle around the chosen army item. The original's ShowCityWindow tab 2 draws
   no ring on the build list (each item's DrawProdView ring is the player's
   colour); the lavender selection oval (main.c 25726-25733) belongs to the
   separate buy-production dialog, over a selected EMPTY slot. Decide which the
   owner means, then either port the oval to the web's slot row or leave as
   pixel-matched. The web's golden test (cityprod_t1_full.png) already matches
   the original's selected appearance.
4. **City window: the bottom buttons (tabs) do nothing** — the web beeps
   (milestone-5 placeholder). The original switches panes: Info / Build /
   Production / Vectoring, and clicking Build/Prod/Vect while viewing a foreign
   city jumps to the player's own nearest city (main.c 26290-26300).
5. **City window default selection**: the original's build tab starts
   `selectedType` from the city's current production (main.c 25816), not the
   far right. Verify what the owner means (the four slot views' `sel` in the buy
   dialog starts at 0, leftmost).
6. **Group select** — with a stack selected, adding more stacks to move with:
   the original tags groups (shift-click, FUN_10055c64's group ids at unit+0x11;
   the cursor over an own army with a selection is Select 5 either way). The web
   has no group mechanics: `select()` replaces the selection, and shift-click
   does the same. Port the original's group tagging (the engine already carries
   Army.group and the tag helpers from the M2 work; the Grp button exists in the
   info panel's art).

## Cursor behaviour (checked, faithful — no change)

- Hovering an own army in the FIELD with a selection shows the legs (Move 6):
  the original's MapCursorType does the same (`!shift` → 6 by terrain). The
  Select ring (5) appears over an own army with NO selection, over the selected
  stack itself, and on shift-click over an own army.
- Hovering a city 2x2 where the garrison record stands on a different tile shows
  the castle (3): the PPC's army scan matches the exact tile only
  (FUN_1003b4a4). A widening to the whole 2x2 was tried and reverted: it breaks
  the PPC's click dispatch (shift-click an own city = nothing; plain click =
  the city window). The castle is the original's feedback there — the click
  opens the city.
