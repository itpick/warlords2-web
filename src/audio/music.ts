// The background music: the original's QuickTime Music Architecture tunes ('Tune' + 'Head'
// 1000-1025, converted by tools/music.py into assets/music/<id>-<name>.json) played on the
// effects' AudioContext.
//
// The original hands each part's General MIDI instrument to QuickTime's software
// synthesizer, which plays sampled instruments from the QuickTime Musical Instruments
// extension (Roland's GM/GS sample set). The parts play on those instruments, extracted from
// the extension (tools/qtinstruments.py), or else on the free GeneralUser GS SoundFont
// (tools/soundfont.py); see ./soundfont. The notes, timing, velocities and part volumes are
// the original's. If no bank can be fetched or decoded, a small oscillator synthesizer
// (timbreFor / drumFor below: a wave, filter and ADSR per GM family, noise percussion)
// stands in, as the music did before the banks.
//
// Track choice: main.c LoadAndPlayMusic / PPC FUN_10092484 SelectMusic. The original rolls
// the game's Random() (Dice) to pick among a state's tunes. The web engine is kept in lockstep
// with the C remake run with music OFF (sSoundMusic 0 returns before any Dice), so the web
// must not touch the engine RNG (src/engine/rng.ts) here: the pick uses Math.random (or a
// test's injected source) and the game's rolls stay identical with music on or off.
import { assetBase, audioContext, muted, onMuteChange, onReady, onVolumeChange, volumes, type Volumes } from './index';
import { loadBank, presetKey, regionsFor, sampleVoice, velocityGain, type Bank, type SampleVoice } from './soundfont';

/** PPC FUN_10092484's state ids (main.c MUSIC_STATE_*). */
export const MUSIC = {
  title: 0,     // RSTARTUP, loops (main.c:38905, after the intro movie)
  turn: 1,      // a human turn: RINT 0/4/6/9/10/16/17/23 (main.c:33846, 39419)
  aiTurn: 2,    // a computer turn: RINT 2/3/5/7/13, plays once (main.c:33785, PPC FUN_100410ec)
  victory: 3,   // the game won: RINT12 x2 / RINT21 (main.c:34132, 34160)
  hero: 4,      // the hero offer: RINT11 (main.c:24944)
  temple: 5,    // RINT1 / RINT8 (main.c:22562, PPC FUN_1004bd0c)
  sage: 6,      // RINT14 (PPC FUN_10052fdc)
  promote: 7,   // a hero's promotion: RINT15 (main.c:32361)
  medal: 8,     // a medal: RINT18 (main.c:17929)
  peace: 9,     // An Offer of Peace: RINT19 (main.c:33341)
  peaceNo: 10,  // the offer refused: RINT20 (main.c:33380)
} as const;
export type MusicState = typeof MUSIC[keyof typeof MUSIC];

const RINT = 1000, RSTARTUP = 1024, RANIM = 1025;
/** The DAT 1002 groups of main.c LoadAndPlayMusic (FUN_1005f6b0(group, -1) picks one). */
const TURN_TUNES = [0, 4, 6, 9, 10, 16, 17, 23];   // group 10
const AI_TUNES = [2, 3, 5, 7, 13];                 // group 11
const WON_TUNES = [12, 21, 12];                    // group 9

/** Dice(1, n, -1): 0..n-1 from a [0,1) source. */
const roll = (n: number, rand: () => number): number => Math.min(n - 1, Math.floor(rand() * n));

/** The tune id (1000 + n = RINTn, 1024 RSTARTUP) the original plays for `state`.
 *  `noHuman` (aiTurn only): no living human side is left (PPC FUN_10092484's gs+0x138/0xd0
 *  loop): then Dice(1,100) < 6 is RINT11, < 53 an AI tune, else a turn tune.
 *  `rand` is NOT the engine RNG (see the file comment). */
