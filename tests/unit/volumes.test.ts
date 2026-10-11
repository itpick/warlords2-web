// Game > Sound Volumes… (main.c ShowSoundVolumesDialog, PPC FUN_10074f40): the persisted
// three-slider store (sSoundMaster / sSoundEffects / sSoundMusic, 0..10, defaults 7/7/5),
// the gains each channel derives from them, and the dialog window itself — its geometry
// against the original, the click-to-set slider rule ((x-20)/20), the live application,
// and the OK / Return / Escape close.
import { beforeEach, describe, expect, test } from 'vitest';
import {
  DEFAULT_VOLUMES, MUTE_KEY, VOLUME_KEY, onVolumeChange, play, reset, setContext, setMuted,
  setVolumes, volumes,
} from '../../src/audio';
import { MUSIC_GAIN, musicGain, resetMusic, setMusicEnabled } from '../../src/audio/music';
import { playVoice, resetVoice } from '../../src/audio/voice';
import { SoundVolumesWindow, soundVolumesTitle } from '../../src/ui/game/volumewin';
import { makeGamePort } from '../../src/gfx/gameport';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

// --- a fake AudioContext: the gains of the sources that fired (sound.test's FakeCtx) ---

class FakeNode {
  gain = { value: 0 };
  buffer: unknown = null;
  onended: ((e?: unknown) => void) | null = null;
  constructor(public ctx: FakeCtx, public kind: string) {}
  connect(n: FakeNode) {
    // the player wires source -> gain -> destination; the gains its sources fired with
    if (this.kind === 'source') this.ctx.firedGains.push(n.gain);
    return n;
  }
  start() { this.ctx.starts.push(this); }
  stop() {}
}

class FakeCtx {
  destination = new FakeNode(this, 'destination');
  state = 'running';
  starts: FakeNode[] = [];
  firedGains: Array<{ value: number }> = [];
  createBufferSource() { return new FakeNode(this, 'source'); }
  createGain() { return new FakeNode(this, 'gain'); }
  decodeAudioData() { return Promise.resolve({ duration: 0.4 } as unknown as AudioBuffer); }
  resume() { return Promise.resolve(); }
}
const fake = () => new FakeCtx() as unknown as AudioContext;

/** A one-file fetch stub: every sounds/*.wav decodes. */
function stubSounds(): void {
  (globalThis as { fetch: typeof fetch }).fetch = (async (u: string | URL) => {
    if (!String(u).endsWith('.wav')) return { ok: false, status: 404 } as Response;
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Response;
  }) as typeof fetch;
}

// --- the memory localStorage (sound.test.ts's memStorage) ---

let mem: Map<string, string>;
let ls: Storage;
let prevWindow: { localStorage: Storage } | undefined;
function memStorage(): void {
  mem = new Map<string, string>();
  ls = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => { mem.clear(); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
  } as Storage;
  prevWindow = (globalThis as { window?: { localStorage: Storage } }).window;
  (globalThis as { window?: { localStorage: Storage } }).window = { localStorage: ls };
}

beforeEach(() => {
  memStorage();
  mem.clear();
  reset();               // re-reads the (empty) store: defaults
  setContext(null);
  resetMusic();
  resetVoice();
  setMuted(false);
});

