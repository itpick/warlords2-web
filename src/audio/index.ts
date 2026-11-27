// The sound effects player: the original's 'snd ' resources as decoded AudioBuffers, fired
// fire-and-forget on one AudioContext (main.c PlaySound: SndPlay(..., true) async on one
// channel, so effects overlap and never queue). No engine imports: callers name sounds;
// main.c's snd ids become the file names in assets/sounds/<id>-<name>.wav.
//
// Browsers refuse audio before a user gesture: init() runs on the first click/keydown
// (main.ts). Until then play() is a no-op, as if muted. init() preloads every effect (SND
// in ./events), so the first turn bong is not lost to a cold cache; a play() that still
// finds its buffer loading fires when the decode lands, if that is within LATE_PLAY_MS.
//
// The background music (./music) shares this context and the mute flag: onReady /
// onMuteChange let it start and stop without this module importing it.
import { SND } from './events';
import { macBuffer } from './mac';

/** The page's storage. Unit tests run in Node, whose localStorage getter warns, so this
 *  looks at window only (absent there), like ui/speed.ts. */
function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The master mute, remembered across sessions (the original's Sound on/off lives in its
 *  options dialog; M5 wires the flag only). */
export const MUTE_KEY = 'wl.mute';

/** The Sound Volumes dialog's three sliders (main.c sSoundMaster / sSoundEffects /
 *  sSoundMusic, 0..10, defaults 7 / 7 / 5), remembered per browser like the mute. */
export const VOLUME_KEY = 'wl.volumes';

export type Volumes = { master: number; effects: number; music: number };
export const DEFAULT_VOLUMES: Volumes = { master: 7, effects: 7, music: 5 };

function storedVolumes(): Volumes {
  try {
    const raw = storage()?.getItem(VOLUME_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<Volumes>;
      const clamped = (n: unknown, dflt: number) =>
        typeof n === 'number' && n >= 0 && n <= 10 && Number.isInteger(n) ? n : dflt;
      return {
        master: clamped(v.master, DEFAULT_VOLUMES.master),
        effects: clamped(v.effects, DEFAULT_VOLUMES.effects),
        music: clamped(v.music, DEFAULT_VOLUMES.music),
      };
    }
  } catch {
    // absent or corrupt: the defaults
  }
  return { ...DEFAULT_VOLUMES };
}

let volumesFlag: Volumes = storedVolumes();

/** The current slider values (0..10 each). */
export function volumes(): Volumes {
  return { ...volumesFlag };
}

/** Sets any of the three sliders (clamped to 0..10) and remembers them. Listeners run
 *  whenever a value changed, so live adjustments (the music's TuneSetVolume) follow. */
export function setVolumes(v: Partial<Volumes>): void {
  const next: Volumes = {
    master: Math.min(10, Math.max(0, Math.trunc(v.master ?? volumesFlag.master))),
    effects: Math.min(10, Math.max(0, Math.trunc(v.effects ?? volumesFlag.effects))),
    music: Math.min(10, Math.max(0, Math.trunc(v.music ?? volumesFlag.music))),
  };
  try {
    storage()?.setItem(VOLUME_KEY, JSON.stringify(next));
  } catch {
    // private mode: the values live until the page reloads
  }
  const changed = next.master !== volumesFlag.master || next.effects !== volumesFlag.effects ||
    next.music !== volumesFlag.music;
  volumesFlag = next;
  if (changed) for (const f of volumeListeners) f(volumesFlag);
}

const volumeListeners: Array<(v: Volumes) => void> = [];

/** `f` runs whenever a volume slider changes (src/audio/music keeps its gain live). */
export function onVolumeChange(f: (v: Volumes) => void): void {
  volumeListeners.push(f);
}

function storedMute(): boolean {
  try {
    return storage()?.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    storage()?.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // private mode: the flag lives until the page reloads
  }
  const was = mutedFlag;
  mutedFlag = muted;
  if (was !== muted) for (const f of muteListeners) f(muted);
}

const muteListeners: Array<(muted: boolean) => void> = [];
const readyListeners: Array<() => void> = [];

/** `f` runs whenever the mute flag changes (the music stops / restores with it). */
export function onMuteChange(f: (muted: boolean) => void): void {
  muteListeners.push(f);
}

/** `f` runs once the context exists (init on the first gesture, or a test's setContext);
 *  at once if it already does. Listeners stay registered across reset() (they are module
 *  wiring, not page state). */
export function onReady(f: () => void): void {
  readyListeners.push(f);
  if (ctx && !broken) f();
}

function fireReady(): void {
  for (const f of readyListeners) f();
}

/** The shared AudioContext once init ran (null before, or when audio is unavailable). */
export function audioContext(): AudioContext | null {
  return broken ? null : ctx;
}

/** The assets directory init() was given ('' before init). */
export function assetBase(): string {
  return base;
}

export function muted(): boolean {
  return mutedFlag;
}

let mutedFlag = storedMute();

/** The AudioContext and the decoded buffers, created on the first user gesture. */
let ctx: AudioContext | null = null;
let base = '';
/** A context whose decode failed or that could not start: give up quietly for this page. */
let broken = false;
const buffers = new Map<string, AudioBuffer | null>();
const pending = new Map<string, Promise<AudioBuffer | null>>();
const playing = new Set<AudioBufferSourceNode>();

