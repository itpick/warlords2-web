"""The Terrain/Armies/Cities/Shields folders -> assets/sets/<set>/ and manifest "sets".

Pictures are stored under the id of the standard picture they replace. Run after convert.py."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tools.mac.rsrc import read_fork
from tools.mac import cicndec, pictdec

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = os.path.join(os.environ.get('WL2_DECOMPILE', os.path.join(ROOT, '..', 'warlords2-decompile')), 'Warlords II')
OUT = os.path.join(ROOT, 'assets')

# set directory -> (file, {source PICT id: replaced id} or None for "the same id", bins {name: DAT id or 'SCN'})
SETS = {
    'ice-world': ('Terrain/Ice World', None, {'SCN': ('SCN ', 30000), 'MAPCOLOR': ('DAT ', 30020)}),
    'mudflats': ('Terrain/Mudflats', None, {'TERRINFO': ('DAT ', 30030), 'MAPCOLOR': ('DAT ', 30020)}),
    'spectremia-armies': ('Armies/Spectremia Armies', {20000 + i: 30000 + i for i in range(10)},
                          {'ARMY': ('DAT ', 20000)}),
    'spectremia-cities': ('Cities/Spectremia Cities', None, {}),
    'elemental-shields': ('Shields/Elemental Shields',
                          {15000: 30010, **{15001 + i: 30030 + i for i in range(8)}, 15009: 30011, 15010: 30024}, {}),
}


def main():
    mpath = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(mpath))
    sets = {}
    for name, (file, ids, bins) in SETS.items():
        r = read_fork(os.path.join(GAME, file))
        entry = {'pict': [], 'cicn': [], 'bin': []}
        for (t, rid), (_n, data) in sorted(r.items()):
            if t not in ('PICT', 'cicn'):
                continue
            kind = t.lower()
            to = ids[rid] if ids and t == 'PICT' else rid
            os.makedirs(os.path.join(OUT, 'sets', name, kind), exist_ok=True)
            (pictdec if t == 'PICT' else cicndec).decode(data).save(os.path.join(OUT, 'sets', name, kind, f'{to}.png'))
            entry[kind].append(to)
        for b, key in bins.items():
            os.makedirs(os.path.join(OUT, 'sets', name), exist_ok=True)
            with open(os.path.join(OUT, 'sets', name, f'{b}.bin'), 'wb') as f:
                f.write(r[key][1])
            entry['bin'].append(b)
        sets[name] = entry
    manifest['sets'] = sets
    with open(mpath, 'w') as f:
        f.write(json.dumps(manifest, ensure_ascii=False))


if __name__ == '__main__':
    main()
