// A full-screen modal step of the game (the original's modal windows: the scenario picker,
// Game Setup, ...). Coordinates are screen coordinates on the 1024x768 game desktop; a
// screen sets the port's origin and clip to its window while it draws.
import type { Port } from '../gfx/port';
import type { Level, Options } from '../engine/setup';

/** The Game Setup choices handed on to the game (Task 11 fills it in). */
export type SetupState = { options: Options; levels: Level[] };

export type ScreenResult =
  | { kind: 'scenario'; index: number }
  | { kind: 'random' }
  | { kind: 'setup'; state: SetupState }
  | { kind: 'cancel' };

export interface Screen {
  draw(p: Port): void;
  mouseDown(x: number, y: number): Promise<void> | void;
  /** A KeyboardEvent.key value ('Enter', 'Escape', 'ArrowUp', ...). */
  key(k: string): void;
  /** Resolves once, when the screen is finished. */
  done?: Promise<ScreenResult>;
}

/** The once-only `done` promise shared by screens. */
export class Done {
  readonly promise: Promise<ScreenResult>;
  private settle!: (r: ScreenResult) => void;
  finished = false;
  constructor() { this.promise = new Promise(res => { this.settle = res; }); }
  resolve(r: ScreenResult) { if (!this.finished) { this.finished = true; this.settle(r); } }
}
