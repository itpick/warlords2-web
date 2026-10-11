import { Bitmap, Rect, rect } from './bitmap';
import { Clut, type RGB } from './clut';
import type { SmoothSet } from '../data/assets';
export { rect } from './bitmap';
export type CopyMode = 'copy' | 'transparent' | 'or';

export class Port {
  readonly pixels: Uint8Array;
  origin = { x: 0, y: 0 };
  clip: Rect | null = null;
  private fore = 0xff;   // black is the last entry in a Mac CLUT; fixed by foreIndex/rgbForeColor
  private back = 0;
  private pen = { x: 0, y: 0, w: 1, h: 1 };
  pictures: (id: number) => Bitmap = () => { throw new Error('no picture source'); };
  /** 'cicn' colour icons (mask as alpha), for PlotCIcon. */
  cicons: (id: number) => Bitmap = () => { throw new Error('no cicn source'); };
  /** Captured smoothed glyph sets for a (family, size), one per colour pair; installed by the app. */
  smoothSet?: (family: string, size: number) => SmoothSet[];
  /** The Mac's measured smoothed-text blend for a fore colour: [dest index][level 0..15] -> index. */
  smoothBlend?: (fore: RGB) => number[][] | undefined;
  /** Debug sink (tests): drawSunkenText records each string with its view rect in screen coordinates. */
  debugText?: { rect: Rect; s: string }[];

  constructor(readonly width: number, readonly height: number, public clut: Clut) {
    this.pixels = new Uint8Array(width * height);
  }
  foreIndex(i: number) { this.fore = i; }
  backIndex(i: number) { this.back = i; }
  // RGBForeColor/RGBBackColor pick the entry through Color2Index (the inverse table), like QuickDraw
  rgbForeColor(r: number, g: number, b: number) { this.fore = this.clut.color2Index([r >> 8, g >> 8, b >> 8]); }
  rgbBackColor(r: number, g: number, b: number) { this.back = this.clut.color2Index([r >> 8, g >> 8, b >> 8]); }
  penSize(w: number, h: number) { this.pen.w = w; this.pen.h = h; }
  moveTo(x: number, y: number) { this.pen.x = x; this.pen.y = y; }
  move(dx: number, dy: number) { this.pen.x += dx; this.pen.y += dy; }
  penPos(): { x: number; y: number } { return { x: this.pen.x, y: this.pen.y }; }
  foreColorIndex(): number { return this.fore; }
  backColorIndex(): number { return this.back; }

  private put(lx: number, ly: number, i: number) {
    if (this.clip && (lx < this.clip.left || lx >= this.clip.right || ly < this.clip.top || ly >= this.clip.bottom)) return;
    const x = lx + this.origin.x, y = ly + this.origin.y;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.pixels[y * this.width + x] = i;
  }
  getPixel(lx: number, ly: number): number {
    return this.pixels[(ly + this.origin.y) * this.width + lx + this.origin.x] ?? 0;
  }
  setCPixel(x: number, y: number, index: number) { this.put(x, y, index < 0 ? this.fore : index); }

