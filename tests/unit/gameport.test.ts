import { beforeEach, expect, test, vi } from 'vitest';
import { resetBlendWarnings } from '../../src/gfx/text';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { displayLut } from '../../src/gfx/clut';
import { rect } from '../../src/gfx/bitmap';
import { testAssets } from '../util/harness';

beforeEach(resetBlendWarnings);

test('makeGamePort draws pictures and text like the M1 harness port', () => {
  const p = makeGamePort(testAssets());
  p.drawPicture(1001, 0, 0);
  const before = p.pixels.slice();
  p.textFont('Chicago'); p.textSize(12); p.rgbForeColor(0, 0, 0); p.moveTo(10, 30); p.drawString('Turn 1');
  expect(p.width).toBe(1024);
  const m = testAssets().pict(1001).rgba;
  expect(p.getPixel(0, 0)).toBe(p.clut.color2Index([m[0]!, m[1]!, m[2]!]));
  let changed = 0;
  for (let i = 0; i < before.length; i++) if (before[i] !== p.pixels[i]) changed++;
  expect(changed).toBeGreaterThan(0);   // the string left ink on the picture
});

test('presentRgba crops an area through the gamma LUT', () => {
  const p = makeGamePort(testAssets(), 8, 8);
  p.rgbForeColor(0xbbbb, 0xbbbb, 0xbbbb); p.paintRect(rect(0, 0, 8, 8));
  const b = presentRgba(p, displayLut(), rect(2, 2, 4, 5));
  expect([b.width, b.height]).toEqual([2, 3]);
  expect(Array.from(b.rgba.slice(0, 4))).toEqual([0xce, 0xce, 0xce, 255]);
});

test('copyBits never reads outside the source bitmap', () => {
  const p = makeGamePort(testAssets(), 8, 8);
  p.foreIndex(7); p.paintRect(rect(0, 0, 8, 8));
  const src = { width: 2, height: 2, rgba: new Uint8ClampedArray(16).fill(255) };
  p.copyBits(src, rect(-2, -2, 4, 4), rect(0, 0, 6, 6), 'copy');
  expect(p.getPixel(0, 0)).toBe(7);           // source (-2,-2) is outside: destination kept
  expect(p.getPixel(2, 2)).toBe(p.clut.index([255, 255, 255]));
});

test('a smoothed draw in an unmeasured fore colour warns once', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const p = makeGamePort(testAssets(), 64, 20);
  p.textFont('Chicago'); p.textSize(12); p.rgbForeColor(0x1212, 0x8888, 0xd0d0);
  p.moveTo(2, 14); p.drawString('ab'); p.moveTo(2, 14); p.drawString('cd');
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});
