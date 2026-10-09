"""A SoundFont 2 reader and the General MIDI bank the web music player ships
(src/audio/soundfont.ts, src/audio/music.ts).

The original plays its tunes on QuickTime's software synthesizer with the QuickTime Musical
Instruments: Roland GS-style General MIDI samples, which are not ours to ship. GeneralUser GS
(S. Christian Collins, GeneralUser GS License v2.0: free use, modification and redistribution
in software; see assets/music/sf/LICENSE.txt) is a GS-style General MIDI bank of the same
lineage. This module cuts it down to what the 26 tunes play: the presets their Heads ask for
and, within each, only the zones (key x velocity ranges) some note of theirs lands in.

SF2 layout (SoundFont 2.04 spec): RIFF 'sfbk' with LIST 'sdta' (smpl: 16-bit mono samples)
and LIST 'pdta' (phdr/pbag/pgen presets -> inst/ibag/igen instruments -> shdr samples).
A preset zone points at an instrument; an instrument zone at a sample. Generators set at the
instrument level are absolute (a local zone overrides the global zone); those at the preset
level are added on top (ranges intersect). Modulators (pmod/imod) are not read: the player
applies the spec's default modulators (velocity and CC7 to attenuation, the pitch wheel).

Output (written by music.py):
  sf/gm.json  {"rate": [...], "samples": [[offset, length, rate], ...],
               "presets": {"<bank>:<program>": [region, ...]}}
      region = {"lo","hi","vlo","vhi" key/velocity range, "s" sample index, "root" key,
                "tune" cents, "scale" cents per key, "loop": [start, end] frames or null,
                "att" cB, "pan" -1..1, "fc" Hz, "q" dB, "env": [delay, attack, hold, decay,
                sustain cB, release] seconds, "kdecay"/"khold" timecents per key,
                "excl" exclusive class, "menv": [delay, attack, hold, decay, sustain 0..1,
                release] seconds with "mfc" cents (mod envelope -> filter) and "mpitch" cents}
  sf/gm.bin   every sample's frames as little-endian signed 16-bit PCM, back to back.
"""
import math, struct

# generator ids (SF2.04 section 8.1.2)
G = dict(startAddrsOffset=0, endAddrsOffset=1, startloopAddrsOffset=2, endloopAddrsOffset=3,
         startAddrsCoarseOffset=4, initialFilterFc=8, initialFilterQ=9, modEnvToPitch=7,
         endAddrsCoarseOffset=12, modEnvToFilterFc=11, pan=17,
         delayModEnv=25, attackModEnv=26, holdModEnv=27, decayModEnv=28, sustainModEnv=29,
         releaseModEnv=30, delayVolEnv=33, attackVolEnv=34, holdVolEnv=35, decayVolEnv=36,
         sustainVolEnv=37, releaseVolEnv=38, keynumToVolEnvHold=39, keynumToVolEnvDecay=40,
         instrument=41, keyRange=43, velRange=44, startloopAddrsCoarseOffset=45,
         initialAttenuation=48, endloopAddrsCoarseOffset=50, coarseTune=51, fineTune=52,
         sampleID=53, sampleModes=54, scaleTuning=56, exclusiveClass=57, overridingRootKey=58)
DEFAULTS = {G['initialFilterFc']: 13500, G['scaleTuning']: 100, G['overridingRootKey']: -1,
            G['keyRange']: (0, 127), G['velRange']: (0, 127)}
for _g in ('delayModEnv', 'attackModEnv', 'holdModEnv', 'decayModEnv', 'releaseModEnv',
           'delayVolEnv', 'attackVolEnv', 'holdVolEnv', 'decayVolEnv', 'releaseVolEnv'):
    DEFAULTS[G[_g]] = -12000
RANGES = (G['keyRange'], G['velRange'])
# generators that only mean something at the instrument level (never added from a preset)
INST_ONLY = {0, 1, 2, 3, 4, 12, 45, 50, 46, 47, 53, 54, 57, 58}


def _chunks(data, off, end):
    while off + 8 <= end:
        cid, size = data[off:off + 4], struct.unpack('<I', data[off + 4:off + 8])[0]
        yield cid, off + 8, size
        off += 8 + size + (size & 1)


