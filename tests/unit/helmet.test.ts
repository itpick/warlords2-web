// The talking head (main.c HelmetVoice 32005-32075): PICT 1050 keyed into 'Rgn ' 1001 at
// (357,124), the blink frames of PICT 1051 at (78,246) on the Dice(1,30,10) cycle, the voice
// on its own channel (master mute only, no speed gate, one line at a time) and the Begin
// Game wiring (HelmetVoice(SND_VBEGIN) after ShowGameSetup, before the first banner,
// main.c:39171). The region is verified against the PICT's ink by pixel counts here; the
// extraction itself (tools, IoU 0.999) is a one-time step noted in assets/data/rgn1001.json.
import { beforeEach, describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { testAssets } from '../util/harness';
import { kev } from '../util/events';
import { loadRgnJson } from '../util/loadpng';
import { makeGamePort } from '../../src/gfx/gameport';
import { rect } from '../../src/gfx/bitmap';
import { reset, setContext, setMuted } from '../../src/audio';
import {
  playVoice, resetVoice, setVoiceBase, stopVoice, voiceBusy, voiceSeconds, VOICE,
} from '../../src/audio/voice';
import {
  AFTER_TICKS, BLINK_FRAME_TICKS, BLINK_H, BLINK_ROWS, BLINK_W, BLINK_X, BLINK_Y,
  HELM_H, HELM_W, HELM_X, HELM_Y, blinkFrame, blinkSrcRow, drawHelmet, helmetRect,
  loadRgn, newHelmetState, rgnInside, voiceSecondsToTicks,
} from '../../src/ui/game/helmet';

const tick = () => new Promise(r => setTimeout(r, 0));
/** Lets the flow run until it waits for the player (fast mode: waits resolve at once). */
async function settle(app: App) { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); }

/** The app driven through Begin Game (the second Enter), while the flow is still playing. */
async function toBeginGame(seed = 1) {
  loadRgn(loadRgnJson());
  const app = new App(testAssets(), { seed });
  void app.run();
  app.render(); await tick();
  app.selectScenario('Erythea Campaign');
  app.key(kev('Enter')); await tick(); app.render();
  app.key(kev('Enter'));                                    // Begin Game
  return app;
}

// --- a fake AudioContext (sound.test.ts's shape) for the voice channel ---

class FakeNode {
  gain = { value: 0 };
  buffer: unknown = null;
  onended: (() => void) | null = null;
  constructor(public ctx: VoiceCtx, public kind: string) {}
  connect(n: FakeNode) { return n; }
  start() { this.ctx.starts.push(String((this.buffer as { name?: string })?.name ?? '?')); }
  stop() { this.ctx.stops.push(this); }
}

class VoiceCtx {
  destination = new FakeNode(this, 'destination');
  state = 'running';
  starts: string[] = [];
  stops: FakeNode[] = [];
  decode: (() => void) | null = null;
  createBufferSource() { return new FakeNode(this, 'source'); }
  createGain() { return new FakeNode(this, 'gain'); }
  decodeAudioData(_d: ArrayBuffer) {
    return new Promise(res => {
      if (this.decode === null) res({ duration: 2, name: decodeNames.shift() });   // at once
      else this.decodeQueue.push(res);                                    // held until the test says
    });
  }
  decodeQueue: ((b: unknown) => void)[] = [];
  resume() { return Promise.resolve(); }
}
let decodeNames: string[] = [];
const fake = () => new VoiceCtx() as unknown as AudioContext;

function stubFetch(found: Record<string, number>): void {
  (globalThis as { fetch: typeof fetch }).fetch = (async (u: string | URL) => {
    const url = String(u);
    if (found[url] === undefined) return new Response('not found', { status: 404 });
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(found[url]!) } as unknown as Response;
  }) as typeof fetch;
}

const VB = `/assets/sounds/${VOICE.vbegin}.wav`, VQ = `/assets/sounds/${VOICE.vquit}.wav`;
const serve = (ctx: AudioContext) => ctx as unknown as { starts: string[]; stops: FakeNode[]; decodeQueue: ((b: unknown) => void)[] };

beforeEach(() => {
  reset();
  setContext(null);
  setMuted(false);
  resetVoice();
  setVoiceBase('/assets');
  decodeNames = [VOICE.vbegin];
});

// --- the helmet overlay's placement and the region ---

