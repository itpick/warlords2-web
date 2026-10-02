import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';

async function canvasPng(page: any): Promise<PNG> {
  const data: string = await page.evaluate(() => (document.getElementById('screen') as HTMLCanvasElement).toDataURL('image/png'));
  return PNG.sync.read(Buffer.from(data.split(',')[1]!, 'base64'));
}
function diff(a: PNG, b: PNG, l: number, t: number, r: number, bt: number, masks: number[][] = []) {
  const d = diff0(a, b, l, t, r, bt, masks);
  if (process.env.DUMP) console.log(`diff (${l},${t})-(${r},${bt}): ${d}`);
  return d;
}
function diff0(a: PNG, b: PNG, l: number, t: number, r: number, bt: number, masks: number[][]) {
  let n = 0, bad = 0;
  for (let y = t; y < bt; y++) for (let x = l; x < r; x++) {
    if (masks.some(([ml, mt, mr, mb]) => x >= ml! && x < mr! && y >= mt! && y < mb!)) continue;
    n++; const i = (y * a.width + x) * 4, j = (y * b.width + x) * 4;
    if ([0, 1, 2].some(k => Math.abs(a.data[i + k]! - b.data[j + k]!) > 2)) bad++;
  }
  return bad / n;
}

test('boot → picker → setup → begin, canvas matches the original at picker and setup', async ({ page }) => {
  await page.goto('/?scale=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const gold = PNG.sync.read(readFileSync('tests/golden/picker_full.png'));
  await page.evaluate(() => (window as any).__wl.selectScenario('Isles of Sorcery'));
  expect(diff(await canvasPng(page), gold, 270, 212, 753, 575, [[358, 411, 369, 427]])).toBeLessThanOrEqual(0.005);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'placeholder');
});

test('clicks land at scale 2 in full screen', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 1600 });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const s = box.width / 1024;
  expect(s).toBe(2);
  // 'Use Selected Scenario' button centre in game coordinates: (271+101, 213+335)
  await page.mouse.click(box.x + (271 + 101) * s, box.y + (213 + 335) * s);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
});

test('Game Setup in the browser matches the original (Erythea, Sirians clicked)', async ({ page }) => {
  await page.goto('/?scale=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  const box = (await page.locator('#screen').boundingBox())!;
  await page.mouse.click(box.x + 370, box.y + 324);   // the Sirians radio, where the golden's click was
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const gold = PNG.sync.read(readFileSync('tests/golden/setup_full.png'));
  // window (334,250) 353x286 plus its 1px frame and 2px shadow; golden cursor box masked
  expect(diff(await canvasPng(page), gold, 333, 249, 690, 539, [[370, 324, 386, 340]])).toBeLessThanOrEqual(0.005);
});
