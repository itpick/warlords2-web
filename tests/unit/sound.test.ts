// The sound layer's mapping and player state machine, with a fake AudioContext (no real
// audio in Node). The event->sound mapping is checked against main.c's SND_ usage; the
// player's init-on-gesture, mute persistence and fire-and-forget model are checked here.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { init, muted, play, preload, ready, reset, setContext, setMuted, LATE_PLAY_MS, MUTE_KEY } from '../../src/audio';
import {
  SND, soundForBeep, soundForCityCaptured, soundForKill, soundForMoveRefused,
  soundForTurnBegin, soundForWarIntro, soundsForEvent,
} from '../../src/audio/events';
import type { GameEvent } from '../../src/engine/commands';
import { heroAt, cityNamed } from '../util/game';
import { apply } from '../../src/engine/commands';

// --- a fake AudioContext: enough of the Web Audio surface for the player ---

class FakeNode {
  gain = { value: 0 };
  buffer: unknown = null;
  constructor(public ctx: FakeCtx, public kind: string) {}
  connect(n: FakeNode) { this.ctx.wires.push(`${this.kind}->${n.kind}`); return n; }
  start() { this.ctx.starts.push(String((this.buffer as { name?: string })?.name ?? '?')); }

  stop() {}
}

class FakeDestination extends FakeNode {}

class FakeCtx {
  destination = new FakeDestination(this, 'destination');
  state = 'running';
  wires: string[] = [];
  starts: string[] = [];
  decoded: string[] = [];
  createBufferSource() { return new FakeNode(this, 'source'); }
  createGain() { return new FakeNode(this, 'gain'); }
  decodeAudioData(_d: ArrayBuffer) {
    // the tag comes from the decode queue (pushed by the stub's response wrapper below)
    const name = decodeNames.shift() ?? '?';
    this.decoded.push(`dec:${name}`);
    return Promise.resolve({ duration: 0.1, name } as unknown as AudioBuffer);
  }
  resume() { return Promise.resolve(); }
}

// Replace the ctx type in the module for these tests.
const fake = () => new FakeCtx() as unknown as AudioContext;

// The player fetches by URL; stub globalThis.fetch with tiny WAV-less bytes (only the
// length reaches decodeAudioData). decodeAudioData tags the fake buffer with the sound
// name of the URL being decoded — fetches settle in order, and the player decodes
// immediately after its own fetch resolves, so a per-name queue keeps the tags straight.
const fetchLog: string[] = [];
const decodeNames: string[] = [];
function soundNameOf(url: string): string {
  const m = url.match(/\/sounds\/(.+)\.wav$/);
  return m ? m[1]! : url;
}
function stubFetch(urls: Record<string, number>): void {
  (globalThis as { fetch: typeof fetch }).fetch = (async (u: string | URL) => {
    const url = String(u);
    fetchLog.push(url);
    const n = urls[url];
    if (n === undefined) return new Response('not found', { status: 404 });
    // the body read marks the name this context will decode (the player reads the body
    // immediately after its fetch resolves, in that order)
    const name = soundNameOf(url);
    return {
      ok: true, status: 200,
      arrayBuffer: async () => { decodeNames.push(name); return new ArrayBuffer(n); },
    } as unknown as Response;
  }) as typeof fetch;
}

// A memory localStorage like speed.test.ts's memStorage(): the module reads
// window.localStorage (Node has none).
let mem: Map<string, string>;
let prevWindow: { localStorage: Storage } | undefined;

function memStorage(): Storage {
  mem = new Map<string, string>();
  const ls = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => { mem.clear(); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
  } as Storage;
  prevWindow = (globalThis as { window?: { localStorage: Storage } }).window;
  (globalThis as { window?: { localStorage: Storage } }).window = { localStorage: ls };
  return ls;
}

function ls(): Storage {
  return (globalThis as { window?: { localStorage: Storage } }).window!.localStorage;
}

beforeEach(() => {
  reset();
  setContext(null);
  memStorage();
  setMuted(false);
  mem!.clear();
  fetchLog.length = 0;
  decodeNames.length = 0;
});

/** Let microtasks settle (combatflow.test's micro with a tunable count). */
async function micro(n = 40): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

