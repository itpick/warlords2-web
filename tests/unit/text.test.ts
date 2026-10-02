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
    port.smoothBlend = assets.blend;
    port.textFont('Charcoal'); port.textSize(12); port.textFace(0);
    return port;
  };
  const diff = (port: Port, fixture: string, mask: [number, number][] = []) => {
    const f = loadPng(fixture); let bad = 0;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      if (mask.some(([mx, my]) => mx === x && my === y)) continue;
      const c = clut.rgb(port.getPixel(x, y)).map(v => lut[v]!) as RGB;
      const o = (y * f.width + x) * 4;
      if (c.some((v, k) => Math.abs(v - f.rgba[o + k]!) > 2)) bad++;
    }
    return bad;
  };
  test('all six picker list rows match the original (overlapping glyphs composite)', () => {
    // fixture: original picker (306,324)-(440,432); pens at x 308, baselines 337 + 18k.
    // "Erythea Campaign" r/y overlap at (320,348) and "Isles of Sorcery" at (398,402) are 105.
    const port = mk(134, 108);
    port.rgbBackColor(0xffff, 0xffff, 0xffff); port.eraseRect({ left: 0, top: 0, right: 134, bottom: 108 });
    port.rgbForeColor(0, 0, 0);
    ['Dragon Realms', 'Erythea Campaign', 'Hadesha Campaign', 'Isladia Campaign', 'Isles of Sorcery', 'Tutoria']
      .forEach((t, k) => { port.moveTo(2, 13 + 18 * k); port.drawString(t); });
    // the selected row is hilited after drawing: its white pixels become the highlight colour
    const white = port.backColorIndex(), hi = clut.index([204, 204, 255]);
    for (let y = 72; y < 90; y++) for (let x = 0; x < 134; x++) if (port.getPixel(x, y) === white) port.setCPixel(x, y, hi);
    // the mouse cursor (arrow at shot (359,411)) covers local x 53-65, y 87-107; no text ink there
    const cursor: [number, number][] = [];
    for (let y = 87; y < 108; y++) for (let x = 53; x < 66; x++) cursor.push([x, y]);
    expect(diff(port, 'tests/fixtures/orig-picker-list.png', cursor)).toBe(0);
  });
  test('smoothed bold is never lighter than plain', () => {
    // one glyph at a time from the same pen (bold advances +1, so whole strings drift apart)
    let lighter = 0, darker = 0;
    const l = (q: Port, x: number, y: number) => { const c = clut.rgb(q.getPixel(x, y)); return c[0] * 30 + c[1] * 59 + c[2] * 11; };
    for (const ch of 'AVWfjrvy0/EaCmpig') {
      const draw = (face: number) => {
        const port = mk(30, 20);
        port.rgbBackColor(0xffff, 0xffff, 0xffff); port.eraseRect({ left: 0, top: 0, right: 30, bottom: 20 });
        port.rgbForeColor(0, 0, 0); port.textFace(face); port.moveTo(8, 15); port.drawString(ch);
        return port;
      };
      const plain = draw(0), bold = draw(1);
      for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) {
        if (l(bold, x, y) > l(plain, x, y)) lighter++;
        if (l(bold, x, y) < l(plain, x, y)) darker++;
      }
    }
    expect(lighter).toBe(0);
    expect(darker).toBeGreaterThan(50);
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

describe('smoothed-text blend table', () => {
  const assets = loadAssetsFs('assets');
  test('is the measured Mac result, not the nearest colour to the linear blend', () => {
    const rows = assets.blend([0, 0, 0])!;
    const dddd = assets.pal.findIndex(c => c[0] === 0xdd && c[1] === 0xdd && c[2] === 0xdd);
    expect(assets.pal[rows[dddd]![3]!]).toEqual([183, 183, 183]);   // linear: 176.8 -> 171
    expect(rows[dddd]![0]).toBe(dddd);
    expect(assets.pal[rows[dddd]![15]!]).toEqual([0, 0, 0]);
    expect(assets.blend([1, 2, 3])).toBeUndefined();
  });
});
