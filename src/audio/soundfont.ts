// The sample banks the music plays on, as key/velocity regions: a looped or one-shot sample
// per zone, pitched by playback rate, with the zone's volume envelope (delay, attack, hold,
// decay, sustain, release), attenuation, pan and low-pass filter (with its modulation
// envelope); velocity and CC7 as 40·log10 gain, CC1 as vibrato.
//
// Two banks, tried in this order (loadBank):
//  - qt: the QuickTime Musical Instruments the original's music plays on (QuickTime's
//    software synthesizer with Roland's GM/GS sample set), extracted by tools/qtinstruments.py
//    from the extension in the emulator's System Folder: the 8-bit samples exactly as stored,
//    their key ranges, loops and envelope knobs. assets/music/sf/qt.json + qt.wav.
//  - gm: GeneralUser GS v2.0.3 (S. Christian Collins, GeneralUser GS License v2.0,
//    assets/music/sf/LICENSE.txt), a free GS-style SoundFont cut down by tools/soundfont.py,
//    resampled to 44.1 kHz in one MP3. assets/music/sf/gm.json + gm.mp3.
// Each stream starts with a sync burst: MP3 decoders add their own delay, findSync measures
// it, so loop points stay sample-exact.

/** One key/velocity zone (tools/soundfont.py region()). Times in seconds, `att` and the
 *  envelope's sustain in centibels, `tune`/`scale`/`mfc` in cents. */
export type Region = {
  lo: number; hi: number; vlo: number; vhi: number;
  s: number; root: number; tune: number; scale: number;
  start: number; end: number; loop: [number, number] | null;
  att: number; pan: number; fc: number; q: number;
  env: [number, number, number, number, number, number];   // delay attack hold decay sustain(cB) release
  kdecay: number; khold: number; excl: number;
  menv?: [number, number, number, number, number, number]; // delay attack hold decay sustain(0..1) release
  mfc?: number; mpitch?: number;
};
export type BankMeta = {
  rate: number; sync: [number, number];
  /** [frame after the sync burst's start, frames, the sample's own rate, native?]: a native
   *  sample's frames are stored unresampled (one per stream frame, played at its own rate);
   *  otherwise they were resampled to `rate` (`frames` counts stream frames). */
  samples: ([number, number, number] | [number, number, number, number])[];
  presets: Record<string, Region[]>;
  audio?: string;   // the stream's file next to the JSON (default gm.mp3)
  gain?: number;    // the bank's level against the other (default 1)
};
export type Bank = { meta: BankMeta; buffer: AudioBuffer; origin: number };

/** The stream's alignment burst (tools/soundfont.py sync_burst: the same LCG, mod 2^31). */
export function syncBurst(n: number): Float32Array {
  const out = new Float32Array(n);
  let x = 12345;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    out[i] = (x / 0x7fffffff * 2 - 1) * 0.5;
  }
  return out;
}

/** The frame where `burst` starts in `data`, searched within [from, to): the decoder's delay
 *  plus the burst's nominal position. -1 when nothing correlates. */
export function findSync(data: Float32Array, burst: Float32Array, from: number, to: number): number {
  let best = -1, bestV = 0;
  const n = burst.length;
  for (let lag = Math.max(0, from); lag < to && lag + n <= data.length; lag++) {
    let v = 0;
    for (let i = 0; i < n; i++) v += data[lag + i]! * burst[i]!;
    if (v > bestV) { bestV = v; best = lag; }
  }
  // the burst's energy is n/12 at half scale: a real match carries most of it
  return bestV > n / 12 * 0.5 ? best : -1;
}

/** The preset a QTMA part asks for: "bank:program". A kit (instrumentNumber >= 16385,
 *  kFirstDrumkit) is GS kit (n - 16385) on bank 128; a melodic part its GM program - 1. */
export function presetKey(gm: number, drum: boolean): string {
  return drum ? `128:${Math.max(0, gm - 16385)}` : `0:${gm - 1}`;
}

/** The regions that sound for `key` at `vel` (layers and stereo pairs give several). */
export function regionsFor(meta: BankMeta, preset: string, key: number, vel: number): Region[] {
  const rs = meta.presets[preset];
  if (!rs) return [];
  return rs.filter(r => key >= r.lo && key <= r.hi && vel >= r.vlo && vel <= r.vhi);
}

/** Playback rate for `key` (fractional keys allowed): the zone's root key, scale tuning and
 *  coarse/fine tune plus the sample's pitch correction. */
