// Opening a saved game from the scenario list, before any game runs: a stored slot by File > Open,
// a device file by File > Import Save File (desktop and phone).
import { expect, test, type Page } from '@playwright/test';

const screen = (page: Page, s: string) => page.waitForFunction(n => (window as any).__wl?.screen === n, s);
const playing = (page: Page) => page.waitForFunction(() => (window as any).__wl?.screen === 'game');

/** A save of a new game on a map that is not the picker's default. */
async function makeSave(page: Page): Promise<string> {
  await page.goto('/?speed=fast');
  await screen(page, 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await screen(page, 'setup');
  await page.keyboard.press('Enter');
  await playing(page);
  return page.evaluate(() => (window as any).__wl.exportSave());
}

test('File > Open on the scenario list loads a stored save', async ({ page }) => {
  const save = await makeSave(page);
  for (let i = 0; i < 40; i++) {
    await page.waitForFunction(() => (window as any).__wl.idle === true);
    if ((await page.evaluate(() => (window as any).__wl.phase)) === 'play') break;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
  }
  await page.evaluate(() => (window as any).__wl.command(30));   // File > Save
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');                       // the name window: 'untitled'
  await page.waitForFunction(() => (window as any).__wl.phase === 'play');
  expect(save).toContain('Erythea');
  await page.reload();
  await screen(page, 'picker');
  await page.keyboard.press('Meta+o');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/open-picker.png' });
  await page.keyboard.press('ArrowDown');                   // select the one save
  await page.keyboard.press('Enter');
  await playing(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/open-loaded.png' });
  expect(await page.evaluate(() => (window as any).__wl.exportSave())).toContain('Erythea');
});

test('Import Save File on the scenario list starts the saved game; a wrong file is refused', async ({ page }) => {
  const save = await makeSave(page);
  await page.reload();
  await screen(page, 'picker');
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'bad.w2save', mimeType: 'application/json', buffer: Buffer.from('not a save') });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/open-bad.png' });
  await page.keyboard.press('Enter');
  await screen(page, 'picker');
  await input.setInputFiles({ name: 'game.w2save', mimeType: 'application/json', buffer: Buffer.from(save) });
  await playing(page);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  test('the menu button on the scenario list offers Open and Import', async ({ page }) => {
    await page.goto('/?speed=fast');
    await screen(page, 'picker');
    await page.locator('#touch button[aria-label="Menu"]').tap();
    await page.getByRole('button', { name: 'File' }).tap();
    await page.screenshot({ path: 'test-results/open-phone-menu.png' });
    await expect(page.getByRole('button', { name: /^Open/ })).toBeEnabled();
    await expect(page.getByRole('button', { name: /Import Save/ })).toBeEnabled();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /Import Save/ }).tap();
    await chooser;
  });
});
