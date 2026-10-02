#!/usr/bin/env python3
"""Decode a small colour icon ('ics8' + its 'ics#' mask) to an RGBA PIL image.

'ics8' pixels index the Mac OS standard 8-bit colour table (clut 8; Inside Macintosh:
Imaging With QuickDraw, "Color QuickDraw"), not the app's palette: entries 0-214 are the
6x6x6 cube FF,CC,99,66,33,00 (red slowest) without black, then 10-step ramps of red, green,
blue and grey (EE,DD,BB,AA,88,77,55,44,22,11), and black last. The mask is the second
32 bytes of 'ics#'."""
from PIL import Image

_CUBE = (0xFF, 0xCC, 0x99, 0x66, 0x33, 0x00)
_RAMP = (0xEE, 0xDD, 0xBB, 0xAA, 0x88, 0x77, 0x55, 0x44, 0x22, 0x11)


def system_clut8() -> list:
    c = [(r, g, b) for r in _CUBE for g in _CUBE for b in _CUBE][:215]
    c += [(v, 0, 0) for v in _RAMP] + [(0, v, 0) for v in _RAMP] + [(0, 0, v) for v in _RAMP]
    c += [(v, v, v) for v in _RAMP] + [(0, 0, 0)]
    assert len(c) == 256
    return c


def decode(ics8: bytes, ics_mask: bytes) -> Image.Image:
    clut = system_clut8()
    mask = ics_mask[32:64]
    img = Image.new('RGBA', (16, 16))
    for y in range(16):
        bits = (mask[y * 2] << 8) | mask[y * 2 + 1]
        for x in range(16):
            a = 255 if (bits >> (15 - x)) & 1 else 0
            img.putpixel((x, y), clut[ics8[y * 16 + x]] + (a,))
    return img
