// The background music in a real browser: after the first gesture the AudioContext runs and
// the title tune (RSTARTUP, 1024) is scheduled on it; Begin Game's first turn switches to the
// hero tune of the free offer (PPC FUN_10065d24 phase 0, the engine's 'music' event). Nobody
// listens here: the first tests check
// the context, the fetched tune and the scheduled voices; the last measures a render's onsets
// and pitches against the decoded notes (tests/util/audiocheck.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { matchOnsets, onsets, pitchError, slope } from '../util/audiocheck';

type Music = { state: number; track: number | null; name: string | null; playing: boolean; scheduled: number; active: number };
const music = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __wl: { music: Music } }).__wl.music);

test('title music after the first click, the turn-1 offer\'s hero tune after Begin Game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  expect(await page.evaluate(() => (window as any).__wl.audio)).toBeNull();   // no context before a gesture
  expect((await music(page)).playing).toBe(false);
  await page.locator('#screen').click({ position: { x: 5, y: 760 } });
  await page.waitForFunction(() => (window as any).__wl.audio === 'running');
  await page.waitForFunction(() => (window as any).__wl.music.scheduled > 0);
  const title = await music(page);
  console.log('title', JSON.stringify(title));
  expect(title).toMatchObject({ state: 0, track: 1024, name: 'RSTARTUP', playing: true });
  expect(title.active).toBeGreaterThan(0);
  // time moves: more notes get scheduled by the look-ahead timer
  await page.waitForTimeout(1500);
  const later = await music(page);
  console.log('later', JSON.stringify(later));
  expect(later.scheduled).toBeGreaterThan(title.scheduled);

  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl.screen === 'setup');
  await page.keyboard.press('Enter');
  // a new game plays no turn tune (PPC FUN_10029ac0, which does, loads a saved game): the title
  // tune lasts through the banner; after it, FUN_10065d24 phase 0 shows the free hero offer with
  // RINT11 (FUN_10092484(4))
  await page.waitForFunction(() => (window as any).__wl.phase === 'banner' && (window as any).__wl.idle === true);
  expect((await music(page)).state).toBe(0);
  const box = (await page.locator('#screen').boundingBox())!;
  await page.mouse.click(box.x + 510 * box.width / 1024, box.y + 320 * box.width / 1024);
  await page.waitForFunction(() => (window as any).__wl.music.state === 4 && (window as any).__wl.music.scheduled > 0);
  const hero = await music(page);
  console.log('hero', JSON.stringify(hero));
  expect(hero.track).toBe(1011);

  // the music switch: off stops the voices, on restarts the state's music
  await page.evaluate(() => (window as any).__wl.setMusic(false));
  expect((await music(page)).playing).toBe(false);
  await page.evaluate(() => (window as any).__wl.setMusic(true));
  await page.waitForFunction(() => (window as any).__wl.music.playing && (window as any).__wl.music.scheduled > 0);

  // the synthesizer makes signal: the title's first second rendered offline (the page's own
  // modules, with an OfflineAudioContext swapped in for the live one)
  const rms = await page.evaluate(async () => {
    const audio = await import('/src/audio/index.ts' as string);
    const m = await import('/src/audio/music.ts' as string);
    const off = new OfflineAudioContext(2, 44100 * 2, 44100);
    m.resetMusic();
    audio.setContext(off, '/assets');
    m.selectMusic(m.MUSIC.title);
    for (let i = 0; i < 100 && !m.musicStatus().scheduled; i++) await new Promise(r => setTimeout(r, 10));
    const buf = await off.startRendering();
    const d = buf.getChannelData(0);
    let sum = 0, peak = 0;
    for (const x of d) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
    return { rms: Math.sqrt(sum / d.length), peak, scheduled: m.musicStatus().scheduled };
  });
  console.log('offline render', JSON.stringify(rms));
  // the level over a dense stretch of each kind of tune: 20 s rendered offline
  const levels = await page.evaluate(async () => {
    const audio = await import('/src/audio/index.ts' as string);
    const m = await import('/src/audio/music.ts' as string);
    const out: Record<string, unknown> = {};
    for (const [label, state, r] of [['title', 0, 0], ['victory RINT12', 3, 0], ['ai RINT7', 2, 0.7], ['turn RINT0', 1, 0]] as const) {
      const off = new OfflineAudioContext(2, 44100 * 20, 44100);
      m.resetMusic();
      m.setMusicRandom(() => r);
      audio.setContext(off, '/assets');
      m.selectMusic(state);
      for (let i = 0; i < 100 && !m.musicStatus().scheduled; i++) await new Promise(res => setTimeout(res, 10));
      m.tick(20);
      const st = m.musicStatus();
      const buf = await off.startRendering();
      const d = buf.getChannelData(0);
      let sum = 0, peak = 0;
      for (const x of d) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
      out[label] = { track: st.track, notes: st.scheduled, rms: +Math.sqrt(sum / d.length).toFixed(4), peak: +peak.toFixed(3) };
    }
    m.resetMusic();
    return out;
  });
  console.log('levels', JSON.stringify(levels));
  for (const v of Object.values(levels) as { rms: number; peak: number }[]) {
    expect(v.rms).toBeGreaterThan(0.005);
    expect(v.peak).toBeLessThan(1);
  }
  expect(rms.scheduled).toBeGreaterThan(0);
  expect(rms.rms).toBeGreaterThan(0.001);
  expect(rms.peak).toBeLessThan(1);   // no clipping
  expect(errors).toEqual([]);
});

