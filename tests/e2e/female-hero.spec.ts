// A female hero is drawn as the knight (sprite 0x1C), like a male one: the Lich King's female
// hero once showed as the side's Standard, a black skull banner on a pole (sprite 0x1D), which
// looked like a broken city. The same game is played twice as the Lich King, the free hero hired
// male then female and walked out of Doom's Keep; the hero's tile must match pixel for pixel.
import { expect, test, type Browser } from '@playwright/test';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'tests/out';
const SEED = 9;

async function heroTile(browser: Browser, female: boolean): Promise<Buffer> {
  const page = await browser.newPage();
  await page.goto(`/?scale=1&speed=fast&seed=${SEED}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  const box = (await page.locator('#screen').boundingBox())!;
  // the Lich King's side radio: the setup window at (335,251), row 7 at (31, 68 + 17 * 7)
  await page.mouse.click(box.x + 335 + 81, box.y + 251 + 68 + 17 * 7 + 8);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
  for (let i = 0; i < 100; i++) {
    await page.waitForFunction(() => (window as any).__wl?.idle === true, null, { timeout: 60000 });
    const ph = await page.evaluate(() => (window as any).__wl.phase);
    if (ph === 'play') break;
    if (ph === 'banner') await page.mouse.click(box.x + 510, box.y + 320);
    else if (ph === 'hero') {
      // the hero window at (257,150): the Male radio at (296,269), Female at (372,269)
      await page.mouse.click(box.x + 257 + (female ? 372 : 296) + 5, box.y + 150 + 269 + 8);
      await page.waitForTimeout(100);
      await page.mouse.click(box.x + 703, box.y + 470);   // Hire
    } else if (ph === 'city') await page.mouse.click(box.x + 718, box.y + 455);
    else if (ph === 'dialog') await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
  }
  expect(await page.evaluate(() => (window as any).__wl.phase)).toBe('play');
  expect(await page.evaluate(() => (window as any).__wl.cities[9])).toBe(7);   // Doom's Keep, the Lich King's
  for (let k = 0; k < 2; k++) await page.evaluate(() => (window as any).__wl.stepHero(2));   // east, out of the city
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.waitForTimeout(500);
  await page.evaluate(() => (window as any).__wl.command(0x580));                 // Deselect: no halo
  const h = await page.evaluate(() => (window as any).__wl.hero);
  expect(h).not.toBeNull();
  const c = await page.evaluate(([x, y]) => (window as any).__wl.tileCentre(x, y), [h.x, h.y]);
  await page.waitForTimeout(200);
  const shot = await page.screenshot({ clip: { x: box.x + c.x - 20, y: box.y + c.y - 20, width: 40, height: 40 } });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/female-hero-${female ? 'female' : 'male'}.png`, shot);
  await page.screenshot({ path: `${OUT}/female-hero-${female ? 'female' : 'male'}-full.png` });
  await page.close();
  return shot;
}

test('the Lich King\'s female hero is the knight on the map, not the skull Standard', async ({ browser }) => {
  test.setTimeout(180000);
  const male = PNG.sync.read(await heroTile(browser, false));
  const female = PNG.sync.read(await heroTile(browser, true));
  let differ = 0;
  for (let i = 0; i < male.data.length; i += 4)
    if (male.data[i] !== female.data[i] || male.data[i + 1] !== female.data[i + 1] || male.data[i + 2] !== female.data[i + 2]) differ++;
  expect(differ).toBe(0);
});
