"""tools/music.py: the QTMA Tune/Head parser on hand-built event words, and the committed
assets/music/*.json equal a fresh conversion of the original's resources."""
import json, os, struct, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.music import parse_head, parse_tune, convert, TIMESCALE

def words(*ws):
    return struct.pack('>%dI' % len(ws), *ws)

def note(part, pitch, vel, dur):           # 001 part:5 pitch-32:6 vel:7 dur:11
    return (1 << 29) | (part << 24) | ((pitch - 32) << 18) | (vel << 11) | dur

def ctl(part, c, value):                    # 010 part:5 ctl:8 value:16 (8.8)
    return (2 << 29) | (part << 24) | (c << 16) | (int(value * 256) & 0xFFFF)

def note_request(part, gm, inst_num, name=b'Harpsichord'):
    body = struct.pack('>BBHI', 0, 0, 1, 0x10000) + struct.pack('>I', 0)
    body += bytes([16]) + b'Best Synthesizer' + bytes(15)
    body += bytes([len(name)]) + name + bytes(31 - len(name))
    body += struct.pack('>ii', inst_num, gm)
    n = len(body) // 4 + 2
    return words(0xF0000000 | (part << 16) | n) + body + words(0xC0000000 | (1 << 16) | n)

def test_head_note_requests_and_drum_kit():
    head = note_request(0, 7, 7) + note_request(1, 16385, 16385, b'Standard Kit') + words(0x60000000)
    parts = parse_head(head)
    assert [(p['part'], p['gm'], p['drum'], p['instrument']) for p in parts] == \
        [(0, 7, False, 'Harpsichord'), (1, 16385, True, 'Standard Kit')]

def test_tune_rest_note_controller_extended_and_end():
    tune = words(
        ctl(0, 7, 100.0),                   # volume 100
        note(0, 60, 64, 300),               # C4, half a second
        600,                                # rest 1 s
        0x90010000 | 74,                    # extended note part 1 pitch 74
        0x80000000 | (51 << 22) | 2536,     # velocity 51, duration 2536
        0xF0000003, 0x12345678, 0xC0050003, # an unknown general event: skipped by length
        note(0, 61, 0, 10),                 # velocity 0: a silent note, dropped
        300,
        0x60000000,                         # end
        note(0, 62, 64, 10))                # after the end: ignored
    ev = parse_tune(tune)
    assert ev['controls'] == [[0, 0, 7, 100.0]]
    assert ev['notes'] == [[0, 0, 60, 64, 300], [600, 1, 74, 51, 2536]]
    assert ev['end'] == 900

def test_convert_seconds_and_sorted():
    head = note_request(0, 49, 49, b'Strings') + words(0x60000000)
    tune = words(600, note(0, 64, 80, 600), note(0, 60, 80, 300), 1200, 0x60000000)
    song = convert(tune, head, 1000, 'RINT0')
    assert song['duration'] == 1800 / TIMESCALE
    assert song['notes'] == [[1.0, 0, 60, 80, 0.5], [1.0, 0, 64, 80, 1.0]]
    assert song['parts'] == [{'part': 0, 'gm': 49, 'drum': False, 'instrument': 'Strings', 'polyphony': 1}]

def test_committed_music_equals_fresh_conversion():
    out = tempfile.mkdtemp(prefix='wl2-music-')
    json.dump({'pict': [1]}, open(os.path.join(out, 'manifest.json'), 'w'))   # a foreign key
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'music.py'), '--out', out], check=True, cwd=ROOT)
    ours = json.load(open(os.path.join(out, 'manifest.json')))
    assert ours['pict'] == [1]                                   # preserved
    committed = json.load(open(os.path.join(ROOT, 'assets', 'manifest.json')))
    assert ours['music'] == committed['music']
    assert len(ours['music']) == 26                              # RINT0..23, RSTARTUP, RANIM
    for fn in ours['music'].values():
        assert open(os.path.join(out, 'music', fn), 'rb').read() == \
            open(os.path.join(ROOT, 'assets', 'music', fn), 'rb').read(), fn
    title = json.load(open(os.path.join(out, 'music', ours['music']['1024'])))
    assert title['name'] == 'RSTARTUP' and 150 < title['duration'] < 200   # ~175 s at 600/s
