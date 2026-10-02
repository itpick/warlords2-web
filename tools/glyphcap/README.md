# glyphcap: capture the Mac's smoothed system font

Mac OS 8.6 anti-aliases the system font (Charcoal 12, TrueType only: no NFNT strike exists on
the disk). Instead of re-implementing Apple's rasteriser, the web build replays glyphs the Mac
drew itself, one set per (fore, back) colour pair. Evidence that this is needed: the original's
picker list and menu bar text contain intermediate greys (e.g. 102, 113, 174 in
`$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png`), and the captured sets reproduce
those pixels exactly (`tests/unit/text.test.ts`, fixtures in `tests/fixtures/`).

## 1. Draw the sheet (C remake, dev-only)

In `$DEC/src/main.c` set `#define DEV_GLYPH_SHEET 1`. At launch, after the game palette is
installed and before the scenario picker, the remake opens a window at global (0,24)-(1024,768)
and draws four sheets with `TextFont(0); TextSize(12)` (the system font):

| sheet | origin (global) | fg     | bg     |
|-------|-----------------|--------|--------|
| 0     | (0, 40)         | 0000   | FFFF   |
| 1     | (512, 40)       | 0000   | DDDD   |
| 2     | (0, 410)        | 7777   | DDDD   |
| 3     | (512, 410)      | 7777   | FFFF   |

Each sheet: four black bars at rows y, y+3, y+6, y+9 whose lengths are `GetFontInfo`'s ascent,
descent, leading and widMax; then a 16x14 grid of 32x24 cells from y+16 for chars 0x20-0xFF.
Each glyph is drawn alone with `DrawChar` at cell (x+8, y+18) after `EraseRect` in the bg
colour; row y+23 of the cell holds a black run of `CharWidth` pixels starting at the pen (the
advance, machine-readable; it replaces the planned Geneva 9 numbers and log, which do not fit
a 24 px cell and for which the remake has no logger). The sheet waits for a click.

DDDD is the menu-bar grey (screen 231 = gamma(221), pltt 1000 entry 245); 7777 is the
disabled-menu-item grey (screen 150/151 = gamma(119)).

## 2. Run it and take the shot (emulator port 3202 only)

```bash
cd $DEC
WL_PORT=3202 tools/infinitemac/devloop/relaunch_remake.sh
WL_PORT=3202 tools/infinitemac/devloop/wl.sh move 700 30      # cursor off the sheets
WL_PORT=3202 tools/infinitemac/devloop/wl.sh shot glyphs_charcoal12
cp .devloop/shots/3202/glyphs_charcoal12.png <web>/tools/glyphcap/
```

Then set the flag back to 0 and rebuild. The Control Strip covers global (0,742)-(160,768),
over the last row of sheet 2 (chars 0xF0-0xF4 grey on grey), so those cells are omitted.

## 3. Slice

```bash
S=tools/glyphcap/glyphs_charcoal12.png
sl() { uv run --with pillow python tools/glyphcap/slice.py "$@"; }
sl $S Charcoal 12 0000 FFFF --at 0,40
sl $S Charcoal 12 0000 DDDD --at 512,40
sl $S Charcoal 12 7777 DDDD --at 0,410 --omit 0,742,160,768
sl $S Charcoal 12 7777 FFFF --at 512,410
```

`slice.py` crops each cell's ink (pixels != bg), records its offset from the pen (dx, dy from
the baseline) and the advance, maps screen colours back through the display gamma (0.69) to
their pltt 1000 entries, and writes `assets/fonts/smooth/<Family>-<size>-<fg>-<bg>.png + .json`
(one atlas row, alpha 0 outside the ink) and the manifest's `smooth` list.

At run time `drawString` uses the set whose fg/bg equal the port's fore/back colours. Glyphs
composite onto the destination one at a time, like the Mac does: a captured pixel is read as
coverage c between its set's bg and fg, and the destination becomes dest*(1-c) + fore*c, snapped
to the CLUT. On untouched back colour, the exact pair's pixel is written as captured. Overlaps
(30 of 224 glyphs ink past their advance or left of the pen) and bold's +1 pass go through the
same blend. A pair that was not captured (or a glyph a set lacks) uses another set's coverage:
this is an approximation, so capture any new pair a screen needs.
