// Use Random Map: the sliders, then setup, then a game on the generated world.
import { expect, test } from '@playwright/test';

test('a random world starts from the picker', async ({ page }) => {
  await page.goto('/');
  const screen = (s: string) => page.waitForFunction(n => (window as any).__wl?.screen === n, s);
  await screen('picker');
  const shot = (n: string) => page.screenshot({ path: `test-results/${n}.png` });
  const box = (await page.locator('#screen').boundingBox())!;   // centred before a game
  await page.mouse.click(box.x + 372, box.y + 515);
  await screen('randomworld');
  await shot('rand-dialog');
  await page.keyboard.press('Enter');
  await screen('setup');
  await shot('rand-setup');
  await page.keyboard.press('Enter');
  await screen('game');
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(800);
    if (await page.evaluate(() => (window as any).__wl.flow?.waiting?.name === 'city')) break;
    await page.keyboard.press('Enter');
  }
  await shot('rand-city');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  await shot('rand-game');
  expect(await page.evaluate(() => (window as any).__wl.cities.length)).toBeGreaterThan(20);

  // a save of this world loads from another world: the map is rebuilt from the save
  const saved: string = await page.evaluate(() => (window as any).__wl.exportSave());
  await page.reload();
  await screen('picker');
  await page.keyboard.press('Enter');
  await screen('setup');
  await page.keyboard.press('Enter');
  await screen('game');
  await page.waitForTimeout(2000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.evaluate(t => (window as any).__wl.importSave(t), saved);
  await page.waitForTimeout(1500);
  const file = (t: string) => JSON.parse(t).state.scenario;
  expect(file(await page.evaluate(() => (window as any).__wl.exportSave()))).toBe(file(saved));
  expect(file(saved)).toMatch(/^random\//);
  await shot('rand-loaded');
  expect(errors).toEqual([]);
});
