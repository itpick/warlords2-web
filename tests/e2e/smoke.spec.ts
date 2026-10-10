import { expect, test } from '@playwright/test';
test('the screen canvas: the viewport in wide mode (the default), 1024x768 classic (?wide=off)', async ({ page }) => {
  await page.goto('/');
  const c = page.locator('#screen');
  await expect(c).toHaveAttribute('width', '1280');   // the 1280x900 viewport, wide
  await expect(c).toHaveAttribute('height', '900');
  await page.goto('/?wide=off');
  await expect(c).toHaveAttribute('width', '1024');  // the classic fixed screen
  await expect(c).toHaveAttribute('height', '768');
});
