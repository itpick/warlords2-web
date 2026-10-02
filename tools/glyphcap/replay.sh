#!/bin/sh
# Rebuild the smoothed glyph sets and blend.json from the committed capture PNGs
# (the commands documented in tools/glyphcap/README.md). Run from the repo root.
set -e
sl() { uv run --with pillow python tools/glyphcap/slice.py "$@"; }
C=tools/glyphcap/glyphs_charcoal12.png
P1=tools/glyphcap/glyphs_chicago12_p1.png
P2=tools/glyphcap/glyphs_chicago12_p2.png
sl $C Charcoal 12 0000 FFFF --at 0,40
sl $C Charcoal 12 0000 DDDD --at 512,40
sl $C Charcoal 12 7777 DDDD --at 0,410 --omit 0,742,160,768
sl $C Charcoal 12 7777 FFFF --at 512,410
sl $P1 Chicago 12 0000 BBBB --at 0,40
sl $P1 Chicago 12 DDDD BBBB --at 512,40
sl $P1 Chicago 12 8888 BBBB --at 0,410 --omit 0,742,160,768
sl $P1 Chicago 12 0000 FFFF --at 512,410
sl $P2 Chicago 12 7777 CCCC --at 0,40
sl $P2 Chicago 12 BBBB CCCC --at 512,40
sl $P2 Chicago 12 4444 FFFF --at 0,410 --omit 0,742,160,768
# blend.py needs the Charcoal 0000/FFFF set above
uv run --with pillow python tools/glyphcap/blend.py tools/glyphcap/blendtable.png
