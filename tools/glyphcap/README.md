# glyphcap: capture the Mac's smoothed system font

Mac OS 8.6 anti-aliases the system font (Charcoal 12, TrueType only: no NFNT strike exists on
the disk). Instead of re-implementing Apple's rasteriser, the web build replays glyphs the Mac
drew itself. The capture covers several (fore, back) colour pairs; at run time the 0000/FFFF
set supplies each glyph's coverage levels and a measured blend table supplies the colours (see
"At run time" and "Blend table" below). Evidence that this is needed: the original's
picker list and menu bar text contain intermediate greys (e.g. 102, 113, 174 in
`$DEC/.devloop/shots/3200/screens_fixorig_02_picker.png`), and the captured sets reproduce
those pixels exactly (`tests/unit/text.test.ts`, fixtures in `tests/fixtures/`).

`npm run assets:smooth` (tools/glyphcap/replay.sh, part of `npm run assets`) replays every
slice command and the blend table below from the committed capture PNGs.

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

At run time a (family, size) with captured sets (Charcoal 12, Chicago 12) always draws
smoothed, whatever the port's colours; other fonts draw from their bitmap strike. Advances and
metrics come from the sets (the 0000/FFFF set first), so `stringWidth` never depends on colour.
Each glyph pixel's coverage level (0..15) is read from the 0000/FFFF set, whose pixels keep all
15 levels, and drawn through the measured blend table (below) for the fore colour. Glyphs
composite onto the destination one at a time, like the Mac does, so overlaps (30 of 224 glyphs
ink past their advance or left of the pen) and bold's +1 pass go through the same table. A fore
colour the table lacks falls back to a linear blend, dest*(1-c) + fore*c snapped to the CLUT,
which can miss the Mac by one CLUT entry: add that colour to sheet 3 instead.

## Chicago 12 (DEV_GLYPH_SHEET 2)

Mac OS 8.6 also smooths Chicago 12 (through its TrueType outline): the original's T3DButton
labels contain greys no layer colour gives (e.g. 39, 143, 220 in "More Choices"). Set
`DEV_GLYPH_SHEET 2`: the sheet uses `GetFNum("\pChicago")` and draws two pages of four sheets
(click between them), same layout as above:

| page | (0,40) | (512,40) | (0,410) | (512,410) |
|------|--------|----------|---------|-----------|
| 1 `glyphs_chicago12_p1.png` | 0000/BBBB | DDDD/BBBB | 8888/BBBB | 0000/FFFF |
| 2 `glyphs_chicago12_p2.png` | 7777/CCCC | BBBB/CCCC | 4444/FFFF | AAAA/0000 (not sliced: the black advance runs are invisible on black) |

```bash
sl tools/glyphcap/glyphs_chicago12_p1.png Chicago 12 0000 BBBB --at 0,40
sl tools/glyphcap/glyphs_chicago12_p1.png Chicago 12 DDDD BBBB --at 512,40
sl tools/glyphcap/glyphs_chicago12_p1.png Chicago 12 8888 BBBB --at 0,410 --omit 0,742,160,768
sl tools/glyphcap/glyphs_chicago12_p1.png Chicago 12 0000 FFFF --at 512,410
sl tools/glyphcap/glyphs_chicago12_p2.png Chicago 12 7777 CCCC --at 0,40
sl tools/glyphcap/glyphs_chicago12_p2.png Chicago 12 BBBB CCCC --at 512,40
sl tools/glyphcap/glyphs_chicago12_p2.png Chicago 12 4444 FFFF --at 0,410 --omit 0,742,160,768
```

Only the 0000/FFFF set is needed for drawing (levels); the other pairs were the evidence that
the blend is a fixed function of (fore, destination, level) and do not depend on the port's back
colour (the original's buttons draw with back = white). Chicago's bitmap strike stays in use for
other sizes.

## Blend table (DEV_GLYPH_SHEET 3)

Linear coverage blending snapped to the nearest CLUT entry misses the Mac by one entry on ~2%
of label pixels (e.g. black at level 3 over 0xDDDD: the Mac draws 183, linear 176.8 -> 171).
The Mac's result is a fixed function of (fore, destination entry, coverage level 0..15) and is
font-independent. `DEV_GLYPH_SHEET 3` draws Charcoal 12 'w' (all 15 levels) in each of 10 fores
(0000 8888 DDDD 7777 BBBB 4444 AAAA FFFF/FFFF/CCCC FFFF 5555) over each of the 256 pltt entries;
`blend.py` reads it into `assets/fonts/smooth/blend.json` (manifest key `blend`):

```bash
WL_PORT=3202 tools/infinitemac/devloop/wl.sh move 1000 700
WL_PORT=3202 tools/infinitemac/devloop/wl.sh shot blendtable
uv run --with pillow python tools/glyphcap/blend.py tools/glyphcap/blendtable.png
```

The table reproduces all 102 (fore, dest, level) cases seen in the Chicago captures and in the
original's Game Setup buttons. At run time a fore colour in the table draws through it, taking
levels from the font's 0000/FFFF set; other fores use the linear blend.
