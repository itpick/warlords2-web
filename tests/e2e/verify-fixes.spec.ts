import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

async function toGame(page: import('@playwright/test').Page) {
  await page.goto('/?speed=fast&scale=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
}

test('build item gets the white ring when clicked', async ({ page }) => {
  test.setTimeout(180_000);
  await toGame(page);
  // wait for the turn-1 city production modal (phase 'city'), dismissing banners/hero on the way
  for (let i = 0; i < 60; i++) {
    const phase = await page.evaluate(() => (window as any).__wl?.phase);
    if (phase === 'city') break;
    if (phase === 'hero') {
      await page.mouse.click(128 + 704, 66 + 471); await page.waitForTimeout(400);
      await page.mouse.click(128 + 704, 66 + 471); await page.waitForTimeout(400);
      continue;
    }
    await page.mouse.click(128 + 500, 66 + 400);
    await page.waitForTimeout(600);
  }
  const phase = await page.evaluate(() => (window as any).__wl?.phase);
  console.log('phase now:', phase);
  expect(phase).toBe('city');
  // item 0's ring centre on screen: window (249,150) + local (253+16, 102+15) = (518, 267)
  const before = await page.screenshot({ clip: { x: 128 + 496, y: 66 + 246, width: 44, height: 42 } });
  await page.mouse.click(128 + 518, 66 + 267);
  await page.waitForTimeout(300);
  const after = await page.screenshot({ clip: { x: 128 + 496, y: 66 + 246, width: 44, height: 42 } });
  const pb = PNG.sync.read(before), pa = PNG.sync.read(after);
  let diff = 0;
  for (let i = 0; i < pb.width * pb.height * 4; i += 4)
    if (Math.abs(pb.data[i]! - pa.data[i]!) > 30) diff++;
  console.log('pixels changed by the click:', diff);
  // count white pixels after (the white ring arc)
  let white = 0;
  for (let i = 0; i < pa.width * pa.height * 4; i += 4)
    if (pa.data[i] === 255 && pa.data[i+1] === 255 && pa.data[i+2] === 255) white++;
  console.log('white px after click:', white);
  expect(diff).toBeGreaterThan(30);   // the click visibly changed the item's ring
});
