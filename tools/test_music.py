"""tools/music.py: the QTMA Tune/Head parser on hand-built event words, and the committed
assets/music/*.json equal a fresh conversion of the original's resources."""
import json, os, struct, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.music import parse_head, parse_tune, convert, TIMESCALE, TUNE_IDS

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

def test_committed_music_equals_fresh_conversion():   # and the SoundFont bank (gm.json)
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
    for fn in ('sf/gm.json', 'sf/LICENSE.txt', 'sf/qt.json', 'sf/qt.wav'):   # gm.mp3's bytes depend on the LAME build
        assert open(os.path.join(out, 'music', fn), 'rb').read() == \
            open(os.path.join(ROOT, 'assets', 'music', fn), 'rb').read(), fn
    title = json.load(open(os.path.join(out, 'music', ours['music']['1024'])))
    assert title['name'] == 'RSTARTUP' and 150 < title['duration'] < 200   # ~175 s at 600/s


# --- the decoding against the original's own data ---

def _decompile():
    from dotenv import load_dotenv
    load_dotenv(os.path.join(ROOT, '.env'))
    return os.environ['WL2_DECOMPILE']


def _app():
    from tools.mac.rsrc import read_fork
    return read_fork(os.path.join(_decompile(), 'Warlords II', 'Warlords II.app'))


def test_rint0_first_notes_decode_bit_for_bit():
    # RINT0's first note words: 0x2084ad51 = 001 | part 0 | pitch 0x21 (+32 = 65 F4) |
    # velocity 0x15 (21) | duration 0x551 (1361 units = 2.268 s); 0x90020060 0x8d40003f =
    # an extended note (pitch 96 is above the short form's 32..95): part 2, pitch 96,
    # velocity 53, duration 63. Rest words (0x000000a3 = 163) move the clock.
    ev = parse_tune(_app()[('Tune', 1000)][1])
    assert ev['notes'][:10] == [
        [0, 0, 65, 21, 1361], [0, 1, 53, 27, 1687], [0, 1, 41, 15, 1697], [0, 0, 89, 27, 1620],
        [0, 2, 96, 53, 63], [163, 2, 96, 55, 72], [192, 0, 72, 13, 1144], [312, 2, 96, 39, 67],
        [418, 0, 77, 23, 909], [480, 2, 96, 23, 63]]
    assert ev['controls'][:2] == [[0, 0, 0, 0.0], [0, 0, 7, 127.0]]
    assert ev['end'] == 89279                      # 148.798 s


def test_every_tune_decodes_completely():
    # no event type the parser does not know, every note on a part the Head requests, the
    # end marker reached, pitches in MIDI range
    app = _app()
    for rid in TUNE_IDS:
        parts = {p['part'] for p in parse_head(app[('Head', rid)][1])}
        ev = parse_tune(app[('Tune', rid)][1])
        assert ev['unknown'] == 0, rid
        assert ev['end'] > 0, rid
        assert {n[1] for n in ev['notes']} <= parts, rid
        assert all(0 <= n[2] < 128 and 0 < n[3] < 128 for n in ev['notes']), rid


def _movie_music():
    """The Startup movie's music track: (media time scale, [sample duration], [sample bytes])."""
    from tools.mac.rsrc import read_fork
    path = os.path.join(_decompile(), 'Warlords II', 'Startup movie')
    moov = read_fork(path)[('moov', 13940)][1]
    data = open(path, 'rb').read()

    def atoms(b, off, end):
        while off + 8 <= end:
            size, kind = struct.unpack('>I4s', b[off:off + 8])
            yield kind, off + 8, off + size
            off += size

    def find(b, off, end, path):
        for kind, s, e in atoms(b, off, end):
            if kind == path[0]:
                if len(path) == 1:
                    return s, e
                r = find(b, s, e, path[1:])
                if r:
                    return r
        return None

    for kind, s, e in atoms(moov, 8, len(moov)):
        if kind != b'trak':
            continue
        hs, _ = find(moov, s, e, [b'mdia', b'hdlr'])
        if moov[hs + 8:hs + 12] != b'musi':
            continue
        ms, _ = find(moov, s, e, [b'mdia', b'mdhd'])
        scale = struct.unpack('>I', moov[ms + 12:ms + 16])[0]
        tbl = [b'mdia', b'minf', b'stbl']
        ts, _ = find(moov, s, e, tbl + [b'stts'])
        stts = []
        for k in range(struct.unpack('>I', moov[ts + 4:ts + 8])[0]):
            count, dur = struct.unpack('>II', moov[ts + 8 + 8 * k:ts + 16 + 8 * k])
            stts += [dur] * count
        zs, _ = find(moov, s, e, tbl + [b'stsz'])
        fixed, n = struct.unpack('>II', moov[zs + 4:zs + 12])
        sizes = [fixed] * n if fixed else list(struct.unpack('>%dI' % n, moov[zs + 12:zs + 12 + 4 * n]))
        cs, _ = find(moov, s, e, tbl + [b'stco'])
        n = struct.unpack('>I', moov[cs + 4:cs + 8])[0]
        offs = struct.unpack('>%dI' % n, moov[cs + 8:cs + 8 + 4 * n])
        assert len(offs) == len(sizes)   # one sample per chunk in this movie
        return scale, stts, [data[o:o + z] for o, z in zip(offs, sizes)]
    raise AssertionError('no music track')


def test_time_unit_is_600_per_second_per_the_startup_movie():
    # The original's Startup movie carries the title animation's music as a QuickTime music
    # track in the same event format. Its media time scale is 600 and each sample's duration
    # in the sample table equals the rests the parser sums in that sample's events: the
    # event clock runs at the media's 600 units per second, the TunePlayer's default scale.
    scale, durations, samples = _movie_music()
    assert scale == TIMESCALE == 600
    assert [parse_tune(s)['end'] for s in samples] == durations
    # and it is the same performance as RANIM (1025): the same parts, pitches and velocities
    # in the same order (the movie's copy is ~8% faster, cut to the animation)
    def by_onset(notes, k):
        groups = {}
        for t, part, pitch, vel, _d in notes:
            groups.setdefault(t, []).append((part, pitch, vel))
        return [sorted(g) for _t, g in sorted(groups.items())][:k]
    movie = parse_tune(samples[0])['notes']
    ranim = parse_tune(_app()[('Tune', 1025)][1])['notes']
    assert by_onset(movie, 60) == by_onset(ranim, 60)
