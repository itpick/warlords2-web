// Records a full scripted playthrough of the Erythea Campaign as video WITH sound, for
// comparison against the original's captures (warlords2-decompile .devloop/movies).
//
// Video: a dedicated browser context records the page at 1024x768 (Playwright video has no
// audio track). ?scale=1 pins the canvas to exactly 1024x768 CSS px = the viewport, so the
// webm's pixels are the game's pixels 1:1 and the letterbox buttons are hidden for the capture.
//
// Audio: an init script wraps AudioContext.prototype.destination — every connect the app makes
// (effects src/audio, the helmet voice src/audio/voice, the music src/audio/music) lands on a
// tap gain that feeds BOTH the real output and a MediaStreamAudioDestinationNode. An in-page
// MediaRecorder records that stream; afterwards the two webms are muxed to one mp4 with ffmpeg
// and a manifest with the round count and counters is written next to the raw files.
//
// The game is driven the way the e2e suite drives it (aimove.spec): picker → setup → Begin
// Game, then per round the hero takes a few steps and End Turn runs the seven computer sides;
// banners, hero offers, city production, dialogs and battle windows are dismissed by the same
// dispatcher at every step. Speed (fast | original), the round count and the wall-clock cap
// are env parameters.
//
// Opt-in (the normal e2e run must stay quick): WL_RECORD=1, or set any parameter directly.
//   WL_ROUNDS      End Turn rounds to record (default 60)
//   WL_MAX_MINUTES wall-clock cap; the recording ends cleanly at a round boundary (default 75)
//   WL_SPEED       fast | original (default fast; original shows the WAR hold and kill steps)
//   WL_SEED        the game's seed, pinned for repeatable captures (default 7)
//   WL_STEPS       hero steps per own turn (default 6; 0 = stand still)
//   WL_OUT         output mp4 file name under videos/ (default erythea-web-<speed>-<n>r-<ts>.mp4)
//   FFMPEG         ffmpeg binary (default /opt/homebrew/bin/ffmpeg when present, else ffmpeg)
//
// Outputs: videos/raw/<timestamp>/{video.webm, audio.webm, manifest.json, log.txt} and the
// muxed videos/<WL_OUT>.mp4, copied also to videos/web-fullgame.mp4 (the stable doc name).
// Muxing: the raw video is re-encoded first (-c:v), because -shortest with a stream-copied
// webm cut the file to the *video's* truncated header duration, not the audio's; re-encoding
// yields the real frame timeline (an 812 s capture stayed 812 s where -c:v copy gave 347 s).
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test, type Page } from '@playwright/test';

const envInt = (name: string, dflt: number, min = 0): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= min ? Math.trunc(v) : dflt;
};

const ROUNDS = envInt('WL_ROUNDS', 60, 1);
const MAX_MINUTES = envInt('WL_MAX_MINUTES', 75, 1);
const STEPS = envInt('WL_STEPS', 6, 0);
const SPEED = process.env.WL_SPEED === 'original' ? 'original' : 'fast';
const SEED = envInt('WL_SEED', 7, 0);
const STAMP = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RAW = join('videos', 'raw', STAMP);
const MP4 = join('videos', process.env.WL_OUT ?? `erythea-web-${SPEED}-${ROUNDS}r-${STAMP}.mp4`);
const FFMPEG = process.env.FFMPEG ?? (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const FFPROBE = FFMPEG.replace(/ffmpeg$/, '') + 'ffprobe';

test.skip(!process.env.WL_RECORD && !process.env.WL_ROUNDS && !process.env.WL_OUT,
  'the recording is opt-in: run with WL_RECORD=1 (see the file header for the parameters)');

test.setTimeout((MAX_MINUTES + 12) * 60_000);

type Box = { x: number; y: number; width: number; height: number };
type Rec = { owner: number; x: number; y: number; units: number; embarked: boolean };

const phase = (page: Page) =>
  page.evaluate(() => (window as unknown as { __wl?: { phase: string | null } }).__wl?.phase ?? null);
const waitIdle = (page: Page) =>
  page.waitForFunction(() => (window as unknown as { __wl?: { idle: boolean } }).__wl?.idle === true,
    null, { timeout: 600_000 });

/** One phase action. Banner / hero / city are clicked (the windows take presses, not keys);
 *  dialog and battle dismiss on any key, which cannot stray onto the map (their windows are
 *  modals; before one is up the map is not live). */
async function dispatch(page: Page, box: Box, ph: string): Promise<void> {
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y);
  switch (ph) {
    case 'banner': await click(510, 323); break;     // BannerWindow (341,158)-(680,489)
    case 'hero': await click(704, 471); break;       // Hire (406,307)+(257,150) content
    case 'city': await click(720, 456); break;       // Done (437,292)+(249,150) content
    case 'dialog': await page.keyboard.press('Enter'); break;
    case 'battle': await page.keyboard.press('Enter'); break;
    default: break;                                  // 'ai': the computers play
  }
}

