// The background music in a real browser: after the first gesture the AudioContext runs and
// the title tune (RSTARTUP, 1024) is scheduled on it; Begin Game switches to a human-turn
// tune (main.c LoadAndPlayMusic MUSIC_STATE_TURN). Nobody listens here: this checks the
// context, the fetched tune and the scheduled voices, not how it sounds.
import { expect, test } from '@playwright/test';

type Music = { state: number; track: number | null; name: string | null; playing: boolean; scheduled: number; active: number };
const music = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __wl: { music: Music } }).__wl.music);

test('title music after the first click, a turn tune after Begin Game', async ({ page }) => {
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
  await page.waitForFunction(() => (window as any).__wl.music.state === 1 && (window as any).__wl.music.scheduled > 0);
  const turn = await music(page);
  console.log('turn', JSON.stringify(turn));
  expect([1000, 1004, 1006, 1009, 1010, 1016, 1017, 1023]).toContain(turn.track);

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