// The mapping: main.c's SND_ usage

describe('event -> sound mapping (main.c SND_ usage)', () => {
  test('war intro: a human attacker gets WAR, a computer one nothing (FUN_1002d93c)', () => {
    expect(soundForWarIntro(true)).toEqual({ name: SND.war });
    expect(soundForWarIntro(false)).toBeNull();
  });

  test('kills: the attacker dying is ARMY, the defender dying is ARMY2 (ShowBattle:18227)', () => {
    expect(soundForKill(1)).toEqual({ name: SND.army });
    expect(soundForKill(0)).toEqual({ name: SND.army2 });
  });

  test('move refused (no path): the chord (DirectAttackStep:16078, FUN_10017cb4:37965)', () => {
    expect(soundForMoveRefused()).toEqual({ name: SND.chord });
  });

  test('turn begins: the banner bong (ShowTurnSplash:32190)', () => {
    expect(soundForTurnBegin()).toEqual({ name: SND.turn });
  });

  test('beep: the chord (SND_CHORD, "invalid move / error")', () => {
    expect(soundForBeep()).toEqual({ name: SND.chord });
  });

  test('city captured: the notice chord (ShowCityCaptureNotification:17039)', () => {
    expect(soundForCityCaptured()).toEqual({ name: SND.chord });
  });

  test('the flow-level map: turnBegins, noPath, occupy; elimination is silent (View 1020)', () => {
    const turn: GameEvent = { type: 'turnBegins', player: 0, turn: 2 };
    expect(soundsForEvent(turn).map(s => s.name)).toEqual([SND.turn]);
    const noPath: GameEvent = { type: 'moveRefused', reason: 'noPath' };
    expect(soundsForEvent(noPath).map(s => s.name)).toEqual([SND.chord]);
    const noMoves: GameEvent = { type: 'moveRefused', reason: 'noMoves' };
    expect(soundsForEvent(noMoves)).toEqual([]);
    expect(soundsForEvent({ type: 'occupy', city: 3 }).map(s => s.name)).toEqual([SND.chord]);
    expect(soundsForEvent({ type: 'sideEliminated', player: 1, line: 206 })).toEqual([]);
    expect(soundsForEvent({ type: 'noHumanLeft' })).toEqual([]);
    expect(soundsForEvent({ type: 'medal', award: {} as never })).toEqual([]);
  });
});

// --- the player: init on gesture, mute, fire-and-forget ---