export function pickTrack(state: MusicState, opts: { noHuman?: boolean } = {}, rand: () => number = Math.random): number {
  switch (state) {
    case MUSIC.title: return RSTARTUP;
    case MUSIC.turn: return RINT + TURN_TUNES[roll(8, rand)]!;
    case MUSIC.aiTurn: {
      if (!opts.noHuman) return RINT + AI_TUNES[roll(5, rand)]!;
      const r = 1 + roll(100, rand);   // Dice(1, 100, 0)
      if (r < 6) return RINT + 11;
      if (r < 53) return RINT + AI_TUNES[roll(5, rand)]!;
      return RINT + TURN_TUNES[roll(8, rand)]!;
    }
    case MUSIC.victory: return RINT + WON_TUNES[roll(3, rand)]!;
    case MUSIC.hero: return RINT + 11;
    case MUSIC.temple: return RINT + (roll(2, rand) ? 8 : 1);
    case MUSIC.sage: return RINT + 14;
    case MUSIC.promote: return RINT + 15;
    case MUSIC.medal: return RINT + 18;
    case MUSIC.peace: return RINT + 19;
    case MUSIC.peaceNo: return RINT + 20;
  }
}

/** Every state loops except the computer turn (PPC FUN_100923a4(0, loop): 0 only for state 2;
 *  main.c gMusicLoop = state != MUSIC_STATE_AITURN; MusicIdle re-queues a looping tune). */
export function loops(state: MusicState): boolean {
  return state !== MUSIC.aiTurn;
}

/** assets/music file of a tune id (tools/music.py file_name: <id>-<resource name>.json). */
export function musicFile(id: number): string {
  const name = id === RSTARTUP ? 'rstartup' : id === RANIM ? 'ranim' : `rint${id - RINT}`;
  return `${id}-${name}.json`;
}

// --- the converted tune ---

export type SongPart = { part: number; gm: number; drum: boolean; instrument: string; polyphony: number };
/** [start s, part, pitch (MIDI), velocity 1-127, duration s] */
export type SongNote = [number, number, number, number, number];
/** [time s, part, controller, value]: 7 volume (0-127), 10 pan (0-127, 64 centre),
 *  1 modulation (0-127: vibrato). QTMA's controller numbers match MIDI's for these. */
export type SongControl = [number, number, number, number];
export type Song = { id: number; name: string; duration: number; parts: SongPart[]; notes: SongNote[]; controls: SongControl[] };

// --- the fallback synthesizer (when the SoundFont bank is unavailable) ---

type Timbre = {
  waves: OscillatorType[];   // one oscillator per entry (detuned against each other)
  detune: number;            // cents between the oscillators
  attack: number; decay: number; sustain: number; release: number;   // s, s, 0..1, s
  bright: number;            // low-pass cutoff as a multiple of the note frequency
  level: number;             // relative loudness
  percussive?: boolean;      // decays on its own: the note's duration only cuts it short
  drop?: number;             // pitch fall in semitones over the decay (timpani)
};

const T = (waves: OscillatorType[], o: Partial<Timbre> = {}): Timbre => ({
  waves, detune: 6, attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.15, bright: 5, level: 1, ...o,
});

/** GM program (1-based, as QTMA's gmNumber) -> timbre: the special cases these tunes use,
 *  then the GM family (eight programs each). */