describe('the helmet overlay (HelmetVoice 32035-32046)', () => {
  test('PICT 1050 is the 309x431 head; 1051 holds the three 47-row blink frames', () => {
    const a = testAssets();
    const head = a.pict(1050), blink = a.pict(1051);
    expect([head.width, head.height]).toEqual([HELM_W, HELM_H]);
    expect([blink.width, blink.height]).toEqual([160, 141]);   // 3 x 47 rows + 2 spare columns
    expect([...BLINK_ROWS]).toEqual([47, 94, 47, 0]);          // main.c rows[4]
    for (const k of [0, 1, 2]) {
      const src = blinkSrcRow(k);
      expect([0, 47, 94]).toContain(src);                      // the frames' source rows
      expect(src + BLINK_H).toBeLessThanOrEqual(blink.height);
    }
  });

  test("'Rgn ' 1001 clips to the PICT's ink: the region mask matches the non-key pixels", () => {
    loadRgn(loadRgnJson());
    const head = testAssets().pict(1050);
    const KEY = [79, 171, 27];                                 // the desktop green behind the ink
    let good = 0, bad = 0;
    for (let y = 0; y < HELM_H; y += 4) for (let x = 0; x < HELM_W; x += 4) {
      const o = (y * head.width + x) * 4;
      const ink = !(head.rgba[o] === KEY[0] && head.rgba[o + 1] === KEY[1] && head.rgba[o + 2] === KEY[2]);
      if (ink === rgnInside(x, y)) good++; else bad++;
    }
    expect(bad).toBeLessThanOrEqual(good * 0.02);              // >= 98% agreement on the sample
  });

  test('the head draws at (357,124), only inside the region, over the desktop', () => {
    loadRgn(loadRgnJson());
    const a = testAssets();
    const port = makeGamePort(a, 1024, 768);
    port.rgbForeColor(0x8888, 0xaaaa, 0xcccc);
    port.paintRect(rect(0, 0, 1024, 768));
    const st = newHelmetState(25, voiceSecondsToTicks(2));
    st.showing = true;
    drawHelmet(port, st, { head: () => a.pict(1050), blink: () => a.pict(1051) }, 0);
    const rgb = (x: number, y: number) => port.clut.rgb(port.pixels[y * 1024 + x]!);
    const DESKTOP = port.clut.color2Index([0x88, 0xaa, 0xcc]);   // the desktop colour's palette slot
    const DESKTOP_R = port.clut.rgb(DESKTOP);
    const isDesktop = (x: number, y: number) => {
      const c = rgb(x, y);
      return c[0] === DESKTOP_R[0] && c[1] === DESKTOP_R[1] && c[2] === DESKTOP_R[2];
    };
    // ink inside the silhouette: the helmet's dark metal fills most of the region's rows
    let ink = 0;
    for (let y = HELM_Y; y < HELM_Y + HELM_H; y += 3) for (let x = HELM_X; x < HELM_X + HELM_W; x += 3) {
      if (rgnInside(x - HELM_X, y - HELM_Y) && !isDesktop(x, y)) ink++;
    }
    expect(ink).toBeGreaterThan(400);
    // the silhouette's outside stays desktop: the bbox corners (the helmet is round)
    expect(isDesktop(HELM_X + 10, HELM_Y + 2)).toBe(true);
    expect(isDesktop(HELM_X + HELM_W - 10, HELM_Y + 2)).toBe(true);
    expect(isDesktop(HELM_X + 10, HELM_Y + HELM_H - 2)).toBe(true);
    expect(isDesktop(HELM_X + HELM_W - 10, HELM_Y + HELM_H - 2)).toBe(true);
    // ... and the eyes' band draws the blink frame when one is up
    const st2 = newHelmetState(40, voiceSecondsToTicks(2));    // rolls 40: blinks at once
    st2.showing = true;
    port.rgbForeColor(0x8888, 0xaaaa, 0xcccc);
    port.paintRect(rect(0, 0, 1024, 768));
    drawHelmet(port, st2, { head: () => a.pict(1050), blink: () => a.pict(1051) }, 0);
    let blinkInk = 0;
    for (let y = 0; y < BLINK_H; y += 2) for (let x = 0; x < BLINK_W; x += 2) {
      if (rgnInside(BLINK_X + x, BLINK_Y + y) && !isDesktop(HELM_X + BLINK_X + x, HELM_Y + BLINK_Y + y)) blinkInk++;
    }
    expect(blinkInk).toBeGreaterThan(50);
  });

  test('helmetRect is the placed PICT 1050 bounds', () => {
    expect(helmetRect()).toEqual({ left: 357, top: 124, right: 357 + 309, bottom: 124 + 431 });
  });

  test('the blink band sits on the head\'s eyes: band 0 equals the head at (78,246)', () => {
    const a = testAssets();
    const head = a.pict(1050), blink = a.pict(1051);
    const band = blinkSrcRow(0);
    let same = 0, tot = 0;
    for (let y = 0; y < BLINK_H; y += 2) for (let x = 0; x < BLINK_W; x += 2) {
      const ho = ((BLINK_Y + y) * head.width + BLINK_X + x) * 4;
      const bo = ((band + y) * blink.width + x) * 4;
      tot++;
      if (Math.abs(head.rgba[ho]! - blink.rgba[bo]!) < 8 &&
          Math.abs(head.rgba[ho + 1]! - blink.rgba[bo + 1]!) < 8 &&
          Math.abs(head.rgba[ho + 2]! - blink.rgba[bo + 2]!) < 8) same++;
    }
    expect(same / tot).toBeGreaterThan(0.7);   // band 0 = the open eyes as the head has them
  });
});

