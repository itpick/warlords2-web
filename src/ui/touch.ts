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
// - Long press: a still finger held past 400 ms asks for the details of what is there
//   (host.inspect), the touch stand-in for the desktop's click / Shift-click on a site.
// - Trackpad mode (host.trackpad()): the finger moves a pointer it does not sit under. A drag
//   moves it (relative, 1.3x), a tap clicks at it, tap-then-drag holds the button (menus, path
//   drags), a long press inspects at it, and two fingers pan as well as pinch.
//
// The host is the narrow face of the App the adapter needs, so the unit tests run it without
// the DOM and without a full App.
import type { Point } from '../engine/state';
import { NO_MODS, type MouseEv } from './events';
import { tapPad } from './tappad';

/** A tap is up within 400 ms of the down and within 10 px of it (the plan's ask 2 numbers). */
export const TAP_MS = 400;
export const TAP_SLOP = 10;
/** The trackpad pointer travels this much further than the finger. */
export const POINTER_SPEED = 1.3;
/** A press this soon after a trackpad tap drags with the button held. */
export const DRAG_GAP_MS = 300;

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
  /** Trackpad mode is on. Absent: direct touch. */
  trackpad?(): boolean;
  /** The point takes the finger itself, as a held button, whatever the mode (the minimap). */
  direct?(x: number, y: number): boolean;
  /** The pointer moved (trackpad mode, and a direct finger). */
  mouseMove?(e: MouseEv): void;
  /** A long press: the details of what is at the point. */
  inspect?(e: MouseEv): void;
  /** The part of the game desktop on screen, the trackpad pointer's limits. */
  bounds?(): { x?: number; y?: number; width: number; height: number };
  /** The pinch (wide mode): zoom one step in (`dir` 1) or out (-1) around the view-local
   *  `focus`, returning the new zoom level (the adapter compares against its last step). */
  zoomStep(dir: 1 | -1, focus: Point): number;
};

type Gesture = { id: number; x: number; y: number; when: number; startView: Point; pinched?: boolean };
type Pinch = { a: number; b: number; ax: number; ay: number; bx: number; by: number; last: number };

export class TouchAdapter {
  /** The one-finger gesture in progress, null with the finger up. */
  private g: Gesture | null = null;
  /** The finger holding a direct spot, where it was last. */
  private held: { id: number; x: number; y: number } | null = null;
  /** The second finger arrived: the sequence is a pinch (wide mode's ask 7); no pans, no taps. */
  private multi = false;
  /** The pinch state while both fingers are down (the ids, the last distance and centre). */
  private pinch: Pinch | null = null;

  constructor(private readonly host: TouchHost) {}

  /** The trackpad mode's pointer in game px (null until the first trackpad touch). */
  pointer: Point | null = null;
  /** The gesture in trackpad mode: the finger's last point, whether it has left the slop, and
   *  whether the button is wanted (a press right after a tap) or already down. */
  private pad = { x: 0, y: 0, moved: false, drag: false, held: false };
  private lastTap = -Infinity;
  /** The pan base of a two-finger trackpad drag: the fingers' centre and the view then. */
  private twoPan: { cx: number; cy: number; view: Point } | null = null;

  private mouse(x: number, y: number, when: number, cancelled = false): MouseEv {
    return { x, y, mods: NO_MODS, when, ...(cancelled ? { cancelled: true } : {}) };
  }

  /** Lets go of a held trackpad button (a second finger or the system took over). */
  private release(when: number): void {
    if (!this.pad.held) return;
    this.pad.held = false;
    this.host.mouseUp(this.mouse(this.pointer!.x, this.pointer!.y, when, true));
  }

  /** True while a one-finger drag pans (main.ts may use it to skip hover work). */
  get panning(): boolean { return this.g !== null && !this.multi; }

