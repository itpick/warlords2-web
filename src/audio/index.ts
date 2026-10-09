// The sound effects player: the original's 'snd ' resources as decoded AudioBuffers, fired
// fire-and-forget on one AudioContext (main.c PlaySound: SndPlay(..., true) async on one
// channel, so effects overlap and never queue). No engine imports: callers name sounds;
// main.c's snd ids become the file names in assets/sounds/<id>-<name>.wav.
//
// Browsers refuse audio before a user gesture: init() runs on the first click/keydown
// (main.ts). Until then play() is a no-op, as if muted.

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
  mutedFlag = muted;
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
      return await ctx!.decodeAudioData(data);
    } catch {
      return null;
    }
  })();
  pending.set(name, p);
  return p;
}

/** A decoded buffer from cache, or null if not loaded yet. */
function cached(name: string): AudioBuffer | null {
  if (!ctx) return null;
  let b = buffers.get(name);
  if (b === undefined) {
    b = null;
    void load(name).then(buf => {
      if (buf) buffers.set(name, buf);
      pending.delete(name);
    });
  }
  return b;
}

export type PlayOpts = { volume?: number };

/** Fires one SoundHit (from audio/events) by name at its volume. Fire-and-forget: the
 *  call never waits and sounds overlap (main.c PlaySound -> SndPlay async). No-op before
 *  init(), while muted, with no loaded buffer yet (the first play warms the cache), or
 *  when decode failed. */
export function play(hit: { name: string; volume?: number }): void;

/** Fires `name` (assets/sounds/<name>.wav) now, at `volume` (0..1). */
export function play(name: string, opts?: PlayOpts): void;

export function play(nameOrHit: string | { name: string; volume?: number }, opts: PlayOpts = {}): void {
  const name = typeof nameOrHit === 'string' ? nameOrHit : nameOrHit.name;
  const volume = (typeof nameOrHit === 'string' ? opts.volume : nameOrHit.volume) ?? 1;
  if (!ctx || broken || mutedFlag) return;
  const b = cached(name);
  if (!b) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = b;
    const g = ctx.createGain();
    // the original plays effects at amplitude sSoundEffects * 25 of 255 (~0.7 of full);
    // one gain node per source keeps overlaps independent
    g.gain.value = volume * 0.7;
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
  }
}