/** Dispatches whatever waits until the player may act; false once the game is over. */
async function runUntilPlay(page: Page, box: Box): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    await waitIdle(page);
    const ph = await phase(page);
    if (ph === 'play') return true;
    if (ph === 'over') return false;
    await dispatch(page, box, ph ?? '');
    await page.waitForTimeout(120);
  }
  throw new Error('the turn never became playable (120 dispatches)');
}

/** The hero takes a few steps so the capture shows movement, reveals, sieges and battles;
 *  any battle or dialog a step opens is played out. False once the game is over. */
async function heroSteps(page: Page, box: Box, round: number): Promise<boolean> {
  const dirs = [2, 4, 6, 0];                           // E, S, W, N — a slow circuit
  for (let s = 0; s < STEPS; s++) {
    await waitIdle(page);
    const ph = await phase(page);
    if (ph === 'over') return false;
    if (ph !== 'play') { await dispatch(page, box, ph ?? ''); continue; }
    await page.evaluate(d => (window as unknown as { __wl: { stepHero(d: number): void } }).__wl.stepHero(d),
      dirs[(round + s) % dirs.length]!);
    await page.waitForTimeout(120);
  }
  return true;
}

const stats = (page: Page) => page.evaluate(() => {
  const w = (window as unknown as {
    __wl: { turn: number | null; cities: number[]; armies: Rec[] };
  }).__wl;
  return {
    turn: w.turn,
    aiCities: w.cities.filter(o => o >= 1 && o < 8).length,
    ownArmies: w.armies.filter(a => a.owner === 0 && a.units > 0).length,
    aiArmies: w.armies.filter(a => a.owner >= 1 && a.owner < 8 && a.units > 0).length,
  };
});

/** The audio tap: the app's destination becomes a gain that feeds the real output and a
 *  MediaStreamDestination (an init script, so the wrap exists before the app's first
 *  connect — effects, the voice and the music all go through ctx.destination). */
async function installTap(page: Page): Promise<boolean> {
  return page.addInitScript(() => {
    const w = window as unknown as { __wlAudioTap?: { proxy: AudioNode; real: AudioNode; stream: MediaStream } };
    const desc = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
    if (!desc || !desc.get) return;
    const taps = new WeakMap<object, { proxy: AudioNode; real: AudioNode; stream: MediaStream | null }>();
    Object.defineProperty(BaseAudioContext.prototype, 'destination', {
      configurable: true,
      get(this: BaseAudioContext) {
        if (!(this instanceof AudioContext)) return desc!.get!.call(this);
        let t = taps.get(this);
        if (!t) {
          const real = desc!.get!.call(this) as AudioNode;
          const proxy = this.createGain();
          proxy.connect(real);
          let stream: MediaStream | null = null;
          try {
            const msd = this.createMediaStreamDestination();
            proxy.connect(msd);
            stream = msd.stream;
          } catch { /* no recorder sink: video only */ }
          t = { proxy, real, stream };
          taps.set(this, t);
          w.__wlAudioTap = { proxy, real, stream: stream! };
        }
        return t.proxy;
      },
    });
  }).then(() => true);
}

/** Reads every recorded take back in slices (a take blob does not fit one evaluate) and
 *  returns the takes' base64 strings apart: they are self-contained webm streams (one per
 *  MediaRecorder restart) that Node concatenates byte-wise. They must be decoded per take —
 *  Buffer.from(joined, 'base64') stops at the first take's '=' padding. */
async function collectAudio(page: Page): Promise<{ mime: string; bytes: number; b64s: string[] } | null> {
  return page.evaluate(() => new Promise<{ mime: string; bytes: number; b64s: string[] } | null>(resolve => {
    const w = window as unknown as { __wlRecorder?: { takes: Array<{ rec: MediaRecorder; chunks: Blob[]; mime: string }> } };
    const st = w.__wlRecorder;
    if (!st) { resolve(null); return; }
    const finish = async () => {
      const b64Of = async (blob: Blob): Promise<string> => {
        const CHUNK = 4 * 1024 * 1024;
        let b64 = '';
        for (let off = 0; off < blob.size; off += CHUNK) {
          const buf = await blob.slice(off, off + CHUNK).arrayBuffer();
          let bin = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          }
          b64 += btoa(bin);
        }
        return b64;
      };
      let mime = 'audio/webm', bytes = 0;
      const b64s: string[] = [];
      for (const take of st.takes) {
        const blob = new Blob(take.chunks, { type: take.mime });
        if (blob.size < 100) continue;                     // a header-only take (or empty)
        mime = take.mime;
        bytes += blob.size;
        b64s.push(await b64Of(blob));
      }
      resolve(st.takes.length ? { mime, bytes, b64s } : null);
    };
    const cur = st.takes[st.takes.length - 1];
    if (!cur || cur.rec.state === 'inactive') { void finish(); return; }
    cur.rec.onstop = () => { void finish(); };
    cur.rec.stop();
  }));
}

