// The startup movie: it plays at once, a click plays it again with its tune, and a key ends it.
import { expect, test } from '@playwright/test';

test('the startup movie plays by itself, a click adds its music, a key skips it', async ({ page }) => {
  await page.goto('/?intro=on');
  const intro = page.locator('#intro');
  await expect(intro).toContainText('for sound');
  await page.waitForFunction(() => document.querySelector<HTMLVideoElement>('#intro video')!.currentTime > 1);
  await page.screenshot({ path: 'test-results/intro-wait.png' });
  expect(await page.evaluate(() => (window as any).__wl?.screen)).not.toBe('picker');
  await page.mouse.click(640, 450);
  await page.waitForFunction(() => document.querySelector<HTMLVideoElement>('#intro video')!.currentTime > 6, null, { timeout: 20000 });
  await page.screenshot({ path: 'test-results/intro-playing.png' });
  expect(await page.evaluate(() => (window as any).__wl.music.scheduled)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(intro).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
});

test('the Skip button ends the movie', async ({ page }) => {
  await page.goto('/?intro=on');
  await page.locator('#intro button').click();
  await expect(page.locator('#intro')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
});
