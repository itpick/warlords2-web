import { expect, test } from '@playwright/test';
test('the screen canvas: 1024x768 centred before a game, the viewport in a wide-mode game', async ({ page }) => {
  await page.goto('/?speed=fast');
  const c = page.locator('#screen');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await expect(c).toHaveAttribute('width', '1024');
  await expect(c).toHaveAttribute('height', '768');
  const box = (await c.boundingBox())!;
  expect(Math.round(box.x + box.width / 2)).toBe(640);   // the middle of the 1280x900 viewport
  expect(Math.round(box.y + box.height / 2)).toBe(450);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
  await expect(c).toHaveAttribute('width', '1280');      // wide mode (the default)
  await expect(c).toHaveAttribute('height', '900');
  await page.goto('/?wide=off');
  await expect(c).toHaveAttribute('width', '1024');      // the classic fixed screen
  await expect(c).toHaveAttribute('height', '768');
});
