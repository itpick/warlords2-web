"""'crsr' colour cursor -> RGBA 16x16 PNG + hotspot.
Layout (Inside Macintosh: Imaging With QuickDraw, "Color Cursor Resource"; big-endian):
crsrType u16 (0x8001), crsrMap u32 (offset of the PixMap), crsrData u32 (offset of the pixel
data), crsrXData u32, crsrXValid u16, crsrXHandle u32, crsr1Data 16x u16, crsrMask 16x u16,
crsrHotSpot (v i16, h i16), crsrXTable u32, crsrID u32. The PixMap: baseAddr u32, rowBytes u16
(& 0x3FFF), bounds (t,l,b,r i16), pmVersion, packType, packSize u32, hRes, vRes u32, pixelType,
pixelSize, cmpCount, cmpSize u16, planeBytes u32, pmTable u32 (offset of the colour table:
ctSeed u32, ctFlags u16, ctSize u16, then (value u16, r, g, b u16) x (ctSize+1)), pmReserved u32.
A pixel is drawn where its crsrMask bit is 1 (alpha 255), else transparent."""
import struct
from PIL import Image


def decode(d: bytes):
    _t, map_off, data_off = struct.unpack('>HII', d[:10])
    mask = struct.unpack('>16H', d[0x34:0x54])
    hot_v, hot_h = struct.unpack('>hh', d[0x54:0x58])
    pm = d[map_off:map_off + 50]
    row_bytes = struct.unpack('>H', pm[4:6])[0] & 0x3FFF
    t, l, b, r = struct.unpack('>4h', pm[6:14])
    pixel_size = struct.unpack('>H', pm[32:34])[0]
    table_off = struct.unpack('>I', pm[42:46])[0]
    n = struct.unpack('>H', d[table_off + 6:table_off + 8])[0] + 1
    ctab = {}
    for i in range(n):
        v, cr, cg, cb = struct.unpack('>4H', d[table_off + 8 + i * 8:table_off + 16 + i * 8])
        ctab[v] = (cr >> 8, cg >> 8, cb >> 8)
    w, h = r - l, b - t
    im = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    for y in range(min(h, 16)):
        row = d[data_off + y * row_bytes:data_off + (y + 1) * row_bytes]
        for x in range(min(w, 16)):
            bit = x * pixel_size
            v = (row[bit >> 3] >> (8 - pixel_size - (bit & 7))) & ((1 << pixel_size) - 1)
            if (mask[y] >> (15 - x)) & 1:
                im.putpixel((x, y), ctab.get(v, (0, 0, 0)) + (255,))
    return im, hot_h, hot_v
