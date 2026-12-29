// File > New from a running game: saving lands back on the scenario picker.
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 750 }, hasTouch: true, isMobile: true });

test('New from the menu sheet saves and leaves the game for the picker', async ({ page }) => {
  await page.goto('/?start=Erythea%20Campaign');
  await page.waitForFunction(() => (window as any).__wl?.phase === 'play' && (window as any).__wl.idle, null, { timeout: 30000 });
  await page.waitForTimeout(3000);   // the turn's voice line ends
  await page.getByRole('button', { name: 'Menu' }).tap();
  await page.locator('#menus nav button', { hasText: 'File' }).tap();
  const item = page.locator('#menus > div button', { hasText: /^New$/ });
  await expect(item).toBeEnabled();
  await item.tap();
  await page.waitForTimeout(1000);   // a window takes keys once drawn
  await page.screenshot({ path: 'tests/out/new-game-ask.png' });
  await page.keyboard.press('Enter');   // Save: asks for a name
  await page.waitForTimeout(1000);
  // the reload drops ?start's page state: the next load starts the dev shortcut again, so catch the navigation
  const reloaded = page.waitForEvent('load');
  await page.keyboard.press('Enter');
  await reloaded;
});
