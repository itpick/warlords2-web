// A phone only raises its keyboard for a focused input: the canvas's name box borrows a hidden one.
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 750 }, hasTouch: true, isMobile: true });

test('naming a save focuses an input, takes typing, and lets go afterwards', async ({ page }) => {
  await page.goto('/?start=Erythea%20Campaign');
  // ?start clicks through the opening windows itself: wait until it has finished
  await page.waitForFunction(() => (window as any).__wl?.phase === 'play', null, { timeout: 30000 });
  await page.waitForSelector('#touch.docked');
  const focused = () => page.evaluate(() => document.activeElement?.id ?? '');
  expect(await focused()).not.toBe('keys');
  await page.getByRole('button', { name: 'Menu' }).tap();
  await page.locator('#menus nav button', { hasText: 'File' }).tap();
  await page.locator('#menus > div button', { hasText: 'Save As' }).tap();
  await expect.poll(focused).toBe('keys');
  await page.waitForTimeout(1000);   // a window takes keys once it has been drawn (wm.key)
  for (let i = 0; i < 20; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('Fort');
  // a soft keyboard that names no key (Android) still types, through the input event
  await page.locator('#keys').evaluate(el => el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: '2', cancelable: true })));
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => (window as any).__wl.saveName)).toBe('Fort2');
  await expect.poll(focused).not.toBe('keys');
});
