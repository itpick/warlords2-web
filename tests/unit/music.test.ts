// The background music: the converted tunes (assets/music, tools/music.py), the state ->
// track choice (main.c LoadAndPlayMusic / PPC FUN_10092484 SelectMusic) and the Web Audio
// player's scheduling, looping, play-once, same-state and mute rules, on a fake
// AudioContext (no real audio in Node); the SoundFont voices on a fake decoded bank.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { reset, setContext, setMuted } from '../../src/audio';
import { playbackRate, syncBurst, velocityGain, type BankMeta } from '../../src/audio/soundfont';
import {
  drumFor, loops, MUSIC, MUSIC_KEY, musicFile, musicStatus, pickTrack, resetMusic, selectMusic,
  setMusicEnabled, setMusicRandom, tick, timbreFor, LOOKAHEAD_S, type Song,
} from '../../src/audio/music';

const ROOT = join(__dirname, '..', '..');
const asset = (f: string) => JSON.parse(readFileSync(join(ROOT, 'assets', f), 'utf8'));

// --- a fake Web Audio graph ---

class FakeParam {
  value = 0;
  events: string[] = [];
  setValueAtTime(v: number, t: number) { this.events.push(`set ${v}@${t}`); this.value = v; return this; }
  linearRampToValueAtTime(v: number, t: number) { this.events.push(`lin ${v}@${t}`); return this; }
  exponentialRampToValueAtTime(v: number, t: number) { this.events.push(`exp ${v}@${t}`); return this; }
  setTargetAtTime(v: number, t: number, _k: number) { this.events.push(`tgt ${v}@${t}`); return this; }
  cancelScheduledValues(_t: number) { return this; }
}

class FakeNode {
  gain = new FakeParam(); frequency = new FakeParam(); detune = new FakeParam(); Q = new FakeParam(); pan = new FakeParam();
  playbackRate = new FakeParam();
  type = '';
  buffer: unknown = null;
  loop = false; loopStart = 0; loopEnd = 0;
  offset: number | undefined;
  onended: (() => void) | null = null;
  startAt: number | null = null;
  stopAt: number | null = null;
  constructor(public ctx: MusicCtx, public kind: string) { ctx.nodes.push(this); }
  connect(n: FakeNode) { return n; }
  disconnect() {}
  start(t = 0, offset?: number) { this.startAt = t; this.offset = offset; this.ctx.started.push(this); }
  stop(t = 0) { this.stopAt = t; }
}

class MusicCtx {
  currentTime = 0;
  sampleRate = 8000;
  state = 'running';
  nodes: FakeNode[] = [];
  started: FakeNode[] = [];
  destination = new FakeNode(this, 'destination');
  createGain() { return new FakeNode(this, 'gain'); }
  createOscillator() { return new FakeNode(this, 'osc'); }
  createBiquadFilter() { return new FakeNode(this, 'filter'); }
  createStereoPanner() { return new FakeNode(this, 'pan'); }
  createBufferSource() { return new FakeNode(this, 'buffer'); }
  createBuffer(_ch: number, n: number) { const d = new Float32Array(n); return { getChannelData: () => d }; }
  decoded: unknown = null;   // what decodeAudioData yields (null: the bank fails, the synth plays)
  decodeAudioData() { return Promise.resolve(this.decoded); }
  resume() { return Promise.resolve(); }
}

// --- fetch: tunes by URL ---