def _name(b):
    return b.split(b'\0', 1)[0].decode('latin-1')


def read_sf2(data: bytes) -> dict:
    """{"smpl": bytes, "samples": [shdr dict], "presets": {(bank, program): [zone]}}; a zone is
    {"gens": {id: value}} merged as the spec says (instrument absolute, preset additive)."""
    assert data[:4] == b'RIFF' and data[8:12] == b'sfbk', 'not a SoundFont 2 file'
    lists = {}
    for cid, off, size in _chunks(data, 12, len(data)):
        if cid == b'LIST':
            lists[data[off:off + 4]] = {c: data[o:o + s] for c, o, s in _chunks(data, off + 4, off + size)}
    smpl = lists[b'sdta'][b'smpl']
    p = lists[b'pdta']

    def recs(key, fmt):
        n = struct.calcsize(fmt)
        return [struct.unpack(fmt, p[key][i:i + n]) for i in range(0, len(p[key]) - n + 1, n)]

    phdr = recs(b'phdr', '<20sHHHIII')
    pbag = recs(b'pbag', '<HH')
    pgen = recs(b'pgen', '<Hh')
    inst = recs(b'inst', '<20sH')
    ibag = recs(b'ibag', '<HH')
    igen = recs(b'igen', '<Hh')
    shdr = recs(b'shdr', '<20sIIIIIBbHH')

    def gens(table, a, b):
        out = {}
        for oper, amount in table[a:b]:
            if oper in RANGES:
                lo, hi = struct.unpack('<BB', struct.pack('<h', amount))
                out[oper] = (lo, hi)
            else:
                out[oper] = amount
        return out

    def zones(hdrs, bags, table, idx, link):
        """The zones of record idx: (global gens, [local gens]) (a first zone without the link
        generator is the global zone)."""
        b0, b1 = hdrs[idx][-1 if hdrs is inst else 3], hdrs[idx + 1][-1 if hdrs is inst else 3]
        zs = [gens(table, bags[b][0], bags[b + 1][0]) for b in range(b0, b1)]
        glob = {}
        if zs and link not in zs[0]:
            glob = zs.pop(0)
        return glob, [z for z in zs if link in z]

    samples = [dict(name=_name(s[0]), start=s[1], end=s[2], loopstart=s[3], loopend=s[4], rate=s[5],
                    pitch=s[6], corr=s[7], link=s[8], type=s[9]) for s in shdr[:-1]]
    presets = {}
    for pi in range(len(phdr) - 1):
        bank, program = phdr[pi][2], phdr[pi][1]
        pglob, pzones = zones(phdr, pbag, pgen, pi, G['instrument'])
        out = []
        for pz in pzones:
            pg = {**pglob, **pz}
            iglob, izones = zones(inst, ibag, igen, pg[G['instrument']], G['sampleID'])
            for iz in izones:
                g = {**DEFAULTS, **iglob, **iz}
                for oper, v in pg.items():
                    if oper in RANGES:
                        lo, hi = g[oper]
                        g[oper] = (max(lo, v[0]), min(hi, v[1]))
                    elif oper not in INST_ONLY and oper != G['instrument']:
                        g[oper] = g.get(oper, 0) + v
                if g[G['keyRange']][0] <= g[G['keyRange']][1] and g[G['velRange']][0] <= g[G['velRange']][1]:
                    out.append(g)
        presets[(bank, program)] = out
    return {'smpl': smpl, 'samples': samples, 'presets': presets}


def tc(v) -> float:
    """Timecents -> seconds (-12000 or less is instant)."""
    return 0.0 if v <= -12000 else round(2.0 ** (v / 1200.0), 4)


