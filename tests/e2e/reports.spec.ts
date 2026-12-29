// The Reports and History windows, Diplomacy, the Offer of Peace and the victory screen open in
// the browser; screenshots of each.
import { expect, test, type Page } from '@playwright/test';

const OUT = process.env.REPORTS_EVIDENCE_DIR ?? 'tests/out';
const phase = (page: Page) => page.evaluate(() => (window as any).__wl.phase);

async function settle(page: Page): Promise<void> {
  const box = (await page.locator('#screen').boundingBox())!;
  const s = box.width / 1024;
  for (let i = 0; i < 60; i++) {
    await page.waitForFunction(() => (window as any).__wl?.idle === true, null, { timeout: 120000 });
    const ph = await phase(page);
    if (ph === 'play') return;
    if (ph === 'banner') await page.mouse.click(box.x + 510 * s, box.y + 320 * s);
    else if (ph === 'hero') await page.mouse.click(box.x + 703 * s, box.y + 470 * s);
    else if (ph === 'city') await page.mouse.click(box.x + 718 * s, box.y + 455 * s);
    else if (ph === 'dialog') await page.keyboard.press('Enter');
    else await page.waitForTimeout(50);
  }
  throw new Error('the turn never became playable');
}

test('every Reports and History window opens, draws and closes', async ({ page }) => {
  test.setTimeout(400000);
  await page.goto('/?speed=fast&scale=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
  await settle(page);
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => (window as any).__wl.command(1900));
    await settle(page);
  }
  const open = async (cmd: number, name: string) => {
    await page.evaluate(c => (window as any).__wl.command(c), cmd);
    await page.waitForFunction(() => (window as any).__wl.phase === 'dialog');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/win-${name}.png` });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as any).__wl.phase === 'play');
  };
  for (const [cmd, name] of [[1501, 'armies'], [1502, 'cities'], [1503, 'gold'], [1504, 'production'], [1505, 'winning'],
    [1507, 'quest'], [1801, 'hist-city'], [1802, 'hist-events'], [1803, 'hist-gold'], [1804, 'hist-winners'], [1805, 'triumphs']] as const)
    await open(cmd, name);
  // the events of the first turns, then counts and a production list to read
  await page.evaluate(() => (window as any).__wl.command(1802));
  await page.waitForFunction(() => (window as any).__wl.phase === 'dialog');
  await page.waitForTimeout(250);
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/win-hist-events-turn1.png` });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl.phase === 'play');
  await page.evaluate(() => {
    const s = (window as any).__wl.flow.ctl.state;
    s.triumphs = Array(320).fill(0);
    s.triumphs.splice(5, 5, 3, 1, 1, 2, 1);      // side 0 on side 1
    s.produced = [0, 1, 2, 2, 2, 2].map(kind => ({ kind, type: 4, from: 1, to: 2 }));
  });
  await page.evaluate(() => (window as any).__wl.command(1805));
  await page.waitForFunction(() => (window as any).__wl.phase === 'dialog');
  await page.waitForTimeout(250);
  await page.mouse.click(513, 308);             // the second side's button
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/win-triumphs-counts.png` });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl.phase === 'play');
  await open(1504, 'production-list');
  // Diplomacy (the option switched on in the live state), then the Offer of Peace and both ends
  const state = (patch: string) => page.evaluate(p => new Function('s', p)((window as any).__wl.flow.ctl.state), patch);
  const shot = async (name: string) => { await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/win-${name}.png` }); };
  await state('s.options.diplomacy = true; s.diplomacy.fill(0); s.diplomacy[1] = s.diplomacy[8] = 10; s.diplomacy[2] = 1 << 2; s.diplomacy[16] = 2 << 2;');
  await page.evaluate(() => (window as any).__wl.command(1506));
  await shot('diplo-report');
  await page.keyboard.press('a');
  await shot('diplo-action');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl.phase === 'play');
  // a quest to read
  await state("const h = s.armies.findIndex(a => a.owner === 0 && a.types.includes(28)); s.quests = Array.from({ length: 8 }, () => ({ active: 1, type: 4, hero: h, target: 5, need: 0, have: 0 }));");
  await open(1507, 'quest-held');
  await state('s.dominance = true;');
  await page.evaluate(() => (window as any).__wl.command(1900));
  const box = (await page.locator('#screen').boundingBox())!;
  for (let i = 0; i < 20 && await phase(page) !== 'dialog'; i++) {
    await page.waitForFunction(() => (window as any).__wl.idle === true);
    if (await phase(page) === 'banner') await page.mouse.click(box.x + 510, box.y + 320);
    else await page.waitForTimeout(100);
  }
  await shot('peace-offer');
  await page.keyboard.press('r');
  await shot('peace-refused');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl.phase === 'play');
  await state('s.dominance = true; s.offerMade = false;');
  await page.evaluate(() => (window as any).__wl.command(1900));
  for (let i = 0; i < 20 && await phase(page) !== 'dialog'; i++) {
    await page.waitForFunction(() => (window as any).__wl.idle === true);
    if (await phase(page) === 'banner') await page.mouse.click(box.x + 510, box.y + 320);
    else await page.waitForTimeout(100);
  }
  await shot('peace-offer-2');               // the window is drawn before it takes keys
  await page.keyboard.press('a');
  await shot('conquest');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl.phase === 'over');
});