export function timbreFor(gm: number): Timbre {
  switch (gm) {
    case 46: return T(['triangle'], { percussive: true, decay: 0.35, sustain: 0, bright: 6 });              // pizzicato
    case 47: return T(['triangle', 'sine'], { percussive: true, decay: 1.6, sustain: 0, bright: 8 });       // harp
    case 48: return T(['sine', 'triangle'], { percussive: true, decay: 1.2, sustain: 0, bright: 3, drop: 0.6, level: 1.4, detune: 0 }); // timpani
    case 56: return T(['sawtooth', 'square'], { percussive: true, decay: 0.45, sustain: 0, bright: 6, level: 0.9 }); // orchestra hit
    case 53: case 54: case 55: return T(['triangle', 'sine'], { attack: 0.18, sustain: 0.85, release: 0.4, bright: 4, detune: 8 }); // choir
    case 116: return T(['sine'], { percussive: true, decay: 0.08, sustain: 0, release: 0.03, bright: 10 });  // woodblock
  }
  switch (Math.floor((gm - 1) / 8)) {
    case 0: return T(['triangle', 'sine'], { percussive: true, decay: 1.4, sustain: 0, bright: 7 });         // piano, harpsichord
    case 1: return T(['sine', 'triangle'], { percussive: true, decay: gm === 15 ? 3.5 : 2.2, sustain: 0, bright: 6, detune: 3 }); // vibes, bells
    case 2: return T(['square', 'sine'], { attack: 0.02, sustain: 0.9, bright: 3, level: 0.6 });             // organ
    case 3: return T(['sawtooth'], { percussive: gm < 30, decay: 1.2, sustain: gm >= 30 ? 0.6 : 0, bright: gm >= 30 ? 9 : 5, level: 0.7 }); // guitar
    case 4: return T(['sawtooth', 'triangle'], { decay: 0.4, sustain: 0.6, bright: 2.5, level: 1.1, detune: 4 }); // bass
    case 5: case 6: return T(['sawtooth', 'sawtooth'], { attack: 0.12, sustain: 0.85, release: 0.35, bright: 3.5, level: 0.7, detune: 10 }); // strings
    case 7: return T(['sawtooth', 'sawtooth'], { attack: 0.04, sustain: 0.8, release: 0.12, bright: 4, level: 0.8 }); // brass
    case 8: return T(['square'], { attack: 0.03, sustain: 0.85, bright: 3, level: 0.6 });                    // reed
    case 9: return T(['sine', 'triangle'], { attack: 0.06, sustain: 0.85, release: 0.15, bright: 4, detune: 4 }); // pipe, flute
    case 10: return T(['square', 'sawtooth'], { attack: 0.01, sustain: 0.8, bright: 5, level: 0.55 });      // synth lead
    case 11: return T(['sawtooth', 'sawtooth'], { attack: 0.35, sustain: 0.8, release: 0.6, bright: 2.5, level: 0.6, detune: 12 }); // pads
    case 12: return T(['triangle', 'sine'], { attack: 0.08, decay: 1.5, sustain: 0.5, release: 0.8, bright: 5, detune: 9 }); // synth fx
    case 14: return T(['sine'], { percussive: true, decay: 0.25, sustain: 0, bright: 8 });                  // percussive
    default: return T(['triangle'], { decay: 0.6, sustain: 0.5 });
  }
}

/** A GM drum-kit key -> the percussion voice that stands in for the sampled kit. */
export type DrumVoice = { kind: 'kick' | 'snare' | 'hat' | 'cymbal' | 'tom' | 'click'; len: number; tone: number };
export function drumFor(key: number): DrumVoice {
  if (key === 35 || key === 36) return { kind: 'kick', len: 0.35, tone: 55 };
  if (key === 38 || key === 40 || key === 37 || key === 39) return { kind: 'snare', len: 0.2, tone: 190 };
  if (key === 42 || key === 44) return { kind: 'hat', len: 0.06, tone: 8000 };
  if (key === 46) return { kind: 'hat', len: 0.3, tone: 8000 };
  if (key === 49 || key === 52 || key === 55 || key === 57) return { kind: 'cymbal', len: 1.4, tone: 6000 };
  if (key === 51 || key === 53 || key === 59) return { kind: 'cymbal', len: 0.6, tone: 9000 };
  if (key >= 41 && key <= 50) return { kind: 'tom', len: 0.4, tone: 80 + (key - 41) * 18 };
  return { kind: 'click', len: 0.08, tone: 1200 + (key % 12) * 150 };
}

const midiHz = (p: number): number => 440 * Math.pow(2, (p - 69) / 12);

