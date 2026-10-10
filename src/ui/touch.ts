// The touch adapter (plan asks 2 and 3, 10 Oct 2026): on touch pointers a one-finger drag pans
// the map — the mobile stand-in for the desktop's Option-drag (mapinput's pan tracker) — and a
// short tap keeps the mouse semantics through the tap pad (ui/tappad.ts). A touch sequence is
// translated into a pan (ctl.setView) or a synthesized click; real mouse pointers keep
// main.ts's exact path untouched.
//
// - Drag: once the finger leaves the 10 px tap slop the view follows it start-relative, like
//   mapinput's Option-drag (view = start - d, clamped in ctl.setView). No app.mouseDown is
//   sent, so nothing selects, previews a path or moves; no hover moves go through either, so
//   the map cursor does not repaint under the finger (ask 2's suppression).
// - Tap: a release within 10 px and 400 ms of the down. The pad-widened point (ask 3) is
//   dispatched as an ordinary mouse down/up pair, so menus, windows and the map all behave.
// - Two fingers: the pinch zoom (wide mode's ask 7). The distance ratio between moves steps
//   the zoom out / in around the pinch centre; the one-finger pan suspends for the sequence.
//
// The host is the narrow face of the App the adapter needs, so the unit tests run it without
// the DOM and without a full App.
import type { Point } from '../engine/state';
import { NO_MODS, type MouseEv } from './events';
import { tapPad } from './tappad';

/** A tap is up within 400 ms of the down and within 10 px of it (the plan's ask 2 numbers). */
export const TAP_MS = 400;
export const TAP_SLOP = 10;

/** What the adapter drives: pan through a GameController-shaped view host, tap through the
 *  App's mouse entry points. */
export type TouchHost = {
  /** The view origin (read at the press; the pan is start-relative). */
  viewOf(): Point;
  /** Sets the view origin in pixels (clamping is the controller's). */
  setView(x: number, y: number): void;
  /** A synthesized click: the ordinary down/up pair (menus, windows, the map). */
  mouseDown(e: MouseEv): void;
  mouseUp(e: MouseEv): void;
  /** The port needs a draw after a pan or a tap. */
  invalidate(): void;
  /** The pinch (wide mode): zoom one step in (`dir` 1) or out (-1) around the view-local
   *  `focus`, returning the new zoom level (the adapter compares against its last step). */
  zoomStep(dir: 1 | -1, focus: Point): number;
};

type Gesture = { id: number; x: number; y: number; when: number; startView: Point };
type Pinch = { a: number; b: number; ax: number; ay: number; bx: number; by: number; last: number };

export class TouchAdapter {
  /** The one-finger gesture in progress, null with the finger up. */
  private g: Gesture | null = null;
  /** The second finger arrived: the sequence is a pinch (wide mode's ask 7); no pans, no taps. */
  private multi = false;
  /** The pinch state while both fingers are down (the ids, the last distance and centre). */
  private pinch: Pinch | null = null;

  constructor(private readonly host: TouchHost) {}

  /** True while a one-finger drag pans (main.ts may use it to skip hover work). */
  get panning(): boolean { return this.g !== null && !this.multi; }

  /** A touch pointerdown. A second concurrent finger starts the pinch. */
  down(e: MouseEv, id: number): void {
    if (this.g) {
      this.multi = true;
      // the pinch's two pointers: the tracked finger plus this one
      if (this.pinch === null) this.pinch = { a: this.g.id, b: id, ax: this.g.x, ay: this.g.y, bx: e.x, by: e.y, last: Math.hypot(e.x - this.g.x, e.y - this.g.y) };
      return;
    }
    this.g = { id, x: e.x, y: e.y, when: e.when, startView: { ...this.host.viewOf() } };
  }

  /** A touch pointermove of one finger. The pinch tracks both pointers' moves; a one-finger
   *  drag pans once past the slop (inside it nothing happens: no pan, no hover). */
  move(e: MouseEv, id: number): void {
    if (this.multi && this.pinch) { this.pinchMove(id, e.x, e.y); return; }
    const d = this.g;
    if (!d || this.multi || id !== d.id) return;
    const dx = e.x - d.x, dy = e.y - d.y;
    if (Math.abs(dx) <= TAP_SLOP && Math.abs(dy) <= TAP_SLOP) return;
    // mapinput's pan rule: the view follows from the press point (TILE-sized steps fall out
    // of the pointer stream's granularity; setView clamps to the map)
    this.host.setView(d.startView.x - dx, d.startView.y - dy);
    this.host.invalidate();
  }

  /** The pinch's move: a distance ratio of 4/3 (spread) or 3/4 (close) against the previous
   *  move zooms in / out around the pinch's centre (the midpoint in view px; the host keeps
   *  that map point put). The reference distance re-arms on every move, so a slow close
   *  accumulates instead of sticking above the threshold. */
  private pinchMove(id: number, x: number, y: number): void {
    const p = this.pinch!;
    if (id === p.a) { p.ax = x; p.ay = y; } else if (id === p.b) { p.bx = x; p.by = y; } else return;
    const dist = Math.hypot(p.bx - p.ax, p.by - p.ay);
    if (dist <= 0) return;
    const ratio = dist / p.last;
    if (ratio >= 4 / 3) this.host.zoomStep(1, { x: Math.trunc((p.ax + p.bx) / 2), y: Math.trunc((p.ay + p.by) / 2) });
    else if (ratio <= 3 / 4) this.host.zoomStep(-1, { x: Math.trunc((p.ax + p.bx) / 2), y: Math.trunc((p.ay + p.by) / 2) });
    p.last = dist;
  }

  /** A touch pointerup (or pointercancel with `cancelled`). A quick, small release taps; the
   *  pinch ends when either finger lifts — the tracked finger's lift ends the whole sequence,
   *  the second one's returns the first to its one-finger pan (the pan is start-relative and
   *  never ran during the pinch, so the next move continues from the start view). */
  up(e: MouseEv, id: number, cancelled = false): void {
    if (this.multi) {
      if (this.pinch && (id === this.pinch.a || id === this.pinch.b)) this.pinch = null;
      if (this.g === null || id === this.g.id) { this.multi = false; this.g = null; return; }
      this.multi = false;   // the second finger lifted: the tracked finger pans again
      return;
    }
    const d = this.g;
    this.g = null;
    if (!d || cancelled || id !== d.id) return;
    const dt = e.when - d.when;
    const dx = e.x - d.x, dy = e.y - d.y;
    if (dt > TAP_MS || Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) return;   // a pan: the view already moved
    // a tap: the pad-widened point, dispatched as the mouse sees a click (ask 3's wrapper)
    const t = tapPad(e.x, e.y);
    this.host.mouseDown({ ...t, mods: NO_MODS, when: d.when });
    this.host.mouseUp({ ...t, mods: NO_MODS, when: e.when });
    this.host.invalidate();
  }

  /** The system took the pointer (a browser scroll, a system gesture): no pan, no tap, no pinch. */
  cancel(id: number): void {
    if (this.pinch && (id === this.pinch.a || id === this.pinch.b)) { this.pinch = null; this.multi = false; }
    if (this.g === null || this.g.id === id) { this.g = null; this.multi = false; }
  }
}

