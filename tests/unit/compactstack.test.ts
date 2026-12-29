// The touch view's shorter info panel: the eight armies keep their size, the margins close up.
import { expect, test } from 'vitest';
import { stackSpots } from '../../src/ui/game/infowin';
import { INFO, INFO_SHOWN } from '../../src/ui/game/layout';

test('all eight slots fit the shorter panel without overlapping', () => {
  const height = Math.round((INFO.bottom - INFO.top) * INFO_SHOWN);
  const spots = Array.from({ length: 8 }, (_, i) => stackSpots(i, true));
  for (const [i, s] of spots.entries()) {
    expect(s.ring.y + 30).toBeLessThanOrEqual(s.digits.y);          // the 31x30 ring, then the line under it
    expect(s.digits.x + 16).toBeLessThanOrEqual(s.check.x);         // move points, the check beside them
    expect(s.check.x + 20).toBeLessThanOrEqual(s.ring.x + 47);      // short of the next slot
    expect(s.check.y + 16).toBeLessThanOrEqual(i < 4 ? spots[4]!.ring.y : height);
  }
  // the desktop panel is as it was
  expect(stackSpots(5, false)).toEqual({ ring: { x: 55, y: 66 }, digits: { x: 63, y: 97 }, check: { x: 51, y: 110 }, box: 33 });
});