// --- the player ---

/** PPC FUN_10092a58 / main.c: TuneSetVolume(musicVolume * 0x1800) with the original's
 *  default music volume 5 of 10 (sSoundMusic = 5). SYNTH_TRIM is the oscillator mix's
 *  level (measured, not heard: a dense passage peaks near -12 dBFS offline, under the
 *  effects' 0.7); SAMPLE_TRIM the SoundFont voices' (measured on the first minute of all 26
 *  tunes rendered offline: the loudest, RINT21, peaks near 0.7 after the compressor, which
 *  guards the sum; the soft ones, RINT0 / RINT9 at velocities ~20, stay near the old level). */
const MUSIC_VOLUME = 5, SYNTH_TRIM = 0.9;
export const SAMPLE_TRIM = 2.4;
export const MUSIC_GAIN = (MUSIC_VOLUME * 0x1800) / 0x10000 * SYNTH_TRIM;
/** CC1 (modulation) at 127: vibrato depth in cents (the SF2 default modulator), at VIB_HZ. */
const VIB_CENTS = 50, VIB_HZ = 5.5;
/** Notes are scheduled this far ahead of the context clock, on a timer of TICK_MS. */
export const LOOKAHEAD_S = 1.0;
const TICK_MS = 250;
/** PPC FUN_10091f40 FadeAndStopMusic: TuneSetVolume down in steps of 0x50 before TuneStop. */
export const FADE_S = 0.4;

/** The music on/off switch (separate from the master mute wl.mute), remembered per browser. */
export const MUSIC_KEY = 'wl.music';

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

let musicOn = (() => { try { return storage()?.getItem(MUSIC_KEY) !== '0'; } catch { return true; } })();

type PartOut = {
  gain: GainNode; pan: StereoPannerNode | null; drum: boolean; gm: number;
  preset: string;                 // the bank's "bank:program" (soundfont.presetKey)
  vib: GainNode | null;           // CC1 vibrato depth (cents) feeding the voices' detune
  voices: SampleVoice[];          // sounding sample voices (exclusive classes cut each other)
};

type Playback = {
  song: Song; state: MusicState; loop: boolean;
  t0: number;          // context time of the current pass's start
  next: number;        // next note index
  nextCtl: number;     // next control index
  out: GainNode;       // this playback's gain (faded on stop)
  parts: Map<number, PartOut>;
  bank: Bank | null;   // the sample bank (null: the fallback oscillator voices)
  sources: Set<AudioScheduledSourceNode>;
  scheduled: number;   // notes scheduled so far (tests and the debug hook read it)
  done: boolean;       // a play-once tune has ended (TuneGetStatus: nothing queued)
};

let master: GainNode | null = null;
let masterCtx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let bankFor: BaseAudioContext | null = null;
let bankP: Promise<Bank | null> | null = null;
let current: Playback | null = null;
/** The state last asked for (gCurrentMusicState): kept while muted / before the gesture, so
 *  RestoreMusic (FUN_10092aa4) can start it later. */
let wanted: { state: MusicState; noHuman: boolean } | null = null;
let wantedState: MusicState | -1 = -1;
let generation = 0;
/** The state whose tune is being fetched (a repeat select waits for it, not a re-pick). */
let starting: MusicState | -1 = -1;
let timer: ReturnType<typeof setInterval> | null = null;
let rand: () => number = Math.random;
const songs = new Map<number, Promise<Song | null>>();

/** The SoundFont bank for `ctx`, fetched and decoded once. */
function getBank(ctx: BaseAudioContext): Promise<Bank | null> {
  if (!bankP || bankFor !== ctx) { bankFor = ctx; bankP = loadBank(assetBase(), ctx); }
  return bankP;
}

/** Fetches the instrument bank ahead of the first tune. */
export function preloadBank(): void {
  const ctx = audioContext();
  if (ctx) void getBank(ctx);
}

