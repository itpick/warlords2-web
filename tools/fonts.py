"""Extract NFNT bitmap fonts to strike PNGs + metrics JSON.

Chicago/Geneva come from the InfiniteMac "Warlords II" disk (Mac OS 8.6: System file and the
Fonts folder suitcases), Illuria from the game's own resource fork. Layout per Inside Macintosh:
Text, "The Bitmapped Font Resource" and "The Font Family Resource".
"""
import argparse, json, os, struct, sys
from dotenv import load_dotenv
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.mac.rsrc import read_fork, parse_fork
from tools import disk

REQUIRED = ['Chicago:12', 'Geneva:9', 'Geneva:10', 'Geneva:12', 'Illuria:17', 'Illuria:24', 'Illuria:36']
DISKS = ['Warlords II', 'Mac OS 8.6 HD']  # second is the fallback if the first lacks a size

def fond_table(fork: dict) -> dict:
    """{(family, size): nfnt_id} for plain-style entries (FOND: 52-byte header, then the
    font association table: int16 count-1, entries of int16 size, style, id)."""
    out = {}
    for (t, rid), (name, d) in fork.items():
        if t != 'FOND':
            continue
        n = struct.unpack('>h', d[52:54])[0] + 1
        for i in range(n):
            size, style, fid = struct.unpack('>hhh', d[54 + i * 6:60 + i * 6])
            if style == 0 and size > 0:
                out[(name, size)] = fid
    return out

def decode_nfnt(d: bytes, family: str, size: int):
    h = struct.unpack('>13h', d[:26])
    first, last, widMax, kernMax = h[1], h[2], h[3], h[4]
    frh, ascent, descent, leading, rowWords = h[7], h[9], h[10], h[11], h[12]
    bits = d[26:26 + rowWords * 2 * frh]
    n = last - first + 3                       # chars + missing glyph + end sentinel
    lo = 26 + len(bits)
    loc = struct.unpack(f'>{n}H', d[lo:lo + n * 2])
    ow = struct.unpack(f'>{n}H', d[lo + n * 2:lo + n * 4])
    # strike: set bit = black; PIL '1;I' treats 1 as black
    img = Image.frombytes('1', (rowWords * 16, frh), bits, 'raw', '1;I')

    def glyph(k):
        return {'x': loc[k], 'w': loc[k + 1] - loc[k], 'advance': ow[k] & 0xFF, 'offset': (ow[k] >> 8) + kernMax}

    glyphs = {str(c): glyph(c - first) for c in range(first, last + 1) if ow[c - first] != 0xFFFF}
    meta = {'family': family, 'size': size, 'ascent': ascent, 'descent': descent, 'leading': leading,
            'fRectHeight': frh, 'firstChar': first, 'lastChar': last, 'widMax': widMax, 'kernMax': kernMax,
            'glyphs': glyphs,
            # QuickDraw draws this for characters without a glyph (entry lastChar+1)
            'missing': glyph(last - first + 1)}
    return img, meta

def disk_forks(infinite_mac: str, disk_name: str) -> list:
    vol = disk.open_volume(disk.assemble(infinite_mac, disk_name))
    forks = [parse_fork(disk.find_file(vol, ['System Folder', 'System']).rsrc)]
    fonts_dir = vol['System Folder']['Fonts']
    for name in fonts_dir.keys():
        forks.append(parse_fork(fonts_dir[name].rsrc))
    return forks

def lookup(forks: list, fam: str, size: int):
    for fork in forks:
        fid = fond_table(fork).get((fam, size))
        if fid is not None:
            res = fork.get(('NFNT', fid)) or fork.get(('FONT', fid))
            if res and len(res[1]) > 26:
                return res
    return None

def main():
    load_dotenv(os.path.join(ROOT, '.env'))
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.environ.get('WL2_ASSETS_OUT') or os.path.join(ROOT, 'assets'))
    ap.add_argument('--require', action='append', help='Family:size, repeatable (default: the M1 set)')
    args = ap.parse_args()
    required = args.require or REQUIRED
    game = read_fork(os.path.join(os.environ['WL2_DECOMPILE'], 'Warlords II', 'Warlords II.app'))
    out = os.path.join(args.out, 'fonts'); os.makedirs(out, exist_ok=True)
    disks = []           # lazily loaded disk fork lists, in DISKS order
    missing, written = [], []
    for spec in required:
        fam, size = spec.split(':'); size = int(size)
        found = lookup([game], fam, size)
        i = 0
        while found is None and i < len(DISKS):
            if i == len(disks):
                disks.append(disk_forks(os.environ['INFINITE_MAC'], DISKS[i]))
            found = lookup(disks[i], fam, size); i += 1
        if not found:
            missing.append(f'{fam} {size}'); continue
        img, meta = decode_nfnt(found[1], fam, size)
        img.save(os.path.join(out, f'{fam}-{size}.png'))
        json.dump(meta, open(os.path.join(out, f'{fam}-{size}.json'), 'w'))
        written.append(f'{fam}-{size}')
    if missing:
        print('missing bitmap font sizes: ' + ', '.join(missing), file=sys.stderr); sys.exit(1)
    # manifest.json is shared with tools/convert.py: this tool owns only "fonts"
    mpath = os.path.join(args.out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest['fonts'] = sorted(set(manifest.get('fonts', [])) | set(written)) if args.require else sorted(written)
    os.makedirs(args.out, exist_ok=True)
    json.dump(manifest, open(mpath, 'w'), ensure_ascii=False)

if __name__ == '__main__':
    main()