// --- the blink cadence from a fake clock ---

describe('the blink cadence (Dice(1,30,10), ++cnt > 40, Wait(2) per frame)', () => {
  test('the cycle roll sets the first blink: (40 - cycle) bumps of 3 ticks in', () => {
    const st = newHelmetState(25, 120);
    st.showing = true;
    const first = (40 - 25) * 3;                                // 45 ticks
    expect(blinkFrame(st, first - 1)).toBe(-1);
    expect(blinkFrame(st, first)).toBe(0);
    expect(blinkFrame(st, first + BLINK_FRAME_TICKS - 1)).toBe(0);
    expect(blinkFrame(st, first + BLINK_FRAME_TICKS)).toBe(1);
    expect(blinkFrame(st, first + 2 * BLINK_FRAME_TICKS)).toBe(2);
    expect(blinkFrame(st, first + 3 * BLINK_FRAME_TICKS)).toBe(3);
    expect(blinkFrame(st, first + 4 * BLINK_FRAME_TICKS)).toBe(0);   // open again: it repeats
  });

  test('a rolled 40 blinks at once; a rolled 10 waits 90 ticks', () => {
    const early = newHelmetState(40, 120); early.showing = true;
    expect(blinkFrame(early, 0)).toBe(0);
    const late = newHelmetState(10, 120); late.showing = true;
    expect(blinkFrame(late, 89)).toBe(-1);
    expect(blinkFrame(late, 90)).toBe(0);
  });

  test('no blink while the head is down or in the after-voice linger', () => {
    const down = newHelmetState(0, 120);
    expect(blinkFrame(down, 100)).toBe(-1);
    const linger = newHelmetState(0, 120);
    linger.showing = true; linger.after = AFTER_TICKS;
    expect(blinkFrame(linger, 1000)).toBe(-1);
  });

  test('the source rows cycle 47, 94, 47, 0 (main.c rows[4])', () => {
    expect([0, 1, 2, 3].map(blinkSrcRow)).toEqual([47, 94, 47, 0]);
  });

  test('the voice clock: 2 s is 120 ticks, rounded up', () => {
    expect(voiceSecondsToTicks(2)).toBe(120);
    expect(voiceSecondsToTicks(3.17)).toBe(191);   // ceil(190.2)
  });
});

// --- the voice channel: master mute, not the effects'; one at a time ---

describe('the voice channel (PlayVoice 485, WaitVoiceDone 511)', () => {
  test('stops at the master mute and plays when audible; resolves either way', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [VB]: 8 });
    setMuted(true);                       // the master mute (sSoundMaster == 0)
    let done = false;
    void playVoice(VOICE.vbegin).then(() => { done = true; });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(done).toBe(true);              // resolves at once, nothing played
    expect(voiceBusy()).toBe(false);
    expect(serve(ctx).starts).toEqual([]);
    setMuted(false);
    const p = playVoice(VOICE.vbegin);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(voiceBusy()).toBe(true);       // playing on the channel
    stopVoice();
    await p;
  });

  test('a new line cancels the previous one (WaitVoiceDone before every HelmetVoice)', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [VB]: 8, [VQ]: 9 });
    decodeNames = [VOICE.vbegin, VOICE.vquit];   // both lines decode under their own names
    const first = playVoice(VOICE.vbegin);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(serve(ctx).starts).toEqual([VOICE.vbegin]);
    const second = playVoice(VOICE.vquit);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(serve(ctx).starts).toEqual([VOICE.vbegin, VOICE.vquit]);
    expect(serve(ctx).stops.length).toBe(1);   // the first source was stopped, not queued
    stopVoice(); await first; await second;
  });

  test('no context: a silent helmet that still resolves (the original\'s failed GetResource)', async () => {
    stubFetch({});
    let done = false;
    void playVoice(VOICE.vbegin).then(() => { done = true; });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(done).toBe(true);
    expect(voiceBusy()).toBe(false);
  });

  test('a slow decode holds the channel (WaitVoiceDone), then plays when it lands', async () => {
    const vctx = new VoiceCtx();
    const ctx = vctx as unknown as AudioContext;
    setContext(ctx);
    stubFetch({ [VQ]: 4 });
    decodeNames = [VOICE.vquit];
    vctx.decode = () => {};              // hold the decode
    const p = playVoice(VOICE.vquit);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(voiceBusy()).toBe(false);      // still decoding, nothing on the channel
    vctx.decodeQueue[0]!({ duration: 3.5 });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(voiceBusy()).toBe(true);
    stopVoice(); await p;
  });

  test('voiceSeconds reads the decoded buffer (0 before it)', () => {
    setContext(fake());
    expect(voiceSeconds(VOICE.vbegin)).toBe(0);
  });
});

