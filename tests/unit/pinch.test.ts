// The pinch: spread zooms in, a slow pinch counts, the pan keeps the zoom's centring.
import { describe, expect, test } from 'vitest';
import { TouchAdapter, type TouchHost } from '../../src/ui/touch';
import { NO_MODS } from '../../src/ui/events';

const ev = (x: number, y: number) => ({ x, y, mods: NO_MODS, when: 0 });
const host = () => {
  const log = { steps: [] as number[], view: { x: 100, y: 100 } };
  const h: TouchHost = {
    viewOf: () => log.view, setView: (x, y) => { log.view = { x, y }; },
    mouseDown: () => {}, mouseUp: () => {}, invalidate: () => {}, trackpad: () => true,
    bounds: () => ({ width: 1000, height: 1000 }),
    zoomStep: dir => { log.steps.push(dir); log.view = { x: 500, y: 500 }; return 1; },
  };
  return { t: new TouchAdapter(h), log };
};

describe('pinch', () => {
  test('a slow spread adds up to a step in, a slow close to a step out', () => {
    const { t, log } = host();
    t.down(ev(100, 100), 1); t.down(ev(200, 100), 2);
    for (let x = 205; x <= 240; x += 5) t.move(ev(x, 100), 2);
    expect(log.steps).toEqual([1]);
    for (let x = 235; x >= 195; x -= 5) t.move(ev(x, 100), 2);
    expect(log.steps).toEqual([1, -1]);
  });

  test('the two-finger pan goes on from the view the zoom left', () => {
    const { t, log } = host();
    t.down(ev(100, 100), 1); t.down(ev(200, 100), 2);
    t.move(ev(240, 100), 2);
    expect(log.view).toEqual({ x: 500, y: 500 });
    t.move(ev(242, 100), 2);
    expect(log.view).toEqual({ x: 499, y: 500 });
  });
});
