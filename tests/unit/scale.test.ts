import { expect, test } from 'vitest';
import { fitScale, toGame } from '../../src/ui/app';
test('integer scale fits the viewport', () => {
  expect(fitScale(1024, 768)).toBe(1);
  expect(fitScale(2560, 1440)).toBe(1);
  expect(fitScale(3840, 2160)).toBe(2);
  expect(fitScale(800, 600)).toBe(1);
});
test('client coordinates map back through scale and letterbox', () => {
  const r = { left: 100, top: 50 } as DOMRect;
  expect(toGame(100 + 2 * 300 + 1, 50 + 2 * 200 + 1, r, 2)).toEqual({ x: 300, y: 200 });
});
