import { Bitmap, Rect, rect } from './bitmap';
import { Clut } from './clut';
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

  constructor(readonly width: number, readonly height: number, public clut: Clut) {
    this.pixels = new Uint8Array(width * height);
  }
  foreIndex(i: number) { this.fore = i; }
  backIndex(i: number) { this.back = i; }
  rgbForeColor(r: number, g: number, b: number) { this.fore = this.clut.index([r >> 8, g >> 8, b >> 8]); }
  rgbBackColor(r: number, g: number, b: number) { this.back = this.clut.index([r >> 8, g >> 8, b >> 8]); }
  penSize(w: number, h: number) { this.pen.w = w; this.pen.h = h; }
  moveTo(x: number, y: number) { this.pen.x = x; this.pen.y = y; }
  move(dx: number, dy: number) { this.pen.x += dx; this.pen.y += dy; }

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
  frameRoundRect(r: Rect, ow: number, oh: number) {
    // QuickDraw oval corners: for each row of a corner, the frame spans to the oval's edge.
    const rx = ow / 2, ry = oh / 2;
    for (let y = r.top; y < r.bottom; y++) {
      const dyTop = y - r.top, dyBot = r.bottom - 1 - y;
      const dy = Math.min(dyTop, dyBot);
      let inset = 0;
      if (dy < ry) {
        const t = (ry - dy - 0.5) / ry;
        inset = Math.round(rx - rx * Math.sqrt(Math.max(0, 1 - t * t)));
      }
      const l = r.left + inset, rr = r.right - 1 - inset;
      const edgeRow = dy < this.pen.h;
      if (edgeRow) this.paintRect(rect(l, y, rr + 1, y + 1));
      else { this.paintRect(rect(l, y, l + this.pen.w, y + 1)); this.paintRect(rect(rr - this.pen.w + 1, y, rr + 1, y + 1)); }
    }
  }
  copyBits(src: Bitmap, s: Rect, d: Rect, mode: CopyMode) {
    const sw = s.right - s.left, sh = s.bottom - s.top, dw = d.right - d.left, dh = d.bottom - d.top;
    const backRgb = this.clut.rgb(this.back);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const sx = s.left + Math.trunc((x * sw) / dw), sy = s.top + Math.trunc((y * sh) / dh);
      const o = (sy * src.width + sx) * 4;
      if (src.rgba[o + 3] === 0) continue;
      const c: [number, number, number] = [src.rgba[o]!, src.rgba[o + 1]!, src.rgba[o + 2]!];
      if (mode === 'transparent' && c[0] === backRgb[0] && c[1] === backRgb[1] && c[2] === backRgb[2]) continue;
      if (mode === 'or') { if (c[0] === 0) this.put(d.left + x, d.top + y, this.fore); continue; }
      this.put(d.left + x, d.top + y, this.clut.index(c));
    }
  }
  drawPicture(id: number, x: number, y: number) {
    const b = this.pictures(id);
    this.copyBits(b, rect(0, 0, b.width, b.height), rect(x, y, x + b.width, y + b.height), 'copy');
  }
}
