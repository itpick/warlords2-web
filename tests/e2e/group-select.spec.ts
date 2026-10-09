// Shift over another own stack with one selected: the map cursor switches from the legs (6) to
// Select (5) on the Shift keydown alone and back on keyup (PPC FUN_1003b4a4 reads GetKeys 0x38
// on every idle, FUN_10083144); a Shift-click then selects that stack (FUN_10021524).
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { loadAssetsFs } from '../util/loadpng';
import { loadWorld } from '../../src/data/world';
import { newGame } from '../../src/engine/init';
import { newSetup } from '../../src/engine/setup';

type Step = { click?: [number, number]; wait?: number; shot?: string };

function replaySeed(): number {
  const a = loadAssetsFs('assets'), w = loadWorld(a, 'Erythea Campaign');
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  for (let seed = 1; ; seed++) if (!newGame(w, newSetup(a.scenarios[idx]!, idx), seed).state.pending!.female) return seed;
}
async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test('Shift alone switches legs <-> Select over another own stack; Shift-click selects it', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`/?scale=1&seed=${replaySeed()}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const steps: Step[] = JSON.parse(readFileSync('tests/scripts/full_t1_t3.json', 'utf8')).steps;
  for (const st of steps) {
    if (st.click) await page.mouse.click(box.x + st.click[0], box.y + st.click[1]);
    if (st.wait !== undefined) await idle(page);
    if (st.shot === 'move_army.after4s') break;
  }
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');

  // split: the hero steps away alone, so two own stacks stand on two tiles
  await page.evaluate(() => (window as any).__wl.stepHero(4));
  await idle(page);
  const sel = await page.evaluate(() => (window as any).__wl.selection);
  const own: { i: number; x: number; y: number }[] = await page.evaluate(() => (window as any).__wl.own);
  console.log('selection', JSON.stringify(sel), 'own', JSON.stringify(own));
  expect(sel).not.toBe(null);
  const lead = own.find(o => o.i === sel.lead)!;
  const other = own.find(o => o.x !== lead.x || o.y !== lead.y);
  expect(other).toBeTruthy();
  const c = await page.evaluate(([x, y]) => (window as any).__wl.tileCentre(x, y), [other!.x, other!.y]);

  await page.mouse.move(box.x + c.x, box.y + c.y);
  await page.mouse.move(box.x + c.x + 1, box.y + c.y);
  const plain = await page.evaluate(() => [(window as any).__wl.cursorId, (window as any).__wl.cssCursor]);
  console.log('no Shift:', plain[0]);
  expect([1002, 1006]).toContain(plain[0]);              // the legs (or the boat by water)

  await page.keyboard.down('Shift');                      // no pointer motion
  const shifted = await page.evaluate(() => [(window as any).__wl.cursorId, (window as any).__wl.cssCursor]);
  console.log('Shift down:', shifted[0]);
  expect(shifted[0]).toBe(1005);
  expect(shifted[1]).not.toBe(plain[1]);                  // the canvas CSS cursor changed too

  await page.keyboard.up('Shift');
  const back = await page.evaluate(() => [(window as any).__wl.cursorId, (window as any).__wl.cssCursor]);
  expect(back).toEqual(plain);

  await page.keyboard.down('Shift');
  await page.mouse.down(); await page.mouse.up();
  await page.keyboard.up('Shift');
  await idle(page);
  const after = await page.evaluate(() => (window as any).__wl.selection);
  const ownAfter: { i: number; x: number; y: number }[] = await page.evaluate(() => (window as any).__wl.own);
  console.log('after Shift-click', JSON.stringify(after));
  expect(after.lead).not.toBe(sel.lead);
  const nl = ownAfter.find(o => o.i === after.lead)!;
  expect([nl.x, nl.y]).toEqual([other!.x, other!.y]);
  expect(ownAfter.find(o => o.i === sel.lead)).toEqual(lead);   // the old selection did not move
  // the idle pass: over the now-selected stack with Shift up it is Select
  await page.waitForFunction(() => (window as any).__wl.cursorId === 1005);
});
