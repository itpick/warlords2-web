import { describe, expect, test } from 'vitest';
import { setupHarness } from '../util/harness';
import {
  drawT3DButton, drawT3DCluster, drawT3DRadio, drawT3DCheckBox, drawT3DPopup, drawSunkenText, drawDefaultRing,
  drawPaletteArt, drawT3DButtonDisabled, frameT3DOutline,
} from '../../src/gfx/controls';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { Port } from '../../src/gfx/port';
import { Clut } from '../../src/gfx/clut';

describe('3D controls vs the original (Game Setup, View 3024)', () => {
  const h = setupHarness('setup');  // Port at the setup window, marble drawn, fonts attached
  // ≤0.5% differing pixels; on failure the three crops are written to tests/out/ for inspection.
  const check = (name: string, r: Rect) => {
    const d = h.diff(r);
    if (d > 0.005 || process.env.DUMP) h.dump(name, r);
    if (process.env.DUMP) console.log(name, d);
    expect(d).toBeLessThanOrEqual(0.005);
  };

  test('More Choices button', () => {
    const r = rect(13, 252, 13 + 132, 252 + 21);
    drawT3DButton(h.port, r, h.str(3010, 21, 'More Choices'));   // main.c:7600 ViewString(s, 3010, 21, ...)
    check('more-choices', r);
  });
  test('Side to play cluster frame and title', () => {
    const r = rect(9, 48, 9 + 162, 48 + 166);
    drawT3DCluster(h.port, r, h.str(3020, 11, 'Side to play'));  // main.c:7547 STR# 3020 #11
    check('side-cluster', rect(r.left, r.top, r.right, r.top + 20));
  });
  test('Computer level radio, on and off', () => {
    drawT3DRadio(h.port, 179 + 14, 48 + 20, true);
    drawT3DRadio(h.port, 179 + 14, 48 + 37, false);
    check('radios', rect(179 + 14, 48 + 20, 179 + 30, 48 + 53));
  });
  test('Options popup', () => {
    drawT3DPopup(h.port, 179 + 16, 132 + 20, 'Beginner');
    check('popup', rect(195, 152, 195 + 132, 152 + 19));
  });
  test('I am the Greatest checkbox (off)', () => {
    drawT3DCheckBox(h.port, 179 + 14, 132 + 80, false);
    check('checkbox', rect(193, 212, 193 + 16, 212 + 16));
  });
  test('Begin Game with default ring', () => {
    const r = rect(204, 248, 204 + 140, 248 + 29);
    drawDefaultRing(h.port, r);
    drawT3DButton(h.port, rect(208, 252, 340, 273), h.str(3010, 11, 'Begin Game'));  // main.c:7603
    check('begin-game', r);
  });
  test('Title "Game setup" sunken Illuria 36', () => {
    const r = rect(0, 8, 353, 48);
    drawSunkenText(h.port, r, h.str(3010, 20, 'Game setup'), 'Illuria', 36, 1);   // main.c:7544
    check('title', r);
  });
});

describe('control primitives', () => {
  const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);
  test('drawPaletteArt skips -1 and writes palette indices', () => {
    const p = new Port(4, 4, new Clut(pal));
    p.foreIndex(9); p.paintRect(rect(0, 0, 4, 4));
    drawPaletteArt(p, [[-1, 5], [7, -1]], 1, 1);
    expect([p.getPixel(1, 1), p.getPixel(2, 1), p.getPixel(1, 2), p.getPixel(2, 2)]).toEqual([9, 5, 7, 9]);
  });
  test('frameT3DOutline cuts the corners', () => {
    const p = new Port(10, 8, new Clut(pal));
    p.foreIndex(1); frameT3DOutline(p, 0, 0, 10, 8);
    const row = (y: number) => Array.from({ length: 10 }, (_, x) => p.getPixel(x, y)).join('');
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(row)).toEqual([
      '0001111000', '0110000110', '0100000010', '1000000001',
      '1000000001', '0100000010', '0110000110', '0001111000']);
  });
  test('disabled button draws a 0x5555 outline and flat 0xCCCC face', () => {
    const h = setupHarness('setup');
    drawT3DButtonDisabled(h.port, rect(10, 10, 90, 31), 'Set Addresses');
    const c = (x: number, y: number) => h.port.clut.rgb(h.port.getPixel(x, y));
    expect(c(13, 10)).toEqual([0x55, 0x55, 0x55]);
    expect(c(20, 20)).toEqual([0xcc, 0xcc, 0xcc]);
  });
});

describe('3D buttons vs the original (scenario picker, View 3000)', () => {
  const h = setupHarness('picker');
  test('Use Random Map… and Use Selected Scenario labels use the same smoothed Chicago', () => {
    const rand = rect(15, 292, 187, 312), star = rect(15, 325, 187, 345);   // main.c:6427-6436
    drawT3DButton(h.port, rand, h.str(3000, 3, 'Use Random Map…'));
    drawT3DButton(h.port, star, h.str(3000, 2, 'Use Selected Scenario'));
    for (const [name, r] of [['picker-rand', rand], ['picker-star', star]] as const) {
      const d = h.diff(r);
      if (d > 0.005 || process.env.DUMP) h.dump(name, r);
      if (process.env.DUMP) console.log(name, d);
      expect(d).toBeLessThanOrEqual(0.005);
    }
  });
});
