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
    expect(p.getPixel(3, 3)).toBe(7); expect(p.getPixel(4, 0)).toBe(0); expect(p.getPixel(0, 4)).toBe(0);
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

const palNo201 = pal.filter((_, i) => i !== 201);
describe('Port (review fixes)', () => {
  test('transparent skips off-CLUT source that snaps to the back index', () => {
    const p = new Port(4, 1, new Clut(palNo201));
    p.foreIndex(3); p.paintRect(rect(0, 0, 2, 1));
    p.rgbBackColor(0xc9c9, 0xc9c9, 0xc9c9);
    const src = { width: 2, height: 1, rgba: new Uint8ClampedArray([201, 201, 201, 255, 40, 40, 40, 255]) };
    p.copyBits(src, rect(0, 0, 2, 1), rect(0, 0, 2, 1), 'transparent');
    expect(p.getPixel(0, 0)).toBe(3); expect(p.getPixel(1, 0)).toBe(40);
  });
  test('copy snaps an off-CLUT colour to the nearest index', () => {
    const p = new Port(2, 1, new Clut(palNo201));
    const src = { width: 1, height: 1, rgba: new Uint8ClampedArray([201, 201, 201, 255]) };
    p.copyBits(src, rect(0, 0, 1, 1), rect(0, 0, 1, 1), 'copy');
    expect([200, 202]).toContain(p.getPixel(0, 0));
  });
  test('or writes fore where source is black only', () => {
    const p = mk(); p.foreIndex(6); p.paintRect(rect(0, 0, 2, 1)); p.foreIndex(9);
    const src = { width: 2, height: 1, rgba: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]) };
    p.copyBits(src, rect(0, 0, 2, 1), rect(0, 0, 2, 1), 'or');
    expect(p.getPixel(0, 0)).toBe(9); expect(p.getPixel(1, 0)).toBe(6);
  });
  test('copyBits scales 2x1 to 4x2 nearest-neighbour', () => {
    const p = mk();
    const src = { width: 2, height: 1, rgba: new Uint8ClampedArray([10, 10, 10, 255, 20, 20, 20, 255]) };
    p.copyBits(src, rect(0, 0, 2, 1), rect(0, 0, 4, 2), 'copy');
    for (let y = 0; y < 2; y++) {
      expect([0, 1, 2, 3].map(x => p.getPixel(x, y))).toEqual([10, 10, 20, 20]);
    }
    expect(p.getPixel(4, 0)).toBe(0); expect(p.getPixel(0, 2)).toBe(0);
  });
  test('origin offsets drawing; clip is in local coordinates', () => {
    const p = mk(); p.origin = { x: 5, y: 5 }; p.clip = rect(0, 0, 2, 2); p.foreIndex(4);
    p.paintRect(rect(0, 0, 10, 10));
    p.origin = { x: 0, y: 0 }; p.clip = null;
    expect(p.getPixel(5, 5)).toBe(4); expect(p.getPixel(6, 6)).toBe(4);
    expect(p.getPixel(7, 7)).toBe(0); expect(p.getPixel(4, 4)).toBe(0);
  });
  test('eraseRect uses the back colour', () => {
    const p = mk(); p.foreIndex(1); p.paintRect(rect(0, 0, 4, 4)); p.backIndex(8); p.eraseRect(rect(1, 1, 3, 3));
    expect(p.getPixel(1, 1)).toBe(8); expect(p.getPixel(0, 0)).toBe(1); expect(p.getPixel(3, 3)).toBe(1);
  });
  const dump = (p: Port, w: number, h: number) =>
    Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => p.getPixel(x, y) === 1));
  test('frameRoundRect 1x1 pen: outline is 8-connected', () => {
    const p = new Port(40, 24, new Clut(pal)); p.foreIndex(1); p.frameRoundRect(rect(0, 0, 40, 24), 16, 16);
    const g = dump(p, 40, 24);
    const pts: [number, number][] = [];
    g.forEach((row, y) => row.forEach((v, x) => v && pts.push([x, y])));
    // every painted pixel has at least two 8-neighbours (a closed curve has no dead ends/gaps)
    for (const [x, y] of pts) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && g[y + dy]?.[x + dx]) n++;
      expect(n, `pixel ${x},${y}`).toBeGreaterThanOrEqual(2);
    }
    // single connected component
    const seen = new Set<string>(); const st = [pts[0]!];
    while (st.length) {
      const [x, y] = st.pop()!; const k = `${x},${y}`; if (seen.has(k)) continue; seen.add(k);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g[y + dy]?.[x + dx] && !seen.has(`${x + dx},${y + dy}`)) st.push([x + dx, y + dy]);
    }
    expect(seen.size).toBe(pts.length);
    // no pixel of the frame in the interior
    expect(g[12]![20]).toBe(false);
  });
  test('frameRoundRect 3x3 pen: each row span is contiguous and the interior is empty', () => {
    const p = new Port(40, 24, new Clut(pal)); p.foreIndex(1); p.penSize(3, 3); p.frameRoundRect(rect(0, 0, 40, 24), 16, 16);
    const g = dump(p, 40, 24);
    for (let y = 0; y < 24; y++) {
      const left = g[y]!.slice(0, 20); const first = left.indexOf(true);
      expect(first, `row ${y}`).toBeGreaterThanOrEqual(0);
      const runEnd = left.indexOf(false, first);
      const lastTrue = left.lastIndexOf(true);
      expect(runEnd === -1 || runEnd > lastTrue, `row ${y} has a gap`).toBe(true);
    }
    expect(g[12]![5]).toBe(false); expect(g[12]![2]).toBe(true);
  });
});

test('hiliteRect swaps the back colour and the hilite colour, leaves the rest', () => {
  const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);
  const p = new Port(3, 1, new Clut(pal));
  p.backIndex(0); p.setCPixel(0, 0, 0); p.setCPixel(1, 0, 7); p.setCPixel(2, 0, 9);
  p.hiliteRect(rect(0, 0, 3, 1), 7);
  expect([p.getPixel(0, 0), p.getPixel(1, 0), p.getPixel(2, 0)]).toEqual([7, 0, 9]);
});

test('paintOval fills a 12x12 circle: full middle rows, cut corners; frameOval leaves the inside', () => {
  const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);
  const p = new Port(12, 12, new Clut(pal));
  p.foreIndex(1); p.paintOval(rect(0, 0, 12, 12));
  expect(p.getPixel(0, 0)).toBe(0); expect(p.getPixel(0, 6)).toBe(1); expect(p.getPixel(6, 0)).toBe(1); expect(p.getPixel(11, 11)).toBe(0);
  const q = new Port(12, 12, new Clut(pal));
  q.foreIndex(1); q.frameOval(rect(0, 0, 12, 12));
  expect(q.getPixel(6, 6)).toBe(0); expect(q.getPixel(0, 6)).toBe(1); expect(q.getPixel(0, 0)).toBe(0);
});
