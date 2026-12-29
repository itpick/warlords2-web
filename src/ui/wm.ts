// The window list of the 1024x768 desktop: MacApp's document windows, its floating-window
// layer (the overview, control and info windows; main.c IsFloatWin, KeepFloatsInFront) and
// modal dialogs (MacApp PoseModally). A press goes to the window under it and the drag/release
// stay with that window (TrackMouse). With a modal up, a press outside it only beeps (the
// Mac's modal filter). Keys go to the active window, guarded so that one key press never
// acts in two windows (the C remake's 1-second key guard after a dialog closes, main.c
// ShowScenarioSelection/RunEasyGameSetup): a window takes no keys before it has been drawn,
// and the window that just became the key window drops auto-repeats until a fresh press.
import type { Port } from '../gfx/port';
import type { Rect } from '../gfx/bitmap';
import type { KeyEv, Mods, MouseEv } from './events';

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
  /** Modal only: any press anywhere goes to this window's mouseDown instead of beeping (the turn
   *  banner waits with WaitNextEvent(mDownMask | keyDownMask), main.c ShowTurnSplash). */
  readonly takesAnyPress?: boolean;
  /** true = handled. */
  key?(e: KeyEv): boolean;
  /** true while a text field in the window owns the keyboard (app hotkeys such as F are off). */
  takesText?(): boolean;
  /** Called once the window has left the window list (WindowManager.remove): stop its timers. */
  removed?(): void;
}

const LAYERS: Layer[] = ['document', 'floating', 'modal'];
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class WindowManager {
  onInvalidate: () => void = () => {};
  /** The talking head while a voice line runs (src/ui/game/helmet; the flow drives it,
   *  App.render draws it after the windows like the original's WMgr-port draw). */
  helmet: import('./game/helmet').HelmetState | null = null;
  private wins: Win[] = [];
  private capture: Win | null = null;
  /** Last position seen during a drag (the release point of a cancelled drag). */
  private last: MouseEv | null = null;
  /** The pointer's last position (hover or drag), for modifier-only changes. */
  private pointer: MouseEv | null = null;
  /** Windows drawn at least once since they were added. */
  private drawn = new Set<Win>();
  /** The window that received the last key, and whether it has had a fresh (non-repeat) press. */
  private keyWin: Win | null = null;
  private keyFresh = false;

  /** Back-to-front: documents, then floating windows, then modals (MacApp floating layer;
   *  main.c KeepFloatsInFront). Within a layer, the order of add/select. */
  ordered(): Win[] { return LAYERS.flatMap(l => this.wins.filter(w => w.layer === l)); }
  add(w: Win): void { this.wins = [...this.wins.filter(x => x !== w), w]; this.onInvalidate(); }
  remove(w: Win): void {
    this.wins = this.wins.filter(x => x !== w);
    this.drawn.delete(w);
    if (this.capture === w) this.capture = null;
    w.removed?.();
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
      this.drawn.add(w);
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
    if (modal && w !== modal) {
      if (!modal.takesAnyPress) return 'beep';
      modal.mouseDown?.(e);
      this.onInvalidate();
      return;
    }
    if (!w) return;
    if (w.layer === 'document') this.select(w);
    this.capture = w; this.last = e; this.pointer = e;
    w.mouseDown?.(e);
    this.onInvalidate();
  }
  mouseMove(e: MouseEv): void {
    this.pointer = e;
    if (this.capture) { this.last = e; this.capture.mouseMove?.(e, true); this.onInvalidate(); return; }
    const modal = this.topModal(), w = this.hit(e.x, e.y);
    this.hover(w, modal, e);
  }
  /** Set by the app: the pointer rests somewhere other than a document window (a floating
   *  panel, a dialog, the desktop), where the map's cursor must not stay. */
  onPlainPointer: () => void = () => {};
  private hover(w: Win | null, modal: Win | null, e: MouseEv): void {
    if (!w || w.layer !== 'document' || modal) this.onPlainPointer();
    if (w && (!modal || w === modal)) w.mouseMove?.(e, false);
  }
  mouseUp(e: MouseEv): void {
    const w = this.capture;
    this.capture = null; this.last = null; this.pointer = e;
    w?.mouseUp?.(e);
    this.onInvalidate();
  }
  /** The pointer was cancelled (pointercancel, lost capture): the drag ends with a release at
   *  the last position, and later moves are hovers again. */
  cancelDrag(): void {
    const w = this.capture, e = this.last;
    this.capture = null; this.last = null;
    if (w && e) { w.mouseUp?.({ ...e, cancelled: true }); this.onInvalidate(); }
  }
  /** Shift / Option / Command changed with no pointer motion (keydown/keyup of a modifier): the
   *  window under the pointer (or the dragging one) gets a move at the same place with the new
   *  modifiers, so the map cursor follows (PPC FUN_1003b4a4 reads GetKeys on every idle). */
  modifiers(mods: Mods): void {
    const p = this.pointer;
    if (!p) return;
    const m = p.mods;
    if (m.shift === mods.shift && m.option === mods.option && m.command === mods.command) return;
    this.mouseMove({ ...p, mods });
  }
  /** The idle pass (MacApp's DoSetCursor, PPC FUN_10083144 -> FUN_1003b4a4 on every idle): with
   *  the button up, the window under the pointer gets a move at the same place, so the map
   *  cursor follows a selection, a finished move or a turn change without pointer motion. */
  idle(): void {
    const p = this.pointer;
    if (!p || this.capture) return;
    this.hover(this.hit(p.x, p.y), this.topModal(), p);
  }
  key(e: KeyEv): boolean {
    const w = this.active();
    if (!w || !this.drawn.has(w)) return false;
    if (w !== this.keyWin) { this.keyWin = w; this.keyFresh = false; }
    if (e.repeat && !this.keyFresh) return false;
    if (!e.repeat) this.keyFresh = true;
    const r = w.key?.(e) ?? false;
    this.onInvalidate();
    return r;
  }
  takesText(): boolean { return this.active()?.takesText?.() ?? false; }
}