/** Ends a playSong tune; the next selectMusic starts its own. */
export function stopSong(): void {
  wantedState = -1;
  stopPlayback();
}

/** Tests: a deterministic pick source (never the engine RNG). */
export function setMusicRandom(r: (() => number) | null): void { rand = r ?? Math.random; }

function audible(): boolean {
  return musicOn && !muted() && audioContext() !== null;
}

function loadSong(id: number): Promise<Song | null> {
  let p = songs.get(id);
  if (!p) {
    p = (async () => {
      try {
        const r = await fetch(`${assetBase()}/music/${musicFile(id)}`);
        if (!r.ok) return null;
        return await r.json() as Song;
      } catch {
        return null;
      }
    })();
    songs.set(id, p);
  }
  return p;
}

function masterGain(ctx: AudioContext): GainNode {
  if (!master || masterCtx !== ctx) {
    master = ctx.createGain();
    master.gain.value = musicGain();
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 6;
      master.connect(comp).connect(ctx.destination);
    } else master.connect(ctx.destination);
    masterCtx = ctx;
    noise = null;
  }
  return master;
}

/** The Music slider (main.c sSoundMusic 0..10, default 5) scales the fixed MUSIC_GAIN the
 *  way TuneSetVolume did: fixedVol = (sSoundMusic * 3) << 11 against the tune's own volume
 *  (main.c:449), a plain proportion. Kept live on every slider change (the dialog's
 *  real-time update, main.c:20780). */
export function musicGain(): number {
  return MUSIC_GAIN * (volumes().music / MUSIC_VOLUME);
}

/** Wiring: the master gain follows the Sound Volumes dialog's Music slider. */
onVolumeChange(() => {
  if (master) master.gain.value = musicGain();
});

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (!noise) {
    const n = Math.floor(ctx.sampleRate * 1.5);
    noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noise.getChannelData(0);
    // a fixed LCG, not Math.random or the engine RNG: the hiss is the same every page load
    let x = 22222;
    for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; d[i] = x / 0x3fffffff - 1; }
  }
  return noise;
}

/** The music state machine's entry (main.c LoadAndPlayMusic / PPC FUN_10092484):
 *  the same state still playing keeps playing; otherwise the current tune fades out and a
 *  tune for `state` starts. Before the first gesture, while muted or with music off, the
 *  state is only remembered (as the original stores gCurrentMusicState) and starts later. */
export function selectMusic(state: MusicState, opts: { noHuman?: boolean } = {}): void {
  if (state === wantedState && current && current.state === state && !current.done) return;
  if (state === wantedState && starting === state) return;   // its tune is still loading
  wantedState = state;
  wanted = { state, noHuman: !!opts.noHuman };
  stopPlayback();
  if (!audible()) return;
  start(wanted);
}

function start(w: { state: MusicState; noHuman: boolean }): void {
  const id = pickTrack(w.state, { noHuman: w.noHuman }, rand);
  const gen = ++generation;
  starting = w.state;
  const ctx = audioContext();
  void Promise.all([loadSong(id), ctx ? getBank(ctx) : Promise.resolve(null)]).then(([song, bank]) => {
    if (gen !== generation) return;
    starting = -1;
    if (!song || !audible() || audioContext() !== ctx) return;
    begin(ctx!, song, w.state, bank);
  });
}

function begin(ctx: AudioContext, song: Song, state: MusicState, bank: Bank | null, loop = loops(state)): void {
  const out = ctx.createGain();
  out.gain.value = 1;
  out.connect(masterGain(ctx));
  const parts: Playback['parts'] = new Map();
  for (const p of song.parts) {
    const gain = ctx.createGain();
    gain.gain.value = velocityGain(100);   // QTMA's default part volume until a controller 7
    let pan: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      pan = ctx.createStereoPanner();
      gain.connect(pan).connect(out);
    } else gain.connect(out);
    const preset = presetKey(p.gm, p.drum);
    parts.set(p.part, { gain, pan, drum: p.drum, gm: p.gm, preset: bank?.meta.presets[preset] ? preset : '', vib: null, voices: [] });
  }
  if (bank) out.gain.value = SAMPLE_TRIM / SYNTH_TRIM;
  current = {
    song, state, loop, t0: ctx.currentTime + 0.05, next: 0, nextCtl: 0,
    out, parts, bank, sources: new Set(), scheduled: 0, done: false,
  };
  tick();
  if (timer === null && typeof setInterval === 'function') timer = setInterval(() => tick(), TICK_MS);
}

