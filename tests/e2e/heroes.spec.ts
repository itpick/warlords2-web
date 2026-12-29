// The Heroes menu and the hero windows, clicked as a player would: Inspect Heroes (View 4000,
// drop and take), Plant Flag, Hero Levels (View 4010), a level gained (View 4020) and the sage's
// "Items" (View 4130).
import { expect, test, type Page } from '@playwright/test';

/** Window corners: placeDialog(w, h). */
const INSPECT = { x: 255, y: 150 }, LEVELS = { x: 249, y: 150 }, PROMOTION = { x: 311, y: 175 };
const SAGE = { x: 255, y: 150 }, ITEMS = { x: 399, y: 196 };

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

type Doc = { state: any };
async function edit(page: Page, change: (s: any) => void) {
  const doc: Doc = JSON.parse(await page.evaluate(() => (window as any).__wl.exportSave()));
  change(doc.state);
  await page.evaluate(async t => { await (window as any).__wl.importSave(t); }, JSON.stringify(doc));
  await idle(page);
}
const state = async (page: Page) => JSON.parse(await page.evaluate(() => (window as any).__wl.exportSave())).state;
const phase = (page: Page) => page.evaluate(() => (window as any).__wl.phase);
const command = async (page: Page, id: number) => {
  await page.evaluate(n => (window as any).__wl.command(n), id);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
};
const at = (w: { x: number; y: number }, x: number, y: number) => [w.x + x, w.y + y] as const;
const isHero = (a: any) => a.owner === 0 && a.x >= 0 && a.types.includes(0x1c);

/** A plain tile near the capital: the hero goes there with some items, selected. */
async function heroOnLand(page: Page): Promise<{ rec: number; x: number; y: number }> {
  let rec = -1, spot = { x: 0, y: 0 };
  await edit(page, s => {
    rec = s.armies.findIndex(isHero);
    const a = s.armies[rec];
    spot = { x: a.x - 2, y: a.y + 3 };
    Object.assign(a, { ...spot, mp: 14, group: 0, orders: 0, dest: { x: -1, y: -1 } });
    for (const i of [8, 9]) Object.assign(s.items[i], { status: 3, carrier: rec, x: -1, y: -1 });
  });
  const c = await page.evaluate(({ x, y }) => (window as any).__wl.tileCentre(x, y), spot);
  await click(page, c.x, c.y);
  await idle(page);
  expect((await page.evaluate(() => (window as any).__wl.selection))?.armies).toEqual([rec]);
  return { rec, ...spot };
}

test('Inspect Heroes drops and takes, Plant Flag plants, Hero Levels lists', async ({ page }) => {
  test.setTimeout(120_000);
  await toMap(page);
  const { rec, x, y } = await heroOnLand(page);

  await command(page, 1600);
  await expect.poll(() => phase(page)).toBe('dialog');
  await page.screenshot({ path: 'test-results/heroes-inspect.png' });
  await click(page, ...at(INSPECT, 320, 162 + 30));                    // the second carried item
  await page.screenshot({ path: 'test-results/heroes-inspect-selected.png' });
  await click(page, ...at(INSPECT, 267, 224));                         // the down arrow
  await expect.poll(async () => (await state(page)).items.filter((i: any) => i.status === 1).length).toBeGreaterThan(0);
  await page.screenshot({ path: 'test-results/heroes-inspect-dropped.png' });
  await click(page, ...at(INSPECT, 320, 244 + 10));                    // on the ground
  await page.screenshot({ path: 'test-results/heroes-inspect-ground.png' });
  await click(page, ...at(INSPECT, 267, 224));                         // the up arrow
  await expect.poll(async () => (await state(page)).items.filter((i: any) => i.status === 1 && i.x >= 0).length).toBe(0);
  await click(page, ...at(INSPECT, 320, 162 + 30));
  await click(page, ...at(INSPECT, 267, 224));                         // drop one again, for the map
  await click(page, ...at(INSPECT, 456, 321));                         // OK
  await idle(page);
  expect(await phase(page)).toBe('play');
  await page.screenshot({ path: 'test-results/heroes-map-sack.png' });

  await command(page, 1601);
  await idle(page);
  const s = await state(page);
  expect(s.items[0]).toMatchObject({ status: 1, x, y });
  expect(s.armies[rec]).toMatchObject({ x, y });
  // the hero steps off: the planted Standard and the sack (two tiles on) are left on the map
  await edit(page, st => {
    const sack = st.items.findIndex((i: any, n: number) => n >= 8 && i.status === 1 && i.x === x && i.y === y);
    if (sack >= 0) st.items[sack].x = x + 2;
    st.armies[rec].x = x - 2;
  });
  await page.screenshot({ path: 'test-results/heroes-map-flag.png' });
  await edit(page, st => { st.armies[rec].x = x; });

  await command(page, 1602);
  await expect.poll(() => phase(page)).toBe('dialog');
  await page.screenshot({ path: 'test-results/heroes-levels.png' });
  await click(page, ...at(LEVELS, 468, 321));
  await idle(page);
  expect(await phase(page)).toBe('play');
});

