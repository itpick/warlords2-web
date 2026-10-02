import { describe, expect, test } from 'vitest';
import { Clut } from '../../src/gfx/clut';
import { Port, rect } from '../../src/gfx/port';

const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);
const mk = () => new Port(20, 20, new Clut(pal));

describe('Port', () => {
  test('paintRect fills half-open rect', () => {
    const p = mk(); p.foreIndex(9); p.paintRect(rect(2, 3, 5, 6));
    expect(p.getPixel(2, 3)).toBe(9); expect(p.getPixel(4, 5)).toBe(9);
    expect(p.getPixel(5, 5)).toBe(0); expect(p.getPixel(4, 6)).toBe(0);
  });
  test('frameRect outlines the inside', () => {
    const p = mk(); p.foreIndex(7); p.frameRect(rect(0, 0, 4, 4));
    expect(p.getPixel(3, 0)).toBe(7); expect(p.getPixel(0, 3)).toBe(7); expect(p.getPixel(1, 1)).toBe(0);
  });
  test('2x2 pen line paints below-right of each point', () => {
    const p = mk(); p.foreIndex(5); p.penSize(2, 2); p.moveTo(1, 1); p.lineTo(4, 1);
    expect(p.getPixel(5, 2)).toBe(5); expect(p.getPixel(6, 1)).toBe(0); expect(p.getPixel(1, 3)).toBe(0);
  });
  test('rgbForeColor snaps 16-bit colour to the clut', () => {
    const p = mk(); p.rgbForeColor(0xbbbb, 0xbbbb, 0xbbbb); p.setCPixel(0, 0, -1);
    expect(p.getPixel(0, 0)).toBe(0xbb);
  });
  test('invertRect flips index bits', () => {
    const p = mk(); p.foreIndex(0x0f); p.paintRect(rect(0, 0, 2, 2)); p.invertRect(rect(0, 0, 1, 1));
    expect(p.getPixel(0, 0)).toBe(0xf0); expect(p.getPixel(1, 1)).toBe(0x0f);
  });
  test('transparent copyBits skips the back colour', () => {
    const p = mk(); p.foreIndex(3); p.paintRect(rect(0, 0, 2, 1));
    const src = { width: 2, height: 1, rgba: new Uint8ClampedArray([200, 200, 200, 255, 40, 40, 40, 255]) };
    p.backIndex(200); p.copyBits(src, rect(0, 0, 2, 1), rect(0, 0, 2, 1), 'transparent');
    expect(p.getPixel(0, 0)).toBe(3); expect(p.getPixel(1, 0)).toBe(40);
  });
  test('clip rect limits drawing', () => {
    const p = mk(); p.clip = rect(0, 0, 2, 2); p.foreIndex(1); p.paintRect(rect(0, 0, 10, 10));
    expect(p.getPixel(1, 1)).toBe(1); expect(p.getPixel(2, 2)).toBe(0);
  });
});
