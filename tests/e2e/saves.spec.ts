// Save / reload / Open / Revert / export / import. Headed; no screenshot compare.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { loadAssetsFs } from '../util/loadpng';
import { loadWorld } from '../../src/data/world';
import { newGame } from '../../src/engine/init';
import { newSetup } from '../../src/engine/setup';

type Step = { click?: [number, number]; wait?: number; shot?: string; audio?: string };

/** The smallest seed whose turn-1 Sirian hero offer is male (same as the replay). */
function replaySeed(): number {
  const a = loadAssetsFs('assets'), w = loadWorld(a, 'Erythea Campaign');
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  for (let seed = 1; ; seed++) if (!newGame(w, newSetup(a.scenarios[idx]!, idx), seed).state.pending!.female) return seed;
}

async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function playToMap(page: Page) {
  await page.goto(`/?scale=1&seed=${replaySeed()}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const at = (p: [number, number]) => [box.x + p[0], box.y + p[1]] as const;
  const steps: Step[] = JSON.parse(readFileSync('tests/scripts/full_t1_t3.json', 'utf8')).steps;
  for (const st of steps) {
    if (st.click) await page.mouse.click(...at(st.click));
    if (st.wait !== undefined) await idle(page);
    if (st.shot === 'move_army.after4s') break;
  }
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');
}

/** View 3400 / 3410 / Load Game: content origin from placeDialog(334, 214). */
const DLG = { x: 342, y: 196 };
const clickDlg = async (page: Page, lx: number, ly: number) => {
  const box = (await page.locator('#screen').boundingBox())!;
  await page.mouse.click(box.x + DLG.x + lx, box.y + DLG.y + ly);
};

test('save, reload, open, revert, export and import', async ({ page }) => {
  test.setTimeout(180_000);
  await playToMap(page);

  const snap = await page.evaluate(() => {
    const w = (window as any).__wl;
    return { hero: w.hero, rng: w.rng, rngCalls: w.rngCalls, text: w.exportSave() };
  });
  expect(snap.hero).toBeTruthy();
  expect(snap.text).toMatch(/"v":1/);

  // 1. export → reload → import: same tile, MP, RNG
  await page.reload();
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  // Begin a fresh game so import has a World to decode against, then import over it.
  await playToMap(page);
  await page.evaluate(async (text) => { await (window as any).__wl.importSave(text); }, snap.text);
  await idle(page);
  const afterImport = await page.evaluate(() => {
    const w = (window as any).__wl;
    return { hero: w.hero, rng: w.rng, rngCalls: w.rngCalls };
  });
  expect(afterImport.hero).toEqual(snap.hero);
  expect(afterImport.rng).toBe(snap.rng);
  expect(afterImport.rngCalls).toBe(snap.rngCalls);

  // 2. Save As a name, reload, Open that name from the Load window
  await page.evaluate(() => (window as any).__wl.command(32)); // Save As
  await page.waitForFunction(() => document.body.innerText !== undefined);
  await idle(page);
  // Field starts as "untitled"; Backspace it away (Command-A is a menu key and never reaches the field)
  for (let i = 0; i < 12; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('e2e1');
  await clickDlg(page, 280, 180); // OK
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.saveName)).toBe('e2e1');
  const savedHero = await page.evaluate(() => (window as any).__wl.hero);

  await page.reload();
  await playToMap(page);
  await page.evaluate(() => (window as any).__wl.command(20)); // Open
  await idle(page);
  await clickDlg(page, 40, 55 + 4); // first row
  await clickDlg(page, 280, 180); // OK
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.saveName)).toBe('e2e1');
  expect(await page.evaluate(() => (window as any).__wl.hero)).toEqual(savedHero);

  // 3. Step once, Revert No keeps the step; Revert Yes undoes it
  const before = await page.evaluate(() => (window as any).__wl.hero);
  await page.evaluate(() => (window as any).__wl.stepHero(2)); // east
  await idle(page);
  const stepped = await page.evaluate(() => (window as any).__wl.hero);
  expect(stepped).not.toEqual(before);

  await page.evaluate(() => (window as any).__wl.command(34)); // Revert
  await idle(page);
  await clickDlg(page, 180, 180); // No
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.hero)).toEqual(stepped);

  await page.evaluate(() => (window as any).__wl.command(34)); // Revert
  await idle(page);
  await clickDlg(page, 280, 180); // Yes
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.hero)).toEqual(before);

  // 4. file input accepts the exported text and lands on the same tile
  const exported = await page.evaluate(() => (window as any).__wl.exportSave());
  mkdirSync('tests/out', { recursive: true });
  const path = 'tests/out/e2e-import.w2save';
  writeFileSync(path, exported);
  await page.evaluate(() => (window as any).__wl.stepHero(6)); // west
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.hero)).not.toEqual(before);
  await page.locator('input[type="file"]').setInputFiles(path);
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.hero)).toEqual(before);
});
