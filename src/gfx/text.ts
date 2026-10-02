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
  const strikes = new Map<string, boolean>();
  const hasStrike = (): boolean => {
    const k = `${st.family}-${st.size}`;
    let v = strikes.get(k);
    if (v === undefined) { try { fonts(st.family, st.size); v = true; } catch { v = false; } strikes.set(k, v); }
    return v;
  };
  const exactSet = (ss: SmoothSet[]): SmoothSet | undefined => {
    const fore = port.clut.rgb(port.foreColorIndex()), back = port.clut.rgb(port.backColorIndex());
    return ss.find(x => same(x.meta.fg, fore) && same(x.meta.bg, back));
  };
  // Captured sets for the current font. A family with a bitmap strike (Chicago) draws smoothed
  // only for a captured (fore, back) pair and falls back to its strike otherwise; a family with
  // no strike (Charcoal) always draws from its captures.
  const sets = (): SmoothSet[] => {
    const ss = port.smoothSet?.(st.family, st.size) ?? [];
    return ss.length && (exactSet(ss) || !hasStrike()) ? ss : [];
  };
  port.textFont = f => { st.family = f; };
  port.textSize = n => { st.size = n; };
  port.textFace = f => { st.face = f; };

  port.fontInfo = () => {
    const ss = sets(), s = exactSet(ss) ?? ss[0];
    const m = s ? s.meta : fonts(st.family, st.size).meta;
    return { ascent: m.ascent, descent: m.descent, leading: m.leading, widMax: m.widMax };
  };

  // Advance of byte c; null for a captured family with no capture of c (chars below 0x20).
  const advances = (bytes: number[]): number[] => {
    const ss = sets();
    if (ss.length) return bytes.map(c => (ss.find(s => s.meta.glyphs[String(c)])?.meta.glyphs[String(c)]?.advance ?? 0) + bold());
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
      const exact = exactSet(ss);
      // The measured blend table for this fore colour, read through the black-on-white set's
      // coverage levels (all 15 survive there; other pairs merge levels).
      const rows = port.smoothBlend?.(fore);
      const cov = rows && ss.find(x => same(x.meta.fg, [0, 0, 0]) && same(x.meta.bg, [255, 255, 255]));
      for (const c of bytes) {
        const k = String(c);
        const cg = cov?.meta.glyphs[k];
        if (cov && cg) {
          const { x: penX, y: baseline } = port.penPos();
          if (cg.w > 0) for (const dx of passes) compositeTable(port, cov, cg, penX + dx, baseline, rows!);
          port.move(cg.advance + bold(), 0);
          continue;
        }
        const own = exact?.meta.glyphs[k];
        const src = own ? exact! : ss.find(x => x.meta.glyphs[k]);
        const g = src?.meta.glyphs[k];
        if (!src || !g) continue;
        const { x: penX, y: baseline } = port.penPos();
        if (g.w > 0) for (const dx of passes) composite(port, src, g, penX + dx, baseline, fore, !!own);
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
function compositeTable(port: Port, s: SmoothSet, g: SmoothGlyph, penX: number, baseline: number, rows: number[][]) {
  const a = s.atlas;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const o = (y * a.width + g.x + x) * 4;
    if (a.rgba[o + 3] === 0) continue;
    const level = Math.round((255 - a.rgba[o]!) / 17);
    if (level === 0) continue;
    const px = penX + g.dx + x, py = baseline + g.dy + y;
    const r = rows[port.getPixel(px, py)];
    if (r) port.setCPixel(px, py, r[level]!);
  }
}

// Fallback for a fore colour the blend table lacks.
// Smoothed glyphs composite onto what is already drawn, one glyph (and bold pass) at a time:
// each captured pixel is read as coverage c between its set's bg and fg, and the destination
// pixel becomes dest*(1-c) + fore*c, snapped to the CLUT. Where glyphs overlap this gives
// 1-(1-a)(1-b), which is what the Mac drew: in the original picker, "Erythea Campaign" r (85)
// under y (221) at (320,348) is palette 71 (screen 105); summing coverage would give 47 (79),
// last-writer 221 (231). On untouched back colour with the exact captured pair the captured
// pixel is written as is (the blend of quantised coverage can miss it by one CLUT entry).
function composite(port: Port, s: SmoothSet, g: SmoothGlyph, penX: number, baseline: number, fore: RGB, exact: boolean) {
  const lf = lum(s.meta.fg), lb = lum(s.meta.bg), a = s.atlas, clut = port.clut;
  const back = port.backColorIndex();
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const o = (y * a.width + g.x + x) * 4;
    if (a.rgba[o + 3] === 0) continue;
    const px = penX + g.dx + x, py = baseline + g.dy + y;
    const dest = port.getPixel(px, py);
    if (exact && dest === back) {
      port.setCPixel(px, py, clut.index([a.rgba[o]!, a.rgba[o + 1]!, a.rgba[o + 2]!]));
      continue;
    }
    const c = lb === lf ? 1 : Math.min(1, Math.max(0, (lb - lum(a.rgba, o)) / (lb - lf)));
    if (c === 0) continue;
    const d = clut.rgb(dest);
    port.setCPixel(px, py, clut.index([0, 1, 2].map(k => Math.round(d[k]! + c * (fore[k]! - d[k]!))) as RGB));
  }
}
