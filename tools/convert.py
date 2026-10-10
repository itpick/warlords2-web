"""Convert the original Warlords II resources into assets/ (PNG + JSON).

Sources: the original game folder $WL2_DECOMPILE/"Warlords II" (resource forks via
/..namedfork/rsrc): the app, the default terrain set "Terrain/Grasslands" and every
scenario file in the folder (the remake's ScanForScenarios, main.c:4955)."""
import json, os, struct, sys
from dotenv import load_dotenv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.mac.rsrc import read_fork
from tools.mac import pictdec, cicndec, icondec, viewdump

load_dotenv(os.path.join(ROOT, '.env'))
DEC = os.environ['WL2_DECOMPILE']
GAME = os.path.join(DEC, 'Warlords II')
APP = os.path.join(GAME, 'Warlords II.app')
TERRAIN = os.path.join(GAME, 'Terrain', 'Grasslands')   # the default terrain set
OUT = os.path.join(ROOT, 'assets')   # set by main()


def mac(b: bytes) -> str:
    return b.decode('mac_roman')


def cstr(b: bytes) -> str:                       # NUL-terminated fixed-size field
    return mac(b.split(b'\0', 1)[0])


def pstrs(data: bytes) -> list:                  # STR# resource
    n = struct.unpack('>H', data[:2])[0]; i = 2; out = []
    for _ in range(n):
        ln = data[i]; out.append(mac(data[i + 1:i + 1 + ln])); i += 1 + ln
    return out


def dump_json(obj, *path):
    with open(os.path.join(OUT, *path), 'w') as f:
        json.dump(obj, f, ensure_ascii=False)


# MacApp 'TxSt' font names: the resource stores a Pascal-string font NAME (no font id).
# Empty = the system font (font 0, Charcoal on Mac OS 8.5+); "A"/"a" = the application
# font (font 1, Geneva). Explicit names (Chicago, Illuria, Geneva) are kept as written.
SPECIAL_FONTS = {'': 'Charcoal', 'A': 'Geneva', 'a': 'Geneva'}


def txst_table(app: dict) -> dict:
    """TxSt layout (verified on 1002/1005/1011/1015 against main.c's comments):
    uint8 face, uint8 fill, int16 size, RGBColor (3 x uint16), pstring font name.
    size 0 means "the font's default size" (e.g. Chicago/Charcoal 12), as in QuickDraw."""
    out = {}
    for (t, rid), (_n, d) in sorted(app.items()):
        if t != 'TxSt':
            continue
        face = d[0]
        size, r, g, b = struct.unpack('>hHHH', d[2:10])
        name = mac(d[11:11 + d[10]]) if len(d) > 10 else ''
        out[str(rid)] = {'font': SPECIAL_FONTS.get(name, name), 'size': size, 'face': face,
                         'color': [r >> 8, g >> 8, b >> 8]}
    return out


def _side_used(name: str) -> bool:               # main.c:7693 SetupSlotUnused
    return name != '' and not (name[:4] == 'Not ' and name[4:8] in ('Used', 'used'))


def scenarios() -> list:
    """The picker's list (main.c:4955 ScanForScenarios: files with SCN 10000 and MAP 10000,
    sorted by RelString(caseSens=false)) and what it draws for each (main.c:6360-6410: the
    SCEN 10000 resource: title 20 bytes at 0, description 32 at 28, cities/ruins/players
    at bytes 76/78/80). Sides: SCN 10000 holds 8 x 20-byte side names at offset 0."""
    out = []
    for fn in os.listdir(GAME):
        p = os.path.join(GAME, fn)
        if fn.startswith('.') or os.path.isdir(p):
            continue
        r = read_fork(p)
        if ('SCN ', 10000) not in r or ('MAP ', 10000) not in r:
            continue
        sc = r[('SCEN', 10000)][1]
        scn = r[('SCN ', 10000)][1]
        sides = [cstr(scn[i * 20:(i + 1) * 20]) for i in range(8)]
        out.append({'file': fn, 'name': fn, 'title': cstr(sc[0:20]), 'description': cstr(sc[28:60]),
                    'cities': sc[76], 'ruins': sc[78], 'players': sc[80],
                    'sides': [{'name': s, 'used': _side_used(s)} for s in sides]})
    out.sort(key=lambda x: x['name'].upper())
    return out


