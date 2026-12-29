// Build Production: City window > Build tab > Build Prod buys an army type into a slot.
import { expect, test } from '@playwright/test';

test('buy a new army type for the capital', async ({ page }) => {
  await page.goto('/');
  const screen = (s: string) => page.waitForFunction(n => (window as any).__wl?.screen === n, s);
  await screen('picker');
  await page.keyboard.press('Enter');
  await screen('setup');
  await page.keyboard.press('Enter');
  await screen('game');
  const shot = (n: string) => page.screenshot({ path: `test-results/${n}.png` });
  // the turn's dialogs come first (hero offer, then the capital's production window)
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(700);
    await shot(`buy-intro-${i}`);
    if (await page.evaluate(() => (window as any).__wl.flow?.waiting?.name === 'city')) break;
    await page.keyboard.press('Enter');
  }
  const at = (x: number, y: number) => page.mouse.click(249 + x, 150 + y);   // city window content
  await at(319, 307); await shot('buy-buildtab');
  await at(245 + 40, 20 + 237); await page.waitForTimeout(300); await shot('buy-shop');
  // second slot, first army (10 gp), Done: the city window now offers two types
  await page.mouse.click(265 + 46, 159 + 109);
  await shot('buy-bought');
  await page.mouse.click(265 + 440, 159 + 322);
  await page.waitForFunction(() => (window as any).__wl.flow?.waiting?.name === 'city');
  await at(252 + 94 + 20, 307); await page.waitForTimeout(300); await shot('buy-after');
});
