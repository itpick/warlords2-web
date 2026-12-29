// A phone's rotation can report a half-turned screen to the page and settle afterwards with no
// further event: the touch buttons must follow the game to where it ends up.
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

test('the touch buttons follow the game when it moves without a resize', async ({ page }) => {
  await page.goto('/?start=Erythea%20Campaign');
  await page.waitForSelector('#touch.docked', { timeout: 30000 });
  const gap = () => page.evaluate(() =>
    Math.round(document.getElementById('touch')!.getBoundingClientRect().top - document.getElementById('screen')!.getBoundingClientRect().top));
  await page.waitForTimeout(500);
  const before = await gap();
  await page.evaluate(() => { document.getElementById('screen')!.style.marginTop = '57px'; });
  await expect.poll(gap, { timeout: 3000 }).toBe(before);
});