def region(g: dict, s: dict, sid: int) -> dict:
    """A merged zone's generators as the player's region (see the module docstring)."""
    gv = lambda k, d=0: g.get(G[k], d)
    start = gv('startAddrsOffset') + 32768 * gv('startAddrsCoarseOffset')
    end = (s['end'] - s['start']) + gv('endAddrsOffset') + 32768 * gv('endAddrsCoarseOffset')
    ls = s['loopstart'] - s['start'] + gv('startloopAddrsOffset') + 32768 * gv('startloopAddrsCoarseOffset')
    le = s['loopend'] - s['start'] + gv('endloopAddrsOffset') + 32768 * gv('endloopAddrsCoarseOffset')
    mode = gv('sampleModes') & 3
    root = gv('overridingRootKey', -1)
    r = {
        'lo': g[G['keyRange']][0], 'hi': g[G['keyRange']][1],
        'vlo': g[G['velRange']][0], 'vhi': g[G['velRange']][1],
        's': sid, 'root': root if root >= 0 else s['pitch'],
        'tune': gv('coarseTune') * 100 + gv('fineTune') + s['corr'],
        'scale': gv('scaleTuning', 100),
        'start': max(0, start), 'end': end,
        'loop': [ls, le] if mode in (1, 3) and le > ls else None,
        'att': max(0, gv('initialAttenuation')),
        'pan': round(max(-500, min(500, gv('pan'))) / 500.0, 3),
        'fc': round(8.176 * 2 ** (min(13500, max(1500, gv('initialFilterFc', 13500))) / 1200.0), 1),
        'q': round(max(0, gv('initialFilterQ')) / 10.0, 1),
        'env': [tc(gv('delayVolEnv', -12000)), tc(gv('attackVolEnv', -12000)), tc(gv('holdVolEnv', -12000)),
                tc(gv('decayVolEnv', -12000)), max(0, min(1440, gv('sustainVolEnv'))), tc(gv('releaseVolEnv', -12000))],
        'kdecay': gv('keynumToVolEnvDecay'), 'khold': gv('keynumToVolEnvHold'),
        'excl': gv('exclusiveClass'),
    }
    if gv('modEnvToFilterFc') or gv('modEnvToPitch'):
        r['menv'] = [tc(gv('delayModEnv', -12000)), tc(gv('attackModEnv', -12000)), tc(gv('holdModEnv', -12000)),
                     tc(gv('decayModEnv', -12000)), round(1 - max(0, min(1000, gv('sustainModEnv'))) / 1000.0, 3),
                     tc(gv('releaseModEnv', -12000))]
        r['mfc'] = gv('modEnvToFilterFc')
        r['mpitch'] = gv('modEnvToPitch')
    return r