def menus(app: dict) -> list:
    """The menu bar: MBAR 128 (int16 count, then menu ids) in order, each read from MacApp's
    'CMNU' (else a plain 'MENU'). The Apple menu (title = the apple character 0x14) is left out.
    Layout: the standard MENU header (int16 id, width, height, procID, filler; uint32
    enableFlags; Pstring title), then items until a zero-length text: Pstring text, uint8 icon,
    char key, char mark, uint8 style and, CMNU only, an int32 MacApp command number at an even
    offset (Rez 'align word'; checked on CMNU 1-9 and 128). enableFlags bit 0 = the menu,
    bit n = item n: the app ships every item disabled (0x00000001) and MacApp enables them at
    run time from its command handlers. style is kept raw (64 on shifted-key twins such as
    Ungroup, G like Group Stack)."""
    mb = app[('MBAR', 128)][1]
    out = []
    for i in range(struct.unpack('>H', mb[:2])[0]):
        mid = struct.unpack('>h', mb[2 + i * 2:4 + i * 2])[0]
        cmnu = ('CMNU', mid) in app
        d = app[('CMNU' if cmnu else 'MENU', mid)][1]
        _id, en = struct.unpack('>h8xI', d[:14])
        p = 15 + d[14]
        title = mac(d[15:p])
        if title == '\x14':
            continue
        items = []
        while d[p]:
            text = mac(d[p + 1:p + 1 + d[p]]); p += 1 + d[p]
            _icon, key, mark, style = d[p:p + 4]; p += 4
            item = {'text': text, 'key': chr(key) if key else '',
                    'enabled': bool(en >> (len(items) + 1) & 1) if len(items) < 31 else True}
            if cmnu:
                p += p & 1
                item['command'] = struct.unpack('>i', d[p:p + 4])[0]; p += 4
            item['mark'] = mark; item['style'] = style
            items.append(item)
        out.append({'id': mid, 'title': title, 'enabled': bool(en & 1), 'items': items})
    return out


def slug(name: str) -> str:
    import re
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def write_bin(rel: str, data: bytes, out: list):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(data)
    out.append(rel)


def overview_indices(pict: bytes, pal: list) -> bytes:
    """A scenario's PICT 10001 (the prerendered 224x312 overview) as one byte per pixel: the
    first pltt 1000 entry with the pixel's exact colour (the engine maps that entry's colour
    through Color2Index, as it does for PICT 1012). Every shipped overview uses pltt colours
    only; a pixel that does not is an error."""
    im = pictdec.decode(pict).convert('RGB')
    first = {}
    for i, c in enumerate(pal):
        first.setdefault(tuple(c), i)
    out, raw = bytearray(), im.tobytes()
    for i in range(0, len(raw), 3):
        px = (raw[i], raw[i + 1], raw[i + 2])
        if px not in first:
            raise ValueError(f'PICT 10001 colour {px} is not in pltt 1000')
        out.append(first[px])
    assert im.size == (224, 312), im.size
    return bytes(out)


def game_data(app: dict, terrain: dict) -> tuple:
    """Raw resources the engine parses (src/data/*.ts): each scenario's SCN/MAP/RD 10000
    (main.c GameInit copies them raw into gs, gMapTiles and gRoadData), its 'AI  ' 10000 (the
    city neighbour table PPC FUN_1001db60 takes as is: AI.bin) and its PICT 10001 (the overview
    FUN_1002869c draws instead of building one: OV.bin, see overview_indices), the default
    terrain set's DAT 30000 (unit table, main.c LoadArmySprites), 30010-30017 (hero names) and
    30020 (MAPCOLOR) (main.c LoadTerrainSprites), and the app's DAT 1011 (the item list;
    byte-equal to every scenario's 'ITM ' 10000, which PPC FUN_10039180 reads)."""
    bins, dirs = [], {}
    pltt = app[('pltt', 1000)][1]
    n = struct.unpack('>H', pltt[:2])[0]
    pal = [[c >> 8 for c in struct.unpack('>3H', pltt[16 + i * 16:22 + i * 16])] for i in range(n)]
    for sc in scenarios():
        r = read_fork(os.path.join(GAME, sc['file']))
        d = 'scenarios/' + slug(sc['file'])
        dirs[sc['file']] = d
        for t, name in (('SCN ', 'SCN'), ('MAP ', 'MAP'), ('RD  ', 'RD')):
            write_bin(f'{d}/{name}.bin', r[(t, 10000)][1], bins)
        if ('AI  ', 10000) in r:
            write_bin(f'{d}/AI.bin', r[('AI  ', 10000)][1], bins)
        if ('PICT', 10001) in r:
            write_bin(f'{d}/OV.bin', overview_indices(r[('PICT', 10001)][1], pal), bins)
    for i in [30000, 30020] + list(range(30010, 30018)):
        write_bin(f'terrain/Grasslands/DAT{i}.bin', terrain[('DAT ', i)][1], bins)
    write_bin('data/DAT1011.bin', app[('DAT ', 1011)][1], bins)
    return sorted(bins), dirs


