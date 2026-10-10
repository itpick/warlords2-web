// The computer sides move on their turns, in the browser: End Turn for a few rounds of the
// Erythea Campaign (fast speed), the computer's armies before / after each End Turn; then one End
// Turn at the original's pacing, sampled while a computer stack is shown with its halo.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

type Rec = { owner: number; x: number; y: number; units: number };
const wl = (page: Page) => page.evaluate(() => (window as any).__wl);
const OUT = process.env.AI_EVIDENCE_DIR ?? 'tests/out';

async function toPlay(page: Page, query: string): Promise<void> {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
  await settleTurn(page);
}

/** Click through the banner, a hero offer and the turn-1 production window until play. */
async function settleTurn(page: Page): Promise<void> {
  const box = (await page.locator('#screen').boundingBox())!;
  const s = box.width / 1024;
  for (let i = 0; i < 40; i++) {
    await page.waitForFunction(() => (window as any).__wl?.idle === true, null, { timeout: 120000 });
    const ph = await page.evaluate(() => (window as any).__wl.phase);
    if (ph === 'play') return;
    if (ph === 'banner') await page.mouse.click(box.x + 510 * s, box.y + 320 * s);
    else if (ph === 'hero') await page.mouse.click(box.x + 703 * s, box.y + 470 * s);
    else if (ph === 'city') await page.mouse.click(box.x + 718 * s, box.y + 455 * s);
    else if (ph === 'dialog') await page.keyboard.press('Enter');
    else await page.waitForTimeout(50);
  }
  throw new Error('the turn never became playable');
}

const computers = (armies: Rec[]) => armies.filter(a => a.owner >= 1 && a.owner < 8 && a.units > 0).map(a => `${a.owner}:${a.x},${a.y}`).sort();

test('computer sides move their armies on their turns (fast speed, 5 rounds)', async ({ page }) => {
  test.setTimeout(300000);
  await toPlay(page, '?speed=fast&scale=1');
  mkdirSync(OUT, { recursive: true });
  const log: string[] = [];
  const first = await page.evaluate(() => (window as any).__wl.armies) as Rec[];
  const firstCities = await page.evaluate(() => (window as any).__wl.cities) as number[];
  let moved = 0;
  for (let round = 0; round < 5; round++) {
    const before = await page.evaluate(() => (window as any).__wl.armies) as Rec[];
    await page.evaluate(() => (window as any).__wl.command(1900));   // Game > End Turn
    await settleTurn(page);
    const after = await page.evaluate(() => (window as any).__wl.armies) as Rec[];
    const turn = await page.evaluate(() => (window as any).__wl.turn);
    const b = computers(before), a = computers(after);
    const gone = b.filter(x => !a.includes(x)), came = a.filter(x => !b.includes(x));
    if (gone.length || came.length) moved++;
    log.push(`End Turn -> turn ${turn}: computer records ${b.length} -> ${a.length}; left ${gone.length} tiles, arrived on ${came.length}; e.g. ${came.slice(0, 6).join(' ')}`);
  }
  const last = await page.evaluate(() => (window as any).__wl.armies) as Rec[];
  const lastCities = await page.evaluate(() => (window as any).__wl.cities) as number[];
  const taken = lastCities.filter((o, i) => o >= 1 && o < 8 && firstCities[i] === 15).length;
  log.push(`computer-owned cities: ${firstCities.filter(o => o >= 1 && o < 8).length} -> ${lastCities.filter(o => o >= 1 && o < 8).length} (${taken} taken from the neutrals)`);
  writeFileSync(`${OUT}/ai-moves.txt`, log.join('\n') + '\n');
  await page.screenshot({ path: `${OUT}/ai-after-5-rounds.png` });
  console.log(log.join('\n'));
  expect(computers(last)).not.toEqual(computers(first));
  expect(moved).toBeGreaterThanOrEqual(3);
  expect(taken).toBeGreaterThan(0);
});

test('at the original pacing a computer stack is shown with the halo while it moves, the view on it', async ({ page }) => {
  test.setTimeout(300000);
  await page.goto('/?scale=1');
  await page.evaluate(() => localStorage.setItem('wl.speed', 'original'));
  await toPlay(page, '?scale=1');
  for (let round = 0; round < 2; round++) {                      // two rounds so the computers have armies
    await page.evaluate(() => (window as any).__wl.command(1900));
    await settleTurn(page);
  }
  await page.evaluate(() => (window as any).__wl.command(1900));
  const samples: { player: number; progress: number; shown: { owner: number; x: number; y: number } | null; view: { x: number; y: number } }[] = [];
  let shots = 0;
  for (let i = 0; i < 600; i++) {
    const ai = await page.evaluate(() => (window as any).__wl.ai);
    if (!ai) { if ((await page.evaluate(() => (window as any).__wl.phase)) === 'banner') break; await page.waitForTimeout(10); continue; }
    samples.push(ai);
    if (ai.shown && shots < 3 && samples.filter(x => x.shown).length % 7 === 1) {
      await page.screenshot({ path: `${OUT}/ai-turn-shown-${shots++}.png` });
    }
    await page.waitForTimeout(15);
  }
  await page.evaluate(() => localStorage.removeItem('wl.speed'));
  const shown = samples.filter(s => s.shown);
  writeFileSync(`${OUT}/ai-shown-samples.json`, JSON.stringify(samples, null, 1));
  console.log(`samples ${samples.length}, with a shown computer stack ${shown.length}; sides ${[...new Set(samples.map(s => s.player))].join(',')}`);
  expect(shown.length).toBeGreaterThan(0);
  for (const s of shown) {
    expect(s.shown!.owner).toBe(s.player);
    // RevealTile: the shown stack is inside the 776x710 map view
    expect(s.shown!.x * 40).toBeGreaterThanOrEqual(s.view.x - 40);
    expect(s.shown!.x * 40).toBeLessThan(s.view.x + 776);
    expect(s.shown!.y * 40).toBeGreaterThanOrEqual(s.view.y - 40);
    expect(s.shown!.y * 40).toBeLessThan(s.view.y + 710);
  }
});

// seed 1 (2 before the Begin Game computer blocks moved the stream): a record is embarked at the
// turn-7 start
test('a computer stack boards a boat out of a port and is drawn as the boat (fast speed, seed 1)', async ({ page }) => {
  test.setTimeout(400000);
  await toPlay(page, '?speed=fast&scale=1&seed=1');
  mkdirSync(OUT, { recursive: true });
  type R = Rec & { embarked: boolean };
  let boat: R | undefined, turn = 0;
  for (let round = 0; round < 20 && !boat; round++) {
    await page.evaluate(() => (window as any).__wl.command(1900));
    await settleTurn(page);
    const armies = await page.evaluate(() => (window as any).__wl.armies) as R[];
    boat = armies.find(a => a.owner >= 1 && a.owner < 8 && a.units > 0 && a.embarked);
    turn = await page.evaluate(() => (window as any).__wl.turn);
  }
  expect(boat, 'a computer record embarked within 20 rounds').toBeDefined();
  await page.evaluate(([x, y]) => (window as any).__wl.tileCentre(x, y), [boat!.x, boat!.y]);
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${OUT}/ai-boat.png` });
  console.log(`turn ${turn}: side ${boat!.owner}'s record embarked at ${boat!.x},${boat!.y} (screenshot ${OUT}/ai-boat.png)`);
});
