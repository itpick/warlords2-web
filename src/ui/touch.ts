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
// - A second finger (the pinch, wide-mode's task) or a pointercancel: the sequence ends with
//   no pan and no tap.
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
};

type Gesture = { id: number; x: number; y: number; when: number; startView: Point };

export class TouchAdapter {
  /** The one-finger gesture in progress, null with the finger up. */
  private g: Gesture | null = null;
  /** A second finger arrived: the sequence is a pinch (not this task's); no pans, no taps. */
  private multi = false;

  constructor(private readonly host: TouchHost) {}

  /** True while a one-finger drag pans (main.ts may use it to skip hover work). */
  get panning(): boolean { return this.g !== null && !this.multi; }

  /** A touch pointerdown. A second concurrent finger marks the sequence a pinch. */
  down(e: MouseEv, id: number): void {
    if (this.g) { this.multi = true; return; }
    this.g = { id, x: e.x, y: e.y, when: e.when, startView: { ...this.host.viewOf() } };
  }

  /** A touch pointermove of the tracked finger. Pans once past the slop; inside it nothing
   *  happens (no pan, and no hover: the cursor must not follow the finger). */
  move(e: MouseEv, id: number): void {
    const d = this.g;
    if (!d || this.multi || id !== d.id) return;
    const dx = e.x - d.x, dy = e.y - d.y;
    if (Math.abs(dx) <= TAP_SLOP && Math.abs(dy) <= TAP_SLOP) return;
    // mapinput's pan rule: the view follows from the press point (TILE-sized steps fall out
    // of the pointer stream's granularity; setView clamps to the map)
    this.host.setView(d.startView.x - dx, d.startView.y - dy);
    this.host.invalidate();
  }

  /** A touch pointerup (or pointercancel with `cancelled`). A quick, small release taps. */
  up(e: MouseEv, id: number, cancelled = false): void {
    const d = this.g;
    if (this.multi) {
      if (this.g === null || id === this.g.id) { this.multi = false; this.g = null; }
      return;
    }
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

  /** The system took the pointer (a browser scroll, a system gesture): no pan, no tap. */
  cancel(id: number): void {
    if (this.g === null || this.g.id === id) { this.g = null; this.multi = false; }
  }
}
