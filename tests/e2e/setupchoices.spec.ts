// Game Setup's More Choices, Edit Options and difficulty popup in a real browser.
import { expect, test, type Page } from '@playwright/test';

// the classic screen sits 1:1 at the page's top left
const at = (page: Page, x: number, y: number) => page.mouse.click(x, y);

test('setup choices open and begin a game', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as never as { __wl?: { screen: string } }).__wl?.screen === 'picker');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as never as { __wl: { screen: string } }).__wl.screen === 'setup');
  const shot = (n: string) => page.screenshot({ path: `test-results/${n}.png` });
  const easy = (x: number, y: number) => at(page, 334 + x, 250 + y);
  await easy(200, 160); await shot('setup-popup');
  await easy(220, 192);
  await easy(200, 190); await page.waitForTimeout(300); await shot('setup-options');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await easy(70, 262); await page.waitForTimeout(300); await shot('setup-more');
  const more = (x: number, y: number) => at(page, 257 + x, 219 + y);
  await more(420, 324);
  await page.waitForFunction(() => (window as never as { __wl: { screen: string } }).__wl.screen !== 'setup');
});
