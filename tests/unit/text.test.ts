import { describe, expect, test } from 'vitest';
import { Clut, displayLut, type RGB } from '../../src/gfx/clut';
import { Port } from '../../src/gfx/port';
import { attachFonts } from '../../src/gfx/text';
import { toMacRoman } from '../../src/gfx/macroman';
import { loadAssetsFs, loadFontFs, loadPng } from '../util/loadpng';

const pal = Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]);

describe('text', () => {
  const p = new Port(200, 40, new Clut(pal));
  attachFonts(p, (fam, size) => loadFontFs('assets/fonts', fam, size));
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);

  test('stringWidth sums advances', () => {
    expect(p.stringWidth(' ')).toBe(4);
    expect(p.stringWidth('  ')).toBe(8);
  });
  test('bold adds one pixel per glyph', () => {
    const plain = p.stringWidth('Begin Game');
    p.textFace(1); expect(p.stringWidth('Begin Game')).toBe(plain + 10); p.textFace(0);
  });
  test('drawString advances the pen and inks pixels', () => {
    p.foreIndex(0); p.backIndex(255); p.moveTo(2, 20); p.drawString('A');
    let ink = 0; for (let y = 0; y < 40; y++) for (let x = 0; x < 20; x++) if (p.getPixel(x, y) === 0) ink++;
    expect(ink).toBeGreaterThan(5);
    expect(p.penPos()).toEqual({ x: 2 + p.stringWidth('A'), y: 20 });
  });
  test('characters without a glyph use the missing glyph', () => {
    const missing = loadFontFs('assets/fonts', 'Chicago', 12).meta.missing.advance;
    expect(p.stringWidth('\u0001')).toBe(missing);   // in range, no glyph (0xFFFF entry)
  });
  test('fontInfo reports the strike metrics', () => {
    expect(p.fontInfo()).toEqual({ ascent: 12, descent: 3, leading: 1, widMax: 16 });
  });
});

describe('macroman', () => {
  test('maps ASCII and the high half', () => {
    expect(toMacRoman('A…“”é')).toEqual([0x41, 0xc9, 0xd2, 0xd3, 0x8e]);
  });
});

// The captured smoothed system font must reproduce the original's pixels (screen = gamma(palette)).
describe('smoothed Charcoal', () => {
  const assets = loadAssetsFs('assets');
  const clut = new Clut(assets.pal);
  const lut = displayLut();
  const mk = (w: number, h: number) => {
    const port = new Port(w, h, clut);
    attachFonts(port, assets.font);
    port.smoothSet = assets.smooth;
    port.textFont('Charcoal'); port.textSize(12); port.textFace(0);
    return port;
  };
  const diff = (port: Port, fixture: string) => {
    const f = loadPng(fixture); let bad = 0;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      const c = clut.rgb(port.getPixel(x, y)).map(v => lut[v]!) as RGB;
      const o = (y * f.width + x) * 4;
      if (c.some((v, k) => Math.abs(v - f.rgba[o + k]!) > 2)) bad++;
    }
    return bad;
  };
  test('picker list row matches the original', () => {
    // fixture: original picker (306,324)-(410,342), pen at (308,337)
    const port = mk(104, 18);
    port.rgbBackColor(0xffff, 0xffff, 0xffff); port.eraseRect({ left: 0, top: 0, right: 104, bottom: 18 });
    port.rgbForeColor(0, 0, 0); port.moveTo(2, 13); port.drawString('Dragon Realms');
    expect(diff(port, 'tests/fixtures/orig-picker-dragon-realms.png')).toBe(0);
  });
  test('menu bar titles (enabled and disabled) match the original', () => {
    // fixture: original menu bar (30,1)-(110,18); pens at (43,14) and (78,14)
    const port = mk(80, 17);
    port.rgbBackColor(0xdddd, 0xdddd, 0xdddd); port.eraseRect({ left: 0, top: 0, right: 80, bottom: 17 });
    port.rgbForeColor(0, 0, 0); port.moveTo(13, 13); port.drawString('File');
    port.rgbForeColor(0x7777, 0x7777, 0x7777); port.moveTo(48, 13); port.drawString('Edit');
    expect(diff(port, 'tests/fixtures/orig-menubar-file-edit.png')).toBe(0);
  });
  test('metrics and widths come from the captured set', () => {
    const port = mk(10, 10);
    expect(port.fontInfo()).toEqual({ ascent: 12, descent: 3, leading: 1, widMax: 16 });
    expect(port.stringWidth(' ')).toBe(3);
  });
  test('an uncaptured colour pair blends the coverage of a captured set', () => {
    const port = mk(30, 20);
    port.rgbBackColor(0xffff, 0xffff, 0xffff); port.eraseRect({ left: 0, top: 0, right: 30, bottom: 20 });
    port.rgbForeColor(0xdddd, 0, 0); port.moveTo(4, 15); port.drawString('A');
    const fore = clut.index([0xdd, 0, 0]);
    let solid = 0; for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) if (port.getPixel(x, y) === fore) solid++;
    expect(solid).toBeGreaterThan(5);
  });
});
