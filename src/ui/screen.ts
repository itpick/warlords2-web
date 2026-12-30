// The results of the boot flow's modal windows (the scenario picker, Game Setup), which are
// `Win`s in the window manager (src/ui/wm.ts). A window ignores keys it receives before it is
// first drawn and repeated Enter/Escape, so one key press never finishes two windows in a row
// (the C remake's 1-second key guard, main.c ShowScenarioSelection/RunEasyGameSetup).
import type { SetupState } from '../engine/setup';

export type ScreenResult =
  | { kind: 'scenario'; index: number }
  | { kind: 'random' }
  | { kind: 'load'; text: string; name: string | null }
  | { kind: 'setup'; state: SetupState }
  | { kind: 'lobbyStart'; view: import('../net/multi').LobbyView }
  | { kind: 'cancel' };

/** The once-only `done` promise shared by screens. */
export class Done {
  readonly promise: Promise<ScreenResult>;
  private settle!: (r: ScreenResult) => void;
  finished = false;
  constructor() { this.promise = new Promise(res => { this.settle = res; }); }
  resolve(r: ScreenResult) { if (!this.finished) { this.finished = true; this.settle(r); } }
}