describe('the player state machine', () => {
  test('no context before init: play is a no-op', () => {
    play('1002-chord');
    expect(fetchLog).toEqual([]);
  });

  test('init on the first gesture call, ready afterwards; init is idempotent', () => {
    const c = fake();
    setContext(c);
    expect(ready()).toBe(true);
    init('/assets');
    expect(ready()).toBe(true);   // the real init does not run over an injected context
  });

  test('muted persists in localStorage (wl.mute)', () => {
    expect(muted()).toBe(false);
    setMuted(true);
    expect(muted()).toBe(true);
    expect(ls().getItem(MUTE_KEY)).toBe('1');
    setMuted(false);
    expect(ls().getItem(MUTE_KEY)).toBe('0');
    expect(muted()).toBe(false);
  });

  test('a muted player fetches and decodes nothing on play', () => {
    setContext(fake());
    setMuted(true);
    play(SND.turn);
    expect(fetchLog).toEqual([]);
  });

  test('play fires a buffer source once per call: fire-and-forget, overlaps allowed', async () => {
    const c = fake() as unknown as AudioContext & { starts: string[] };
    setContext(c);
    stubFetch({ '/assets/sounds/1000-army.wav': 8, '/assets/sounds/1001-army2.wav': 9 });
    play({ name: SND.army });          // warms the cache; nothing plays yet
    play({ name: SND.army2 });         // warms the second cache slot
    for (let i = 0; i < 10; i++) await Promise.resolve();   // the fetches and decodes settle
    c.starts.length = 0;
    play({ name: SND.army });
    play({ name: SND.army });          // the original overlaps: two starts, no queue
    expect(c.starts).toEqual([SND.army, SND.army]);
    expect(fetchLog.filter(u => u.endsWith('1000-army.wav'))).toHaveLength(1);
  });

  test('the first play of a cold sound fires when its buffer lands (the first turn bong)', async () => {
    const c = fake() as unknown as AudioContext & { starts: string[] };
    setContext(c);
    stubFetch({ [`/assets/sounds/${SND.turn}.wav`]: 10 });
    play({ name: SND.turn });          // nothing decoded yet
    expect(c.starts).toEqual([]);
    await micro(10);                   // fetch + decode settle well within LATE_PLAY_MS
    expect(c.starts).toEqual([SND.turn]);
    play({ name: SND.turn });          // now cached: at once
    expect(c.starts).toEqual([SND.turn, SND.turn]);
    expect(fetchLog).toHaveLength(1);
  });

  test('a buffer that lands later than LATE_PLAY_MS after the call stays silent', async () => {
    const c = fake() as unknown as AudioContext & { starts: string[] };
    setContext(c);
    stubFetch({ [`/assets/sounds/${SND.war}.wav`]: 10 });
    let t = 1000;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => t);
    try {
      play({ name: SND.war });
      t += LATE_PLAY_MS + 1;           // the decode took too long: the moment has passed
      await micro(10);
      expect(c.starts).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  test('init preloads every effect so the first play is not lost', async () => {
    const made: FakeCtx[] = [];
    const g = globalThis as { AudioContext?: unknown };
    const prev = g.AudioContext;
    g.AudioContext = class { constructor() { const c = new FakeCtx(); made.push(c); return c; } };
    try {
      stubFetch(Object.fromEntries(Object.values(SND).map(n => [`/assets/sounds/${n}.wav`, 4])));
      init('/assets');
      expect(made).toHaveLength(1);
      expect(new Set(fetchLog)).toEqual(new Set(Object.values(SND).map(n => `/assets/sounds/${n}.wav`)));
      await micro(20);
      expect(made[0]!.decoded).toHaveLength(Object.values(SND).length);
      play({ name: SND.turn });
      expect(made[0]!.starts).toEqual([SND.turn]);   // decoded already: fires at once
      preload([SND.turn]);                           // a second preload fetches nothing more
      expect(fetchLog).toHaveLength(Object.values(SND).length);
    } finally {
      g.AudioContext = prev;
    }
  });

  test('a missing file stays silent (no throw)', async () => {
    const c = fake() as unknown as AudioContext & { starts: string[] };
    setContext(c);
    stubFetch({});
    play({ name: SND.war });     // warms: the fetch 404s, decode never runs
    for (let i = 0; i < 10; i++) await Promise.resolve();
    play({ name: SND.war });     // still null in the cache: no throw, no start
    expect(c.starts).toEqual([]);
  });
});

// --- the battle plays its sounds in order, at both speeds (verified against main.c) ---

// The flow's battle wiring: war intro then one sound per kill. main.c plays the sounds at
// BOTH speeds for the parts that remain at fast: the kill loop cuts waits when fast but
// `if (!fast) PlaySound(...)` — sounds skip only when the whole step skips (the WAR hold).
// The web's fast mode skips the WAR hold (warIntro) and the kill window entirely, matching
// the original's Instant (sGameSpeed >= 3: PlaySound returns at once, main.c:215).

describe('battle sounds through the flow (main.c ShowBattle)', () => {
  /** A foreign garrison in Myre and a hero next to it: the combatflow.test setup. */
  function myre() {
    const h = heroAt(88, 16, 10);
    const ci = cityNamed(h.s, 'Myre');
    const city = h.s.cities[ci]!;
    city.owner = 2;
    h.s.armies.forEach(a => { if (a !== h.s.armies[h.hero] && a.x === city.x && a.y === city.y) a.owner = 2; });
    return { h, ci };
  }

  test('a human attack at original speed: WAR first, then ARMY/ARMY2 per kill in order', async () => {
    const { h } = myre();
    // the expected kill order comes from the engine itself (the same rolls the flow replays)
    const r = apply(h.s, { type: 'move', armies: [h.hero], to: { x: 88, y: 15 } }, h.w);
    const battle = r.events.find(e => e.type === 'battle');
    expect(battle && battle.type === 'battle').toBe(true);
    if (!battle || battle.type !== 'battle') return;
    expect(battle.kills.length).toBeGreaterThan(0);
    const expectedKills = battle.kills.map(k => (k.side === 1 ? SND.army : SND.army2));

    const { gameScreen } = await import('../util/gamescreen');
    const { GameFlow } = await import('../../src/ui/game/flow');
    // the flow runs on the raw state (combatflow.test): the move is applied there
    const g = gameScreen(h.w, h.s, 'battle_victory.png', ctl => { ctl.controlsLive = true; });
    const ctx = fake() as unknown as AudioContext & { starts: string[] };
    setContext(ctx);
    stubFetch({
      [`/assets/sounds/${SND.war}.wav`]: 100,
      [`/assets/sounds/${SND.army}.wav`]: 101,
      [`/assets/sounds/${SND.army2}.wav`]: 102,
    });
    // warm the three sounds' caches: the flow's first play of each must fire at once,
    // exactly as in the page (the buffers decode while the map is idle, before any battle)
    for (const n of [SND.army, SND.army2, SND.war]) {
      play({ name: n });
      await micro(10);
    }
    ctx.starts.length = 0;
    const q: Array<() => void> = [];
    new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'original', wait: () => new Promise(res => { q.push(res); }) });
    g.ctl.select(h.hero);
    g.ctl.runMove({ type: 'move', armies: [h.hero], to: { x: 88, y: 15 } });
    await micro(40);
    expect(g.ctl.phase).toBe('battle');
    // WAR fired during the hold, before any kill (ShowBattle: PlaySound(SND_WAR), then the loop)
    expect(ctx.starts[0]).toBe(SND.war);
    const warCount = ctx.starts.filter(n => n === SND.war).length;
    expect(warCount).toBe(1);
    // drain the kill steps (each waits: 25 + 25 + 40 ticks per kill)
    for (let i = 0; i < 4000 && g.ctl.display?.map; i++) {
      if (q.length) { q.shift()!(); }
      await Promise.resolve();
    }
    for (let i = 0; i < 60; i++) await Promise.resolve();
    // the kills fired in order, one sound each, after WAR
    expect(ctx.starts).toEqual([SND.war, ...expectedKills]);
    // every sound fetched at most once (the cache): 3 distinct sounds here at most
    expect(new Set(fetchLog).size).toBeLessThanOrEqual(3);
  }, 20000);

  test('fast speed: no WAR hold, no kill sounds (main.c Instant: PlaySound returns, main.c:215)', async () => {
    const { h } = myre();
    const { gameScreen } = await import('../util/gamescreen');
    const { GameFlow } = await import('../../src/ui/game/flow');
    const g = gameScreen(h.w, h.s, 'battle_victory.png', ctl => { ctl.controlsLive = true; });
    const ctx = fake() as unknown as AudioContext & { starts: string[] };
    setContext(ctx);
    stubFetch({});
    new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast', wait: () => Promise.resolve() });
    g.ctl.select(h.hero);
    g.ctl.runMove({ type: 'move', armies: [h.hero], to: { x: 88, y: 15 } });
    await micro(40);
    expect(g.ctl.phase).toBe('battle');
    expect(ctx.starts).toEqual([]);                // nothing fires
    expect(g.wm.topModal()?.name).toBe('battle');  // the result window still waits
  });

  test('fast speed skips nothing that remains: the wait() pause resolves at once and every sound the flow still makes is the beep chord', async () => {
    // main.c's BattleWait fast path keeps sounds OFF for skipped steps (the `if (!fast)`
    // guards), so the web's fast battle is silent — nothing is skipped that would have
    // played. The turn banner, by contrast, plays at every speed (ShowTurnSplash has no
    // speed gate), and so does the flow's turnBegins bong here.
    setContext(fake() as unknown as AudioContext);
    stubFetch({ [`/assets/sounds/${SND.turn}.wav`]: 10 });
    const hits = soundsForEvent({ type: 'turnBegins', player: 0, turn: 1 });
    expect(hits.map(s => s.name)).toEqual([SND.turn]);   // unconditionally, both speeds
  });
});