test('a hero with the XP gains a level at his next turn', async ({ page }) => {
  test.setTimeout(180_000);
  await toMap(page);
  await edit(page, s => { s.armies.find(isHero).xp[0] = 15; });
  await command(page, 1900);
  for (let i = 0; i < 80; i++) {
    if ((await state(page)).armies.find(isHero)?.heroLevel === 2 && await page.evaluate(() => (window as any).__wl.idle)) break;
    await page.waitForTimeout(500);
  }
  await page.keyboard.press('Enter');                                  // the turn banner
  await idle(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/heroes-promotion.png' });
  await click(page, ...at(PROMOTION, 198, 140));
  expect((await state(page)).armies.find(isHero).heroLevel).toBe(2);
});

test("the sage's Items lists the hidden finds and shows one", async ({ page }) => {
  test.setTimeout(120_000);
  await toMap(page);
  let rec = -1, sage = -1;
  const hidden: number[] = [];
  await edit(page, s => {
    rec = s.armies.findIndex(isHero);
    sage = s.cities.findIndex((c: any, i: number) => i >= s.cityCount && c.site.kind === 3);
    const here = s.cities[sage];
    Object.assign(s.armies[rec], { x: here.x, y: here.y, mp: 14, group: 0, orders: 0, dest: { x: -1, y: -1 } });
    const near = s.cities.map((c: any, i: number) => ({ c, i }))
      .filter(({ c, i }: any) => i >= s.cityCount && i !== sage && [2, 4, 5].includes(c.site.kind)
        && Math.hypot(c.x - here.x, c.y - here.y) < 34);
    for (const { c, i } of near.slice(0, 7)) { Object.assign(c.site, { hard: 1, known: 0 }); hidden.push(i); }
  });
  const here = (await state(page)).cities[sage];
  const c = await page.evaluate(({ x, y }) => (window as any).__wl.tileCentre(x, y), { x: here.x, y: here.y });
  await click(page, c.x, c.y);
  await idle(page);
  await command(page, 1603);
  await expect.poll(() => phase(page)).toBe('dialog');
  await page.screenshot({ path: 'test-results/heroes-sage.png' });
  await click(page, ...at(SAGE, 292, 321));                            // Items
  await page.screenshot({ path: 'test-results/heroes-sage-items.png' });
  await click(page, ...at(ITEMS, 80, 48));                             // the first line
  await page.screenshot({ path: 'test-results/heroes-sage-items-picked.png' });
  await click(page, ...at(ITEMS, 162, 185));                           // OK
  await page.screenshot({ path: 'test-results/heroes-sage-answer.png' });
  const after = (await state(page)).cities;
  expect(hidden.filter(i => after[i].site.known & 1).length).toBe(1);
});
