"""tools/soundfont.py: the SF2 reader's zone merging on a hand-built bank, the subset and the
stream layout, and the committed assets/music/sf bank."""
import json, math, os, struct, subprocess, sys
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools import soundfont as S


def chunk(cid, body):
    return cid + struct.pack('<I', len(body)) + body + (b'\0' if len(body) & 1 else b'')


def gen(oper, v):
    if isinstance(v, tuple):
        return struct.pack('<HBB', oper, *v)
    return struct.pack('<Hh', oper, v)


def tiny_sf2():
    """One 1000-frame sample (a 441 Hz sine at 44.1 kHz, root key 69, looped 100..900), one
    instrument (a global zone: attack 0 tc = 1 s; zones for keys 0-59 and 60-127, the upper
    one with fineTune +7) and one preset 0:5 (a global coarseTune +1, a zone limiting keys to
    50-70 with initialAttenuation 30)."""
    frames = (np.sin(2 * np.pi * 441 * np.arange(1000) / 44100) * 16000).astype('<i2').tobytes()
    smpl = frames + bytes(92)   # the spec's 46 zero frames after a sample
    G = S.G
    igen = [gen(G['attackVolEnv'], 0),                                               # global zone
            gen(G['keyRange'], (0, 59)), gen(G['sampleModes'], 1), gen(G['sampleID'], 0),
            gen(G['keyRange'], (60, 127)), gen(G['fineTune'], 7), gen(G['sampleModes'], 1), gen(G['sampleID'], 0),
            gen(0, 0)]
    ibag = struct.pack('<HH', 0, 0) + struct.pack('<HH', 1, 0) + struct.pack('<HH', 4, 0) + struct.pack('<HH', 8, 0)
    inst = struct.pack('<20sH', b'Sine', 0) + struct.pack('<20sH', b'EOI', 3)
    pgen = [gen(G['coarseTune'], 1),
            gen(G['keyRange'], (50, 70)), gen(G['initialAttenuation'], 30), gen(G['instrument'], 0),
            gen(0, 0)]
    pbag = struct.pack('<HH', 0, 0) + struct.pack('<HH', 1, 0) + struct.pack('<HH', 4, 0)
    phdr = struct.pack('<20sHHHIII', b'Lead', 5, 0, 0, 0, 0, 0) + struct.pack('<20sHHHIII', b'EOP', 0, 0, 2, 0, 0, 0)
    shdr = struct.pack('<20sIIIIIBbHH', b'sine', 0, 1000, 100, 900, 44100, 69, -3, 0, 1) + bytes(46)
    pdta = (chunk(b'phdr', phdr) + chunk(b'pbag', pbag) + chunk(b'pmod', bytes(10)) + chunk(b'pgen', b''.join(pgen)) +
            chunk(b'inst', inst) + chunk(b'ibag', ibag) + chunk(b'imod', bytes(10)) + chunk(b'igen', b''.join(igen)) +
            chunk(b'shdr', shdr))
    body = b'sfbk' + chunk(b'LIST', b'INFO' + chunk(b'ifil', struct.pack('<HH', 2, 1))) + \
        chunk(b'LIST', b'sdta' + chunk(b'smpl', smpl)) + chunk(b'LIST', b'pdta' + pdta)
    return b'RIFF' + struct.pack('<I', len(body)) + body


def test_zones_merge_as_the_spec_says():
    sf = S.read_sf2(tiny_sf2())
    zones = sf['presets'][(0, 5)]
    G = S.G
    assert [z[G['keyRange']] for z in zones] == [(50, 59), (60, 70)]          # ranges intersect
    assert [z[G['attackVolEnv']] for z in zones] == [0, 0]                     # instrument global zone
    assert [z.get(G['coarseTune'], 0) for z in zones] == [1, 1]               # preset generators add
    assert [z.get(G['fineTune'], 0) for z in zones] == [0, 7]
    assert [z[G['initialAttenuation']] for z in zones] == [30, 30]
    r = S.region(zones[1], sf['samples'][0], 0)
    assert r['root'] == 69 and r['tune'] == 100 + 7 - 3                       # coarse + fine + correction
    assert r['loop'] == [100, 900] and r['env'][1] == 1.0                      # 0 timecents = 1 s


def test_subset_keeps_only_the_zones_notes_reach():
    sf = S.read_sf2(tiny_sf2())
    meta, blob = S.subset(sf, {(0, 5): {(55, 100)}})
    assert [(r['lo'], r['hi']) for r in meta['presets']['0:5']] == [(50, 59)]
    assert meta['samples'] == [[0, 1000, 44100]] and len(blob) == 2000


def test_stream_layout_sync_burst_and_loop_tail():
    sf = S.read_sf2(tiny_sf2())
    meta, stream = S.build_bank(sf, {(0, 5): {(65, 100)}})
    at, n = meta['sync']
    assert np.allclose(stream[at:at + n], S.sync_burst())
    off, frames, rate = meta['samples'][0]
    x = stream[at + off:at + off + frames]
    # the sample's frames, then the loop (100..900) repeated past its end
    src = np.sin(2 * np.pi * 441 * np.arange(1000) / 44100) * 16000 / 32768
    assert np.allclose(x[:900], src[:900], atol=1e-4)
    assert np.allclose(x[900:1700], src[100:900], atol=1e-4)
    assert frames >= 900 + S.LOOP_TAIL


def test_sync_burst_first_values_match_the_player():
    # src/audio/soundfont.ts syncBurst: the same LCG (tests/unit/soundfont.test.ts pins these)
    b = S.sync_burst()
    assert [round(v, 6) for v in b[:3]] == [0.155154, -0.195186, 0.174961]


def test_committed_bank():
    meta = json.load(open(os.path.join(ROOT, 'assets', 'music', 'sf', 'gm.json')))
    mp3 = os.path.join(ROOT, 'assets', 'music', 'sf', 'gm.mp3')
    assert meta['rate'] == 44100 and meta['sync'] == [S.SYNC_AT, S.SYNC_LEN]
    # every part of every tune finds its preset; every note at least one zone
    from tools.music import wanted_notes
    songs = [json.load(open(os.path.join(ROOT, 'assets', 'music', f)))
             for f in sorted(os.listdir(os.path.join(ROOT, 'assets', 'music'))) if f.endswith('.json')]
    for (bank, program), notes in wanted_notes(songs).items():
        regs = meta['presets'][f'{bank}:{program}']
        for k, v in notes:
            assert any(r['lo'] <= k <= r['hi'] and r['vlo'] <= v <= r['vhi'] for r in regs), (bank, program, k, v)
    # the MP3 holds the whole stream: decoded, it is at least as long as the last sample's end
    pcm = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', mp3, '-f', 's16le', '-ac', '1', 'pipe:1'],
                         capture_output=True, check=True).stdout
    off, frames, _rate = meta['samples'][-1]
    assert len(pcm) // 2 >= S.SYNC_AT + off + frames
    assert os.path.getsize(mp3) < 3_000_000                                    # the size budget
    assert 'GeneralUser GS' in open(os.path.join(ROOT, 'assets', 'music', 'sf', 'LICENSE.txt')).read()
