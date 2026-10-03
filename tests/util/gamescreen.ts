// In-game golden tests: a 1024x768 game port with the game windows (openGameWindows) drawn from a
// GameController, compared with one of the original's in-game screenshots.
import { displayLut } from '../../src/gfx/clut';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { rect, type Bitmap, type Rect } from '../../src/gfx/bitmap';
import type { Port } from '../../src/gfx/port';
import type { World } from '../../src/data/world';
import type { GameState } from '../../src/engine/state';
import { capitalXY } from '../../src/engine/armies';
import { GameController, openGameWindows } from '../../src/ui/game/controller';
import { WindowManager } from '../../src/ui/wm';
import { NO_MODS, type Mods, type MouseEv } from '../../src/ui/events';
import { testAssets, writeDump } from './harness';
import { loadPng } from './loadpng';
import { MAC_OS_MASKS } from './masks';
import { diffFraction } from './pixdiff';

export interface GameScreen {
  ctl: GameController; wm: WindowManager; port: Port;
  /** Draws the desktop and the window manager's windows into the port. */
  draw(): void;
  /** Draws, then the fraction of differing pixels in screen rect r; MAC_OS_MASKS are always
   *  masked (M2 preflight P6), callers add cursor boxes (P15: diff redraws first). */
  diff(r: Rect, masks?: Rect[]): number;
  /** Draws, then writes golden / ours / diff crops of r to tests/out/<name>-*.png. */
  dump(name: string, r: Rect): void;
  /** Switch the golden being compared. */
  use(golden: string): void;
  /** Input through the WindowManager, exactly as the app delivers it. */
  click(x: number, y: number, mods?: Partial<Mods>): void;
  press(x: number, y: number, mods?: Partial<Mods>): void;
  /** A move with the button held (the press's window tracks it). */
  drag(x: number, y: number): void;
  release(x: number, y: number): void;
  /** A move with the button up (hover). */
  move(x: number, y: number, mods?: Partial<Mods>): void;
  /** A modifier-only change (Shift / Option / Command key down or up). */
  modifiers(mods: Mods): void;
  key(k: string, mods?: Partial<Mods>): boolean;
  /** Resolves when the step animation ends (GameController.animating). */
  settle(): Promise<void>;
  /** The engine's End Turn, then the human's turn start (GameController.beginHumanTurn; no banner). */
  endTurnForTest(): void;
}

const lut = displayLut();

export function gameScreen(w: World, s: GameState, golden: string, prep?: (c: GameController) => void): GameScreen {
  const a = testAssets();
  const port = makeGamePort(a);
  const ctl = new GameController(a, w, s);
  const wm = new WindowManager();
  openGameWindows(wm, ctl);
  const cap = capitalXY(s, s.current);
  ctl.centerOn(cap.x, cap.y);
  prep?.(ctl);
  let gold: Bitmap = loadPng(`tests/golden/${golden}`);
  let mods: Mods = NO_MODS, t = 0;
  const me = (x: number, y: number, m: Partial<Mods> = {}): MouseEv => ({ x, y, mods: { ...mods, ...m }, when: (t += 20) });
  const draw = () => {
    port.origin = { x: 0, y: 0 }; port.clip = null;
    port.rgbForeColor(0x8888, 0xaaaa, 0xcccc);   // desktop; only ever under masks
    port.paintRect(rect(0, 0, port.width, port.height));
    wm.draw(port);
  };
  draw();
  return {
    ctl, wm, port, draw,
    diff: (r, masks = []) => { draw(); return diffFraction(presentRgba(port, lut), gold, r, [...MAC_OS_MASKS, ...masks]); },
    dump: (name, r) => { draw(); writeDump(name, presentRgba(port, lut), gold, r); },
    use: g => { gold = loadPng(`tests/golden/${g}`); },
    click: (x, y, m) => { wm.mouseDown(me(x, y, m)); wm.mouseUp(me(x, y, m)); },
    press: (x, y, m) => { wm.mouseDown(me(x, y, m)); },
    drag: (x, y) => { wm.mouseMove(me(x, y)); },
    release: (x, y) => { wm.mouseUp(me(x, y)); },
    move: (x, y, m) => { wm.mouseMove(me(x, y, m)); },
    modifiers: m => { mods = m; wm.modifiers(m); },
    key: (k, m) => wm.key({ key: k, repeat: false, mods: { ...NO_MODS, ...m } }),
    settle: () => ctl.animating,
    endTurnForTest: () => { ctl.send({ type: 'endTurn' }); ctl.beginHumanTurn(ctl.state.current); },
  };
}