export function playbackRate(r: Region, key: number): number {
  return Math.pow(2, ((key - r.root) * r.scale + r.tune) / 1200);
}

/** SF2 default modulators: velocity and CC7 each attenuate by 40·log10(x/127) dB. */
export const velocityGain = (v: number): number => (v / 127) * (v / 127);
/** initialAttenuation in cB, with the EMU 0.4 factor FluidSynth applies (GeneralUser GS is
 *  voiced for it). */
export const attenuationGain = (cb: number): number => Math.pow(10, -0.4 * cb / 200);

/** The volume envelope as breakpoints for a note held `dur` seconds from `at` (SF2: linear
 *  attack, dB-linear decay to sustain and release over 100 dB), with keynumTo*: [time, gain,
 *  'lin'|'exp'] (the first point is set, the rest ramped to). `end` is when it is silent. */
export function envelope(r: Region, key: number, at: number, dur: number, peak: number):
  { points: [number, number, 'set' | 'lin' | 'exp'][]; end: number } {
  const [delay, attack0, hold0, decay0, susCb, release0] = r.env;
  const attack = Math.max(0.002, attack0);
  const hold = hold0 * Math.pow(2, r.khold * (60 - key) / 1200);
  const decay = decay0 * Math.pow(2, r.kdecay * (60 - key) / 1200);
  const release = Math.max(0.01, Math.min(8, release0));
  const FLOOR = 1e-5;   // -100 dB
  const sus = susCb >= 1000 ? FLOOR : Math.pow(10, -susCb / 200);
  const susAt = decay * Math.min(1, susCb / 1000);   // dB-linear: 100 dB per `decay`
  const t1 = at + delay, t2 = t1 + attack, t3 = t2 + hold, t4 = t3 + susAt;
  const off = at + Math.max(dur, 0.01);
  const pts: [number, number, 'set' | 'lin' | 'exp'][] = [[at, 0, 'set']];
  let level: number;
  if (off <= t1) {
    level = 0;
  } else if (off <= t2) {
    if (t1 > at) pts.push([t1, 0, 'set']);
    level = peak * (off - t1) / attack;
    pts.push([off, level, 'lin']);
  } else {
    if (t1 > at) pts.push([t1, 0, 'set']);
    pts.push([t2, peak, 'lin']);
    if (off <= t3) {
      level = peak;
      pts.push([off, peak, 'lin']);
    } else {
      if (t3 > t2) pts.push([t3, peak, 'lin']);
      if (off <= t4 && t4 > t3) {
        level = peak * Math.pow(sus, (off - t3) / (t4 - t3));
        pts.push([off, Math.max(level, peak * FLOOR), 'exp']);
      } else {
        level = peak * sus;
        if (t4 > t3) pts.push([t4, Math.max(level, peak * FLOOR), 'exp']);
        pts.push([off, Math.max(level, peak * FLOOR), 'lin']);
      }
    }
  }
  // release: from `level` down to -100 dB of full scale at 100 dB per `release`
  const dbAbove = level > peak * FLOOR ? 20 * Math.log10(level / (peak * FLOOR)) : 0;
  const relEnd = off + release * Math.max(0.05, dbAbove / 100);
  if (level > 0) pts.push([relEnd, peak * FLOOR, 'exp']);
  return { points: pts, end: relEnd };
}

/** The banks loadBank tries, in order. */
export const BANKS = ['qt', 'gm'] as const;

/** Fetches and decodes the first bank of BANKS that loads. The stream is decoded on an
 *  OfflineAudioContext at the bank's rate when the browser has one, so frames line up
 *  without resampling. Null when none loads: the player then uses its oscillator voices. */
export async function loadBank(base: string, ctx: BaseAudioContext): Promise<Bank | null> {
  for (const name of BANKS) {
    const b = await loadOne(base, name, ctx);
    if (b) return b;
  }
  return null;
}