def subset(sf: dict, wanted: dict) -> tuple:
    """Cut the bank down. wanted = {(bank, program): set of (key, velocity)} (the notes the
    tunes play). Returns (gm.json dict, gm.bin bytes): only the zones some wanted note lands in,
    only the samples those zones use (each sample's frames from its start to its end)."""
    used, presets = {}, {}
    for (bank, program), notes in sorted(wanted.items()):
        zs = sf['presets'].get((bank, program)) or sf['presets'].get((bank, 0) if bank else (0, program))
        if zs is None:
            raise KeyError(f'no preset {bank}:{program} in the SoundFont')
        regs = []
        for g in zs:
            klo, khi = g[G['keyRange']]
            vlo, vhi = g[G['velRange']]
            if not any(klo <= k <= khi and vlo <= v <= vhi for k, v in notes):
                continue
            sid = g[G['sampleID']]
            if sid not in used:
                used[sid] = len(used)
            regs.append(region(g, sf['samples'][sid], used[sid]))
        presets[f'{bank}:{program}'] = regs
    blob, table = bytearray(), []
    for sid, _i in sorted(used.items(), key=lambda kv: kv[1]):
        s = sf['samples'][sid]
        frames = sf['smpl'][s['start'] * 2:s['end'] * 2]
        table.append([len(blob) // 2, len(frames) // 2, s['rate']])
        blob += frames
    return {'samples': table, 'presets': presets}, bytes(blob)


def cents_to_hz(c: float) -> float:
    return 8.176 * math.pow(2, c / 1200.0)


# --- the bank the web player ships (assets/music/sf) ---

SF2_URL = ('https://github.com/mrbumpy409/GeneralUser-GS/raw/'
           '684543d5e5efaef08d02be50dcda8d552478fa60/GeneralUser-GS.sf2')   # v2.0.3
SF2_SHA256 = '9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe'
LICENSE_URL = ('https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/'
               '684543d5e5efaef08d02be50dcda8d552478fa60/documentation/LICENSE.txt')
RATE = 44100            # every sample is resampled to this one rate in the stream
SYNC_AT = 4410          # the sync burst's first frame (after 0.1 s of silence)
SYNC_LEN = 2048
GAP = 2048              # silence between samples (MP3 frames smear ~1152 frames)
LOOP_TAIL = 4096        # frames of continued loop written after a loop's end
VBR_QUALITY = '4'     # LAME -V4: ~2.4 MB for the bank, ~25 dB waveform SNR


def sync_burst():
    """The stream's alignment mark: SYNC_LEN frames of a fixed LCG's noise at half scale.
    src/audio/soundfont.ts syncBurst() generates the same frames to find it after decoding
    (MP3 decoders add their own delay)."""
    import numpy as np
    out = np.empty(SYNC_LEN)
    x = 12345
    for i in range(SYNC_LEN):
        x = (x * 1103515245 + 12345) & 0x7fffffff
        out[i] = (x / 0x7fffffff * 2 - 1) * 0.5
    return out


def fetch_sf2(cache_dir: str) -> str:
    """The pinned GeneralUser GS v2.0.3 in cache_dir (downloaded once, checked by SHA-256)."""
    import hashlib, os, urllib.request
    os.makedirs(cache_dir, exist_ok=True)
    path = os.path.join(cache_dir, 'GeneralUser-GS-2.0.3.sf2')
    for url, dest in ((SF2_URL, path), (LICENSE_URL, os.path.join(cache_dir, 'GeneralUser-GS-LICENSE.txt'))):
        if not os.path.exists(dest):
            urllib.request.urlretrieve(url, dest + '.part')
            os.replace(dest + '.part', dest)
    digest = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    if digest != SF2_SHA256:
        raise ValueError(f'{path}: sha256 {digest}, expected {SF2_SHA256}')
    return path


def _resample(x, rate):
    import numpy as np
    from fractions import Fraction
    from scipy.signal import resample_poly
    if rate == RATE:
        return x
    f = Fraction(RATE, rate).limit_denominator(1000)
    return resample_poly(x, f.numerator, f.denominator)


def build_bank(sf: dict, wanted: dict) -> tuple:
    """(gm.json dict, mono 44.1 kHz float stream) for the wanted notes (see subset): each
    sample resampled to RATE and laid out after the sync burst; looped samples carry
    LOOP_TAIL frames of continued loop so a lossy codec sees the loop's seam as it plays.
    Loop points stay exact (seconds at the sample's own rate)."""
    import numpy as np
    meta, blob = subset(sf, wanted)
    pcm = np.frombuffer(blob, '<i2').astype(np.float64) / 32768.0
    loops = {}
    for regs in meta['presets'].values():
        for r in regs:
            if r['loop']:
                loops.setdefault(r['s'], r['loop'])
    parts = [np.zeros(SYNC_AT), sync_burst(), np.zeros(GAP)]
    pos = SYNC_AT + SYNC_LEN + GAP
    table = []
    for i, (off, n, rate) in enumerate(meta['samples']):
        x = pcm[off:off + n]
        if i in loops:
            ls, le = loops[i]
            ls, le = max(0, min(ls, n - 1)), max(1, min(le, n))
            seg = [x[:le]]
            extra = 0
            while extra < LOOP_TAIL * rate / RATE and le > ls:
                seg.append(x[ls:le]); extra += le - ls
            x = np.concatenate(seg)
        y = _resample(x, rate)
        table.append([pos - SYNC_AT, len(y), rate])
        parts += [y, np.zeros(GAP)]
        pos += len(y) + GAP
    stream = np.concatenate(parts)
    peak = np.abs(stream).max()
    if peak > 0.98:
        stream *= 0.98 / peak
    meta['samples'] = table
    meta['rate'] = RATE
    meta['sync'] = [SYNC_AT, SYNC_LEN]
    return meta, stream


def encode_mp3(stream, path: str) -> None:
    """The float stream as a mono VBR MP3 (ffmpeg + LAME, bit-exact flags: no version tags)."""
    import numpy as np, subprocess
    pcm = (np.clip(stream, -1, 1) * 32767).round().astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(RATE),
                    '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-q:a', VBR_QUALITY, '-map_metadata', '-1',
                    '-fflags', '+bitexact', '-flags:a', '+bitexact', '-write_xing', '0', path],
                   input=pcm, check=True)