  paintRect(r: Rect) { for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) this.put(x, y, this.fore); }
  eraseRect(r: Rect) { for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) this.put(x, y, this.back); }
  invertRect(r: Rect) {
    for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) this.put(x, y, this.getPixel(x, y) ^ 0xff);
  }
  /** InvertRect with hilite mode (HiliteMode's hiliteBit cleared; Inside Macintosh: Imaging
   *  With QuickDraw, "Highlighting"): pixels of the back colour become `hilite`, pixels of
   *  `hilite` become the back colour, everything else is left alone. */
  hiliteRect(r: Rect, hilite: number) {
    for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) {
      const c = this.getPixel(x, y);
      if (c === this.back) this.put(x, y, hilite); else if (c === hilite) this.put(x, y, this.back);
    }
  }
  frameRect(r: Rect) {
    const { w, h } = this.pen;
    this.paintRect(rect(r.left, r.top, r.right, Math.min(r.bottom, r.top + h)));
    this.paintRect(rect(r.left, Math.max(r.top, r.bottom - h), r.right, r.bottom));
    this.paintRect(rect(r.left, r.top, Math.min(r.right, r.left + w), r.bottom));
    this.paintRect(rect(Math.max(r.left, r.right - w), r.top, r.right, r.bottom));
  }
  lineTo(x1: number, y1: number) {
    let x0 = this.pen.x, y0 = this.pen.y;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.paintRect(rect(x0, y0, x0 + this.pen.w, y0 + this.pen.h));
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    this.pen.x = x1; this.pen.y = y1;
  }
  // Oval-corner inset of a row `dy` rows from the nearest top/bottom edge (0 = edge row).
  private static cornerInset(ow: number, oh: number, dy: number): number {
    const rx = ow / 2, ry = oh / 2;
    if (rx <= 0 || ry <= 0 || dy >= ry) return 0;
    const t = (ry - dy - 0.5) / ry;
    return Math.round(rx - rx * Math.sqrt(Math.max(0, 1 - t * t)));
  }
  // QuickDraw framing: outer oval-corner region minus the region inset by the pen size.
  frameRoundRect(r: Rect, ow: number, oh: number) {
    const { w: pw, h: ph } = this.pen;
    const iow = Math.max(0, ow - 2 * pw), ioh = Math.max(0, oh - 2 * ph);
    const il0 = r.left + pw, ir0 = r.right - pw, it = r.top + ph, ib = r.bottom - ph;
    for (let y = r.top; y < r.bottom; y++) {
      const dy = Math.min(y - r.top, r.bottom - 1 - y);
      const ol = r.left + Port.cornerInset(ow, oh, dy), or = r.right - Port.cornerInset(ow, oh, dy);
      if (y < it || y >= ib || il0 >= ir0) { this.paintRect(rect(ol, y, or, y + 1)); continue; }
      const idy = Math.min(y - it, ib - 1 - y);
      const inset = Port.cornerInset(iow, ioh, idy);
      const il = Math.max(il0 + inset, ol + pw), ir = Math.min(ir0 - inset, or - pw);
      if (il >= ir) { this.paintRect(rect(ol, y, or, y + 1)); continue; }
      this.paintRect(rect(ol, y, il, y + 1));
      this.paintRect(rect(ir, y, or, y + 1));
    }
  }
  /** PaintRoundRect: paintOval's corner approximation over the rect's rounded shape — the
   *  fill twin of frameRoundRect (the Sound Volumes dialog's slider wells, main.c 20688). */
  paintRoundRect(r: Rect, ow: number, oh: number) {
    for (let y = r.top; y < r.bottom; y++) {
      const i = Port.cornerInset(ow, oh, Math.min(y - r.top, r.bottom - 1 - y));
      this.paintRect(rect(r.left + i, y, r.right - i, y + 1));
    }
  }
  /** PaintOval / FrameOval: a round rect whose corner oval is the whole rect (same corner
   *  approximation as frameRoundRect; not yet checked against an original oval). */
  paintOval(r: Rect) {
    const ow = r.right - r.left, oh = r.bottom - r.top;
    for (let y = r.top; y < r.bottom; y++) {
      const i = Port.cornerInset(ow, oh, Math.min(y - r.top, r.bottom - 1 - y));
      this.paintRect(rect(r.left + i, y, r.right - i, y + 1));
    }
  }
  frameOval(r: Rect) { this.frameRoundRect(r, r.right - r.left, r.bottom - r.top); }
  /** `map` turns a source colour into a pixel value: nearest entry by default; pictures and
   *  icons pass clut.color2Index (the Mac's inverse-table mapping). */
  copyBits(src: Bitmap, s: Rect, d: Rect, mode: CopyMode, map: (c: RGB) => number = c => this.clut.index(c)) {
    const sw = s.right - s.left, sh = s.bottom - s.top, dw = d.right - d.left, dh = d.bottom - d.top;
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const sx = s.left + Math.trunc((x * sw) / dw), sy = s.top + Math.trunc((y * sh) / dh);
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const o = (sy * src.width + sx) * 4;
      if (src.rgba[o + 3] === 0) continue;
      const c: [number, number, number] = [src.rgba[o]!, src.rgba[o + 1]!, src.rgba[o + 2]!];
      if (mode === 'or') { if (c[0] === 0) this.put(d.left + x, d.top + y, this.fore); continue; }
      const idx = map(c);
      if (mode === 'transparent' && idx === this.back) continue;
      this.put(d.left + x, d.top + y, idx);
    }
  }
  drawPicture(id: number, x: number, y: number) {
    const b = this.pictures(id);
    this.copyBits(b, rect(0, 0, b.width, b.height), rect(x, y, x + b.width, y + b.height), 'copy', c => this.clut.color2Index(c));
  }
}
