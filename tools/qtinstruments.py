"""The QuickTime Musical Instruments bank: the sampled instruments the original's music was
written for, read from the 'QuickTime(TM) Musical Instruments' extension and turned into
the web player's bank format (the same regions as tools/soundfont.py, src/audio/soundfont.ts).

The original plays its Tune/Head resources through the QuickTime Music Architecture's
software synthesizer, which takes its instruments from this extension ("GM/GS Sound Set,
Copyright 1997 Roland Corporation" here: the copy in the emulator's Mac OS 8.6 System Folder,
QuickTime 4 era; the 1995 game shipped against QuickTime 2's set). Its resource fork holds one
'ssai' resource per instrument (id = GM program number, 16385+ = drum kits), each a QuickTime
atom container (QuickTimeMusic.h, "atomic instruments"):

  'sean' root
    'tone'  ToneDescription (synthesizerType, synthesizerName, instrumentName, numbers)
    'knbl'  InstKnobList: knobCount, knobFlags, (knob id, value)*  -- the instrument's knobs
    'sinf'* a key range: 'sdsc' InstSampleDescRec (dataFormat 'raw ' 8-bit unsigned,
            numChannels, sampleSize, sampleRate Fixed, sampleDataID, offset, numSamples,
            loopType, loopStart, loopEnd (the last frame, = loopStart's value), pitchNormal, pitchLow, pitchHigh),
            optionally a 'knbl' overriding knobs for that range and an 'iref'
    'smin'* sample data: 'snam', 'sdat' (the frames), 'quid'; a key range may use a sample
            stored in another instrument's resource (sampleDataID is global)

Knobs used (kQTMSKnob* ids, QuickTimeMusic.h; units as the values show them): attack
0x02000001 (ms), decay 0x02000002 (ms), sustain level 0x02000003 (/65536), release
0x02000006 (ms), transpose 0x02000012 (8.8 semitones), default pan 0x02000019 (8.8 output
position: 1.0 left .. 2.0 right, 1.5 centre), exclusion group 0x0200001C. Not modelled: the
decay key scaling, LFOs and the velocity-table knobs (absent here; the player's GM velocity
curve stands in).

The emulator's disk is stored as InfiniteMac chunks: $INFINITE_MAC/src/Data/Warlords II.dsk.json
lists them, $WL2_DECOMPILE/warlords-offline/Disk (or $INFINITE_MAC/Images/build) holds the
non-empty ones. The extension's resource fork is extracted once into the cache directory.
"""
import io, json, math, os, struct, wave

KNOB = dict(attack=0x02000001, decay=0x02000002, sustain=0x02000003, release=0x02000006,
            transpose=0x02000012, pan=0x02000019, exclusion=0x0200001C)
QTMI_NAME = 'QuickTime™ Musical Instruments'
FIRST_DRUMKIT = 16385
RATE = 22050            # the stream's nominal rate: frames are stored unresampled ("native")
SYNC_AT, SYNC_LEN, GAP = 4410, 2048, 512


def extract_qtmi(cache_dir: str) -> bytes:
    """The extension's resource fork (cached in cache_dir/QTMI.rsrc)."""
    path = os.path.join(cache_dir, 'QTMI.rsrc')
    if os.path.exists(path):
        return open(path, 'rb').read()
    import machfs
    im = os.environ['INFINITE_MAC']
    manifest = json.load(open(os.path.join(im, 'src', 'Data', 'Warlords II.dsk.json')))
    dirs = [os.path.join(os.environ.get('WL2_DECOMPILE', ''), 'warlords-offline', 'Disk'),
            os.path.join(im, 'Images', 'build')]
    size = manifest['chunkSize']
    img = bytearray()
    for h in manifest['chunks']:
        data = b''
        for d in dirs:
            p = os.path.join(d, h + '.chunk')
            if os.path.exists(p):
                data = open(p, 'rb').read()
                break
        img += data + bytes(size - len(data))   # chunks not stored are all zeros
    vol = machfs.Volume()
    vol.read(bytes(img))
    rsrc = vol['System Folder']['Extensions'][QTMI_NAME].rsrc
    os.makedirs(cache_dir, exist_ok=True)
    with open(path, 'wb') as f:
        f.write(rsrc)
    return rsrc


def _atoms(d: bytes, off: int, end: int) -> list:
    out = []
    while off + 20 <= end:
        size, kind, aid, _r, children, _r2 = struct.unpack('>I4sIHHI', d[off:off + 20])
        if size < 20 or off + size > end:
            break
        out.append((kind, aid, _atoms(d, off + 20, off + size) if children else d[off + 20:off + size]))
        off += size
    return out


def atom_tree(res: bytes) -> list:
    """The children of an atomic instrument's 'sean' root atom."""
    i = res.find(b'sean') - 4
    return _atoms(res, i, len(res))[0][2]


def knobs(data: bytes) -> dict:
    n, _flags = struct.unpack('>II', data[:8])
    return dict(struct.unpack('>Ii', data[8 + 8 * i:16 + 8 * i]) for i in range(n))