async function loadOne(base: string, name: string, ctx: BaseAudioContext): Promise<Bank | null> {
  try {
    const mr = await fetch(`${base}/music/sf/${name}.json`);
    if (!mr.ok) return null;
    const meta = await mr.json() as BankMeta;
    const ar = await fetch(`${base}/music/sf/${meta.audio ?? `${name}.mp3`}`);
    if (!ar.ok) return null;
    const bytes = await ar.arrayBuffer();
    let dec: BaseAudioContext = ctx;
    if (ctx.sampleRate !== meta.rate && typeof OfflineAudioContext === 'function') {
      try { dec = new OfflineAudioContext(1, 1, meta.rate); } catch { dec = ctx; }
    }
    const buffer = await dec.decodeAudioData(bytes);
    if (!buffer || typeof buffer.getChannelData !== 'function') return null;
    const k = buffer.sampleRate / meta.rate;
    const [at, n] = meta.sync;
    let burst = syncBurst(n);
    if (k !== 1) {   // decoded at another rate: stretch the burst to match
      const m = Math.round(n * k), b = new Float32Array(m);
      for (let i = 0; i < m; i++) { const x = i / k, j = Math.floor(x), f = x - j; b[i] = burst[j]! * (1 - f) + (burst[Math.min(n - 1, j + 1)]! * f); }
      burst = b;
    }
    const data = buffer.getChannelData(0);
    const found = findSync(data, burst, Math.round(at * k), Math.round((at + 8192) * k));
    if (found < 0) return null;
    return { meta, buffer, origin: found / buffer.sampleRate };
  } catch {
    return null;
  }
}

/** A sounding sample voice (the player keeps them for exclusive classes and stopping). */
export type SampleVoice = { src: AudioBufferSourceNode; env: GainNode; excl: number; end: number };

/** Plays region `r` for `key` from `at` for `dur` seconds into `dest` at linear gain `amp`
 *  (velocity, part volume and attenuation already in it). `detune` (cents, optional) is a
 *  node to drive the source's detune from (the part's vibrato). */
export function sampleVoice(ctx: BaseAudioContext, bank: Bank, r: Region, key: number, at: number, dur: number,
  amp: number, dest: AudioNode, detune: AudioNode | null): SampleVoice {
  const [off, frames, srate, native] = bank.meta.samples[r.s]!;
  const t0 = bank.origin + off / bank.meta.rate;   // the sample's first frame in the buffer, seconds
  // seconds into the buffer of the sample's frame `f` (at its own rate), and the rate factor
  const fps = native ? bank.meta.rate : srate;
  const at0 = (f: number) => t0 + f / fps;
  const src = ctx.createBufferSource();
  src.buffer = bank.buffer;
  src.playbackRate.value = playbackRate(r, key) * (native ? srate / bank.meta.rate : 1);
  if (detune && src.detune) detune.connect(src.detune);
  const peak = amp * attenuationGain(r.att) * (bank.meta.gain ?? 1);
  const env = ctx.createGain();
  const { points, end } = envelope(r, key, at, dur, peak);
  for (const [t, v, how] of points) {
    if (how === 'set') env.gain.setValueAtTime(v, t);
    else if (how === 'lin') env.gain.linearRampToValueAtTime(v, t);
    else env.gain.exponentialRampToValueAtTime(Math.max(v, 1e-9), t);
  }
  let node: AudioNode = src;
  if (r.fc < 12000 || r.menv) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = r.q;
    const nyq = ctx.sampleRate / 2 - 100;
    const fc = Math.min(nyq, r.fc);
    f.frequency.setValueAtTime(fc, at);
    if (r.menv && r.mfc) {
      const [d, a, h, dc, sus] = r.menv;
      const top = Math.max(20, Math.min(nyq, fc * Math.pow(2, r.mfc / 1200)));
      const low = Math.max(20, Math.min(nyq, fc * Math.pow(2, r.mfc * sus / 1200)));
      f.frequency.setValueAtTime(fc, at + d);
      f.frequency.exponentialRampToValueAtTime(top, at + d + Math.max(0.002, a));
      if (h > 0) f.frequency.setValueAtTime(top, at + d + a + h);
      f.frequency.exponentialRampToValueAtTime(low, at + d + a + h + Math.max(0.002, dc * (1 - sus)));
    }
    src.connect(f);
    node = f;
  }
  if (r.pan && typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = r.pan;
    node.connect(p);
    node = p;
  }
  node.connect(env).connect(dest);
  const offset = at0(r.start);
  const sampleEnd = at0(Math.min(r.end, native ? frames : frames * srate / bank.meta.rate));
  if (r.loop) {
    src.loop = true;
    src.loopStart = at0(r.loop[0]);
    src.loopEnd = at0(r.loop[1]);
    src.start(at, offset);
    src.stop(end + 0.01);
  } else {
    // one shot: stop at the sample's end (the next sample follows in the buffer) or the release
    const len = Math.max(0, sampleEnd - offset);
    src.start(at, offset, len);
    src.stop(Math.min(end, at + len / src.playbackRate.value) + 0.01);
  }
  return { src, env, excl: r.excl, end };
}