  /** A touch pointerdown. A second concurrent finger starts the pinch. */
  down(e: MouseEv, id: number): void {
    if (this.held) return;   // one finger on the minimap: others wait
    if (!this.g && this.host.direct?.(e.x, e.y)) {
      this.held = { id, x: e.x, y: e.y };
      this.host.mouseDown(this.mouse(e.x, e.y, e.when));
      this.host.invalidate();
      return;
    }
    if (this.g) {
      this.multi = true;
      this.release(e.when);
      // the pinch's two pointers: the tracked finger plus this one
      if (this.pinch === null) this.pinch = { a: this.g.id, b: id, ax: this.g.x, ay: this.g.y, bx: e.x, by: e.y, last: Math.hypot(e.x - this.g.x, e.y - this.g.y) };
      const p = this.pinch;
      this.twoPan = { cx: (p.ax + p.bx) / 2, cy: (p.ay + p.by) / 2, view: { ...this.host.viewOf() } };
      return;
    }
    this.g = { id, x: e.x, y: e.y, when: e.when, startView: { ...this.host.viewOf() } };
    if (this.host.trackpad?.()) {
      if (!this.pointer) {
        const b = this.host.bounds!();
        this.pointer = { x: Math.trunc((b.x ?? 0) + b.width / 2), y: Math.trunc((b.y ?? 0) + b.height / 2) };
      }
      this.pad = { x: e.x, y: e.y, moved: false, drag: e.when - this.lastTap <= DRAG_GAP_MS, held: false };
    }
  }

  /** A touch pointermove of one finger. The pinch tracks both pointers' moves; a one-finger
   *  drag pans once past the slop (inside it nothing happens: no pan, no hover). */
  move(e: MouseEv, id: number): void {
    if (this.held) {
      if (id !== this.held.id) return;
      this.held = { id, x: e.x, y: e.y };
      this.host.mouseMove?.(this.mouse(e.x, e.y, e.when));
      this.host.invalidate();
      return;
    }
    if (this.multi && this.pinch) { this.pinchMove(id, e.x, e.y); return; }
    const d = this.g;
    if (!d || this.multi || id !== d.id) return;
    const dx = e.x - d.x, dy = e.y - d.y;
    const still = Math.abs(dx) <= TAP_SLOP && Math.abs(dy) <= TAP_SLOP;
    if (this.host.trackpad?.()) { this.padMove(e, still); return; }
    if (still) return;
    // mapinput's pan rule: the view follows from the press point (TILE-sized steps fall out
    // of the pointer stream's granularity; setView clamps to the map)
    this.host.setView(d.startView.x - dx, d.startView.y - dy);
    this.host.invalidate();
  }

  private padMove(e: MouseEv, still: boolean): void {
    const t = this.pad, p = this.pointer!;
    if (!t.moved && still) return;
    t.moved = true;
    if (t.drag && !t.held) { t.held = true; this.host.mouseDown(this.mouse(p.x, p.y, e.when)); }
    const b = this.host.bounds!(), clamp = (v: number, min: number, len: number) => Math.max(min, Math.min(min + len - 1, Math.round(v)));
    this.pointer = { x: clamp(p.x + (e.x - t.x) * POINTER_SPEED, b.x ?? 0, b.width), y: clamp(p.y + (e.y - t.y) * POINTER_SPEED, b.y ?? 0, b.height) };
    t.x = e.x; t.y = e.y;
    this.host.mouseMove?.(this.mouse(this.pointer.x, this.pointer.y, e.when));
    this.host.invalidate();
  }

  /** The pinch's move: a distance ratio of 5/4 (spread) or 4/5 (close) against the last step
   *  zooms in / out around the pinch's centre (the host keeps that map point put). */
  private pinchMove(id: number, x: number, y: number): void {
    const p = this.pinch!;
    if (id === p.a) { p.ax = x; p.ay = y; } else if (id === p.b) { p.bx = x; p.by = y; } else return;
    const dist = Math.hypot(p.bx - p.ax, p.by - p.ay);
    if (dist <= 0) return;
    const two = this.twoPan;
    if (two && this.host.trackpad?.()) {
      this.host.setView(two.view.x - Math.round((p.ax + p.bx) / 2 - two.cx), two.view.y - Math.round((p.ay + p.by) / 2 - two.cy));
      this.host.invalidate();
    }
    const ratio = dist / p.last;
    const dir = ratio >= 5 / 4 ? 1 : ratio <= 4 / 5 ? -1 : 0;
    if (!dir) return;
    const cx = (p.ax + p.bx) / 2, cy = (p.ay + p.by) / 2;
    this.host.zoomStep(dir, { x: Math.trunc(cx), y: Math.trunc(cy) });
    this.host.invalidate();
    p.last = dist;
    this.twoPan = { cx, cy, view: { ...this.host.viewOf() } };
  }

