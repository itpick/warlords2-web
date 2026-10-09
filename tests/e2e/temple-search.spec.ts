// The Search slot ("?", the control window's first shortcut) at a temple, clicked as a player
// would: a hero's stack gets View 4110 then the blessing notice; a stack without a hero is
// blessed at once; a second search is "We have already blessed thee!"; a spent stack's "?" is
// dead (PPC FUN_1005447c / FUN_10052900, the 0x643 enable rule).
import { expect, test, type Page } from '@playwright/test';

/** Lich Temple, Erythea's first temple (site 80). */
const TEMPLE = { x: 32, y: 7 };
/** The Search slot's centre: CONTROL (797, 362) + BTN_RECT[Slot0] (8, 69, 35, 35). */
const SEARCH = { x: 797 + 8 + 17, y: 362 + 69 + 17 };
/** View 1020 (the notice) at placeDialog(392, 94) = (313, 236): its centre. */
const NOTICE = { x: 313 + 196, y: 236 + 47 };
/** View 4110 at placeDialog(396, 356) = (311, 149); Bless (51, 289) 64x21. */
const BLESS = { x: 311 + 51 + 32, y: 149 + 289 + 10 };

async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function click(page: Page, x: number, y: number) {
  const box = (await page.locator('#screen').boundingBox())!;
  await page.mouse.click(box.x + x, box.y + y);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Erythea (seed 1), past the turn-1 hero offer and production window, the controls live. */
async function toMap(page: Page) {
  await page.goto('/?speed=fast&scale=1&seed=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(() => (window as any).__wl.phase === 'play' && (window as any).__wl.idle)) break;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
  }
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');
}

/** Moves record `pick(state)` onto the temple with `mp` moves (export, edit, import), selects it. */
async function standOnTemple(page: Page, pick: 'hero' | 'other', mp: number): Promise<number> {
  const doc = JSON.parse(await page.evaluate(() => (window as any).__wl.exportSave()));
  const s = doc.state;
  const rec = s.armies.findIndex((a: any) => a.owner === 0 && a.x >= 0 && (a.types.includes(0x1c) === (pick === 'hero')));
  expect(rec).toBeGreaterThanOrEqual(0);
  Object.assign(s.armies[rec], { x: TEMPLE.x, y: TEMPLE.y, mp, group: 0, orders: 0, dest: { x: -1, y: -1 } });
  await page.evaluate(async (t) => { await (window as any).__wl.importSave(t); }, JSON.stringify(doc));
  await idle(page);
  const c = await page.evaluate(({ x, y }) => (window as any).__wl.tileCentre(x, y), TEMPLE);
  await click(page, c.x, c.y);
  await idle(page);
  expect((await page.evaluate(() => (window as any).__wl.selection))?.armies).toEqual([rec]);
  return rec;
}

async function strength(page: Page, rec: number): Promise<number[]> {
  return JSON.parse(await page.evaluate(() => (window as any).__wl.exportSave())).state.armies[rec].strength;
}

test('a hero at a temple: "?" opens View 4110, Bless blesses once', async ({ page }) => {
  test.setTimeout(120_000);
  await toMap(page);
  const rec = await standOnTemple(page, 'hero', 14);
  const before = await strength(page, rec);

  await click(page, SEARCH.x, SEARCH.y);
  await expect.poll(() => page.evaluate(() => (window as any).__wl.phase)).toBe('dialog');
  await page.screenshot({ path: 'test-results/temple-choice.png' });
  expect(await strength(page, rec)).toEqual(before);         // nothing before Bless

  await click(page, BLESS.x, BLESS.y);
  await expect.poll(async () => (await strength(page, rec))[0]).toBe(before[0]! + 1);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('dialog');   // "Thou hast been blessed!"
  await page.screenshot({ path: 'test-results/temple-blessed.png' });
  await click(page, NOTICE.x, NOTICE.y);                     // the notice goes on a click
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');

  // again: "We have already blessed thee!", no second point
  await click(page, SEARCH.x, SEARCH.y);
  await expect.poll(() => page.evaluate(() => (window as any).__wl.phase)).toBe('dialog');
  await click(page, BLESS.x, BLESS.y);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('dialog');
  expect((await strength(page, rec))[0]).toBe(before[0]! + 1);
  await click(page, NOTICE.x, NOTICE.y);
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');
});

test('a stack without a hero at a temple is blessed by "?" at once', async ({ page }) => {
  test.setTimeout(120_000);
  await toMap(page);
  const rec = await standOnTemple(page, 'other', 5);
  const before = await strength(page, rec);
  await click(page, SEARCH.x, SEARCH.y);
  await expect.poll(async () => (await strength(page, rec))[0]).toBe(Math.min(9, before[0]! + 1));
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('dialog');   // the notice, no View 4110
  await page.screenshot({ path: 'test-results/temple-blessed-nohero.png' });
  await click(page, NOTICE.x, NOTICE.y);
  await idle(page);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');
});

test('a stack with no moves left cannot search', async ({ page }) => {
  test.setTimeout(120_000);
  await toMap(page);
  const rec = await standOnTemple(page, 'hero', 0);
  const before = await strength(page, rec);
  await click(page, SEARCH.x, SEARCH.y);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');
  expect(await strength(page, rec)).toEqual(before);
});