def sample_desc(data: bytes) -> dict:
    (fmt, channels, bits, rate, sid, offset, count, ltype, lstart, lend,
     normal, low, high) = struct.unpack('>4shhIhiiiiiiii', data[:46])
    return dict(format=fmt, channels=channels, bits=bits, rate=rate / 65536.0, id=sid, offset=offset,
                count=count, loop_type=ltype, loop_start=lstart, loop_end=lend, normal=normal, low=low, high=high)


def read_bank(rsrc: bytes) -> dict:
    """{"instruments": {id: {"name", "knobs", "zones": [(sample desc, zone knobs)]}},
        "samples": {sampleDataID: frames (bytes)}} from the extension's resource fork."""
    from tools.mac.rsrc import parse_fork
    res = parse_fork(rsrc)
    instruments, samples = {}, {}
    for (kind, rid), (_name, data) in res.items():
        if kind != 'ssai':
            continue
        inst = {'name': '', 'knobs': {}, 'zones': []}
        for k, aid, v in atom_tree(data):
            if k == b'tone':
                name = v[36:68]
                inst['name'] = name[1:1 + name[0]].decode('mac_roman').strip()
            elif k == b'knbl':
                inst['knobs'] = knobs(v)
            elif k == b'sinf':
                desc = next(c[2] for c in v if c[0] == b'sdsc')
                zk = next((knobs(c[2]) for c in v if c[0] == b'knbl'), {})
                inst['zones'].append((sample_desc(desc), zk))
            elif k == b'smin':
                sdat = next((c[2] for c in v if c[0] == b'sdat'), None)
                if sdat is not None:
                    samples[aid] = sdat
        instruments[rid] = inst
    return {'instruments': instruments, 'samples': samples}


def preset_for(bank: int, program: int) -> int:
    """The 'ssai' id for a player preset: GM program + 1, or kit 16385 + n on bank 128."""
    return FIRST_DRUMKIT + program if bank == 128 else program + 1


def region(desc: dict, k: dict, sindex: int) -> dict:
    """A key range as the player's region (src/audio/soundfont.ts Region)."""
    sus = k.get(KNOB['sustain'], 65536)
    sus_cb = 1440 if sus <= 0 else max(0, min(1440, round(-200 * math.log10(min(1, sus / 65536)))))
    loop = None
    if desc['loop_end'] > desc['loop_start']:
        # loopEnd is the sample's last frame and repeats loopStart's value (every looped zone
        # in the extension): the loop is [loopStart, loopEnd), so the seam does not double it
        loop = [desc['loop_start'], desc['loop_end']]
    pan = (k.get(KNOB['pan'], 384) / 256.0 - 1.5) * 2
    return {
        'lo': desc['low'], 'hi': desc['high'], 'vlo': 0, 'vhi': 127,
        's': sindex, 'root': desc['normal'], 'tune': round(k.get(KNOB['transpose'], 0) * 100 / 256),
        'scale': 100, 'start': 0, 'end': desc['count'], 'loop': loop,
        'att': 0, 'pan': round(max(-1, min(1, pan)), 3), 'fc': 20000.0, 'q': 0.0,
        'env': [0.0, k.get(KNOB['attack'], 0) / 1000.0, 0.0, k.get(KNOB['decay'], 0) / 1000.0, sus_cb,
                k.get(KNOB['release'], 0) / 1000.0],
        'kdecay': 0, 'khold': 0, 'excl': k.get(KNOB['exclusion'], 0),
    }


def build_bank(qt: dict, wanted: dict) -> tuple:
    """(qt.json dict, 8-bit unsigned PCM frames at RATE) for the wanted notes ({(bank, program):
    {(key, velocity)}}): every key range a wanted note lands in, its sample's frames stored
    exactly as the extension has them (8-bit unsigned), unresampled ("native": the player
    scales the playback rate by the sample's own rate / RATE)."""
    from tools.soundfont import sync_burst
    used, presets = {}, {}
    for (bank, program), notes in sorted(wanted.items()):
        inst = qt['instruments'].get(preset_for(bank, program))
        if inst is None:
            raise KeyError(f'no instrument for {bank}:{program}')
        regs = []
        for desc, zk in inst['zones']:
            if not any(desc['low'] <= key <= desc['high'] for key, _v in notes):
                continue
            k = {**inst['knobs'], **zk}
            key = (desc['id'], desc['offset'], desc['count'], desc['rate'])
            if key not in used:
                used[key] = len(used)
            regs.append(region(desc, k, used[key]))
        presets[f'{bank}:{program}'] = regs
    silence = lambda n: bytes([128]) * n
    burst = bytes(int(round(v * 127)) + 128 for v in sync_burst())
    pcm = bytearray(silence(SYNC_AT) + burst + silence(GAP))
    table = []
    for (sid, offset, count, rate), _i in sorted(used.items(), key=lambda kv: kv[1]):
        raw = qt['samples'][sid][offset:offset + count]
        table.append([len(pcm) - SYNC_AT, len(raw), round(rate, 4), 1])
        pcm += raw + silence(GAP)
    meta = {'rate': RATE, 'sync': [SYNC_AT, SYNC_LEN], 'samples': table, 'presets': presets}
    return meta, bytes(pcm)


def write_wav(pcm: bytes, path: str) -> None:
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(1)
        w.setframerate(RATE)
        w.writeframes(pcm)