// --- Begin Game wiring ---

describe('Begin Game (HelmetVoice(SND_VBEGIN), main.c:39171)', () => {
  test('the head is up after Begin Game while the voice runs, then goes; the banner follows', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [VB]: 8 });
    const app = await toBeginGame();
    for (let i = 0; i < 30; i++) await tick();
    expect(app.wm.helmet?.showing).toBe(true);          // the head is up
    expect(app.game!.flow.helmetCycles.length).toBe(1); // one line, its blink counter rolled
    expect(app.game!.flow.helmetCycles[0]).toBeGreaterThanOrEqual(10);
    expect(app.game!.flow.helmetCycles[0]!).toBeLessThanOrEqual(40);
    expect(voiceBusy()).toBe(true);                     // the voice is on the channel
    expect(serve(ctx).starts).toEqual([VOICE.vbegin]);
    stopVoice();                                        // the line ends
    await settle(app);
    expect(app.wm.helmet).toBeNull();                   // the head went
    expect(app.game!.ctl.phase).toBe('banner');         // the turn-1 banner phase stands
    expect(app.wm.topModal()?.name).toBe('banner');
  }, 20000);

  test('the helmet precedes the turn bong (the banner\'s splash comes after the head)', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [VB]: 8, '/assets/sounds/1007-turn.wav': 10 });
    decodeNames = [VOICE.vbegin, '1007-turn'];
    const app = await toBeginGame();
    for (let i = 0; i < 30; i++) await tick();
    // the voice started; the banner's bong (soundForTurnBegin -> 1007-turn) may not have
    // fired while the head is up: the flow plays the turn-1 events only after the helmet
    const starts = serve(ctx).starts;
    expect(starts[0]).toBe(VOICE.vbegin);
    expect(starts).not.toContain('1007-turn');
    stopVoice();
    await settle(app);
    expect(serve(ctx).starts).toContain('1007-turn');
  }, 20000);

  test('the voice plays at fast speed too (PlayVoice has no sGameSpeed gate, main.c:485)', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [VB]: 8 });
    const app = await toBeginGame();
    await settle(app);
    expect(app.game!.flow.helmetCycles.length).toBe(1);
    expect(serve(ctx).starts).toContain(VOICE.vbegin);
    stopVoice();
  }, 20000);

  test('a muted page skips the helmet entirely (HelmetVoice returns at sSoundMaster == 0)', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [VB]: 8 });
    setMuted(true);
    const app = await toBeginGame();
    await settle(app);
    expect(app.wm.helmet).toBeNull();                   // never shown
    expect(app.game!.flow.helmetCycles).toEqual([]);    // no line recorded
    expect(app.game!.ctl.phase).toBe('banner');         // the game goes on
    expect(serve(ctx).starts).toEqual([]);
  }, 20000);

  test('the picker\'s Escape says vquit (quit, main.c:40301); the picker stays', async () => {
    const ctx = fake();
    setContext(ctx);
    stubFetch({ [`/assets/sounds/${VOICE.vquit}.wav`]: 9 });
    decodeNames = [VOICE.vquit];
    loadRgn(loadRgnJson());
    const app = new App(testAssets(), { seed: 1 });
    let ran = false;
    void app.run().then(() => { ran = true; });
    app.render(); await tick();
    app.selectScenario('Erythea Campaign');
    app.key(kev('Enter')); await tick(); app.render();
    app.key(kev('Escape'));                                     // Game Setup: back to the picker
    for (let i = 0; i < 6; i++) await tick(); app.render();     // the picker redraws and takes keys
    app.key(kev('Escape'));                                     // the picker: the original's quit
    for (let i = 0; i < 30 && !app.wm.helmet; i++) await tick();
    expect(app.wm.helmet?.showing).toBe(true);                  // the head is up
    expect(serve(ctx).starts).toEqual([VOICE.vquit]);           // the goodbye line
    stopVoice();
    await tick();
    expect(ran).toBe(false);                                    // the loop went on to a fresh picker
  }, 20000);
});