const fetched: string[] = [];
function serve(songs: Record<string, unknown>): void {
  (globalThis as { fetch: typeof fetch }).fetch = (async (u: string | URL) => {
    const url = String(u);
    fetched.push(url);
    const body = songs[url];
    if (body === undefined) return { ok: false, status: 404 } as Response;
    return { ok: true, status: 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Response;
  }) as typeof fetch;
}

/** A two-second tune: a harpsichord part 0 and a drum kit part 1. */
function tiny(id: number, name: string, duration = 2): Song {
  return {
    id, name, duration,
    parts: [
      { part: 0, gm: 7, drum: false, instrument: 'Harpsichord', polyphony: 1 },
      { part: 1, gm: 16385, drum: true, instrument: 'Standard Kit', polyphony: 1 },
    ],
    notes: [[0, 0, 60, 100, 0.5], [0, 1, 36, 100, 0.1], [1.5, 0, 64, 80, 0.4]],
    controls: [[0, 0, 7, 127], [0, 1, 10, 0]],
  };
}

/** Every tune id served as the tiny tune. */
function serveAllTiny(duration = 2): void {
  const m: Record<string, unknown> = {};
  for (let id = 1000; id <= 1025; id++) m[`/assets/music/${musicFile(id)}`] = tiny(id, musicFile(id), duration);
  serve(m);
}

/** A two-preset bank: a looped harpsichord zone (root 57, +10 cents) and a kit's hi-hats in
 *  exclusive class 1, with a decoded stream whose sync burst sits 1105 frames late. */
const BANK: BankMeta = {
  rate: 44100, sync: [4410, 2048],
  samples: [[4096, 2000, 22050], [8192, 1000, 44100]],
  presets: {
    '0:6': [{ lo: 0, hi: 127, vlo: 0, vhi: 127, s: 0, root: 57, tune: 10, scale: 100, start: 0, end: 1000, loop: [200, 900],
      att: 0, pan: 0, fc: 20000, q: 0, env: [0, 0.01, 0, 2, 1000, 0.3], kdecay: 0, khold: 0, excl: 0 }],
    '128:0': [{ lo: 42, hi: 46, vlo: 0, vhi: 127, s: 1, root: 60, tune: 0, scale: 0, start: 0, end: 1000, loop: null,
      att: 0, pan: 0, fc: 20000, q: 0, env: [0, 0.001, 0, 0.3, 1000, 0.1], kdecay: 0, khold: 0, excl: 1 }],
  },
};
function bankStream(): { sampleRate: number; length: number; getChannelData: () => Float32Array } {
  const d = new Float32Array(30000);
  d.set(syncBurst(2048), 4410 + 1105);
  return { sampleRate: 44100, length: d.length, getChannelData: () => d };
}

async function micro(n = 20): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

let mem: Map<string, string>;
beforeEach(() => {
  mem = new Map();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    },
  };
  reset();
  setContext(null);
  setMuted(false);
  resetMusic();
  fetched.length = 0;
});

afterEach(() => { resetMusic(); });

// --- the converted assets ---

describe('assets/music (tools/music.py)', () => {
  test('the manifest lists the 26 tunes under the names musicFile builds', () => {
    const m = asset('manifest.json');
    expect(Object.keys(m.music)).toHaveLength(26);
    for (const [id, f] of Object.entries(m.music)) expect(f).toBe(musicFile(Number(id)));
    expect(m.sounds).toBeDefined();   // the shared manifest keeps the other tools' keys
  });

  test('RINT0: Harpsichord / Echoes / Woodblock, notes sorted, ~149 s at 600 units/s', () => {
    const s = asset('music/1000-rint0.json') as Song;
    expect(s.parts.map(p => [p.part, p.gm, p.drum])).toEqual([[0, 7, false], [1, 103, false], [2, 116, false]]);
    expect(s.duration).toBeGreaterThan(140);
    expect(s.duration).toBeLessThan(160);
    for (let i = 1; i < s.notes.length; i++) expect(s.notes[i]![0]).toBeGreaterThanOrEqual(s.notes[i - 1]![0]);
    for (const n of s.notes) {
      expect(n[2]).toBeGreaterThanOrEqual(0); expect(n[2]).toBeLessThan(128);
      expect(n[3]).toBeGreaterThan(0); expect(n[4]).toBeGreaterThanOrEqual(0);
      expect(n[0] + 0).toBeLessThanOrEqual(s.duration);
    }
    expect(s.controls).toContainEqual([0, 0, 7, 127]);
  });

  test('a drum kit (instrument >= kFirstDrumkit 16385) is flagged as percussion', () => {
    const s = asset('music/1024-rstartup.json') as Song;
    expect(s.name).toBe('RSTARTUP');
    expect(s.parts.find(p => p.part === 3)).toMatchObject({ gm: 16385, drum: true });
  });
});

// --- the state -> track choice ---

