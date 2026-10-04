import { expect, test } from 'vitest';
import { fitScale, toGame } from '../../src/ui/app';

test('uniform scale fits the viewport', () => {
  expect(fitScale(1024, 768)).toBe(1);
  expect(fitScale(2048, 1536)).toBe(2);
  // Height is tighter than an integer width scale (2560/1024 = 2.5, 1440/768 = 1.875).
  expect(fitScale(2560, 1440)).toBe(1440 / 768);
  expect(fitScale(3840, 2160)).toBe(2160 / 768);
  // Smaller than the screen: scale down instead of overflowing at 1.
  expect(fitScale(800, 600)).toBe(800 / 1024);
});

test('2000x1000 is limited by height, not an integer scale', () => {
  expect(fitScale(2000, 1000)).toBe(1000 / 768);
  expect(fitScale(2000, 1000)).not.toBe(1);
  expect(fitScale(2000, 1000)).toBeGreaterThan(1);
});

test('client coordinates map back through scale and letterbox', () => {
  const r = { left: 100, top: 50 } as DOMRect;
  expect(toGame(100 + 2 * 300 + 1, 50 + 2 * 200 + 1, r, 2)).toEqual({ x: 300, y: 200 });
  const s = 1.5;
  expect(toGame(100 + s * 40, 50 + s * 10, r, s)).toEqual({ x: 40, y: 10 });
});
