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
6. **Group select** — resolved: the original has no multi-tile selection, and the
   web now matches it in every case. What the original does (PPC authority):
   - Hover: with a stack selected, an own stack at distance >= 1 is the legs (6,
     or the boat 2 by water) unless Shift is down; with Shift (GetKeys 0x38) it
     is Select (5) (FUN_1003b4a4, PPC_0002.c:1866-2045). The cursor is
     recomputed every idle (FUN_10083144, PPC_0003.c:10404), so pressing or
     releasing Shift switches it with the pointer at rest.
   - Shift-click (cursor 5): 68k CODE_046 FUN_00000436 case 5 makes the tracker
     with command 0x834 instead of the move tracker 0x57A (CODE_046.c:174-192);
     its init PPC FUN_100a03b0 saves the old selection for Undo and calls
     FUN_10021524 (PPC_0004.c:6048-6098, PPC_0001.c:17760), which REPLACES the
     selection with the clicked tile's stack (FUN_10055c64, PPC_0002.c:13727:
     only records on that one tile, its group tag +0x11 when nonzero, at most 8).
     It never adds a stack on another tile; Shift-click on the selected stack
     itself is type 0 (nothing).
   - Grouping is per tile: a plain (legs) click walks the selection onto the
     other stack's tile; then the stack panel's rings / check / Grp button
     (FUN_1005d0cc / FUN_1005cffc; main.c StackPanelClick) put the records into
     one group and the group moves as one. The web already had all of this
     (infowin stackPanelClick, the setGroups command, Army.group).
   Fixed in the web: a Shift-press on another own stack is the select tracker —
   it no longer runs the selection's pending orders first, and a drag off it
   selects instead of previewing/moving; the cursor is recomputed at the
   release and on a 50 ms idle pass (WindowManager.idle), so it follows a new
   selection or a finished move without pointer motion. The Shift keydown/keyup
   switch itself was already in place (WindowManager.modifiers) and is now
   pinned by unit tests and tests/e2e/group-select.spec.ts.

## Cursor behaviour (checked against FUN_1003b4a4)

- Hovering an own army in the FIELD with a selection shows the legs (Move 6):
  the original's MapCursorType does the same (`!shift` → 6 by terrain); the
  click walks the selection onto that tile, which is how stacks are joined.
  The Select ring (5) appears over an own army with NO selection, over the
  selected stack itself (without Shift), and over another own army while
  Shift is held — it switches on the Shift keydown/keyup alone. With Shift
  over the selected stack itself, or over an own army with no selection, the
  cursor is the arrow (type 0).
- Hovering a city 2x2 where the garrison record stands on a different tile shows
  the castle (3): the PPC's army scan matches the exact tile only
  (FUN_1003b4a4). A widening to the whole 2x2 was tried and reverted: it breaks
  the PPC's click dispatch (shift-click an own city = nothing; plain click =
  the city window). The castle is the original's feedback there — the click
  opens the city.