test('Game > Turn Music Off / On (under Sound Volumes…) stops and restarts the music, and the choice survives a reload', async ({ page }) => {
  await page.goto('/?scale=1');
  await page.evaluate(() => localStorage.removeItem('wl.music'));
  await page.goto('/?scale=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const s = box.width / 1024;
  const at = (x: number, y: number) => [box.x + x * s, box.y + y * s] as const;
  await page.mouse.click(...at(5, 760));                                   // the first gesture: the title tune
  await page.waitForFunction(() => (window as any).__wl.music.playing && (window as any).__wl.music.scheduled > 0);
  // Game is the 8th title (pen x 394); Turn Music Off is its 11th row (after Sound Volumes…)
  const choose = async () => {
    await page.mouse.move(...at(400, 8)); await page.mouse.down();
    await page.mouse.move(...at(420, 20 + 10 * 16 + 8), { steps: 4 });
    await page.screenshot({ path: 'tests/out/game-menu-music.png' });
    await page.mouse.up();
  };
  await choose();
  expect((await music(page)).playing).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('wl.music'))).toBe('0');
  await page.reload();
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.mouse.click(...at(5, 760));
  await page.waitForFunction(() => (window as any).__wl.audio === 'running');
  await page.waitForTimeout(300);
  expect((await music(page)).playing).toBe(false);                         // still off after the reload
  await choose();                                                          // Turn Music On
  await page.waitForFunction(() => (window as any).__wl.music.playing && (window as any).__wl.music.scheduled > 0);
  await page.evaluate(() => localStorage.removeItem('wl.music'));
});

// --- the sample-bank render (the QuickTime instruments), measured against the decoded notes ---

/** `file`'s first `secs` seconds (only `parts`, if given) rendered offline on the page's
 *  player and bank: [mono samples, the player's voices]. */
async function renderTune(page: import('@playwright/test').Page, file: string, secs: number, parts?: number[]) {
  const r = await page.evaluate(async ([file, secs, parts]) => {
    const audio = await import('/src/audio/index.ts' as string);
    const m = await import('/src/audio/music.ts' as string);
    const song = await (await fetch('/assets/music/' + file)).json();
    if (parts) {
      song.parts = song.parts.filter((p: { part: number }) => parts.includes(p.part));
      song.notes = song.notes.filter((n: number[]) => parts.includes(n[1]!));
    }
    const off = new OfflineAudioContext(2, 44100 * secs, 44100);
    m.resetMusic();
    audio.setContext(off, '/assets');
    await m.playSong(song);
    m.tick(secs);
    const voices = m.musicStatus().voices;
    const buf = await off.startRendering();
    m.resetMusic();
    const L = buf.getChannelData(0), R = buf.getChannelData(1), mono = new Float32Array(L.length);
    for (let i = 0; i < L.length; i++) mono[i] = (L[i]! + R[i]!) / 2;
    let s = '';
    const u8 = new Uint8Array(mono.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { data: btoa(s), voices };
  }, [file, secs, parts ?? null] as const);
  const b = Buffer.from(r.data, 'base64');
  return { x: new Float32Array(b.buffer, b.byteOffset, b.length / 4), voices: r.voices };
}

test('RINT0 rendered on the sample bank: onsets on the decoded notes\' times (tempo 1.0), pitches within 25 cents', async ({ page }) => {
  test.setTimeout(120_000);
  const song = JSON.parse(readFileSync(join(process.cwd(), 'assets', 'music', '1000-rint0.json'), 'utf8')) as
    { notes: [number, number, number, number, number][] };
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const SR = 44100, SECS = 20, T0 = 0.05;   // the player starts a tune 50 ms after "now"

  // tempo: every audible note-onset cluster (chord spreads < 40 ms merge) of all three parts
  const all = await renderTune(page, '1000-rint0.json', SECS);
  expect(all.voices).toBe('sf');
  const expected: number[] = [];
  for (const t of song.notes.filter(n => n[0] < SECS - 1 && n[3] >= 20).map(n => n[0]).sort((a, b) => a - b))
    if (!expected.length || t - expected.at(-1)! > 0.04) expected.push(t);
  const pairs = matchOnsets(expected.map(t => t + T0), onsets(all.x, SR));
  const errs = pairs.map(([e, d]) => Math.abs(d - e) * 1000).sort((a, b) => a - b);
  const tempo = { expected: expected.length, matched: pairs.length, medianErrMs: errs[errs.length >> 1], slope: slope(pairs) };
  console.log('RINT0 onsets', JSON.stringify(tempo));
  expect(pairs.length / expected.length).toBeGreaterThan(0.85);
  expect(tempo.medianErrMs).toBeLessThan(15);
  expect(Math.abs(tempo.slope - 1)).toBeLessThan(0.002);   // 600 units per second, not stretched

  // pitch: the harpsichord alone (part 0), every note held long enough to measure
  const harp = await renderTune(page, '1000-rint0.json', SECS, [0]);
  const cents: number[] = [];
  for (const [t, part, pitch, _v, dur] of song.notes) {
    if (part !== 0 || t > SECS - 1 || dur < 0.12) continue;
    const c = pitchError(harp.x, SR, t + T0, 440 * Math.pow(2, (pitch - 69) / 12));
    if (c !== null) cents.push(c);
  }
  const within = cents.filter(c => Math.abs(c) < 25).length / cents.length;
  console.log('RINT0 harpsichord pitch', JSON.stringify({ notes: cents.length, within25c: within }));
  expect(cents.length).toBeGreaterThan(20);
  expect(within).toBeGreaterThan(0.9);
  // and the level: audible, not clipped
  let peak = 0;
  for (const v of all.x) peak = Math.max(peak, Math.abs(v));
  expect(peak).toBeGreaterThan(0.02);
  expect(peak).toBeLessThan(1);
});
