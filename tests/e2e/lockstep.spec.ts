// The same-seed lockstep capture: drives the Erythea Campaign for N End-Turn rounds with a
// pinned seed and dumps the engine's AI-trace records (the mirror of the C remake's
// aitrace4_r<n>.txt, src/engine/aiTrace.ts) after every side's turn — the human record at
// the round boundary, the seven computer records before their aiTurnEnd.
//
//   WL_LOCK=1 (or WL_LOCKTRACE / WL_LOCKOUT)   opt-in, the normal suite stays quick
//   WL_SEED       the game's seed (default 12345, the same-seed run's pin)
//   WL_ROUNDS     End-Turn rounds to drive (default 12)
//   WL_SPEED      fast | original (default fast: the trace is the deliverable, waits roll nothing)
//   WL_VIDEO      record video too (records/<ts>.webm under videos/raw/)
//   WL_LOCKOUT    output trace file (default videos/lockstep/wl-trace-seed<SEED>.txt)
//
// Trace file layout: the C harness's per-round files joined in order, one record per side
// (T<s> TURN .. T<s> END), side 0's record taken at the round boundary (turn already
// incremented) — with the C side's per-round dump this diffs round by round.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type Page } from '@playwright/test';

const envInt = (name: string, dflt: number, min = 0): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= min ? Math.trunc(v) : dflt;
};

const ROUNDS = envInt('WL_ROUNDS', 12, 1);
const SEED = envInt('WL_SEED', 12345, 0);
const SPEED = process.env.WL_SPEED === 'original' ? 'original' : 'fast';
const VIDEO = !!process.env.WL_VIDEO;
const OUT = process.env.WL_LOCKOUT ?? join('videos', 'lockstep', `wl-trace-seed${SEED}.txt`);

test.skip(!process.env.WL_LOCK && !process.env.WL_LOCKTRACE && !process.env.WL_LOCKOUT,
  'the lockstep capture is opt-in: run with WL_LOCK=1 (see the file header)');

test.setTimeout((envInt('WL_MAX_MINUTES', 90, 1) + 10) * 60_000);

type Rec = { owner: number; x: number; y: number; units: number; embarked: boolean };

const phase = (page: Page) =>
  page.evaluate(() => (window as unknown as { __wl?: { phase: string | null } }).__wl?.phase ?? null);
const waitIdle = (page: Page) =>
  page.waitForFunction(() => (window as unknown as { __wl?: { idle: boolean } }).__wl?.idle === true,
    null, { timeout: 600_000 });

async function dispatch(page: Page, box: { x: number; y: number; width: number; height: number }, ph: string): Promise<void> {
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y);
  switch (ph) {
    case 'banner': await click(510, 323); break;
    case 'hero': await click(704, 471); break;
    case 'city': await click(720, 456); break;
    case 'dialog': await page.keyboard.press('Enter'); break;
    case 'battle': await page.keyboard.press('Enter'); break;
    default: break;
  }
}

/** Whatever waits until the player may act; false once the game is over. */
async function runUntilPlay(page: Page, box: { x: number; y: number; width: number; height: number }): Promise<boolean> {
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

test('lockstep trace: the engine dumps every side turn to the trace file', async ({ browser }) => {
  const t0 = Date.now();
  const log: string[] = [];
  const say = (line: string) => { log.push(`[${Math.round((Date.now() - t0) / 1000)}s] ${line}`); console.log(log[log.length - 1]); };

  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    ...(VIDEO ? { recordVideo: { dir: join('videos', 'raw', `lockstep-${SEED}-${Date.now()}`), size: { width: 1024, height: 768 } } } : {}),
  });
  const page = await context.newPage();

  // the trace collector: the flow's onAiTrace pushes into the page buffer
  await page.addInitScript(() => {
    (window as unknown as { __wlTraceBuf?: string[] }).__wlTraceBuf = [];
  });

  const records: string[] = [];
  try {
    await page.goto(`/?scale=1&speed=${SPEED}&seed=${SEED}`);
    await page.waitForFunction(() => (window as unknown as { __wl?: { screen: string } }).__wl?.screen === 'picker');
    say(`picker up (seed ${SEED}, speed ${SPEED}, rounds ${ROUNDS})`);

    // picker → setup → Begin Game (the record-game path, minus the audio tap)
    await page.evaluate(() => (window as unknown as { __wl: { selectScenario(n: string): void } }).__wl.selectScenario('Erythea Campaign'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as unknown as { __wl?: { screen: string } }).__wl?.screen === 'setup');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as unknown as { __wl?: { screen: string } }).__wl?.screen === 'game');
    say('Begin Game');

    // hook the flow's onAiTrace once the game exists
    await installTraceHook(page);
    say('trace hook installed');

    const box = (await page.locator('#screen').boundingBox())!;
    if (!(await runUntilPlay(page, box))) { say('game over before round 1'); }
    for (let k = 1; k <= ROUNDS; k++) {
      await page.evaluate(() => (window as unknown as { __wl: { command(cmd: number): void } }).__wl.command(1900));   // Game > End Turn
      if (!(await runUntilPlay(page, box))) { say(`game over at round ${k}`); break; }
      const st = await page.evaluate(() => {
        const w = (window as unknown as { __wl: { turn: number | null; cities: number[]; armies: Rec[]; rng: number | null; rngCalls: number | null } }).__wl;
        return { turn: w.turn, rng: w.rng, rngCalls: w.rngCalls, cities: w.cities.filter(o => o >= 1 && o < 8).length,
                 armies: w.armies.filter(a => a.owner >= 1 && a.owner < 8 && a.units > 0).length };
      });
      say(`round ${k}: turn ${st.turn}, ai cities ${st.cities}, ai armies ${st.armies}, rng ${st.rng}/${st.rngCalls}`);
    }
  } catch (e) {
    say(`FAILED: ${e}`);
  } finally {
    // collect whatever the hook recorded
    const recs = await page.evaluate(() => (window as unknown as { __wlTraceBuf?: string[] }).__wlTraceBuf ?? []).catch(() => [] as string[]);
    records.push(...recs);
    say(`${records.filter(l => l.startsWith('T') && l.includes(' TURN ')).length} TURN records, ${records.length} lines`);
    await context.close();
  }

  mkdirSync(join(OUT, '..'), { recursive: true });
  writeFileSync(OUT, records.join('\n') + '\n');
  writeFileSync(join(OUT, '..', 'lockstep-log.txt'), log.join('\n') + '\n');
  say(`trace written: ${OUT}`);
});

/** Sets flow.onAiTrace to push each record's text into the page buffer. */
async function installTraceHook(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __wl: { flow: { onAiTrace: (r: { text: string }) => void } | null }, __wlTraceBuf: string[] };
    const flow = w.__wl.flow;
    if (!flow) throw new Error('no __wl.flow');
    flow.onAiTrace = r => { w.__wlTraceBuf.push(r.text); };
  });
}
