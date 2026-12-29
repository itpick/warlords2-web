// The minimap takes the finger itself, in trackpad and direct touch alike.
import { describe, expect, test } from 'vitest';
import { TouchAdapter, type TouchHost } from '../../src/ui/touch';
import { NO_MODS } from '../../src/ui/events';

const ev = (x: number, y: number, when = 0) => ({ x, y, mods: NO_MODS, when });
const host = (trackpad: boolean) => {
  const calls: string[] = [];
  const h: TouchHost = {
    viewOf: () => ({ x: 0, y: 0 }), setView: () => { calls.push('pan'); },
    mouseDown: e => { calls.push(`down ${e.x} ${e.y}`); }, mouseUp: e => { calls.push(`up ${e.x} ${e.y}`); },
    mouseMove: e => { calls.push(`move ${e.x} ${e.y}`); }, invalidate: () => {},
    trackpad: () => trackpad, bounds: () => ({ width: 1000, height: 1000 }), zoomStep: () => 1,
    direct: x => x >= 800,
  };
  return { t: new TouchAdapter(h), calls };
};

describe.each([['trackpad', true], ['direct touch', false]])('the minimap in %s mode', (_name, trackpad) => {
  test('goes down where the finger does, follows it, and lets go there', () => {
    const { t, calls } = host(trackpad);
    t.down(ev(900, 50), 1); t.move(ev(903, 52), 1); t.move(ev(950, 90), 1); t.up(ev(950, 90, 900), 1);
    expect(calls).toEqual(['down 900 50', 'move 903 52', 'move 950 90', 'up 950 90']);
  });

  test('a touch elsewhere is as before', () => {
    const { t, calls } = host(trackpad);
    t.down(ev(100, 100), 1);
    expect(calls).toEqual([]);
  });
});
