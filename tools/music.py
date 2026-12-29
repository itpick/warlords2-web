"""Convert the original's background music ('Tune' + 'Head' resources 1000-1025 in the app's
resource fork) into compact JSON for the web player (src/audio/music.ts).

The original plays these through the QuickTime Music Architecture (main.c LoadAndPlayMusic /
PPC FUN_10092484 SelectMusic: TuneSetHeader(Head), TuneQueue(Tune, rate 1.0)). Both resources
are QTMA event streams of big-endian 32-bit words (Inside Macintosh: QuickTime Music
Architecture, "QuickTime Music Events"):

  000  rest            duration:29
  001  note            part:5 pitch:6 (+32) velocity:7 duration:11
  010  controller      part:5 controller:8 value:16 (8.8 fixed)
  011  marker          subtype:8 value:16          (0x60000000 = end of stream)
  1001 extended note   part:12 pitch:16 | 10 velocity:7 duration:22
  1010 extended ctl    part:12 controller:14(?) | 10 value:16 (low half)
  1111 general event   part:12 length:16 | ... data ... | 11 subtype:14 length:16
  other 1xxx           reserved two-word events, skipped

Head general events of subtype 1 (kGeneralEventNoteRequest) carry a NoteRequest:
NoteRequestInfo (flags u8, reserved u8, polyphony u16, typicalPolyphony Fixed) then a
ToneDescription (synthesizerType OSType, synthesizerName Str31, instrumentName Str31,
instrumentNumber s32, gmNumber s32). Instrument numbers >= 16385 (kFirstDrumkit) are GM drum
kits: the part plays percussion (pitch = GM drum key).

Times are in the TunePlayer's default time scale, 600 units per second (TuneQueue is called
with rate 0x10000 = 1.0 and the header sets no other scale). Output per tune:
  {"id", "name", "duration" (s), "parts": [{"part", "gm", "drum", "instrument", "polyphony"}],
   "notes": [[start s, part, pitch, velocity, dur s], ...]   (sorted by start),
   "controls": [[time s, part, controller, value], ...]}     (volume 7, pan 10, ... 8.8 -> float)

The instruments: QuickTime's synthesizer plays these parts on the QuickTime Musical
Instruments. Two banks are written to music/sf, each cut to the presets and key ranges the
converted notes reach: qt.json + qt.wav, those instruments themselves (tools/qtinstruments.py,
from the extension in the emulator's System Folder: $INFINITE_MAC's disk manifest and the
chunks), and gm.json + gm.mp3 (+ LICENSE.txt), the free GeneralUser GS SoundFont
(tools/soundfont.py), which the player falls back to. --no-bank skips both (the tune JSONs
need only the original's resources; the banks also need the pinned SoundFont, fetched once
into $WL2_SF_CACHE or ~/.cache/wl2-soundfont, ffmpeg, numpy, scipy and machfs).
"""
import argparse, json, os, struct, sys
from dotenv import load_dotenv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools.mac.rsrc import read_fork

TIMESCALE = 600              # TunePlayer default units per second
FIRST_DRUMKIT = 16385        # kFirstDrumkit: instrumentNumber >= this is a GM drum kit
TUNE_IDS = range(1000, 1026)  # RINT0..RINT23, 1024 RSTARTUP, 1025 RANIM
QT_GAIN = 0.4                # the QuickTime bank against GeneralUser GS: the same median RMS over the 26 tunes (offline renders)


