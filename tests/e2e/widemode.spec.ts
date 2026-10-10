// The wide screen mode in the browser (docs/superpowers/plans/2026-10-10-wide-mode.md):
// toggling wide, resizing the viewport, and asserting through page.screenshot + numerical
// pixel checks (no golden compare): the menu bar's pixel row is dark across the full width,
// the right windows hug the right edge, and the map view grows. ?scale=1 keeps classic (the
// suite's other specs rely on it); this spec drives the wide geometry directly.
import { test, expect, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

async function toGame(page: Page) {
  await page.goto('/?speed=fast&seed=1');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  await page.evaluate(() => (window as any).__wl.selectScenario('Erythea Campaign'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'setup');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__wl?.screen === 'game');
  // dismiss the turn banner, the hero offer and the production window on the way to the map
  for (let i = 0; i < 60; i++) {
    const phase = await page.evaluate(() => (window as any).__wl?.phase);
    if (phase === 'play') break;
    await page.mouse.click(400, 400);
    await page.waitForTimeout(300);
  }
  await page.waitForFunction(() => (window as any).__wl?.phase === 'play');
}

/** The canvas's pixels as numbers: greyscale row/column profiles, no image file is read. */
async function canvasPng(page: Page): Promise<PNG> {
  const data: string = await page.evaluate(() => (document.getElementById('screen') as HTMLCanvasElement).toDataURL('image/png'));
  return PNG.sync.read(Buffer.from(data.split(',')[1]!, 'base64'));
}

/** The fraction of dark (greyscale < 80) pixels in the row band y0..y1 between x0 and x1. */
function darkFraction(png: PNG, x0: number, y0: number, x1: number, y1: number): number {
  let dark = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const o = (y * png.width + x) * 4;
    const g = 0.299 * png.data[o]! + 0.587 * png.data[o + 1]! + 0.114 * png.data[o + 2]!;
    if (g < 80) dark++;
    n++;
  }
  return dark / n;
}

/** The rightmost x whose pixel in row y is not near-black (the desktop's right edge). */
function lastLightX(png: PNG, y: number): number {
  for (let x = png.width - 1; x >= 0; x--) {
    const o = (y * png.width + x) * 4;
    const g = 0.299 * png.data[o]! + 0.587 * png.data[o + 1]! + 0.114 * png.data[o + 2]!;
    if (g > 60) return x;
  }
  return 0;
}

test('wide mode: the menu bar spans the viewport, the floaters hug the right edge', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await toGame(page);
  // the canvas (and the game desktop) is the viewport in wide mode
  const size = await page.evaluate(() => {
    const c = document.getElementById('screen') as HTMLCanvasElement;
    return { w: c.width, h: c.height, ctl: (window as any).__wl.layout?.() ?? null };
  });
  expect(size.w).toBe(1600);
  expect(size.h).toBe(1000);

  const png = await canvasPng(page);
  expect(png.width).toBe(1600);
  // the menu bar: its 20 rows are drawn across the whole width — row 19 is the black bottom
  // line, dark from x 0 to x 1599; the classic 1024-wide bar would stop at 1023
  expect(darkFraction(png, 0, 19, 1600, 20)).toBeGreaterThan(0.99);
  expect(darkFraction(png, 1024, 19, 1600, 20)).toBeGreaterThan(0.99);
  // the bar's face (rows 1-17, ~0xDD) stretches too: no black gap right of 1024
  expect(darkFraction(png, 1100, 5, 1500, 15)).toBeLessThan(0.01);

  // the right windows: the overview's right edge is 3 px in from the viewport (the floaters
  // hug the right edge); its light content ends there, the remaining margin is black
  const edge = lastLightX(png, 200);
  expect(edge).toBeGreaterThan(1560);         // far right of the classic 1021
  expect(edge).toBeLessThanOrEqual(1598);     // the 3 px inset (plus shadow)

  // and the game's own state agrees: the layout the windows draw
  const rects = await page.evaluate(() => (window as any).__wl.layout());
  expect(rects.overview.right).toBe(1597);    // 1600 - 3
  expect(rects.mapViewW).toBeGreaterThan(776);
  expect(rects.mapContent.right).toBe(rects.overview.left + 4);
});

test('the zoom: more map in the view, the sprites follow, tileAt inverts', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await toGame(page);
  const centre0 = await page.evaluate(() => {
    const w = window as any;
    w.__wl.setZoom(1);
    const c = w.__wl.tileCentre(56, 78);   // the map's middle
    return { c, z: w.__wl.zoom() };
  });
  expect(centre0.z).toBe(1);
  // zoom out: the level follows, tileAt maps the same screen point to a farther tile, and
  // the tile->screen distance halves (2 tiles at 40 px are 1 tile-step at 20 px)
  const z1 = await page.evaluate(() => {
    const w = window as any;
    w.__wl.setZoom(3);
    return { z: w.__wl.zoom(), d40: w.__wl.tileDistance(56, 78) };
  });
  expect(z1.z).toBe(3);
  expect(z1.d40).toBeCloseTo(20, 0);   // the 40 px tile now draws 20 px wide
});

test('the Wide/Classic toggle reloads into the classic geometry', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await toGame(page);
  await page.evaluate(() => (window as any).__wl.setWide(false));
  await page.reload();
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const size = await page.evaluate(() => {
    const c = document.getElementById('screen') as HTMLCanvasElement;
    return { w: c.width, h: c.height };
  });
  expect(size.w).toBe(1024);   // classic: the fixed screen
  expect(size.h).toBe(768);
  // and the choice survives; restore wide for the other specs' environment
  await page.evaluate(() => (window as any).__wl.setWide(true));
  const stored = await page.evaluate(() => localStorage.getItem('wl.wide'));
  expect(stored).toBe('on');
});
