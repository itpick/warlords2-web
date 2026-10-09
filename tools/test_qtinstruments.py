"""tools/qtinstruments.py: QuickTime atom containers and knob lists on hand-built data, and
the QuickTime Musical Instruments extension from the emulator's disk."""
import os, struct, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools import qtinstruments as Q


def atom(kind, aid, body=b'', children=()):
    inner = b''.join(children) if children else body
    return struct.pack('>I4sIHHI', 20 + len(inner), kind, aid, 0, len(children), 0) + inner


def test_atom_tree_knobs_and_sample_desc():
    desc = struct.pack('>4shhIhiiiiiiii', b'raw ', 1, 8, 22050 << 16, 300, 0, 100, 0, 10, 99, 60, 0, 127)
    kn = struct.pack('>II', 2, 0) + struct.pack('>Ii', Q.KNOB['attack'], 12) + struct.pack('>Ii', Q.KNOB['pan'], 452)
    root = atom(b'sean', 1, children=[atom(b'knbl', 1, kn), atom(b'sinf', 1, children=[atom(b'sdsc', 1, desc)])])
    t = Q.atom_tree(bytes(12) + root)
    assert [a[0] for a in t] == [b'knbl', b'sinf']
    k = Q.knobs(t[0][2])
    assert k == {Q.KNOB['attack']: 12, Q.KNOB['pan']: 452}
    d = Q.sample_desc(t[1][2][0][2])
    assert (d['rate'], d['id'], d['count'], d['loop_start'], d['loop_end'], d['normal']) == (22050.0, 300, 100, 10, 99, 60)
    r = Q.region(d, k, 0)
    assert r['loop'] == [10, 99] and r['env'][1] == 0.012 and r['pan'] == 0.531 and r['root'] == 60


def _qt():
    from dotenv import load_dotenv
    load_dotenv(os.path.join(ROOT, '.env'))
    cache = os.environ.get('WL2_SF_CACHE') or os.path.join(os.path.expanduser('~'), '.cache', 'wl2-soundfont')
    return Q.read_bank(Q.extract_qtmi(cache))


def test_the_extension_from_the_emulator_disk():
    qt = _qt()
    # one atomic instrument per GM program and the drum kits (16385 = Standard)
    assert all(i in qt['instruments'] for i in range(1, 129)) and 16385 in qt['instruments']
    harp = qt['instruments'][7]
    assert harp['name'] == 'Harpsichord'
    d0 = harp['zones'][0][0]
    assert (d0['format'], d0['bits'], d0['rate'], d0['normal'], d0['low'], d0['high'], d0['loop_start'], d0['loop_end']) == \
        (b'raw ', 8, 22050.0, 48, 0, 54, 5506, 6686)
    assert harp['knobs'][Q.KNOB['decay']] == 20000 and harp['knobs'][Q.KNOB['release']] == 302
    # every looped zone ends its loop on its last frame, which repeats loopStart's value:
    # the loop is [loopStart, loopEnd)
    seams = []
    for inst in qt['instruments'].values():
        for d, _k in inst['zones']:
            if d['loop_end'] > d['loop_start']:
                s = qt['samples'][d['id']][d['offset']:d['offset'] + d['count']]
                assert d['loop_end'] == d['count'] - 1
                seams.append(abs(s[d['loop_start']] - s[d['loop_end']]))
    seams.sort()
    assert len(seams) > 500 and seams[len(seams) // 2] == 0
    # a kit key range on a shared sample stored in another instrument's resource
    kit = qt['instruments'][16385]
    assert all(d['id'] in qt['samples'] for d, _k in kit['zones'])
