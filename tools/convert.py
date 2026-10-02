"""Convert the original Warlords II resources into assets/ (PNG + JSON).

Sources: the original game folder $WL2_DECOMPILE/"Warlords II" (resource forks via
/..namedfork/rsrc): the app, the default terrain set "Terrain/Grasslands" and every
scenario file in the folder (the remake's ScanForScenarios, main.c:4955)."""
import json, os, struct, sys
from dotenv import load_dotenv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.mac.rsrc import read_fork
from tools.mac import pictdec, cicndec, viewdump

load_dotenv(os.path.join(ROOT, '.env'))
DEC = os.environ['WL2_DECOMPILE']
GAME = os.path.join(DEC, 'Warlords II')
APP = os.path.join(GAME, 'Warlords II.app')
TERRAIN = os.path.join(GAME, 'Terrain', 'Grasslands')   # the default terrain set
OUT = os.path.join(ROOT, 'assets')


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


def main():
    for d in ('pict', 'cicn', 'data'):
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

    # manifest.json is shared with tools/fonts.py: keep the keys this tool does not own
    mpath = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest['pict'] = sorted(pict)
    manifest['cicn'] = sorted(cicn)
    dump_json(manifest, 'manifest.json')
    if failed:                                     # a decoder regression must not drop assets silently
        sys.exit(1)


if __name__ == '__main__':
    main()
