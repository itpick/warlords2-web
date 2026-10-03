// The game's turn flow in the app: plays the engine's events in order (the turn banner, the hero
// offer, the turn-1 production windows, the computer sides' progress strips), dispatches the
// menu commands and End Turn, and opens the screens the map interaction asks for. main.c
// AdvanceToNextPlayer (the AI branch and the human turn start) and BeginNewGame's turn 1 (the
// banner, ShowHeroHire(start, true), ShowCityBuildSelection for each own city); the controls come
// alive when the main loop runs again (sControlsLive).
import type { Assets } from '../../data/assets';
import type { GameEvent } from '../../engine/commands';
import type { Point } from '../../engine/state';
import { buildStack } from '../../engine/stack';
import { wait } from '../speed';
import type { Win, WindowManager } from '../wm';
import { BannerWindow } from './banner';
import { CityWindow } from './citywin';
import { HeroWindow } from './herowin';
import type { GameController, UiRequest } from './controller';
import { CMD, commandEnabled, ownTurn } from './menus';

const TICK_MS = 1000 / 60;
/** main.c AdvanceToNextPlayer: a computer side's strip stays up until 105 ticks after its start
 *  and 60 after its end (PPC FUN_1000d808). */
const AI_HOLD_FROM_START = 105, AI_HOLD_FROM_END = 60;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class GameFlow {
  /** Nested flows in progress (play, endTurn, a window the map asked for). */
  private running = 0;
  /** The modal window the flow waits on (the player's turn to act), or null. */
  private waiting: Win | null = null;
  /** SysBeep count (sound is milestone 5; tests read it). */
  beeps = 0;
  /** Screens and notices of later milestones the flow was asked for (placeholders). */
  readonly placeholders: string[] = [];
  /** A flow that failed (an engine throw): main.ts shows it on the canvas. */
  onError: (err: unknown) => void = err => { console.error(err); };
  /** Test hook: each computer side's strip progress as it is set. */
  onAiProgress: (player: number, progress: number) => void = () => {};

  constructor(private readonly a: Assets, private readonly wm: WindowManager, readonly ctl: GameController) {
    ctl.onEndTurn = () => this.spawn(this.endTurn());
    ctl.onUi = u => this.ui(u);
    ctl.onError = err => this.onError(err);
  }

  /** Nothing runs on its own: no step animation, no AI hold or other wait; a window waiting for
   *  the player counts as idle (the replay's wait steps block on this). */
  get idle(): boolean {
    if (this.ctl.anim !== null) return false;
    return this.running === 0 || this.waiting !== null;
  }

  /** Plays `events` (from newGame or a command) in order; when the outermost flow ends the player
   *  has the controls (main.c: the main loop sets sControlsLive). */
  async play(events: GameEvent[]): Promise<void> {
    this.running++;
    try {
      await this.playEvents(events);
    } finally {
      this.running--;
    }
    if (this.running === 0) {
      const c = this.ctl;
      c.phase = 'play';
      c.controlsLive = true;
      c.shortcutsLive = true;
      c.onChange();
    }
  }

  private async modal<T>(w: Win, done: Promise<T>): Promise<T> {
    this.waiting = w;
    try {
      return await this.wm.run(w, done);
    } finally {
      if (this.waiting === w) this.waiting = null;
    }
  }

  private async playEvents(events: GameEvent[]): Promise<void> {
    const c = this.ctl;
    for (const e of events) {
      switch (e.type) {
        case 'turnBegins': {
          // main.c: selection cleared, centred on the capital (P19: one place for these rules);
          // the buttons stay grey from the banner on until the main loop (banner_t1_full.png)
          c.beginHumanTurn(e.player);
          c.controlsLive = false;
          c.shortcutsLive = false;
          c.phase = 'banner';
          c.onChange();
          const b = new BannerWindow(this.a, c.state.players[e.player]?.name ?? '', e.turn);
          await this.modal(b, b.done);
          break;
        }
        case 'heroOffer': {
          c.phase = 'hero';
          c.onChange();
          const h = new HeroWindow(this.a, c, e.offer);
          const ans = await this.modal(h, h.done);
          await this.playEvents(c.send({ type: 'answerHero', hire: ans.hire, name: ans.name, female: ans.female }));
          break;
        }
        case 'heroHired':
          // the paid offer's "And the hero brings N allies!" notice (DAT 462/463, PPC FUN_10032e2c)
          // has no View in the replica yet (milestone 5)
          if (e.allies > 0) this.placeholder(`allies:${e.allies}`);
          break;
        case 'cityProduction': {
          // the controls (not the shortcut slots) are live under the turn-1 production window
          // (city_t1_full.png: the treasury and Next lit)
          c.phase = 'city';
          c.controlsLive = true;
          c.onChange();
          // the window sends setProduction itself (Task 17); only await and remove it
          const w = new CityWindow(this.a, c, e.city);
          await this.modal(w, w.done);
          break;
        }
        case 'aiTurn':
          await this.aiTurn(e.player);
          break;
        default:
          break;
      }
    }
  }

  /** main.c AdvanceToNextPlayer, a computer side: selection cleared, the buttons grey, the side's
   *  strip at 5 then 100 (ExecuteAITurn between: the M2 stub has no steps), held until 105 ticks
   *  after the start and 60 after the end; then the strip goes. */
  private async aiTurn(player: number): Promise<void> {
    const c = this.ctl;
    c.phase = 'ai';
    c.selection = null; c.preview = null;
    c.controlsLive = false;
    c.shortcutsLive = false;
    const start = now();
    c.ai = { player, progress: 5 };
    this.onAiProgress(player, 5);
    c.onChange();
    c.ai = { player, progress: 100 };
    this.onAiProgress(player, 100);
    c.onChange();
    const end = now();
    await wait(Math.max(AI_HOLD_FROM_END * TICK_MS, start + AI_HOLD_FROM_START * TICK_MS - end));
    c.ai = null;
    c.selection = null;   // FUN_1000d808: halo off
    c.onChange();
  }

  /** Game > End Turn (1900), the End Turn slot, Return / Enter: the selection goes, the engine's
   *  End Turn runs the other sides, then the next human turn plays. */
  async endTurn(): Promise<void> {
    const c = this.ctl;
    if (!ownTurn(c) || c.anim !== null || c.state.pending) return;
    c.selection = null; c.preview = null;
    c.controlsLive = false;
    c.shortcutsLive = false;
    await this.play(c.send({ type: 'endTurn' }));
  }

  /** A menu command (or a control-window command the controller does not own). */
  command(cmd: number): void {
    if (!commandEnabled(this.ctl, cmd)) { this.beep(); return; }
    switch (cmd) {
      case CMD.endTurn: this.spawn(this.endTurn()); return;
      case CMD.moveAll: this.spawn(this.moveAll()); return;
      case CMD.moveGroup: case CMD.cancelPath: case CMD.nextGroup: case CMD.deselect:
        this.ctl.command(cmd);
        return;
      default: this.beep();
    }
  }

  /** Orders > Move All Armies (PPC FUN_10041cf8, main.c MoveAllArmies): the engine runs every
   *  group's orders (the selected stack first, then nearest-first from the Next Group reference,
   *  FUN_1005619c); the screen plays them one group after the other: each group is selected, its
   *  start tile revealed (RevealTile before MoveAllRunOrders), its steps animated, while the
   *  groups still to come stand on their start tiles (GameController.held). */
  private async moveAll(): Promise<void> {
    const c = this.ctl;
    const before = c.state, first = c.selectedArmies();
    const events = c.send({ type: 'moveAll', armies: first });
    type Seg = { armies: number[]; from: Point | null; events: GameEvent[] };
    const segs: Seg[] = [{ armies: first, from: null, events: [] }];
    for (const e of events) {
      if (e.type === 'moveAllGroup') segs.push({ armies: e.armies, from: e.from, events: [] });
      else segs.at(-1)!.events.push(e);
    }
    // every record that moves is held on its start until its group plays
    c.held = new Map();
    for (const sg of segs)
      for (const e of sg.events)
        if (e.type === 'moved')
          for (const i of e.armies) {
            const a0 = before.armies[i];
            if (a0 && !c.held.has(i)) c.held.set(i, sg.from ?? { x: a0.x, y: a0.y });
          }
    this.running++;
    try {
      for (const sg of segs) {
        if (sg.from) {
          const lead = sg.armies[0]!;
          c.selection = { lead, slots: buildStack(c.state, c.w, lead) };
          c.preview = null;
          c.reveal(sg.from.x, sg.from.y);
          c.onChange();
        }
        for (const e of sg.events) if (e.type === 'moved') for (const i of e.armies) c.held.delete(i);
        if (sg.events.length) await c.playMoveEvents(sg.events);
      }
    } finally {
      c.held = new Map();
      this.running--;
      c.onChange();
    }
  }

  /** What the map interaction asks for. */
  private ui(u: UiRequest): void {
    switch (u.kind) {
      case 'beep': this.beep(); return;
      case 'command': this.command(u.id); return;
      case 'cityProduction':
        if (this.ctl.phase === 'play') this.spawn(this.play([{ type: 'cityProduction', city: u.city }]));
        return;
      // milestone 3 (combat, boats), milestone 5 (city Info pane, site info, the Military Advisor,
      // the help screens): placeholders that beep
      default:
        this.placeholder(u.kind);
        this.beep();
    }
  }

  private placeholder(what: string): void {
    this.placeholders.push(what);
    if (this.placeholders.length > 50) this.placeholders.shift();
  }

  /** Runs a flow started by an event handler; a failure goes to onError. */
  spawn(p: Promise<void>): void { p.catch(err => this.onError(err)); }

  /** SysBeep (sound is milestone 5). */
  private beep(): void { this.beeps++; }
}