/** A play() that finds its buffer still loading fires when it lands, if within this many ms
 *  of the call; later than that the moment has passed (a bong 2 s after its banner would be
 *  wrong), so it stays silent like the original's failed GetResource. */
export const LATE_PLAY_MS = 300;

const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Call once from a user gesture (click / keydown) before any sound may fire. Later
 *  calls are cheap. `baseUrl` is the assets directory (as loadAssets's `base`). */
export function init(baseUrl = '/assets'): void {
  if (ctx || broken) return;
  try {
    ctx = new AudioContext();
  } catch {
    broken = true;
    return;
  }
  base = baseUrl;
  if (ctx.state === 'suspended') void ctx.resume();
  preload(Object.values(SND));
  fireReady();
}

/** Starts fetching and decoding `names` now (init does it for every effect), so their first
 *  play() fires at once. */
export function preload(names: readonly string[]): void {
  if (!ctx || broken) return;
  for (const n of names) cached(n);
}

/** The player is wired up (init ran and the context is usable). */
export function ready(): boolean {
  return ctx !== null && !broken;
}

/** Stops every source (for tests; the real page never calls it). */
export function reset(): void {
  for (const s of playing) try { s.stop(); } catch { /* already stopped */ }
  playing.clear();
  buffers.clear();
  pending.clear();
  ctx = null;
  broken = false;
  base = '';
  volumesFlag = storedVolumes();   // the tests' memStorage swaps under reset
}

function urlOf(name: string): string {
  return `${base}/sounds/${name}.wav`;
}

/** Loads and decodes one sound; null when it cannot be decoded (the file is missing in a
 *  trimmed deployment): silence, not a thrown error — a sound never blocks the game. */
function load(name: string): Promise<AudioBuffer | null> {
  if (!ctx) return Promise.resolve(null);
  const have = pending.get(name);
  if (have) return have;
  const p = (async (): Promise<AudioBuffer | null> => {
    try {
      const r = await fetch(urlOf(name));
      if (!r.ok) return null;
      const data = await r.arrayBuffer();
      // a mono/stereo PCM WAV; Safari also takes MP3s if the assets ever shrink
      const b = await ctx!.decodeAudioData(data);
      // the original's own conversion (linear 2x + 8-bit DAC), not the browser's clean one:
      // see ./mac. The buffer's rate doubles, so it plays at 1.0 and keeps its duration.
      return macBuffer(ctx!, b);
    } catch {
      return null;
    }
  })();
  pending.set(name, p);
  return p;
}

/** A decoded buffer from cache, or null if not loaded yet (the load starts here). */
function cached(name: string): AudioBuffer | null {
  if (!ctx) return null;
  const b = buffers.get(name);
  if (b !== undefined) return b;
  if (!pending.has(name)) {
    void load(name).then(buf => {
      // a failed decode is remembered as null: no refetch on every play
      buffers.set(name, buf);
    });
  }
  return null;
}

export type PlayOpts = { volume?: number };

/** Fires one SoundHit (from audio/events) by name at its volume. Fire-and-forget: the
 *  call never waits and sounds overlap (main.c PlaySound -> SndPlay async). No-op before
 *  init(), while muted, or when decode failed. A buffer still loading (init preloads them
 *  all; the first gesture may race the first sound) plays when it lands if that is within
 *  LATE_PLAY_MS of the call. */
export function play(hit: { name: string; volume?: number }): void;

/** Fires `name` (assets/sounds/<name>.wav) now, at `volume` (0..1). */
export function play(name: string, opts?: PlayOpts): void;

export function play(nameOrHit: string | { name: string; volume?: number }, opts: PlayOpts = {}): void {
  const name = typeof nameOrHit === 'string' ? nameOrHit : nameOrHit.name;
  const volume = (typeof nameOrHit === 'string' ? opts.volume : nameOrHit.volume) ?? 1;
  if (!ctx || broken || mutedFlag) return;
  const b = cached(name);
  if (b) { start(b, volume); return; }
  const p = pending.get(name);
  if (!p || buffers.has(name)) return;   // decode failed earlier: silence
  const asked = clock(), c0 = ctx;
  void p.then(buf => {
    if (!buf || ctx !== c0 || mutedFlag || clock() - asked > LATE_PLAY_MS) return;
    start(buf, volume);
  });
}

function start(b: AudioBuffer, volume: number): void {
  if (!ctx) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = b;
    const g = ctx.createGain();
    // PlaySound's amplitude is sSoundEffects * 25 of 255 (main.c:223) — the master gates
    // only at 0 (main.c:214) and the voice channel's own amplitude (main.c:499) is a
    // separate command on a separate channel: the effect gain is effects alone, the old
    // fixed model's 0.7 being 7 * 25 / 250 rather than of full scale
    g.gain.value = volume * (volumesFlag.effects / 10) * (10 / 7) * 0.7;
    src.connect(g).connect(ctx.destination);
    src.onended = () => { playing.delete(src); };
    src.start();
    playing.add(src);
  } catch {
    // a stopped/closed context: silence this call
  }
}

/** Only for tests: injects a fake context so play() can be observed without real audio.
 *  `baseUrl` sets the asset base the way init() would. */
export function setContext(c: AudioContext | null, baseUrl = '/assets'): void {
  ctx = c;
  if (c !== null) {
    broken = false;
    if (base === '') base = baseUrl;
    fireReady();
  }
}
