import { describe, expect, test } from 'vitest';
import { Clut, displayLut, rgb16 } from '../../src/gfx/clut';

const pal: [number, number, number][] = Array.from({ length: 256 }, (_, i) => [i, i, i]);
pal[10] = [0xbb, 0xbb, 0xbb];

describe('Clut', () => {
  test('exact colour maps to its index', () => {
    expect(new Clut(pal).index([0xbb, 0xbb, 0xbb])).toBe(10);
  });
  test('absent colour snaps to the nearest entry', () => {
    const c = new Clut([[0, 0, 0], [100, 100, 100], [255, 255, 255]]);
    expect(c.index([90, 95, 110])).toBe(1);
  });
  test('rgb16 drops the low byte', () => {
    expect(rgb16(0xbbbb, 0x5555, 0xffff)).toEqual([0xbb, 0x55, 0xff]);
  });
});

describe('display gamma', () => {
  test('matches the six greys measured on the emulator (±1)', () => {
    const lut = displayLut();
    const pairs: [number, number][] = [[0xbb, 0xcd], [0x77, 0x96], [0x55, 0x77], [0x88, 0xa5], [0xdd, 0xe7], [0xcc, 0xda]];
    for (const [i, o] of pairs) expect(Math.abs(lut[i]! - o)).toBeLessThanOrEqual(1);
    expect(lut[0]).toBe(0);
    expect(lut[255]).toBe(255);
  });
});
