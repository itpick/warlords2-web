// The app shell without the DOM: the 1024x768 game desktop Port, the menu bar, and the boot
// flow picker -> Game Setup -> placeholder (main.c:35247 ShowScenarioSelection, main.c:8147
// ShowGameSetup). Input goes only to the current screen, so one key press never reaches two
// screens. src/main.ts connects it to the canvas, the pointer and the keyboard.
import { Clut } from '../gfx/clut';
import { Port } from '../gfx/port';
import { rect } from '../gfx/bitmap';
import { attachFonts } from '../gfx/text';
import type { Assets } from '../data/assets';
import { newSetup, type SetupState } from '../engine/setup';
import { MenuBar } from './menubar';
import { PickerScreen } from './picker';
import { SetupScreen } from './setup';
import { PlaceholderScreen } from './placeholder';
import type { Screen } from './screen';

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
  screen: Screen | null = null;
  screenName: ScreenName = 'boot';
  /** The screen last drawn into the port (a screen takes keys once it has been drawn). */
  drawnName: ScreenName = 'boot';
  setup: SetupState | null = null;
  /** Called whenever the port needs redrawing (main.ts schedules a frame). */
  onInvalidate: () => void = () => {};

  constructor(private readonly a: Assets) {
    this.port = new Port(SCREEN_W, SCREEN_H, new Clut(a.pal));
    this.port.pictures = id => a.pict(id);
    attachFonts(this.port, a.font);
    this.port.smoothSet = a.smooth;
    this.port.smoothBlend = a.blend;
    this.menuBar = new MenuBar(a.menus);
    for (const id of MENU_IDS_DISABLED_MODAL) this.menuBar.setEnabled(id, false);
  }

  private show(name: ScreenName, s: Screen) {
    this.screen = s; this.screenName = name;
    this.onInvalidate();
  }

  /** The boot flow; resolves when the placeholder is up. */
  async run(): Promise<void> {
    for (;;) {
      const picker = new PickerScreen(this.a);
      this.show('picker', picker);
      const r = await picker.done;
      // Escape at the picker quits the original; a page cannot quit, so the picker stays.
      if (r.kind === 'cancel') continue;
      if (r.kind === 'random') {
        // Random map generation is outside M1: straight to the placeholder.
        this.setup = null;
        this.show('placeholder', new PlaceholderScreen(this.a, null));
        return;
      }
      if (r.kind !== 'scenario') continue;
      const st = newSetup(this.a.scenarios[r.index]!, r.index);
      this.setup = st;
      const setup = new SetupScreen(this.a, st);
      this.show('setup', setup);
      const r2 = await setup.done;
      if (r2.kind === 'cancel') continue;   // Escape in Game Setup: back to the picker
      this.show('placeholder', new PlaceholderScreen(this.a, st));
      return;
    }
  }

  /** The desktop, the menu bar, then the current screen. Outside the windows the desktop is
   *  plain black: the original shows Mac OS's desktop there, which the replica leaves out. */
  render(): void {
    const p = this.port;
    p.origin = { x: 0, y: 0 }; p.clip = rect(0, 0, SCREEN_W, SCREEN_H);
    p.rgbForeColor(0, 0, 0); p.paintRect(p.clip);
    this.menuBar.draw(p);
    this.screen?.draw(p);
    p.origin = { x: 0, y: 0 }; p.clip = null;
    this.drawnName = this.screenName;
  }

  mouseDown(x: number, y: number): void {
    const s = this.screen;
    if (!s) return;
    void s.mouseDown(x, y);
    this.onInvalidate();
  }

  key(k: string, info: { repeat?: boolean } = {}): void {
    const s = this.screen;
    if (!s) return;
    s.key(k, info);
    this.onInvalidate();
  }

  /** Dev/test hook: the picker's selected scenario name (null away from the picker). */
  selectedScenarioName(): string | null {
    const s = this.screen;
    return s instanceof PickerScreen ? this.a.scenarios[s.selected]?.name ?? null : null;
  }

  /** Dev/test hook: select a scenario in the picker by name. */
  selectScenario(name: string): void {
    const s = this.screen;
    if (!(s instanceof PickerScreen)) throw new Error('selectScenario: not at the picker');
    const i = this.a.scenarios.findIndex(sc => sc.name === name);
    if (i < 0) throw new Error(`no scenario ${name}`);
    while (s.selected > i) s.key('ArrowUp');
    while (s.selected < i) s.key('ArrowDown');
    this.onInvalidate();
  }
}