/** Schedules what falls within `ahead` (LOOKAHEAD_S) of the context clock; loops or ends
 *  the tune. The page runs it on a timer; tests call it after moving their fake clock (or
 *  with a long `ahead` to render a stretch on an OfflineAudioContext). */
export function tick(ahead = LOOKAHEAD_S): void {
  const pb = current;
  const ctx = audioContext();
  if (!pb || !ctx || pb.done) return;
  const now = ctx.currentTime, horizon = now + ahead;
  const { song } = pb;
  for (let guard = 0; guard < 4; guard++) {
    while (pb.nextCtl < song.controls.length && pb.t0 + song.controls[pb.nextCtl]![0] < horizon)
      control(pb, song.controls[pb.nextCtl++]!, now);
    while (pb.next < song.notes.length && pb.t0 + song.notes[pb.next]![0] < horizon)
      note(ctx, pb, song.notes[pb.next++]!, now);
    const end = pb.t0 + song.duration;
    if (pb.next < song.notes.length || end >= horizon) break;
    if (!pb.loop) {
      // play once (the computer turn): finished when the clock passes the end
      if (now >= end) { pb.done = true; stopTimer(); }
      break;
    }
    // MusicIdle (FUN_100929a0): the ended tune is queued again from the start
    pb.t0 = end; pb.next = 0; pb.nextCtl = 0;
    if (song.duration <= 0) break;
  }
}

function control(pb: Playback, [t, part, ctl, value]: SongControl, now: number): void {
  const p = pb.parts.get(part);
  if (!p) return;
  const at = Math.max(now, pb.t0 + t);
  if (ctl === 7) p.gain.gain.setValueAtTime(velocityGain(Math.max(0, Math.min(127, value))), at);
  else if (ctl === 10 && p.pan) p.pan.pan.setValueAtTime(Math.max(-1, Math.min(1, (value - 64) / 64)), at);
  else if (ctl === 1 && pb.bank) vibrato(pb, p, at).gain.setValueAtTime(Math.max(0, Math.min(127, value)) / 127 * VIB_CENTS, at);
  // 0 (bank select, always 0 here) has no counterpart
}

/** The part's vibrato: one LFO per part, its depth (cents) set by CC1, into every voice's detune. */
function vibrato(pb: Playback, p: PartOut, at: number): GainNode {
  if (!p.vib) {
    const ctx = audioContext()!;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = VIB_HZ;
    p.vib = ctx.createGain();
    p.vib.gain.value = 0;
    lfo.connect(p.vib);
    lfo.start(at);
    track(pb, lfo);
  }
  return p.vib;
}

function note(ctx: AudioContext, pb: Playback, [t, part, pitch, vel, dur]: SongNote, now: number): void {
  const p = pb.parts.get(part);
  if (!p) return;
  const at = Math.max(now, pb.t0 + t);
  if (at > pb.t0 + t + 0.1) return;   // fell behind (a background tab): drop, do not pile up
  pb.scheduled++;
  if (pb.bank && p.preset) {
    sampled(ctx, pb, p, at, pitch, vel, dur);
    return;
  }
  const amp = Math.pow(vel / 127, 1.5) * 0.3;
  if (p.drum) drum(ctx, pb, p.gain, at, pitch, amp);
  else voice(ctx, pb, p.gain, at, pitch, amp, dur, timbreFor(p.gm));
}

