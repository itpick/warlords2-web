// The window list of the 1024x768 desktop: MacApp's document windows, its floating-window
// layer (the overview, control and info windows; main.c IsFloatWin, KeepFloatsInFront) and
// modal dialogs (MacApp PoseModally). A press goes to the window under it and the drag/release
// stay with that window (TrackMouse). With a modal up, a press outside it only beeps (the
// Mac's modal filter).
import type { Port } from '../gfx/port';
import type { Rect } from '../gfx/bitmap';
import type { KeyEv, MouseEv } from './events';

export type Layer = 'document' | 'floating' | 'modal';
export interface Win {
  readonly name: string;                 // test/debug id: 'picker', 'setup', 'map', 'overview', ...
  readonly layer: Layer;
  /** Whole window on screen, frame and shadow included (hit testing). */
  frame(): Rect;
  /** Draws frame and content in screen coordinates. The WM resets origin/clip around it. */
  draw(p: Port, active: boolean): void;
  mouseDown?(e: MouseEv): void;
  /** `down` = the button is held (a drag that began in this window). */
  mouseMove?(e: MouseEv, down: boolean): void;
  mouseUp?(e: MouseEv): void;
  /** true = handled. */
  key?(e: KeyEv): boolean;
  /** true while a text field in the window owns the keyboard (app hotkeys such as F are off). */
  takesText?(): boolean;
}

const LAYERS: Layer[] = ['document', 'floating', 'modal'];
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class WindowManager {
  onInvalidate: () => void = () => {};
  private wins: Win[] = [];
  private capture: Win | null = null;

  /** Back-to-front: documents, then floating windows, then modals (MacApp floating layer;
   *  main.c KeepFloatsInFront). Within a layer, the order of add/select. */
  ordered(): Win[] { return LAYERS.flatMap(l => this.wins.filter(w => w.layer === l)); }
  add(w: Win): void { this.wins = [...this.wins.filter(x => x !== w), w]; this.onInvalidate(); }
  remove(w: Win): void {
    this.wins = this.wins.filter(x => x !== w);
    if (this.capture === w) this.capture = null;
    this.onInvalidate();
  }
  /** Bring to the front of its layer. */
  select(w: Win): void { if (this.wins.includes(w)) this.add(w); }
  topModal(): Win | null { return this.ordered().filter(w => w.layer === 'modal').pop() ?? null; }
  /** The window that takes keys: the top modal, else the front document. */
  active(): Win | null { return this.topModal() ?? this.ordered().filter(w => w.layer === 'document').pop() ?? null; }
  /** Adds `w`, resolves with `done` once it settles, then removes `w`. */
  async run<T>(w: Win, done: Promise<T>): Promise<T> {
    this.add(w);
    try { return await done; } finally { this.remove(w); }
  }
  draw(p: Port): void {
    const act = this.active(), modal = this.topModal();
    for (const w of this.ordered()) {
      p.origin = { x: 0, y: 0 }; p.clip = null;
      // floating windows look active unless a modal dialog is up (Mac OS 8 floating layer)
      w.draw(p, w === act || (w.layer === 'floating' && !modal));
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }
  private hit(x: number, y: number): Win | null {
    const o = this.ordered();
    for (let i = o.length - 1; i >= 0; i--) if (inside(o[i]!.frame(), x, y)) return o[i]!;
    return null;
  }
  /** 'beep' when a modal is up and the press is outside it (the Mac's SysBeep, no action). */
  mouseDown(e: MouseEv): 'beep' | void {
    const modal = this.topModal();
    const w = this.hit(e.x, e.y);
    if (modal && w !== modal) return 'beep';
    if (!w) return;
    if (w.layer === 'document') this.select(w);
    this.capture = w;
    w.mouseDown?.(e);
    this.onInvalidate();
  }
  mouseMove(e: MouseEv): void {
    if (this.capture) { this.capture.mouseMove?.(e, true); this.onInvalidate(); return; }
    const modal = this.topModal(), w = this.hit(e.x, e.y);
    if (w && (!modal || w === modal)) w.mouseMove?.(e, false);
  }
  mouseUp(e: MouseEv): void {
    const w = this.capture;
    this.capture = null;
    w?.mouseUp?.(e);
    this.onInvalidate();
  }
  key(e: KeyEv): boolean { const r = this.active()?.key?.(e) ?? false; this.onInvalidate(); return r; }
  takesText(): boolean { return this.active()?.takesText?.() ?? false; }
}
