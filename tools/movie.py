"""Convert the original's "Startup movie" (QuickTime: 640x480 'smc ' video and a QTMA tune
track, 46 s) into what a browser plays: movie/intro.mp4 (the picture) and movie/intro-music.json
(the tune, in tools/music.py's format, played on the game's own instrument bank).

The file is a classic Mac movie: the data fork is one 'mdat' atom of size 0 (to the end of the
file) and the 'moov' index is a resource in the resource fork.
"""
import json, os, struct, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tools import music
from tools.mac.rsrc import parse_fork

VIDEO_SCALE, TUNE_SCALE = 24, 600      # the two tracks' mdhd time scales


def _atoms(buf):
    i = 0
    while i + 8 <= len(buf):
        n, kind = struct.unpack('>I4s', buf[i:i + 8])
        if n < 8:
            return
        yield kind, buf[i + 8:i + n]
        i += n


def _find(buf, *path):
    """Every atom at `path` under buf."""
    for kind, body in _atoms(buf):
        if kind == path[0]:
            yield from ([body] if len(path) == 1 else _find(body, *path[1:]))


def read_movie(src):
    """(a self-contained QuickTime file's bytes, the data fork, the moov atom's body)."""
    data = open(src, 'rb').read()
    fork = parse_fork(open(os.path.join(src, '..namedfork', 'rsrc'), 'rb').read())
    moov = next(v[1] for k, v in fork.items() if k[0] == 'moov')          # the whole atom
    assert data[:8] == b'\x00\x00\x00\x00mdat'
    flat = struct.pack('>I', len(data)) + data[4:] + moov
    return flat, data, next(_find(moov, b'moov'))


def tune_song(data, moov):
    """The music track as one song: each sample is a QTMA tune starting at its own time."""
    for trak in _find(moov, b'trak'):
        stbl = next(_find(trak, b'mdia', b'minf', b'stbl'))
        stsd = next(_find(stbl, b'stsd'))
        if stsd[12:16] == b'musi':
            break
    entry_size = struct.unpack('>I', stsd[8:12])[0]
    head = stsd[8 + 20: 8 + entry_size]        # size, type, reserved, data ref, flags; then events

    def table(name, skip):
        b = next(_find(stbl, name))
        return b, struct.unpack('>I', b[skip:skip + 4])[0]
    stsz, count = table(b'stsz', 8)
    fixed = struct.unpack('>I', stsz[4:8])[0]
    sizes = [fixed or struct.unpack('>I', stsz[12 + 4 * i:16 + 4 * i])[0] for i in range(count)]
    stco, nco = table(b'stco', 4)
    chunks = [struct.unpack('>I', stco[8 + 4 * i:12 + 4 * i])[0] for i in range(nco)]
    stsc, nsc = table(b'stsc', 4)
    runs = [struct.unpack('>III', stsc[8 + 12 * i:20 + 12 * i]) for i in range(nsc)]
    stts, nts = table(b'stts', 4)
    durations = []
    for i in range(nts):
        n, d = struct.unpack('>II', stts[8 + 8 * i:16 + 8 * i])
        durations += [d] * n
    samples, k = [], 0
    for c, offset in enumerate(chunks, 1):
        per = [r[1] for r in runs if r[0] <= c][-1]
        for _ in range(per):
            samples.append(data[offset:offset + sizes[k]])
            offset += sizes[k]
            k += 1
    song, start = None, 0
    for sample, duration in zip(samples, durations):
        one = music.convert(sample, head, 0, 'intro')
        at = start / TUNE_SCALE
        notes = [[round(n[0] + at, 3), *n[1:]] for n in one['notes']]
        controls = [[round(c[0] + at, 3), *c[1:]] for c in one['controls']]
        if song is None:
            song = {**one, 'notes': notes, 'controls': controls}
        else:
            song['notes'] += notes
            song['controls'] += controls
        start += duration
    song['duration'] = round(start / TUNE_SCALE, 3)
    return song


def movie_path(decompile):
    return os.path.join(decompile, 'Warlords II', 'Startup movie')


def main():
    music.load_dotenv(os.path.join(ROOT, '.env'))
    flat, data, moov = read_movie(movie_path(os.environ['WL2_DECOMPILE']))
    out = os.path.join(ROOT, 'assets', 'movie')
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, 'intro.mov')
        with open(src, 'wb') as f:
            f.write(flat)
        # doubled with hard edges, so the dithered 8-bit picture survives 4:2:0
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-map', '0:v:0', '-an',
                        '-vf', 'scale=1280:960:flags=neighbor', '-c:v', 'libx264', '-preset', 'veryslow',
                        '-tune', 'animation', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
                        os.path.join(out, 'intro.mp4')], check=True)
    with open(os.path.join(out, 'intro-music.json'), 'w') as f:
        json.dump(tune_song(data, moov), f, separators=(',', ':'))


if __name__ == '__main__':
    main()