async function settled(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** The fake context with its test surface back (setContext erased the type). */
const asFake = (c: unknown) => c as FakeCtx & AudioContext;

// --- the store ---

describe('the volume store (sSoundMaster / sSoundEffects / sSoundMusic)', () => {
  test('defaults 7 / 7 / 5 (main.c:184-186), persisted as wl.volumes', () => {
    expect(volumes()).toEqual(DEFAULT_VOLUMES);
    expect(DEFAULT_VOLUMES).toEqual({ master: 7, effects: 7, music: 5 });
    setVolumes({ master: 3 });
    expect(ls.getItem(VOLUME_KEY)).toBe(JSON.stringify({ master: 3, effects: 7, music: 5 }));
  });

  test('setVolumes clamps to 0..10, keeps the other two, and partial updates compose', () => {
    setVolumes({ effects: 99, music: -2 });
    expect(volumes()).toEqual({ master: 7, effects: 10, music: 0 });
    setVolumes({ master: 1 });
    expect(volumes()).toEqual({ master: 1, effects: 10, music: 0 });
  });

  test('a stored value is picked up again (reset re-reads storage, like a page reload)', () => {
    setVolumes({ master: 2, effects: 4, music: 9 });
    expect(ls.getItem(VOLUME_KEY)).toBe('{"master":2,"effects":4,"music":9}');
    const before = volumes();
    reset();
    expect(volumes()).toEqual(before);
  });

  test('a corrupt or out-of-range store falls back to the defaults', () => {
    mem.set(VOLUME_KEY, '{oops');
    reset();
    expect(volumes()).toEqual(DEFAULT_VOLUMES);
    mem.set(VOLUME_KEY, '{"master":11,"effects":"x","music":3.5}');
    reset();
    expect(volumes()).toEqual({ master: 7, effects: 7, music: 5 });
  });

  test('onVolumeChange fires on a change, with the new values, and not when equal', () => {
    const seen: Array<ReturnType<typeof volumes>> = [];
    onVolumeChange(v => seen.push({ ...v }));
    setVolumes({ master: 0 });
    setVolumes({ master: 0 });
    expect(seen).toEqual([{ master: 0, effects: 7, music: 5 }]);
  });

  test('the mute (wl.mute) is untouched by the sliders', () => {
    mem.delete(MUTE_KEY);          // beforeEach's setMuted(false) wrote '0'; start clean
    setVolumes({ master: 0 });
    expect(ls.getItem(MUTE_KEY)).toBeNull();
  });
});

// --- the gains ---

describe('the gains the sliders drive', () => {
  test('an effect plays at effects/10 * 0.7 (PlaySound: amplitude sSoundEffects*25, main.c:223)', async () => {
    const c = asFake(fake());
    setContext(c as unknown as AudioContext);
    stubSounds();
    setVolumes({ effects: 5 });
    play('1000-army');
    await settled();
    expect(c.starts).toHaveLength(1);
    expect(c.firedGains[0]!.value).toBeCloseTo(0.5, 5);
  });

  test('the default effects 7 renders the old fixed 0.7 (a regression guard)', async () => {
    const c = asFake(fake());
    setContext(c as unknown as AudioContext);
    stubSounds();
    play('1000-army');
    await settled();
    expect(c.firedGains[0]!.value).toBeCloseTo(0.7, 5);
  });

  test('a voice plays at master/10 (PlayVoice: amplitude sSoundMaster*25, main.c:499)', async () => {
    const c = asFake(fake());
    setContext(c as unknown as AudioContext);
    stubSounds();
    setVolumes({ master: 5 });
    const done = playVoice('1008-vbegin');
    await settled();
    expect(c.starts).toHaveLength(1);
    expect(c.firedGains[0]!.value).toBeCloseTo(0.5, 5);
    c.starts[0]!.onended?.(new Event('ended'));
    await done;
  });

  test('master 0 gates the voice before it plays (PlayVoice main.c:491, HelmetVoice 32018)', async () => {
    const c = asFake(fake());
    setContext(c as unknown as AudioContext);
    stubSounds();
    setVolumes({ master: 0 });
    await playVoice('1008-vbegin');
    expect(c.starts).toEqual([]);
  });

  test('the Music slider scales the tune proportionally (TuneSetVolume, main.c:449, 20780)', () => {
    setMusicEnabled(true);
    expect(musicGain()).toBeCloseTo(MUSIC_GAIN, 10);          // default music 5: the old fixed gain
    setVolumes({ music: 10 });
    expect(musicGain()).toBeCloseTo(MUSIC_GAIN * 2, 10);
    setVolumes({ music: 0 });
    expect(musicGain()).toBe(0);                              // main.c:369 sSoundMusic == 0: silent
    setVolumes({ music: 5 });
  });
});

// --- the dialog window ---

describe('the Sound Volumes dialog (ShowSoundVolumesDialog, FUN_10074f40)', () => {
  const a = testAssets();

  test('the window is the original plainDBox at (200,140) 280x220, named "volumes", modal', () => {
    const w = new SoundVolumesWindow(a);
    expect(w.name).toBe('volumes');
    expect(w.layer).toBe('modal');
    expect(w.content).toEqual({ left: 200, top: 140, right: 480, bottom: 360 });
  });

  test('the title comes from the Game menu item (STR_COMMON_BUTTONS 5)', () => {
    expect(soundVolumesTitle(a)).toBe('Sound Volumes');
  });

  test('a click in a track sets that slider: (x-20)/20 clamped, like main.c:20771', () => {
    const w = new SoundVolumesWindow(a);
    const x0 = w.content.left, y0 = w.content.top;
    // row 0 (master), y the track's middle row: 20 + 6*20 + 5 -> 6
    w.mouseDown(ev(x0 + 20 + 6 * 20 + 5, y0 + 52 + 15));
    expect(volumes().master).toBe(6);
    // row 1 (effects): trunc((219-20)/20) = 9, as the original's C integer division
    w.mouseDown(ev(x0 + 219, y0 + 52 + 44 + 15));
    expect(volumes().effects).toBe(9);
    // the original's PtInRect takes mp.h <= 220, so the well's frame column still hits:
    // trunc((220-20)/20) = 10, the full right end
    w.mouseDown(ev(x0 + 220, y0 + 52 + 44 + 15));
    expect(volumes().effects).toBe(10);
    // row 2 (music): the very left, 0
    w.mouseDown(ev(x0 + 20, y0 + 52 + 88 + 15));
    expect(volumes().music).toBe(0);
    // a row below the last track and the frame outside: nothing changes
    const before = volumes();
    w.mouseDown(ev(x0 + 100, y0 + 52 + 3 * 44 + 15));
    w.mouseDown(ev(x0 + 5, y0 + 5));
    expect(volumes()).toEqual(before);
  });

  test('dragging within a track keeps re-writing the slider (the hint line promises it)', () => {
    const w = new SoundVolumesWindow(a);
    const x0 = w.content.left, y0 = w.content.top;
    w.mouseDown(ev(x0 + 60, y0 + 52 + 15));
    expect(volumes().master).toBe(2);
    w.mouseMove(ev(x0 + 180, y0 + 52 + 15), true);
    expect(volumes().master).toBe(8);
    w.mouseMove(ev(x0 + 100, y0 + 52 + 15), false);   // button up: a hover, ignored
    expect(volumes().master).toBe(8);
    w.mouseUp(ev(x0 + 100, y0 + 52 + 15));
    w.mouseMove(ev(x0 + 20, y0 + 52 + 15), true);     // a new drag without a press does nothing
    expect(volumes().master).toBe(8);
  });

  test('OK, Return, Enter and Escape close; the values stay applied', async () => {
    const w = new SoundVolumesWindow(a);
    const x0 = w.content.left, y0 = w.content.top;
    setVolumes({ master: 9 });
    w.mouseDown(ev(x0 + 140, y0 + 196));              // the OK button (105,185)-(175,207)
    await w.closed;
    expect(volumes().master).toBe(9);
    const w2 = new SoundVolumesWindow(a);
    w2.key(kev('Escape'));
    await w2.closed;
    const w3 = new SoundVolumesWindow(a);
    w3.key(kev('Return'));
    await w3.closed;
    const w4 = new SoundVolumesWindow(a);
    expect(w4.key(kev('a'))).toBe(true);              // a modal takes every key
    w4.key(kev('Enter'));
    await w4.closed;
  });

  test('the dialog draws: the frame, the face, the three wells with their fills', () => {
    const w = new SoundVolumesWindow(a);
    setVolumes({ master: 7, effects: 0, music: 10 });
    const p = makeGamePort(a, 1024, 768);
    w.draw(p);
    const px = (x: number, y: number) => p.pixels[y * 1024 + x]!;
    const idx = (r: number, g: number, b: number) => p.clut.color2Index([r, g, b]);
    // the 1-px plainDBox frame at (200,140), the 0xDDDD face inside
    expect(px(200, 140)).toBe(idx(0, 0, 0));
    expect(px(210, 150)).toBe(idx(0xdd, 0xdd, 0xdd));
    // the master fill (7): 0x4444,0x8888,0xFFFF mid-track
    expect(px(200 + 20 + 7 * 20 - 10, 140 + 52 + 15)).toBe(idx(0x44, 0x88, 0xff));
    // effects 0: the well shows its 0xAAAA
    expect(px(200 + 60, 140 + 52 + 44 + 15)).toBe(idx(0xaa, 0xaa, 0xaa));
    // music 10: the fill reaches the track's last drawn column (219)
    expect(px(200 + 219, 140 + 52 + 88 + 15)).toBe(idx(0x44, 0x88, 0xff));
    // and stops at the well's end: the number column is the face
    expect(px(200 + 228, 140 + 52 + 88 + 15)).toBe(idx(0xdd, 0xdd, 0xdd));
  });
});