def _words(data: bytes) -> list:
    return list(struct.unpack('>%dI' % (len(data) // 4), data[:len(data) // 4 * 4]))


def _pstr(b: bytes) -> str:
    return b[1:1 + min(b[0], 31)].decode('mac_roman')


def parse_head(data: bytes) -> list:
    """The Head's note requests: [{"part", "gm", "drum", "instrument", "polyphony", "synth"}]."""
    w = _words(data)
    parts = []
    i = 0
    while i < len(w):
        x = w[i]
        if x == 0x60000000 or x >> 28 == 0x6 and (x >> 24) & 0xF == 0:   # end marker
            break
        if x >> 28 != 0xF:                       # not a general event: skip one word
            i += 1
            continue
        part, length = (x >> 16) & 0xFFF, x & 0xFFFF
        if length < 2:                           # malformed: stop rather than loop
            break
        body = struct.pack('>%dI' % (length - 2), *w[i + 1:i + length - 1])
        tail = w[i + length - 1]
        subtype = (tail >> 16) & 0x3FFF
        if subtype == 1 and len(body) >= 8 + 4 + 32 + 32 + 8:   # kGeneralEventNoteRequest
            _flags, _res, poly = struct.unpack('>BBH', body[:4])
            synth = _pstr(body[12:44])
            inst_name = _pstr(body[44:76])
            inst_num, gm = struct.unpack('>ii', body[76:84])
            drum = inst_num >= FIRST_DRUMKIT or gm >= FIRST_DRUMKIT
            parts.append({'part': part, 'gm': gm, 'drum': drum, 'instrument': inst_name,
                          'polyphony': poly, 'synth': synth})
        i += length
    return parts


def parse_tune(data: bytes) -> dict:
    """The Tune's events in time units: {"notes": [[t, part, pitch, vel, dur]],
    "controls": [[t, part, ctl, value]], "end": t, "unknown": count}."""
    w = _words(data)
    t = 0
    notes, controls = [], []
    unknown = 0
    i = 0
    while i < len(w):
        x = w[i]
        top3 = x >> 29
        if top3 == 0:                            # rest
            t += x & 0x1FFFFFFF
            i += 1
        elif top3 == 1:                          # note
            part = (x >> 24) & 0x1F
            pitch = ((x >> 18) & 0x3F) + 32
            vel = (x >> 11) & 0x7F
            dur = x & 0x7FF
            if vel:
                notes.append([t, part, pitch, vel, dur])
            i += 1
        elif top3 == 2:                          # controller
            part = (x >> 24) & 0x1F
            ctl = (x >> 16) & 0xFF
            val = struct.unpack('>h', struct.pack('>H', x & 0xFFFF))[0] / 256.0
            controls.append([t, part, ctl, val])
            i += 1
        elif top3 == 3:                          # marker
            if (x >> 16) & 0xFF == 0:            # kMarkerEventEnd
                break
            i += 1
        else:
            top4 = x >> 28
            if top4 == 0xF:                      # general event: skip by its length
                length = x & 0xFFFF
                i += max(length, 2)
                continue
            if i + 1 >= len(w):
                break
            y = w[i + 1]
            if top4 == 0x9:                      # extended note
                part = (x >> 16) & 0xFFF
                p = x & 0xFFFF
                pitch = p if p < 256 else p / 256.0   # >255: 8.8 fractional pitch
                vel = (y >> 22) & 0x7F
                dur = y & 0x3FFFFF
                if vel:
                    notes.append([t, part, pitch, vel, dur])
            elif top4 == 0xA:                    # extended controller
                part = (x >> 16) & 0xFFF
                ctl = x & 0x3FFF
                val = struct.unpack('>h', struct.pack('>H', y & 0xFFFF))[0] / 256.0
                controls.append([t, part, ctl, val])
            else:
                unknown += 1
            i += 2
    return {'notes': notes, 'controls': controls, 'end': t, 'unknown': unknown}


def _sec(u) -> float:
    return round(u / TIMESCALE, 3)


def convert(tune: bytes, head: bytes, rid: int, name: str) -> dict:
    parts = parse_head(head)
    ev = parse_tune(tune)
    notes = sorted(([_sec(t), p, pitch, v, _sec(d)] for t, p, pitch, v, d in ev['notes']),
                   key=lambda n: (n[0], n[1], n[2]))
    controls = sorted(([_sec(t), p, c, v] for t, p, c, v in ev['controls']),
                      key=lambda c: (c[0], c[1]))
    end = max([ev['end']] + [t + d for t, _p, _n, _v, d in ev['notes']])
    return {'id': rid, 'name': name, 'duration': _sec(ev['end'] or end),
            'parts': [{k: p[k] for k in ('part', 'gm', 'drum', 'instrument', 'polyphony')}
                      for p in parts],
            'notes': notes, 'controls': controls}


def file_name(rid: int, name: str) -> str:
    return f'{rid}-{name.lower()}.json'


def wanted_notes(songs) -> dict:
    """{(bank, program): {(key, velocity)}}: what the converted tunes play on each preset
    (soundfont.presetKey: a kit is bank 128, program instrumentNumber - 16385)."""
    out = {}
    for song in songs:
        parts = {p['part']: p for p in song['parts']}
        for _t, part, pitch, vel, _d in song['notes']:
            p = parts.get(part)
            if p is None:
                continue
            key = (128, max(0, p['gm'] - FIRST_DRUMKIT)) if p['drum'] else (0, p['gm'] - 1)
            out.setdefault(key, set()).add((int(round(pitch)), vel))
    return out


def write_bank(songs, out_dir: str) -> None:
    from tools import soundfont
    cache = os.environ.get('WL2_SF_CACHE') or os.path.join(os.path.expanduser('~'), '.cache', 'wl2-soundfont')
    path = soundfont.fetch_sf2(cache)
    sf = soundfont.read_sf2(open(path, 'rb').read())
    meta, stream = soundfont.build_bank(sf, wanted_notes(songs))
    d = os.path.join(out_dir, 'music', 'sf')
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, 'gm.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'), sort_keys=True)
    soundfont.encode_mp3(stream, os.path.join(d, 'gm.mp3'))
    with open(os.path.join(cache, 'GeneralUser-GS-LICENSE.txt'), 'rb') as src, open(os.path.join(d, 'LICENSE.txt'), 'wb') as dst:
        dst.write(src.read())
    # the QuickTime Musical Instruments (tools/qtinstruments.py), from the emulator's disk
    from tools import qtinstruments
    qt = qtinstruments.read_bank(qtinstruments.extract_qtmi(cache))
    meta, pcm = qtinstruments.build_bank(qt, wanted_notes(songs))
    meta['audio'] = 'qt.wav'
    meta['gain'] = QT_GAIN
    with open(os.path.join(d, 'qt.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'), sort_keys=True)
    qtinstruments.write_wav(pcm, os.path.join(d, 'qt.wav'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(ROOT, 'assets'))
    ap.add_argument('--no-bank', action='store_true', help='only the tune JSONs (no SoundFont bank)')
    args = ap.parse_args()
    load_dotenv(os.path.join(ROOT, '.env'))
    app = read_fork(os.path.join(os.environ['WL2_DECOMPILE'], 'Warlords II', 'Warlords II.app'))
    os.makedirs(os.path.join(args.out, 'music'), exist_ok=True)
    listed = {}
    songs = []
    for rid in TUNE_IDS:
        if ('Tune', rid) not in app or ('Head', rid) not in app:
            continue
        name, tune = app[('Tune', rid)]
        song = convert(tune, app[('Head', rid)][1], rid, name)
        songs.append(song)
        fn = file_name(rid, name)
        with open(os.path.join(args.out, 'music', fn), 'w') as f:
            json.dump(song, f, separators=(',', ':'))
        listed[str(rid)] = fn
    # the intro movie's own tune (tools/movie.py) plays on the same bank
    from tools import movie
    _flat, data, moov = movie.read_movie(movie.movie_path(os.environ['WL2_DECOMPILE']))
    songs.append(movie.tune_song(data, moov))
    # manifest.json is shared with convert.py and fonts.py: only the 'music' key is ours
    mpath = os.path.join(args.out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest['music'] = listed
    with open(mpath, 'w') as f:
        json.dump(manifest, f, ensure_ascii=False)
    if not args.no_bank:
        write_bank(songs, args.out)


if __name__ == '__main__':
    main()