describe('state -> track (main.c LoadAndPlayMusic, PPC FUN_10092484)', () => {
  const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]!; };
  const all = (state: (typeof MUSIC)[keyof typeof MUSIC], noHuman = false) => {
    const out = new Set<number>();
    for (let i = 0; i < 1000; i++) out.add(pickTrack(state, { noHuman }, seq(i / 1000, ((i * 7) % 1000) / 1000)));
    return [...out].sort((a, b) => a - b);
  };

  test('title, hero, sage, promote, medal, peace, refusal: one tune each', () => {
    expect(pickTrack(MUSIC.title)).toBe(1024);
    expect(pickTrack(MUSIC.hero)).toBe(1011);
    expect(pickTrack(MUSIC.sage)).toBe(1014);
    expect(pickTrack(MUSIC.promote)).toBe(1015);
    expect(pickTrack(MUSIC.medal)).toBe(1018);
    expect(pickTrack(MUSIC.peace)).toBe(1019);
    expect(pickTrack(MUSIC.peaceNo)).toBe(1020);
  });

  test('a human turn: RINT 0/4/6/9/10/16/17/23 (DAT 1002 group 10)', () => {
    expect(all(MUSIC.turn)).toEqual([0, 4, 6, 9, 10, 16, 17, 23].map(n => 1000 + n));
  });

  test('a computer turn: RINT 2/3/5/7/13 (group 11); with no human left also RINT11 and the turn tunes', () => {
    expect(all(MUSIC.aiTurn)).toEqual([2, 3, 5, 7, 13].map(n => 1000 + n));
    // Dice(1,100) < 6: RINT11; < 53: group 11; else group 10
    expect(pickTrack(MUSIC.aiTurn, { noHuman: true }, seq(0.0))).toBe(1011);        // roll 1
    expect(pickTrack(MUSIC.aiTurn, { noHuman: true }, seq(0.05, 0))).toBe(1002);    // roll 6
    expect(pickTrack(MUSIC.aiTurn, { noHuman: true }, seq(0.52, 0))).toBe(1000);    // roll 53
    expect(all(MUSIC.aiTurn, true)).toEqual([0, 2, 3, 4, 5, 6, 7, 9, 10, 11, 13, 16, 17, 23].map(n => 1000 + n));
  });

  test('victory {12, 21, 12}; temple {1, 8}', () => {
    expect(pickTrack(MUSIC.victory, {}, seq(0))).toBe(1012);
    expect(pickTrack(MUSIC.victory, {}, seq(0.5))).toBe(1021);
    expect(pickTrack(MUSIC.victory, {}, seq(0.9))).toBe(1012);
    expect(all(MUSIC.temple)).toEqual([1001, 1008]);
  });

  test('every state loops but the computer turn (FUN_100923a4(0, loop))', () => {
    for (const s of Object.values(MUSIC)) expect(loops(s)).toBe(s !== MUSIC.aiTurn);
  });

  test('the pick never uses the engine RNG (lockstep with the C remake run with music off)', () => {
    const src = readFileSync(join(ROOT, 'src', 'audio', 'music.ts'), 'utf8');
    // no import reaches the engine (its rng.ts or the state's rolls): only ./index
    expect(src.match(/^import .*$/gm)).toEqual([
      "import { assetBase, audioContext, muted, onMuteChange, onReady } from './index';",
      "import { loadBank, presetKey, regionsFor, sampleVoice, velocityGain, type Bank, type SampleVoice } from './soundfont';",
    ]);
    expect(readFileSync(join(ROOT, 'src', 'audio', 'soundfont.ts'), 'utf8')).not.toMatch(/^import /m);
  });

  test('musicFile names follow tools/music.py', () => {
    expect(musicFile(1000)).toBe('1000-rint0.json');
    expect(musicFile(1023)).toBe('1023-rint23.json');
    expect(musicFile(1024)).toBe('1024-rstartup.json');
    expect(musicFile(1025)).toBe('1025-ranim.json');
  });
});

// --- the player ---

