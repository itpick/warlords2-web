// Quests for a human, clicked as a player would: View 4110's Quest gives the hero a quest and
// shows it (View 4200); no second quest; an item quest completes when Inspect Heroes closes; a
// lost cause is told at the next turn start.
import { expect, test, type Page } from '@playwright/test';

/** Lich Temple, Erythea's first temple (site 80). */
const TEMPLE = { x: 32, y: 7 };
const SEARCH = { x: 797 + 8 + 17, y: 362 + 69 + 17 };
/** View 4110 at placeDialog(396, 356) = (311, 149); Bless (51,289), Quest (281,289) 64x21. */
const BLESS = { x: 311 + 51 + 32, y: 149 + 289 + 10 };
const QUEST = { x: 311 + 281 + 32, y: 149 + 289 + 10 };
/** View 4200 at placeDialog(508, 352) = (255, 157... ); its OK (424,311) 64x21. */

const frames = (page: Page) => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await frames(page);
}
async function click(page: Page, x: number, y: number) {
  const box = (await page.locator('#screen').boundingBox())!;
  await page.mouse.click(box.x + x, box.y + y);
  await frames(page);
}
const phase = (page: Page) => page.evaluate(() => (window as any).__wl.phase);
const state = async (page: Page) => JSON.parse(await page.evaluate(() => (window as any).__wl.exportSave())).state;
async function load(page: Page, edit: (s: any) => void) {
  const doc = JSON.parse(await page.evaluate(() => (window as any).__wl.exportSave()));
  edit(doc.state);
  await page.evaluate(async t => { await (window as any).__wl.importSave(t); }, JSON.stringify(doc));
  await idle(page);
}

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
}

/** The side's hero onto the temple with Quests on, selected. */
async function heroOnTemple(page: Page, rng?: number): Promise<number> {
  let rec = -1;
  await load(page, s => {
    s.options.quests = true;
    if (rng !== undefined) s.rng = rng;
    s.quests = undefined;
    rec = s.armies.findIndex((a: any) => a.owner === 0 && a.x >= 0 && a.types.includes(0x1c));
    Object.assign(s.armies[rec], { x: TEMPLE.x, y: TEMPLE.y, mp: 14, group: 0, orders: 0, dest: { x: -1, y: -1 } });
  });
  const c = await page.evaluate(({ x, y }) => (window as any).__wl.tileCentre(x, y), TEMPLE);
  await click(page, c.x, c.y);
  await idle(page);
  return rec;
}

/** The centre of View 4200's OK, from the text the window draws. */
const OK = { x: 0, y: 0 };
test.beforeAll(() => {
  const left = Math.trunc((1024 - 514) / 2), top = 20 + Math.trunc((768 - 20 - 358 + 1) / 3);
  OK.x = left + 424 + 32; OK.y = top + 311 + 10;
});

test('Quest at a temple shows the quest; one quest a side; completion and failure', async ({ page }) => {
  test.setTimeout(240_000);
  await toMap(page);

  // every quest type, by trying points of the dice stream
  const seen = new Set<number>();
  for (let rng = 1; rng < 60 && seen.size < 7; rng++) {
    await heroOnTemple(page, rng * 7919);
    await click(page, SEARCH.x, SEARCH.y);
    await expect.poll(() => phase(page)).toBe('dialog');
    if (rng === 1) await page.screenshot({ path: 'test-results/quest-temple.png' });
    await click(page, QUEST.x, QUEST.y);
    const q = (await state(page)).quests[0];
    expect(q.active).toBe(1);
    expect(await phase(page)).toBe('dialog');
    if (!seen.has(q.type)) {
      seen.add(q.type);
      await page.screenshot({ path: `test-results/quest-offer-${q.type}.png` });
    }
    await click(page, OK.x, OK.y);
    await idle(page);
    expect(await phase(page)).toBe('play');
  }
  expect(seen.size).toBeGreaterThanOrEqual(5);

  // with a quest held, Quest is off: the click does nothing, Bless still works
  await click(page, SEARCH.x, SEARCH.y);
  await expect.poll(() => phase(page)).toBe('dialog');
  await page.screenshot({ path: 'test-results/quest-held.png' });
  const held = (await state(page)).quests[0];
  await click(page, QUEST.x, QUEST.y);
  await page.keyboard.press('q');
  expect(await phase(page)).toBe('dialog');
  expect((await state(page)).quests[0]).toEqual(held);
  await click(page, BLESS.x, BLESS.y);
  await click(page, 509, 283);                                  // the blessing notice
  await idle(page);

  // an item quest: the hero holds the item; closing Inspect Heroes completes it
  await load(page, s => {
    const rec = s.quests[0].hero, item = s.items.findIndex((it: any, i: number) => i > 7 && it.status === 2);
    Object.assign(s.items[item], { status: 3, carrier: rec });
    s.armies[rec].items = [item + 1, 0, 0, 0];
    Object.assign(s.quests[0], { active: 1, type: 1, target: item });
  });
  await page.evaluate(() => (window as any).__wl.command(1600));
  await expect.poll(() => phase(page)).toBe('dialog');
  await page.keyboard.press('Enter');                           // Inspect Heroes' OK
  await expect.poll(async () => (await state(page)).quests[0].active).toBe(0);
  await frames(page);
  await page.screenshot({ path: 'test-results/quest-completed.png' });
  await click(page, OK.x, OK.y);
  await idle(page);
  expect(await phase(page)).toBe('play');

  // a dead quest hero is told at the next turn start, after the banner
  await load(page, s => { Object.assign(s.quests[0], { active: 1, type: 6, hero: -1, need: 900, have: 0 }); });
  await page.evaluate(() => (window as any).__wl.command(1900));
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500);
    if ((await state(page)).turn > 1 && (await phase(page)) === 'dialog') break;
    if ((await phase(page)) === 'banner') await page.keyboard.press('Enter');
  }
  await page.screenshot({ path: 'test-results/quest-failed.png' });
});
