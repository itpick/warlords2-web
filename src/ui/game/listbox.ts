// A scrolling one-column list (the views' TItemListView / TListTextListView): a white box in a
// 3-D frame, rows of 20 in TxSt 1006 (Illuria 17, black), a 16-px scroll bar on its right.
import type { Port } from '../../gfx/port';
import { insetRect, rect, type Rect } from '../../gfx/bitmap';
import { drawScrollBar, scrollBarHit } from '../../gfx/chrome';
import { drawInactiveVScrollBar, drawT3DFrame } from '../../gfx/controls';

export const ROW_H = 20;

export class ListBox {
  selected = -1;
  private top = 0;

  /** `frame` is the outer view (the list and its scroll bar). */
  constructor(private readonly frame: Rect) {}

  private get area(): Rect { const f = this.frame; return rect(f.left + 1, f.top + 1, f.right - 17, f.bottom - 1); }
  private get bar(): Rect { const f = this.frame; return rect(f.right - 17, f.top + 1, f.right - 1, f.bottom - 1); }
  private get page(): number { return Math.max(1, Math.floor((this.area.bottom - this.area.top) / ROW_H)); }
  private max(n: number): number { return Math.max(0, n - this.page); }

  reset(): void { this.selected = -1; this.top = 0; }

  draw(p: Port, rows: readonly string[]): void {
    const a = this.area, saved = p.clip;
    this.top = Math.min(this.top, this.max(rows.length));
    drawT3DFrame(p, this.frame);
    p.rgbForeColor(0xffff, 0xffff, 0xffff); p.paintRect(rect(a.left, a.top, this.frame.right - 1, a.bottom));
    p.clip = rect(a.left, a.top, a.right, a.bottom);
    p.textFont('Illuria'); p.textSize(17); p.textFace(0);
    const base = p.fontInfo().ascent;
    rows.slice(this.top, this.top + this.page + 1).forEach((s, i) => {
      const y = a.top + i * ROW_H, on = this.top + i === this.selected;
      if (on) { p.rgbForeColor(0, 0, 0); p.paintRect(rect(a.left, y, a.right, y + ROW_H)); }
      const c = on ? 0xffff : 0;
      p.rgbForeColor(c, c, c);
      p.moveTo(a.left + 3, y + 1 + base);
      p.drawString(s);
      p.debugText?.push({ rect: rect(a.left + p.origin.x, y + p.origin.y, a.right + p.origin.x, y + ROW_H + p.origin.y), s });
    });
    p.clip = saved;
    p.rgbForeColor(0, 0, 0);
    const max = this.max(rows.length);
    if (max) drawScrollBar(p, this.bar, true, { value: this.top, max, page: this.page });
    else drawInactiveVScrollBar(p, this.bar);
  }

  /** A press at window-local (x, y): the row pressed (now selected), or -1. */
  press(x: number, y: number, n: number): number {
    const max = this.max(n);
    const part = max ? scrollBarHit(this.bar, true, { value: this.top, max, page: this.page }, x, y) : null;
    if (part) {
      const d = part === 'up' ? -1 : part === 'down' ? 1 : part === 'pageUp' ? -this.page : part === 'pageDown' ? this.page : 0;
      this.top = Math.max(0, Math.min(max, this.top + d));
      return -1;
    }
    const a = this.area;
    if (x < a.left || x >= a.right || y < a.top || y >= a.bottom) return -1;
    const i = this.top + Math.floor((y - a.top) / ROW_H);
    if (i >= n) return -1;
    this.selected = i;
    return i;
  }
}