describe('the music player', () => {
  test('nothing plays before the AudioContext (the first gesture); the remembered state starts then', async () => {
    serveAllTiny();
    selectMusic(MUSIC.title);
    await micro();
    expect(fetched).toEqual([]);
    expect(musicStatus()).toMatchObject({ state: MUSIC.title, playing: false });
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);   // init's onReady
    await micro();
    expect(fetched).toEqual(['/assets/music/1024-rstartup.json', '/assets/music/sf/qt.json', '/assets/music/sf/gm.json']);
    expect(musicStatus()).toMatchObject({ track: 1024, playing: true, voices: 'synth' });   // no bank served
  });

  test('schedules only the look-ahead window, then the rest as the clock moves', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro();
    // notes at 0 (two) are inside the first LOOKAHEAD_S; the one at 1.5 s is not
    expect(LOOKAHEAD_S).toBeLessThan(1.5);
    expect(musicStatus().scheduled).toBe(2);
    const oscs = c.started.filter(n => n.kind === 'osc');
    expect(oscs.length).toBeGreaterThan(0);                       // the harpsichord's oscillators
    expect(c.started.some(n => n.kind === 'osc' && n.frequency.events[0]!.startsWith('set 261.6'))).toBe(true);   // C4
    c.currentTime = 1.0;
    tick();
    expect(musicStatus().scheduled).toBe(3);
    const late = c.started.at(-1)!;
    expect(late.startAt).toBeCloseTo(1.55, 5);                    // t0 (0.05) + 1.5
  });

  test('a drum part plays noise / oscillator percussion, not the melodic timbre', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro();
    // GM key 36 (kick): a sine with a falling pitch
    expect(drumFor(36).kind).toBe('kick');
    expect(drumFor(42).kind).toBe('hat');
    expect(c.started.some(n => n.kind === 'osc' && n.type === 'sine' && n.frequency.events.some(e => e.startsWith('exp')))).toBe(true);
  });

  test('a looping state queues the tune again at its end (MusicIdle / FUN_100929a0)', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.turn);
    await micro();
    c.currentTime = 1.2; tick();       // the 1.5 s note
    c.currentTime = 1.6; tick();       // the horizon passes the 2 s end: the first notes again
    expect(musicStatus().scheduled).toBe(5);
    expect(c.started.at(-1)!.startAt).toBeCloseTo(2.05, 5);
    expect(musicStatus().playing).toBe(true);
  });

  test('the computer turn plays once; selecting it again after the end picks a new tune', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    setMusicRandom(() => 0);
    selectMusic(MUSIC.aiTurn);
    await micro();
    expect(musicStatus().track).toBe(1002);
    c.currentTime = 1.2; tick();
    c.currentTime = 2.2; tick();       // past the end: done, no loop
    expect(musicStatus()).toMatchObject({ playing: false, scheduled: 3 });
    selectMusic(MUSIC.aiTurn);         // PPC: same state but not playing -> a new pick
    await micro();
    expect(musicStatus()).toMatchObject({ track: 1002, playing: true, scheduled: 2 });
  });

  test('the same state while its tune plays keeps it (no refetch, no restart)', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.turn);
    selectMusic(MUSIC.turn);           // while loading
    await micro();
    const before = c.started.length;
    selectMusic(MUSIC.turn);           // while playing (hotseat: the next human's turn)
    await micro();
    expect(fetched.filter(u => !u.includes('/sf/'))).toHaveLength(1);
    expect(c.started.length).toBe(before);
  });

  test('a new state fades the old tune out and stops its voices', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.turn);
    await micro();
    const voices = c.started.slice();
    c.currentTime = 0.5;
    selectMusic(MUSIC.hero);
    for (const v of voices) expect(v.stopAt).toBeLessThanOrEqual(0.5 + 0.4 + 1e-9);
    await micro();
    expect(musicStatus()).toMatchObject({ state: MUSIC.hero, track: 1011, playing: true });
  });

  test('mute stops the music and keeps the state; unmute restores it (RestoreMusic)', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro();
    setMuted(true);
    expect(musicStatus()).toMatchObject({ state: MUSIC.title, playing: false });
    selectMusic(MUSIC.turn);           // remembered only
    await micro();
    expect(musicStatus()).toMatchObject({ state: MUSIC.turn, playing: false });
    setMuted(false);
    await micro();
    expect(musicStatus()).toMatchObject({ state: MUSIC.turn, playing: true });
  });

  test('the music switch is separate from mute and persists in wl.music', async () => {
    serveAllTiny();
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro();
    setMusicEnabled(false);
    expect(mem.get(MUSIC_KEY)).toBe('0');
    expect(musicStatus().playing).toBe(false);
    setMusicEnabled(true);
    await micro();
    expect(mem.get(MUSIC_KEY)).toBe('1');
    expect(musicStatus()).toMatchObject({ track: 1024, playing: true });
  });

  test('a missing tune file is silent, not an error', async () => {
    serve({});
    const c = new MusicCtx();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro();
    expect(musicStatus()).toMatchObject({ playing: false, track: null });
  });

  test('on the SoundFont bank: each note is its zone\'s sample, pitched by playback rate, at the note\'s time', async () => {
    const tunes: Record<string, unknown> = { '/assets/music/sf/gm.json': BANK, '/assets/music/sf/gm.mp3': 'mp3' };
    for (let id = 1000; id <= 1025; id++) tunes[`/assets/music/${musicFile(id)}`] = tiny(id, musicFile(id));
    serve(tunes);
    const c = new MusicCtx();
    c.decoded = bankStream();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro(40);
    expect(musicStatus()).toMatchObject({ track: 1024, playing: true, voices: 'sf' });
    const srcs = c.started.filter(n => n.kind === 'buffer');
    expect(srcs).toHaveLength(1);                                 // C4 harpsichord (the kick 36 has no zone here)
    const harp = srcs[0]!;
    expect(harp.startAt).toBeCloseTo(0.05, 9);
    expect(harp.playbackRate.value).toBeCloseTo(playbackRate(BANK.presets['0:6']![0]!, 60), 12);
    expect(harp.playbackRate.value).toBeCloseTo(Math.pow(2, 310 / 1200), 12);   // 3 keys + 10 cents over A3
    // the sample's place in the decoded stream: the found burst (1105 frames late) + its offset
    const origin = (4410 + 1105) / 44100;
    expect(harp.offset).toBeCloseTo(origin + 4096 / 44100, 9);
    expect(harp.loop).toBe(true);
    expect(harp.loopStart).toBeCloseTo(origin + 4096 / 44100 + 200 / 22050, 9);
    expect(harp.loopEnd).toBeCloseTo(origin + 4096 / 44100 + 900 / 22050, 9);
    // the envelope peaks at the velocity's gain (100 -> 40 log10 GM curve)
    const env = c.nodes.find(n => n.kind === 'gain' && n.gain.events.some(e => e.startsWith(`lin ${velocityGain(100)}@`)));
    expect(env).toBeDefined();
  });

  test('the QuickTime bank first; its samples are native: frames at the stream rate, pitched by their own rate', async () => {
    const QT: BankMeta = {
      ...BANK, rate: 22050, audio: 'qt.wav', gain: 0.5,
      samples: [[100, 1000, 21000, 1], [2000, 500, 22050, 1]],
    };
    const tunes: Record<string, unknown> = { '/assets/music/sf/qt.json': QT, '/assets/music/sf/qt.wav': 'wav', '/assets/music/sf/gm.json': BANK };
    for (let id = 1000; id <= 1025; id++) tunes[`/assets/music/${musicFile(id)}`] = tiny(id, musicFile(id));
    serve(tunes);
    const c = new MusicCtx();
    const d = new Float32Array(20000);
    d.set(syncBurst(2048), 4410);   // a WAV: no decoder delay
    c.decoded = { sampleRate: 22050, length: d.length, getChannelData: () => d };
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro(40);
    expect(fetched).not.toContain('/assets/music/sf/gm.json');
    const harp = c.started.find(n => n.kind === 'buffer')!;
    expect(harp.playbackRate.value).toBeCloseTo(Math.pow(2, 310 / 1200) * 21000 / 22050, 12);
    const origin = 4410 / 22050;
    expect(harp.offset).toBeCloseTo(origin + 100 / 22050, 9);
    expect(harp.loopStart).toBeCloseTo(origin + (100 + 200) / 22050, 9);
    expect(harp.loopEnd).toBeCloseTo(origin + (100 + 900) / 22050, 9);
    const env = c.nodes.find(n => n.kind === 'gain' && n.gain.events.some(e => e.startsWith(`lin ${velocityGain(100) * 0.5}@`)));
    expect(env).toBeDefined();   // the bank's gain
  });

  test('on the bank, a hi-hat of an exclusive class cuts the part\'s ringing one', async () => {
    const song: Song = {
      id: 1024, name: 'RSTARTUP', duration: 2,
      parts: [{ part: 0, gm: 16385, drum: true, instrument: 'Standard Kit', polyphony: 1 }],
      notes: [[0, 0, 46, 100, 1], [0.5, 0, 42, 100, 0.1]],   // open hi-hat, then closed
      controls: [],
    };
    serve({ '/assets/music/1024-rstartup.json': song, '/assets/music/sf/gm.json': BANK, '/assets/music/sf/gm.mp3': 'mp3' });
    const c = new MusicCtx();
    c.decoded = bankStream();
    setContext(c as unknown as AudioContext);
    selectMusic(MUSIC.title);
    await micro(40);
    const [open, closed] = c.started.filter(n => n.kind === 'buffer');
    expect(closed!.startAt).toBeCloseTo(0.55, 9);
    expect(open!.stopAt).toBeLessThan(0.55 + 0.1);               // choked when the closed one starts
  });

  test('timbres by GM family: strings swell, plucked/struck ones decay', () => {
    expect(timbreFor(49).attack).toBeGreaterThan(0.05);           // String Ensemble
    expect(timbreFor(7).percussive).toBe(true);                   // Harpsichord
    expect(timbreFor(48).drop).toBeGreaterThan(0);                // Timpani
    expect(timbreFor(116).decay).toBeLessThan(0.2);               // Woodblock
  });
});