  /** The finger left over from a pinch starts afresh from where it is: from the view the zoom
   *  left, and its lift is no tap. */
  private rebase(g: Gesture, x: number, y: number): void {
    g.x = x; g.y = y; g.startView = { ...this.host.viewOf() }; g.pinched = true;
    this.pad = { x, y, moved: false, drag: false, held: false };
  }

  /** A touch pointerup (or pointercancel with `cancelled`). A quick, small release taps; the
   *  pinch ends when either finger lifts — the tracked finger's lift ends the whole sequence,
   *  the second one's returns the first to its one-finger pan (the pan is start-relative and
   *  never ran during the pinch, so the next move continues from the start view). */
  up(e: MouseEv, id: number, cancelled = false): void {
    if (this.held) {
      if (id !== this.held.id) return;
      this.held = null;
      this.host.mouseUp(this.mouse(e.x, e.y, e.when, cancelled));
      this.host.invalidate();
      return;
    }
    if (this.multi) {
      const p = this.pinch;
      if (p && (id === p.a || id === p.b)) this.pinch = null;
      if (this.g === null || id === this.g.id) { this.multi = false; this.g = null; return; }
      this.multi = false;   // the second finger lifted: the tracked finger pans again
      if (p && id === p.b && this.g.id === p.a) this.rebase(this.g, p.ax, p.ay);
      return;
    }
    const d = this.g;
    this.g = null;
    if (this.host.trackpad?.() && d && id === d.id) { this.padUp(e, d, cancelled); return; }
    if (!d || cancelled || id !== d.id) return;
    const dt = e.when - d.when;
    const dx = e.x - d.x, dy = e.y - d.y;
    if (d.pinched || Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) return;   // a pan: the view already moved
    if (dt > TAP_MS) {
      if (this.host.inspect) { this.host.inspect(this.mouse(e.x, e.y, e.when)); this.host.invalidate(); }
      return;
    }
    // a tap: the pad-widened point, dispatched as the mouse sees a click (ask 3's wrapper)
    const t = tapPad(e.x, e.y);
    this.host.mouseDown({ ...t, mods: NO_MODS, when: d.when });
    this.host.mouseUp({ ...t, mods: NO_MODS, when: e.when });
    this.host.invalidate();
  }

  private padUp(e: MouseEv, d: Gesture, cancelled: boolean): void {
    const t = this.pad, p = this.pointer!;
    if (t.held) {
      t.held = false;
      this.host.mouseUp(this.mouse(p.x, p.y, e.when, cancelled));
    } else if (!cancelled && !t.moved && !d.pinched) {
      if (e.when - d.when > TAP_MS) this.host.inspect?.(this.mouse(p.x, p.y, e.when));
      else {
        this.host.mouseDown(this.mouse(p.x, p.y, d.when));
        this.host.mouseUp(this.mouse(p.x, p.y, e.when));
        this.lastTap = e.when;
      }
    }
    this.host.invalidate();
  }

  /** The system took the pointer (a browser scroll, a system gesture): no pan, no tap, no pinch. */
  cancel(id: number): void {
    if (this.held?.id === id) {
      const { x, y } = this.held;
      this.held = null;
      this.host.mouseUp(this.mouse(x, y, 0, true));
    }
    this.release(0);
    if (this.pinch && (id === this.pinch.a || id === this.pinch.b)) { this.pinch = null; this.multi = false; }
    if (this.g === null || this.g.id === id) { this.g = null; this.multi = false; }
  }
}

