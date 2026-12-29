// An army sprite's background stays see-through at every map zoom (it showed as a green square).
import { describe, expect, test } from 'vitest';
import { drawArmySprite } from '../../src/gfx/sprites';
import { makeGamePort } from '../../src/gfx/gameport';
import { testAssets } from '../util/harness';

describe('army sprites when the map is zoomed', () => {
  test.each([1, 1.25, 1.75, 0.75, 0.5])('at %f the corner around the figure is left alone', sc => {
    const a = testAssets(), p = makeGamePort(a);
    for (let owner = 0; owner < 8; owner++) {
      p.foreIndex(5); p.paintRect({ left: 0, top: 0, right: 80, bottom: 80 });
      drawArmySprite(p, a, owner, 0, 0, 0, false, sc);
      expect(p.getPixel(0, 0), `side ${owner}`).toBe(5);
    }
  });
});