/** A note on the SoundFont bank: every region its key and velocity land in (layers and
 *  stereo pairs), at the velocity's gain; a new note of an exclusive class (the hi-hats)
 *  cuts the part's sounding notes of that class. */
function sampled(ctx: AudioContext, pb: Playback, p: PartOut, at: number, pitch: number, vel: number, dur: number): void {
  const regs = regionsFor(pb.bank!.meta, p.preset, Math.round(pitch), vel);
  p.voices = p.voices.filter(v => v.end > at);
  for (const r of regs) {
    if (!r.excl) continue;
    for (const v of p.voices) {
      if (v.excl !== r.excl) continue;
      try {
        v.env.gain.cancelScheduledValues(at);
        v.env.gain.setTargetAtTime(0, at, 0.01);
        v.src.stop(at + 0.06);
      } catch { /* already stopped */ }
      v.end = at;
    }
  }
  const amp = velocityGain(vel);
  for (const r of regs) {
    const v = sampleVoice(ctx, pb.bank!, r, pitch, at, dur, amp, p.gain, p.vib);
    track(pb, v.src);
    p.voices.push(v);
  }
}

function track(pb: Playback, s: AudioScheduledSourceNode): void {
  pb.sources.add(s);
  s.onended = () => { pb.sources.delete(s); };
}

function voice(ctx: AudioContext, pb: Playback, dest: AudioNode, at: number, pitch: number, amp: number, dur: number, tb: Timbre): void {
  const hz = midiHz(pitch);
  const peak = amp * tb.level / Math.sqrt(tb.waves.length);
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = Math.min(12000, hz * tb.bright);
  filter.Q.value = 0.7;
  filter.connect(env).connect(dest);
  const g = env.gain;
  g.setValueAtTime(0, at);
  g.linearRampToValueAtTime(peak, at + tb.attack);
  let off: number;
  if (tb.percussive) {
    // rings down on its own; a shorter note damps it
    g.setTargetAtTime(0, at + tb.attack, tb.decay / 2.5);
    const damp = at + tb.attack + Math.max(0.02, Math.min(dur, tb.decay * 2.5));
    g.setTargetAtTime(0, damp, tb.release / 3);
    off = damp + tb.release * 1.5;
  } else {
    g.setTargetAtTime(peak * tb.sustain, at + tb.attack, tb.decay / 3);
    const rel = at + Math.max(dur, tb.attack);
    g.setTargetAtTime(0, rel, tb.release / 3);
    off = rel + tb.release * 1.5;
  }
  tb.waves.forEach((w, i) => {
    const o = ctx.createOscillator();
    o.type = w;
    o.frequency.setValueAtTime(hz, at);
    if (tb.drop) o.frequency.exponentialRampToValueAtTime(hz * Math.pow(2, -tb.drop / 12), at + tb.decay);
    o.detune.value = tb.waves.length > 1 ? (i - (tb.waves.length - 1) / 2) * tb.detune : 0;
    o.connect(filter);
    o.start(at);
    o.stop(off + 0.05);
    track(pb, o);
  });
}

