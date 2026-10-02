import { describe, expect, test } from 'vitest';
import { loadAssetsFs } from '../util/loadpng';

describe('loadAssetsFs', () => {
  const a = loadAssetsFs('assets');
  test('PICT 3000 is 480x360', () => {
    const p = a.pict(3000);
    expect([p.width, p.height]).toEqual([480, 360]);
    expect(p.rgba.length).toBe(480 * 360 * 4);
  });
  test('Chicago-12 font loads with meta and strike', () => {
    const f = a.font('Chicago', 12);
    expect(f.meta.family).toBe('Chicago');
    expect(f.meta.size).toBe(12);
    expect(f.meta.missing).toBeDefined();
    expect(f.strike.width).toBeGreaterThan(0);
  });
  test('tables load', () => {
    expect(a.pal.length).toBe(256);
    expect(a.scenarios[0]!.title).toBeTypeOf('string');
  });
});
