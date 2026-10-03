// QuickDraw text: TextFont/TextSize/TextFace, DrawString, StringWidth, GetFontInfo
// (Inside Macintosh: Text, "QuickDraw Text"). Bitmap fonts draw from their NFNT strike in
// srcOr; fonts Mac OS 8.6 anti-aliases (the system font Charcoal, and Chicago 12 through its
// TrueType outline) draw from glyph sets captured from the Mac itself (tools/glyphcap, $DEC/src/main.c DEV_GLYPH_SHEET).
import type { Port } from './port';
import type { FontData, Glyph, SmoothGlyph, SmoothSet } from '../data/assets';
import type { RGB } from './clut';
import { toMacRoman } from './macroman';

type FontSource = (family: string, size: number) => FontData;
type FontInfo = { ascent: number; descent: number; leading: number; widMax: number };

declare module './port' {
  interface Port {
    textFont(f: string): void; textSize(n: number): void; textFace(f: number): void;
    drawString(s: string): void; stringWidth(s: string): number;
    fontInfo(): FontInfo;
  }
}

export class TextState { family = 'Chicago'; size = 12; face = 0; /* 0 plain, 1 bold */ }

const same = (a: RGB, b: RGB) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const lum = (c: RGB | Uint8ClampedArray, o = 0) => c[o]! * 30 + c[o + 1]! * 59 + c[o + 2]! * 11;

/** Strike glyph for byte c: chars outside firstChar..lastChar, or in range with no glyph
 *  (0xFFFF offset/width entry), draw the font's missing glyph (entry lastChar + 1). */
function strikeGlyph(f: FontData, c: number): Glyph {
  const m = f.meta;
  return (c >= m.firstChar && c <= m.lastChar && m.glyphs[String(c)]) || m.missing;
}

export function attachFonts(port: Port, fonts: FontSource) {
  const st = new TextState();
  const bold = () => (st.face & 1 ? 1 : 0);
  // Captured sets for the current font, the black-on-white set first (its pixels keep all 15
  // coverage levels; other pairs merge levels). A (family, size) with captures (Charcoal 12,
  // Chicago 12: Mac OS 8.6 smooths both) always draws smoothed, whatever the colours; others
  // draw from their bitmap strike.
  const sets = (): SmoothSet[] => {
    const ss = port.smoothSet?.(st.family, st.size) ?? [];
    const cov = ss.find(x => same(x.meta.fg, [0, 0, 0]) && same(x.meta.bg, [255, 255, 255]));
    return cov ? [cov, ...ss.filter(x => x !== cov)] : ss;
  };
  const smoothGlyph = (ss: SmoothSet[], c: number) => {
    const k = String(c), src = ss.find(x => x.meta.glyphs[k]);
    return src ? { src, g: src.meta.glyphs[k]! } : undefined;
  };
  port.textFont = f => { st.family = f; };
  port.textSize = n => { st.size = n; };
  port.textFace = f => { st.face = f; };

  port.fontInfo = () => {
    const s = sets()[0];
    const m = s ? s.meta : fonts(st.family, st.size).meta;
    return { ascent: m.ascent, descent: m.descent, leading: m.leading, widMax: m.widMax };
  };

  // Advance of byte c; null for a captured family with no capture of c (chars below 0x20).
  const advances = (bytes: number[]): number[] => {
    const ss = sets();
    if (ss.length) return bytes.map(c => (smoothGlyph(ss, c)?.g.advance ?? 0) + bold());
    const f = fonts(st.family, st.size);
    return bytes.map(c => strikeGlyph(f, c).advance + bold());
  };

  port.stringWidth = s => advances(toMacRoman(s)).reduce((a, b) => a + b, 0);

  port.drawString = s => {
    const bytes = toMacRoman(s);
    const ss = sets();
    const passes = bold() ? [0, 1] : [0];
    if (ss.length) {
      const fore = port.clut.rgb(port.foreColorIndex());
      const rows = port.smoothBlend?.(fore);   // the measured blend for this fore, if any
      if (!rows) warnBlendMiss(fore);
      for (const c of bytes) {
        const sg = smoothGlyph(ss, c);
        if (!sg) continue;
        const { src, g } = sg;
        const { x: penX, y: baseline } = port.penPos();
        if (g.w > 0) for (const dx of passes) {
          if (rows) compositeTable(port, src, g, penX + dx, baseline, rows);
          else composite(port, src, g, penX + dx, baseline, fore);
        }
        port.move(g.advance + bold(), 0);
      }
      return;
    }
    const f = fonts(st.family, st.size), m = f.meta;
    for (const c of bytes) {
      const g = strikeGlyph(f, c);
      const { x: penX, y: baseline } = port.penPos();
      for (const dx of passes) {
        const left = penX + g.offset + dx, top = baseline - m.ascent;
        port.copyBits(f.strike, { left: g.x, top: 0, right: g.x + g.w, bottom: m.fRectHeight },
          { left, top, right: left + g.w, bottom: top + m.fRectHeight }, 'or');
      }
      port.move(g.advance + bold(), 0);
    }
  };
}