test('record a full scripted game of the Erythea Campaign (video + audio)', async ({ browser }) => {
  mkdirSync(RAW, { recursive: true });
  const t0 = Date.now();
  const log: string[] = [];
  const say = (line: string) => { log.push(`[${Math.round((Date.now() - t0) / 1000)}s] ${line}`); console.log(log[log.length - 1]); };

  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    recordVideo: { dir: RAW, size: { width: 1024, height: 768 } },
  });
  const page = await context.newPage();
  await installTap(page);
  const video = page.video();
  let audio: { mime: string; bytes: number; b64s: string[] } | null = null;
  let rounds = 0, over = false, error: string | null = null;
  let battles = 0, aiTurns = 0, lastPhase = '';   // battle windows only appear at original speed
  let last: Awaited<ReturnType<typeof stats>> | null = null;

  // the phase sampler: battle / ai-episode counters and the pacing record
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      const ph = await page.evaluate(() => (window as unknown as { __wl?: { phase: string | null } }).__wl?.phase ?? null).catch(() => null);
      if (ph && ph !== lastPhase) {
        if (ph === 'battle') battles++;
        if (ph === 'ai') aiTurns++;
        lastPhase = ph;
      }
      await page.waitForTimeout(250);
    }
  })();

  try {
    await page.goto(`/?scale=1&speed=${SPEED}&seed=${SEED}`);
    await page.waitForFunction(() => (window as unknown as { __wl?: { screen: string } }).__wl?.screen === 'picker');
    await page.addStyleTag({ content: '#speed,#wide,#fullscreen{display:none!important}' });
    say(`picker up (scale 1, seed ${SEED}, speed ${SPEED})`);

    // A keyboard gesture unlocks the audio context (a click would land on the picker); the
    // tap exists once the app first connects to ctx.destination — the title tune's first note.
    await page.keyboard.press('Shift');
    await page.waitForFunction(() => (window as unknown as { __wl?: { audio: string | null } }).__wl?.audio === 'running',
      null, { timeout: 15_000 });
    const tapped = await page.waitForFunction(() => !!(window as unknown as { __wlAudioTap?: unknown }).__wlAudioTap,
      null, { timeout: 15_000 }).then(() => true).catch(() => false);
    if (tapped) {
      const audioMime = await page.evaluate(() => {
        const w = window as unknown as { __wlAudioTap: { proxy: AudioNode; real: AudioNode; stream: MediaStream } };
        try { w.__wlAudioTap.proxy.disconnect(w.__wlAudioTap.real); } catch { /* already gone */ }
        const mimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
        const mimeType = mimes.find(m => MediaRecorder.isTypeSupported(m));
        // Chromium's MediaRecorder stops delivering Opus packets after ~5-6 minutes in one
        // take (the 2026-10-10 828s capture lost everything past 347s): restart it every
        // AUDIO_SPAN_MS and keep the takes apart; the harness concatenates the webms.
        const AUDIO_SPAN_MS = 240_000;
        const takes: Array<{ rec: MediaRecorder; chunks: Blob[]; mime: string }> = [];
        const startTake = () => {
          const rec = new MediaRecorder(w.__wlAudioTap.stream, mimeType ? { mimeType, audioBitsPerSecond: 96_000 } : { audioBitsPerSecond: 96_000 });
          const chunks: Blob[] = [];
          rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
          rec.start();
          const take = { rec, chunks, mime: rec.mimeType || mimeType || 'audio/webm' };
          takes.push(take);
          return take;
        };
        startTake();
        setInterval(() => {
          const cur = takes[takes.length - 1];
          if (!cur || cur.rec.state === 'inactive') { startTake(); return; }
          cur.rec.onstop = () => { cur.rec.onstop = null; startTake(); };
          try { cur.rec.stop(); } catch { /* restart on the next tick */ }
        }, AUDIO_SPAN_MS);
        (window as unknown as { __wlRecorder?: object }).__wlRecorder = { takes };
        return mimeType ?? 'audio/webm';
      });
      say(`audio recorder up (${audioMime}; takes restart every 4 min); the speaker branch is muted, the graph feeds the recorder`);
    } else say('no audio tap: recording video only');

    // picker → setup → Begin Game
    await page.evaluate(() => (window as unknown as { __wl: { selectScenario(n: string): void } }).__wl.selectScenario('Erythea Campaign'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as unknown as { __wl?: { screen: string } }).__wl?.screen === 'setup');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as unknown as { __wl?: { screen: string } }).__wl?.screen === 'game');
    say('Begin Game');

    const box = (await page.locator('#screen').boundingBox()) as Box;
    if (!(await runUntilPlay(page, box))) { over = true; }
    if (!over && STEPS > 0 && !(await heroSteps(page, box, 0))) over = true;
    if (!over) await runUntilPlay(page, box);
    last = await stats(page);
    say(`turn ${last.turn} playable: ai cities ${last.aiCities}, ai armies ${last.aiArmies}`);

    for (let k = 1; k <= ROUNDS && !over; k++) {
      if (Date.now() - t0 > MAX_MINUTES * 60_000) { say(`wall-clock cap ${MAX_MINUTES} min at round ${k}`); break; }
      await page.evaluate(() => (window as unknown as { __wl: { command(cmd: number): void } }).__wl.command(1900));   // Game > End Turn
      if (!(await runUntilPlay(page, box))) { over = true; last = await stats(page); rounds = k; break; }
      if (STEPS > 0) {
        if (!(await heroSteps(page, box, k))) { over = true; last = await stats(page); rounds = k; break; }
        if (!(await runUntilPlay(page, box))) { over = true; last = await stats(page); rounds = k; break; }
      }
      rounds = k;
      last = await stats(page);
      say(`round ${k}/${ROUNDS}: turn ${last.turn}, ai cities ${last.aiCities}, ai armies ${last.aiArmies}, battles ${battles}, ai turns ${aiTurns}`);
    }
  } catch (e) {
    error = String(e);
    say(`FAILED: ${error}`);
  } finally {
    sampling = false;
    await sampler.catch(() => {});
    try { audio = await collectAudio(page); } catch (e) { say(`audio collection failed: ${e}`); }
    await context.close();
  }

  const videoPath = video ? await video.path() : null;
  // one file per take: the takes are separate webm streams (each starts with its own EBML
  // header and its timestamps restart at 0), so a byte join is not decodable past the first
  // take — ffmpeg's concat demuxer joins them properly.
  const audioFiles: string[] = [];
  if (audio) {
    audio.b64s.forEach((b64, i) => {
      const f = join(RAW, `audio-${String(i).padStart(3, '0')}.webm`);
      writeFileSync(f, Buffer.from(b64, 'base64'));
      audioFiles.push(f);
    });
  }  writeFileSync(join(RAW, 'log.txt'), log.join('\n') + '\n');

  // mux video + the concatenated audio takes → the deliverable mp4
  let muxError: string | null = null;
  if (videoPath && existsSync(videoPath)) {
    const audioList = join(RAW, 'audio.txt');
    if (audioFiles.length) {
      writeFileSync(audioList, audioFiles.map(f => `file '${resolve(f).replace(/'/g, "'\\''")}'`).join('\n') + '\n');
    }
    const audioArgs = audioFiles.length
      ? ['-f', 'concat', '-safe', '0', '-i', audioList, '-c:a', 'aac', '-b:a', '128k']
      : ['-an'];
    const args = ['-y', '-i', videoPath, ...audioArgs,
      '-map', '0:v', ...(audioFiles.length ? ['-map', '1:a'] : []),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-shortest', MP4];
    try { execFileSync(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 64 * 1024 * 1024 }); }
    catch (e) { muxError = String(e); }
    if (muxError === null && existsSync(MP4)) copyFileSync(MP4, join('videos', 'web-fullgame.mp4'));
  }

  const manifest = {
    scenario: 'Erythea Campaign', speed: SPEED, seed: SEED,
    roundsRequested: ROUNDS, rounds, turnReached: last?.turn ?? null, over,
    battles, aiTurns, stepsPerTurn: STEPS,
    startedAt: new Date(t0).toISOString(), finishedAt: new Date().toISOString(),
    wallSeconds: Math.round((Date.now() - t0) / 1000),
    video: videoPath, audioTakes: audioFiles, audioMime: audio?.mime ?? null, audioBytes: audio?.bytes ?? 0,
    mp4: MP4, stable: join('videos', 'web-fullgame.mp4'), error, muxError,
  };
  writeFileSync(join(RAW, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  say(`manifest: ${join(RAW, 'manifest.json')}`);

  if (existsSync(MP4)) {
    try {
      const probe = execFileSync(FFPROBE,
        ['-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'json', MP4],
        { encoding: 'utf8' });
      console.log('ffprobe:', probe.trim());
    } catch { /* probe is informational */ }
  }
  if (muxError) throw new Error(`ffmpeg mux failed: ${muxError}`);
  if (error) throw new Error(error);
});
