// The app shell without the DOM: the 1024x768 game desktop Port, the menu bar, and the boot
// flow picker -> Game Setup -> placeholder (main.c:35247 ShowScenarioSelection, main.c:8147
// ShowGameSetup). The screens are modal windows in the window manager (src/ui/wm.ts); input
// goes through it, so keys reach only the top modal and one key press never reaches two
// windows. src/main.ts connects it to the canvas, the pointer and the keyboard.
import { makeGamePort } from '../gfx/gameport';
import { Port } from '../gfx/port';
import { rect } from '../gfx/bitmap';
import type { Assets } from '../data/assets';
import { newSetup, type SetupState } from '../engine/setup';
import { MenuBar } from './menubar';
import { PickerScreen } from './picker';
import { SetupScreen } from './setup';
import { PlaceholderScreen } from './placeholder';
import { WindowManager } from './wm';
import { NO_MODS, type KeyEv, type MouseEv } from './events';

export const SCREEN_W = 1024, SCREEN_H = 768;
/** main.c:35132: at the picker Edit..History (menus 3-8) are disabled; File, Game stay enabled. */
const MENU_IDS_DISABLED_MODAL = [3, 4, 5, 6, 7, 8];

/** The largest integer scale s >= 1 with the whole screen inside the viewport. */
export function fitScale(viewW: number, viewH: number): number {
  return Math.max(1, Math.min(Math.trunc(viewW / SCREEN_W), Math.trunc(viewH / SCREEN_H)));
}

/** A client (CSS pixel) position on the scaled canvas back to game coordinates. */
export function toGame(clientX: number, clientY: number, canvasRect: DOMRect, scale: number): { x: number; y: number } {
  return { x: Math.trunc((clientX - canvasRect.left) / scale), y: Math.trunc((clientY - canvasRect.top) / scale) };
}

export type ScreenName = 'boot' | 'picker' | 'setup' | 'placeholder';

export class App {
  readonly port: Port;
  readonly menuBar: MenuBar;
  readonly wm = new WindowManager();
  /** The top modal's name last seen ('boot' before the first window). */
  private lastName: ScreenName = 'boot';
  /** The screen last drawn into the port (a window takes keys once it has been drawn). */
  drawnName: ScreenName = 'boot';
  setup: SetupState | null = null;
  /** Called whenever the port needs redrawing (main.ts schedules a frame). */
  onInvalidate: () => void = () => {};

  constructor(private readonly a: Assets) {
    this.port = makeGamePort(a, SCREEN_W, SCREEN_H);
    this.menuBar = new MenuBar(a.menus);
    for (const id of MENU_IDS_DISABLED_MODAL) this.menuBar.setEnabled(id, false);
    this.wm.onInvalidate = () => this.onInvalidate();
  }

  /** The current screen: the top modal window's name (the last one between two windows). */
  get screenName(): ScreenName {
    const m = this.wm.topModal();
    if (m) this.lastName = m.name as ScreenName;
    return this.lastName;
  }

  /** The boot flow; resolves when the placeholder is up. */
  async run(): Promise<void> {
    for (;;) {
      const picker = new PickerScreen(this.a);
      const r = await this.wm.run(picker, picker.done);
      // Escape at the picker quits the original; a page cannot quit, so the picker stays.
      if (r.kind === 'cancel') continue;
      if (r.kind === 'random') {
        // Random map generation is outside M1: straight to the placeholder.
        this.setup = null;
        this.wm.add(new PlaceholderScreen(this.a, null));
        return;
      }
      if (r.kind !== 'scenario') continue;
      const st = newSetup(this.a.scenarios[r.index]!, r.index);
      this.setup = st;
      const setup = new SetupScreen(this.a, st);
      const r2 = await this.wm.run(setup, setup.done);
      if (r2.kind === 'cancel') continue;   // Escape in Game Setup: back to the picker
      this.wm.add(new PlaceholderScreen(this.a, st));
      return;
    }
  }

  /** The desktop, the menu bar, then the windows back to front. Outside the windows the desktop is
   *  plain black: the original shows Mac OS's desktop there, which the replica leaves out. */
  render(): void {
    const p = this.port;
    p.origin = { x: 0, y: 0 }; p.clip = rect(0, 0, SCREEN_W, SCREEN_H);
    p.rgbForeColor(0, 0, 0); p.paintRect(p.clip);
    this.menuBar.draw(p);
    this.wm.draw(p);
    p.origin = { x: 0, y: 0 }; p.clip = null;
    this.drawnName = this.screenName;
  }

  /** 'beep' for a press outside the modal window (SysBeep; sound is milestone 5). */
  mouseDown(e: MouseEv): 'beep' | void { return this.wm.mouseDown(e); }
  mouseMove(e: MouseEv): void { this.wm.mouseMove(e); }
  mouseUp(e: MouseEv): void { this.wm.mouseUp(e); }
  /** The pointer was cancelled: end the drag (WindowManager.cancelDrag). */
  cancelDrag(): void { this.wm.cancelDrag(); }
  /** true = a window used the key. */
  key(e: KeyEv): boolean { return this.wm.key(e); }
  /** true while a text field owns the keyboard (app hotkeys such as F are off). */
  takesText(): boolean { return this.wm.takesText(); }

  /** Dev/test hook: the picker's selected scenario name (null away from the picker). */
  selectedScenarioName(): string | null {
    const s = this.wm.topModal();
    return s instanceof PickerScreen ? this.a.scenarios[s.selected]?.name ?? null : null;
  }

  /** Dev/test hook: select a scenario in the picker by name. */
  selectScenario(name: string): void {
    const s = this.wm.topModal();
    if (!(s instanceof PickerScreen)) throw new Error('selectScenario: not at the picker');
    const i = this.a.scenarios.findIndex(sc => sc.name === name);
    if (i < 0) throw new Error(`no scenario ${name}`);
    while (s.selected > i) s.key({ key: 'ArrowUp', repeat: false, mods: NO_MODS });
    while (s.selected < i) s.key({ key: 'ArrowDown', repeat: false, mods: NO_MODS });
    this.onInvalidate();
  }
}