// The Mac draws a smoothed pixel of coverage level L (0..15) in fore F over destination entry D
// as a fixed pltt entry, measured for every D and L (tools/glyphcap/blend.py): it is not the
// nearest colour to the linear blend (black at level 3 over 0xDDDD is 183, linear 176.8 -> 171),
// and the table reproduces all 102 (fore, dest, level) cases seen in the Chicago captures and in
// the original's Game Setup buttons. Glyphs still composite one at a time onto what is drawn.
function coverage(s: SmoothSet, px: Uint8ClampedArray, o: number): number {
  const lf = lum(s.meta.fg), lb = lum(s.meta.bg);
  return lb === lf ? 1 : Math.min(1, Math.max(0, (lb - lum(px, o)) / (lb - lf)));
}
function compositeTable(port: Port, s: SmoothSet, g: SmoothGlyph, penX: number, baseline: number, rows: number[][]) {
  const a = s.atlas;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const o = (y * a.width + g.x + x) * 4;
    if (a.rgba[o + 3] === 0) continue;
    const level = Math.round(coverage(s, a.rgba, o) * 15);
    if (level === 0) continue;
    const px = penX + g.dx + x, py = baseline + g.dy + y;
    const r = rows[port.getPixel(px, py)];
    if (r) port.setCPixel(px, py, r[level]!);
  }
}

// Fallback for a fore colour the blend table lacks: each captured pixel is read as coverage c
// between its set's bg and fg, and the destination pixel becomes dest*(1-c) + fore*c, snapped to
// the CLUT. Glyphs composite onto what is already drawn one at a time, which is what the Mac
// does where glyphs overlap: in the original picker, "Erythea Campaign" r (85) under y (221) at
// (320,348) is palette 71 (screen 105); summing coverage would give 47 (79), last-writer 221
// (231). Linear blending misses the Mac by one CLUT entry on some pixels; add the fore colour
// to the blend table (tools/glyphcap, DEV_GLYPH_SHEET 3) for exact results.
function composite(port: Port, s: SmoothSet, g: SmoothGlyph, penX: number, baseline: number, fore: RGB) {
  const a = s.atlas, clut = port.clut;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const o = (y * a.width + g.x + x) * 4;
    if (a.rgba[o + 3] === 0) continue;
    const px = penX + g.dx + x, py = baseline + g.dy + y;
    const c = coverage(s, a.rgba, o);
    if (c === 0) continue;
    const d = clut.rgb(port.getPixel(px, py));
    port.setCPixel(px, py, clut.index([0, 1, 2].map(k => Math.round(d[k]! + c * (fore[k]! - d[k]!))) as RGB));
  }
}

const warnedFores = new Set<number>();
/** A fore colour with no measured blend row draws through the linear fallback, which can be one
 *  CLUT entry off the Mac (tools/glyphcap README, "Blend table"): say so once per colour
 *  (development builds and tests only). */
function warnBlendMiss(c: readonly number[]) {
  if (!import.meta.env.DEV) return;
  const k = (c[0]! << 16) | (c[1]! << 8) | c[2]!;
  if (warnedFores.has(k)) return;
  warnedFores.add(k);
  console.warn('no measured blend for fore', c);
}

/** Forget which fore colours already warned (tests). */
export function resetBlendWarnings(): void { warnedFores.clear(); }