function drum(ctx: AudioContext, pb: Playback, dest: AudioNode, at: number, key: number, amp: number): void {
  const d = drumFor(key);
  const env = ctx.createGain();
  env.connect(dest);
  const g = env.gain;
  g.setValueAtTime(amp * 1.6, at);
  g.setTargetAtTime(0, at, d.len / 4);
  const end = at + d.len + 0.05;
  if (d.kind === 'kick' || d.kind === 'tom') {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(d.tone * 2.5, at);
    o.frequency.exponentialRampToValueAtTime(d.tone, at + d.len * 0.4);
    o.connect(env);
    o.start(at); o.stop(end);
    track(pb, o);
    return;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = d.kind === 'snare' ? 'bandpass' : 'highpass';
  f.frequency.value = d.kind === 'snare' ? 1800 : d.kind === 'click' ? d.tone : d.tone * 0.8;
  src.connect(f).connect(env);
  src.start(at); src.stop(end);
  track(pb, src);
  if (d.kind === 'snare') {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = d.tone;
    o.connect(env);
    o.start(at); o.stop(at + 0.08);
    track(pb, o);
  }
}

function stopTimer(): void {
  if (timer !== null) { clearInterval(timer); timer = null; }
}

/** StopMusic / FadeAndStopMusic: the playing tune fades out and its voices stop. */
function stopPlayback(): void {
  generation++;
  starting = -1;
  stopTimer();
  const pb = current;
  current = null;
  const ctx = audioContext();
  if (!pb || !ctx) return;
  const now = ctx.currentTime;
  try {
    pb.out.gain.cancelScheduledValues(now);
    pb.out.gain.setValueAtTime(pb.out.gain.value, now);
    pb.out.gain.linearRampToValueAtTime(0, now + FADE_S);
  } catch { /* a closed context */ }
  for (const s of pb.sources) {
    try { s.stop(now + FADE_S); } catch { /* not started / already stopped */ }
  }
  setTimeout(() => { try { pb.out.disconnect(); } catch { /* gone */ } }, FADE_S * 1000 + 100);
}

/** The music on/off switch (persisted in wl.music). Off stops the tune; on restores the
 *  current state's music (RestoreMusic, FUN_10092aa4). */
export function setMusicEnabled(on: boolean): void {
  try { storage()?.setItem(MUSIC_KEY, on ? '1' : '0'); } catch { /* private mode */ }
  if (on === musicOn) return;
  musicOn = on;
  restore();
}

export function musicEnabled(): boolean { return musicOn; }

/** RestoreMusic (FUN_10092aa4): when sound comes back, the remembered state starts again;
 *  when it goes, the tune stops (the state is kept). */
function restore(): void {
  if (!audible()) { stopPlayback(); return; }
  if (master) master.gain.value = musicGain();   // the slider may have changed while stopped
  if (!wanted || starting === wanted.state) return;
  if (!(current && current.state === wanted.state && !current.done)) start(wanted);
}

/** What plays now (the debug hook and the tests read it). `voices` is 'sf' on the SoundFont
 *  bank, 'synth' on the fallback oscillators. */
export function musicStatus(): { state: number; track: number | null; name: string | null; playing: boolean; scheduled: number; active: number; voices: 'sf' | 'synth' | null } {
  const pb = current;
  return {
    state: wantedState,
    track: pb?.song.id ?? null,
    name: pb?.song.name ?? null,
    playing: !!pb && !pb.done,
    scheduled: pb?.scheduled ?? 0,
    active: pb?.sources.size ?? 0,
    voices: pb ? (pb.bank ? 'sf' : 'synth') : null,
  };
}

/** Tests and offline renders: play `song` itself (not a state's pick) on the current context,
 *  on the bank when it loads (or the fallback voices), once or looping. Resolves when its
 *  first notes are scheduled. */
export async function playSong(song: Song, loop = false): Promise<void> {
  stopPlayback();
  const ctx = audioContext();
  if (!ctx) return;
  const bank = await getBank(ctx);
  wantedState = -1;
  begin(ctx, song, MUSIC.title, bank, loop);
}

/** Tests: forget everything (the module's state, the song cache and the timer). */
export function resetMusic(): void {
  stopTimer();
  current = null;
  wanted = null;
  wantedState = -1;
  starting = -1;
  generation++;
  master = null; masterCtx = null; noise = null;
  bankFor = null; bankP = null;
  songs.clear();
  rand = Math.random;
  musicOn = (() => { try { return storage()?.getItem(MUSIC_KEY) !== '0'; } catch { return true; } })();
}

// the context arrives with the first gesture (main.ts) and the mute flag may flip: both
// restore the remembered state, as the title music starts once the page may make sound
onReady(() => restore());
onMuteChange(() => restore());