// --- the states through the app (the flow's call sites) ---

describe('music states in the game flow', () => {
  const t0 = () => new Promise(r => setTimeout(r, 0));
  async function settle(app: import('../../src/ui/app').App) {
    for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await t0();
    await t0();
  }

  async function run(withAudio: boolean) {
    const { App } = await import('../../src/ui/app');
    const { testAssets } = await import('../util/harness');
    const { ev, kev } = await import('../util/events');
    serveAllTiny(200);
    const c = new MusicCtx();
    if (withAudio) setContext(c as unknown as AudioContext);
    const seen: number[] = [];
    const app = new App(testAssets(), { seed: 7 });
    void app.run();
    app.render(); await t0();
    seen.push(musicStatus().state);                                   // the picker: title
    app.selectScenario('Erythea Campaign');
    app.key(kev('Enter')); await t0(); app.render();
    seen.push(musicStatus().state);                                   // Game Setup: still title
    app.key(kev('Enter')); await settle(app); app.render();
    seen.push(musicStatus().state);                                   // turn 1's banner: turn
    const click = async (x: number, y: number) => { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); app.render(); };
    await click(510, 320);
    seen.push(musicStatus().state);                                   // the hero offer
    await click(703, 470); await click(718, 455);
    app.game!.flow.onAiProgress = () => { if (seen.at(-1) !== musicStatus().state) seen.push(musicStatus().state); };
    await click(939, 448);                                            // End Turn
    for (let i = 0; i < 200 && app.game!.ctl.phase !== 'banner'; i++) await t0();
    seen.push(musicStatus().state);                                   // turn 2's banner: still the computers' tune
    await click(510, 320);                                            // the banner closes: phase 0
    seen.push(musicStatus().state);                                   // the turn tune (no offer at seed 7's turn 2)
    return { seen, rngCalls: app.game!.ctl.state.rngCalls, track: musicStatus().track, pending: !!app.game!.ctl.state.pending };
  }

  // PPC FUN_10065d24: the turn's music comes after the banner, in phase 0 (the hero tune with an
  // offer, else the turn tune); a new game plays no turn tune (FUN_10029ac0, which does, loads a
  // saved game), so the title tune lasts until the turn-1 offer
  test('title -> hero -> computer turns -> turn; the engine rolls are the same with music playing', async () => {
    const on = await run(true);
    expect(on.pending).toBe(false);
    expect(on.seen).toEqual([MUSIC.title, MUSIC.title, MUSIC.title, MUSIC.hero, MUSIC.aiTurn, MUSIC.aiTurn, MUSIC.turn]);
    expect(on.track).not.toBeNull();                                 // a turn tune is playing
    resetMusic(); reset(); setContext(null);
    const off = await run(false);
    expect(off.seen).toEqual(on.seen);
    expect(off.rngCalls).toBe(on.rngCalls);                          // lockstep with music off
  }, 30000);
});
