import { expect, test } from '@playwright/test';
test('page has the 1024x768 screen canvas', async ({ page }) => {
  await page.goto('/');
  const c = page.locator('#screen');
  await expect(c).toHaveAttribute('width', '1024');
  await expect(c).toHaveAttribute('height', '768');
});