def cursors(app: dict) -> list:
    """The app's 'crsr' colour cursors -> cursors/<id>.png + data/cursors.json hotspots
    (tools/mac/crsrdec.py)."""
    from tools.mac import crsrdec
    os.makedirs(os.path.join(OUT, 'cursors'), exist_ok=True)
    ids, hot = [], {}
    for (t, rid), (_n, data) in sorted(app.items()):
        if t != 'crsr':
            continue
        im, hx, hy = crsrdec.decode(data)
        im.save(os.path.join(OUT, 'cursors', f'{rid}.png'))
        ids.append(rid)
        hot[str(rid)] = {'hotX': hx, 'hotY': hy}
    dump_json(hot, 'data', 'cursors.json')
    return ids


def main(argv=None):
    import argparse
    global OUT
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.environ.get('WL2_ASSETS_OUT') or os.path.join(ROOT, 'assets'))
    OUT = ap.parse_args(argv).out
    for d in ('pict', 'cicn', 'icons', 'data'):
        os.makedirs(os.path.join(OUT, d), exist_ok=True)
    app = read_fork(APP)
    terrain = read_fork(TERRAIN)
    pict, cicn, failed = [], [], []
    for src in (app, terrain):
        for (t, rid), (_n, data) in sorted(src.items()):
            try:
                if t == 'PICT' and rid not in pict:
                    pictdec.decode(data).save(os.path.join(OUT, 'pict', f'{rid}.png')); pict.append(rid)
                elif t == 'cicn' and rid not in cicn:
                    cicndec.decode(data).save(os.path.join(OUT, 'cicn', f'{rid}.png')); cicn.append(rid)
            except Exception as e:                 # report, keep going
                failed.append(f'{t} {rid}: {e!r}')
    # small colour icons (ics8 + ics# mask), e.g. the scenario document icon 133 (main.c:6341 PlotIconID)
    icon = []
    for (t, rid), (_n, data) in sorted(app.items()):
        if t == 'ics8' and ('ics#', rid) in app:
            icondec.decode(data, app[('ics#', rid)][1]).save(os.path.join(OUT, 'icons', f'{rid}.png')); icon.append(rid)
    for f in failed:
        print('FAILED', f, file=sys.stderr)

    pal = app[('pltt', 1000)][1]
    n = struct.unpack('>H', pal[:2])[0]
    entries = [struct.unpack('>3H', pal[16 + i * 16:22 + i * 16]) for i in range(n)]
    dump_json([[c >> 8 for c in e] for e in entries], 'data', 'pltt1000.json')
    dump_json({str(rid): pstrs(d) for (t, rid), (_n, d) in sorted(app.items()) if t == 'STR#'},
              'data', 'strings.json')
    dat = app[('DAT ', 1000)][1]
    dump_json([mac(s) for s in dat.split(b'\0')], 'data', 'dat1000.json')
    dump_json({str(rid): viewdump.dump(d) for (t, rid), (_n, d) in sorted(app.items()) if t == 'View'},
              'data', 'views.json')
    dump_json(txst_table(app), 'data', 'txst.json')
    dump_json(scenarios(), 'data', 'scenarios.json')
    dump_json(menus(app), 'data', 'menus.json')
    bins, dirs = game_data(app, terrain)
    curs = cursors(app)

    # manifest.json is shared with tools/fonts.py: keep the keys this tool does not own
    mpath = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest['pict'] = sorted(pict)
    manifest['cicn'] = sorted(cicn)
    manifest['icon'] = sorted(icon)
    manifest['bin'] = bins
    manifest['scenarioDirs'] = dirs
    manifest['cursors'] = curs
    # 'sounds' is owned by a one-time copy, not this converter: the original's 'snd '
    # resources were extracted to warlords2-decompile/assets/sounds and copied to
    # assets/sounds/<id>-<name>.wav (36 files). Preserve the key here so a wholesale
    # asset regeneration does not drop it; re-add files there if the copy ever changes.
    # 'music' is owned by tools/music.py (npm run assets:music): the Tune/Head resources as
    # assets/music/<id>-<name>.json; preserved here like every key this tool does not set.
    dump_json(manifest, 'manifest.json')
    if failed:                                     # a decoder regression must not drop assets silently
        sys.exit(1)


if __name__ == '__main__':
    main()
