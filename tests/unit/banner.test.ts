import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { BannerWindow, BANNER_CONTENT } from '../../src/ui/game/banner';
import { altDBoxFrame } from '../../src/gfx/chrome';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

for (const [turn, golden, cursor] of [[1, 'banner_t1_full.png', [608, 512]], [2, 'banner_t2_full.png', [939, 448]], [3, 'banner_t3_full.png', [939, 448]]] as const) {
  test(`Sirians, Turn ${turn} (${golden})`, () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, golden, c => { c.controlsLive = false; });
    g.wm.add(new BannerWindow(testAssets(), 'Sirians', turn));
    g.draw();
    expect(g.diff(altDBoxFrame(BANNER_CONTENT), [cursorBox(cursor[0], cursor[1])])).toBeLessThanOrEqual(0.005);
  });
}

test('a click closes it', async () => {
  const b = new BannerWindow(testAssets(), 'Sirians', 1);
  b.mouseDown!(ev(510, 320));
  await expect(b.done).resolves.toBeUndefined();
});

test('a press anywhere through the WindowManager (menu bar, map) resolves done', async () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'banner_t1_full.png', c => { c.controlsLive = false; });
  const b = new BannerWindow(testAssets(), 'Sirians', 1);
  g.wm.add(b);
  g.press(10, 10);
  await expect(b.done).resolves.toBeUndefined();
});

test('a key closes it once it has been drawn; a key before the first draw is ignored', async () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'banner_t1_full.png', c => { c.controlsLive = false; });
  const k = new BannerWindow(testAssets(), 'Sirians', 1);
  let closed = false;
  void k.done.then(() => { closed = true; });
  g.wm.add(k);
  expect(g.key(' ')).toBe(false);                // not drawn yet: the WindowManager drops it
  await Promise.resolve();
  expect(closed).toBe(false);
  g.draw();
  g.key(' ');
  await expect(k.done).resolves.toBeUndefined();
});
