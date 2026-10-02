// QuickDraw text: TextFont/TextSize/TextFace, DrawString, StringWidth, GetFontInfo
// (Inside Macintosh: Text, "QuickDraw Text"). Bitmap fonts draw from their NFNT strike in
// srcOr; the system font (Charcoal, anti-aliased by Mac OS 8.6) draws from glyph sets captured
// from the Mac itself (tools/glyphcap, $DEC/src/main.c DEV_GLYPH_SHEET).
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
  const sets = (): SmoothSet[] => port.smoothSet?.(st.family, st.size) ?? [];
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
      const fore = port.clut.rgb(port.foreColorIndex()), back = port.clut.rgb(port.backColorIndex());
      const exact = ss.find(x => same(x.meta.fg, fore) && same(x.meta.bg, back));
      for (const c of bytes) {
        const k = String(c);
        const own = exact?.meta.glyphs[k];
        const src = own ? exact! : ss.find(x => x.meta.glyphs[k]);
        const g = src?.meta.glyphs[k];
        if (!src || !g) continue;
        const { x: penX, y: baseline } = port.penPos();
        if (g.w > 0) for (const dx of passes) {
          if (own) blitCaptured(port, src, g, penX + dx, baseline);
          else blendCoverage(port, src, g, penX + dx, baseline, fore, back);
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

// The captured pixels are the Mac's own output for this colour pair; copyBits skips the
// alpha-0 pixels around the ink (its existing source-mask behaviour, used for cicns too).
function blitCaptured(port: Port, s: SmoothSet, g: SmoothGlyph, penX: number, baseline: number) {
  const left = penX + g.dx, top = baseline + g.dy;
  port.copyBits(s.atlas, { left: g.x, top: 0, right: g.x + g.w, bottom: g.h },
    { left, top, right: left + g.w, bottom: top + g.h }, 'copy');
}

// Approximation for a colour pair that was not captured: read each captured pixel as coverage
// between that set's bg and fg, blend fore over back, and snap to the CLUT.
function blendCoverage(port: Port, s: SmoothSet, g: SmoothGlyph, penX: number, baseline: number, fore: RGB, back: RGB) {
  const lf = lum(s.meta.fg), lb = lum(s.meta.bg), a = s.atlas;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const o = (y * a.width + g.x + x) * 4;
    if (a.rgba[o + 3] === 0) continue;
    const t = lb === lf ? 1 : Math.min(1, Math.max(0, (lb - lum(a.rgba, o)) / (lb - lf)));
    if (t === 0) continue;
    const c = [0, 1, 2].map(k => Math.round(back[k]! + t * (fore[k]! - back[k]!))) as RGB;
    port.setCPixel(penX + g.dx + x, baseline + g.dy + y, port.clut.index(c));
  }
}
