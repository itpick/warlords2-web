// The touch view's larger panels: a panel draws itself where the layout puts its 1x rect, the
// result is enlarged onto its place in the docked column, and presses map back the other way.
import type { Port } from '../../gfx/port';
import type { Rect } from '../../gfx/bitmap';
import type { Win } from '../wm';
import type { MouseEv } from '../events';
import type { GameController } from './controller';

/** The port's pixels in `r` (screen coordinates), row by row. */
export function copyPixels(p: Port, r: Rect): Uint8Array {
  const w = r.right - r.left, out = new Uint8Array(w * (r.bottom - r.top));
  for (let y = r.top; y < r.bottom; y++) out.set(p.pixels.subarray(y * p.width + r.left, y * p.width + r.right), (y - r.top) * w);
  return out;
}

export type PanelName = 'overview' | 'control' | 'info';

export class ScaledPanel implements Win {
  readonly name: string;
  readonly layer: Win['layer'];
  constructor(private readonly inner: Win, private readonly ctl: GameController, private readonly panel: PanelName) {
    this.name = inner.name;
    this.layer = inner.layer;
  }
  /** Where the panel is shown enlarged; undefined outside the touch view. */
  private place(): Rect | undefined { return this.ctl.layout.places?.[this.panel]; }
  frame(): Rect { return this.place() ?? this.inner.frame(); }
  draw(p: Port, active: boolean): void {
    const to = this.place();
    if (!to) { this.inner.draw(p, active); return; }
    const from = this.ctl.layout[this.panel], w = from.right - from.left, h = from.bottom - from.top;
    const under = copyPixels(p, from);
    this.inner.draw(p, active);
    const art = copyPixels(p, from);
    for (let y = 0; y < h; y++) p.pixels.set(under.subarray(y * w, (y + 1) * w), (from.top + y) * p.width + from.left);
    const W = to.right - to.left, H = to.bottom - to.top;
    for (let y = 0; y < H && to.top + y < p.height; y++) {
      const row = Math.trunc((y * h) / H) * w;
      for (let x = 0; x < W; x++) p.pixels[(to.top + y) * p.width + to.left + x] = art[row + Math.trunc((x * w) / W)]!;
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }
  private back(e: MouseEv): MouseEv {
    const to = this.place();
    if (!to) return e;
    const from = this.ctl.layout[this.panel];
    const map = (v: number, a: number, aLen: number, b: number, bLen: number) => b + Math.floor(((v - a) * bLen) / aLen);
    return {
      ...e,
      x: map(e.x, to.left, to.right - to.left, from.left, from.right - from.left),
      y: map(e.y, to.top, to.bottom - to.top, from.top, from.bottom - from.top),
    };
  }
  mouseDown(e: MouseEv): void { this.inner.mouseDown?.(this.back(e)); }
  mouseMove(e: MouseEv, down: boolean): void { this.inner.mouseMove?.(this.back(e), down); }
  mouseUp(e: MouseEv): void { this.inner.mouseUp?.(this.back(e)); }
  removed(): void { this.inner.removed?.(); }
}
