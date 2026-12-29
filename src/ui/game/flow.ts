import type { HeroOffer } from '../../engine/state';
// The game's turn flow in the app: plays the engine's events in order (the turn banner, the hero
// offer, the turn-1 production windows, the computer sides' progress strips), dispatches the
// menu commands and End Turn, and opens the screens the map interaction asks for. main.c
// AdvanceToNextPlayer (the AI branch and the human turn start) and BeginNewGame's turn 1 (the
// banner, ShowHeroHire(start, true), ShowCityBuildSelection for each own city); the controls come
// alive when the main loop runs again (sControlsLive).
import { capitalXY } from '../../engine/armies';
import type { Assets } from '../../data/assets';
import type { GameEvent } from '../../engine/commands';
import type { GameState, Point } from '../../engine/state';
import { buildStack } from '../../engine/stack';
import { play as playSnd } from '../../audio';
import { soundForBeep, soundForCityCaptured, soundForKill, soundForTurnBegin, soundForWarIntro } from '../../audio/events';
import { MUSIC, selectMusic } from '../../audio/music';
import { speed as currentSpeed, wait, type Speed } from '../speed';
import type { Win, WindowManager } from '../wm';
import { showHelmet, hideHelmet, helmetTickMs, voiceSecondsToTicks } from './helmet';
import { playVoice, voiceAudible, voiceSeconds, type VoiceName } from '../../audio/voice';
import { BannerWindow } from './banner';
import { BattleWindow, warIntro } from './battlewin';
import { CityWindow } from './citywin';
import { BuyWindow } from './buywin';
import { HeroWindow } from './herowin';
import { MedalWindow } from './medalwin';
import { NoticeWindow } from './notice';
import { PillageWindow } from './pillagewin';
import { VictoryWindow } from './victorywin';
import { TempleWindow } from './templewin';
import { QuestWindow } from './questwin';
import { questActive, questOffered } from '../../engine/quests';
import { StackWindow } from './stackwin';
import { formatLine } from './dialogs';
import { sageFinds, siteUnder, stackHasHero, templeUnder, type SageFind } from '../../engine/search';
import { flagBearer } from '../../engine/heroact';
import { HeroInspectWindow, HeroLevelsWindow, PromotionWindow, SageItemsWindow } from './herowins';
import type { SageItems } from './sitewins';
import { MAP_VIEW_H, MAP_VIEW_W } from './layout';
import { SITE_SAGE } from '../../engine/init';
import { SageWindow, SearchWindow, SiteWindow } from './sitewins';
import { AskWindow } from './askwin';
import { InfoMenus, isInfoCommand } from './infomenu';
import { ConquestWindow, PeaceWindow } from './peacewin';
import { CLASSIC_LAYOUT } from './layout';
import type { GameController, UiRequest } from './controller';
import { CMD, commandEnabled, ownTurn } from './menus';
import { orderCommand, showSignpost, type OrdersHost } from './ordersflow';
import { BonusWindow } from './bonuswin';
import { ItemsWindow } from './itemswin';
import { SettingsWindow } from './settingswin';
import { ShortcutsWindow } from './shortcutswin';
import { cleanUpWindows, PANEL_COMMANDS, togglePanel } from './panels';
import { nearestCity, nearestOwnCity, nearestSite, TAB_RUINS, viewCentre } from './viewrules';

const TICK_MS = 1000 / 60;
/** main.c AdvanceToNextPlayer: a computer side's strip stays up until 105 ticks after its start
 *  and 60 after its end (PPC FUN_1000d808). */
const AI_HOLD_FROM_START = 105, AI_HOLD_FROM_END = 60;
/** The 'quick' mode: how much faster battles run, and the ticks a computer side's strip is held
 *  when its armies moved, and when nothing of it was shown. */
const QUICK_BATTLE = 2.5, QUICK_HOLD_MOVED = 20, QUICK_HOLD_IDLE = 4;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class GameFlow {
  /** Nested flows in progress (play, endTurn, a window the map asked for). */
  private running = 0;
  /** The modal window the flow waits on (the player's turn to act), or null. */
  private waiting: Win | null = null;
  private readonly info = new InfoMenus();
  /** SysBeep count (sound is milestone 5; tests read it). */
  beeps = 0;
  /** Screens and notices of later milestones the flow was asked for (placeholders). */
  readonly placeholders: string[] = [];
  /** A flow that failed (an engine throw): main.ts shows it on the canvas. */
  onError: (err: unknown) => void = err => { console.error(err); };
  /** Test hook: each computer side's strip progress as it is set. */
  onAiProgress: (player: number, progress: number) => void = () => {};
  /** Save and End Turn (set by the app). */
  onSaveAndEndTurn: () => void = () => {};
  /** The AI-trace recorder: set by the harness (tests/e2e), fed every side's dump record. */
  /** Called once a turn has ended and the next is ready (the app autosaves). */
  onTurnEnded: () => void = () => {};
  onAiTrace: (record: { side: number; text: string; seed: number; turn: number }) => void = () => {};
  /** The AI-trace recorder (the harness sets it): fed every side's dump record. */
  /** The helmet's blink counters (Dice(1,30,10)), for the tests; empty before any line. */
  helmetCycles: number[] = [];
  /** HelmetVoice's Dice(1,30,10) (main.c:32045); the engine's newGame rolls its own copy
   *  for the RNG stream — this one only picks the web's blink phase (no stream to keep). */
  private helmetCycle(): number {
    return 10 + Math.floor(Math.random() * 31);
  }

  /** Tests pin a mode. The running game reads speed() at each battle and timed pause, so a
   *  dev toggle applies to the next one rather than only the next page load. */
  private readonly pinnedSpeed: Speed | undefined;
  private readonly pause: (ms: number) => Promise<void>;

  constructor(
    private readonly a: Assets, private readonly wm: WindowManager, readonly ctl: GameController,
    opts: { speed?: Speed; wait?: (ms: number) => Promise<void> } = {},
  ) {
    this.pinnedSpeed = opts.speed;
    this.pause = opts.wait ?? wait;
    ctl.onEndTurn = () => this.spawn(this.endTurn());
    ctl.onUi = u => this.ui(u);
    ctl.onError = err => this.onError(err);
    ctl.onCombat = ev => this.combat(ev);
  }

  private speedMode(): Speed {
    return this.pinnedSpeed ?? currentSpeed();
  }

  /** The screen's size (the app's viewport; the original's 1024x768 without one). */
  screen: () => { width: number; height: number } = () => ({ width: 1024, height: 768 });

  /** Where the side's starting city is on the screen; none in the Classic 1024x768 layout, where
   *  the head and the banner keep the original's own spots. */
  private cityPoint(player: number): { x: number; y: number } | undefined {
    if (this.ctl.layout === CLASSIC_LAYOUT) return undefined;
    const cap = capitalXY(this.ctl.state, player);
    return this.ctl.cityOnScreen(cap.x, cap.y);
  }

  /** The hero offer, over the side's starting city like the talking head and the banner. */
  private heroWindow(offer: HeroOffer): HeroWindow {
    return new HeroWindow(this.a, this.ctl, offer, { at: this.cityPoint(offer.player), screen: this.screen() });
  }

  /** The talking head with one line (main.c HelmetVoice 32005): the eyes blink while the
   *  voice plays (the decoded buffer's seconds; the flow still awaits the play, so a slow
   *  decode extends the show like the original's channel-busy loop), 18 ticks (Wait(6))
   *  more, then it goes. Every speed keeps the voice (PlayVoice reads no speed gate,
   *  main.c:485; only the effects' PlaySound returns at Instant, main.c:215); no context
   *  or a failed decode is a silent helmet, like the original's failed GetResource.
   *  Resolves when the head is gone. `cycle` is the blink counter the call rolls
   *  (Dice(1,30,10), main.c:32045). */
  async helmet(snd: VoiceName, cycle = 0, at?: { x: number; y: number }): Promise<void> {
    if (!voiceAudible()) return;          // HelmetVoice returns at sSoundMaster == 0 (32018)
    this.helmetCycles.push(cycle);
    showHelmet(this.wm, cycle, voiceSecondsToTicks(voiceSeconds(snd)), at);
    const secs = await playVoice(snd).then(() => voiceSeconds(snd));
    const shown = this.wm.helmet;
    if (!shown) return;                   // cancelled by a later line (one at a time)
    shown.voiceTicks = voiceSecondsToTicks(secs);
    await this.pause(helmetTickMs(18));   // Wait(6): the linger after the voice ends
    if (this.wm.helmet === shown) hideHelmet(this.wm);
  }

  /** Nothing runs on its own: no step animation, no AI hold or other wait; a window waiting for
   *  the player counts as idle (the replay's wait steps block on this). */
  get idle(): boolean {
    if (this.ctl.anim !== null) return false;
    return this.running === 0 || this.waiting !== null;
  }

  /** Plays `events` (from newGame or a command) in order; when the outermost flow ends the player
   *  has the controls (main.c: the main loop sets sControlsLive). `remote` marks the claimed
   *  human side whose turn this is on another device (multiplayer): the play ends in the
   *  'remote' phase — controls grey, the strips highlight the side — instead of live. */
  async play(events: GameEvent[], remote: number | null = null): Promise<void> {
    this.running++;
    try {
      // Begin Game: the helmet says vbegin on the bare desktop before the game windows open
      // (main.c BeginNewGame 39171: HelmetVoice(SND_VBEGIN) after ShowGameSetup, before the
      // first banner). Only when this flow is the game's first (turn 1 with no prior banner).
      if (events[0]?.type === 'turnBegins' && (events[0] as { turn?: number }).turn === 1 && this.ctl.state.turn === 1) {
        // the map on the starting city first, the head over it
        const side = (events[0] as { player: number }).player;
        this.ctl.beginHumanTurn(side);
        this.ctl.controlsLive = false;
        this.ctl.onChange();
        await this.helmet('1008-vbegin', this.helmetCycle(), this.cityPoint(side));
      }
      await this.playEvents(events);
    } finally {
      this.running--;
    }
    if (this.running === 0) {
      const c = this.ctl;
      c.phase = c.state.over ? 'over' : remote !== null && c.state.current === remote ? 'remote' : 'play';
      c.remote = remote !== null && c.state.current === remote && !c.state.over ? { player: remote } : null;
      c.controlsLive = c.phase === 'play';
      c.shortcutsLive = c.phase === 'play';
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

  /** The city window with its dialogs: Rename / Raze ask, Build Prod opens the army shop. */
  private cityWindow(city: number, startTab?: number): CityWindow {
    const w = new CityWindow(this.a, this.ctl, city, startTab === undefined ? {} : { startTab });
    w.ask = (lines, name) => { const d = new AskWindow(lines, name); return this.wm.run(d, d.closed); };
    w.openShop = ci => { const d = new BuyWindow(this.a, this.ctl, ci); return this.wm.run(d, d.done); };
    return w;
  }

  private async playEvents(events: GameEvent[]): Promise<void> {
    const c = this.ctl;
    for (const e of events) {
      switch (e.type) {
        case 'turnBegins': {
          if (e.trace) this.onAiTrace(e.trace);
          // the computer turns' pictures are done: the map is the state again
          c.display = null; c.anim = null;
          // main.c: selection cleared, centred on the capital (P19: one place for these rules);
          // the buttons stay grey from the banner on until the main loop (banner_t1_full.png)
          c.beginHumanTurn(e.player);
          c.controlsLive = false;
          c.shortcutsLive = false;
          c.phase = 'banner';
          c.onChange();
          // a human turn's music, then the banner (AdvanceToNextPlayer main.c:33846 and
          // BeginNewGame main.c:39419: LoadAndPlayMusic(MUSIC_STATE_TURN) before
          // ShowTurnSplash; PPC FUN_10065d24 / FUN_10029ac0 SelectMusic(1)); a tune already
          // playing for the state goes on (FUN_10092484's same-state check)
          selectMusic(MUSIC.turn);
          // the turn banner's bong, as the splash appears (ShowTurnSplash, main.c:32190)
          playSnd(soundForTurnBegin());
          const b = new BannerWindow(this.a, c.state.players[e.player]?.name ?? '', e.turn, this.cityPoint(e.player), this.screen());
          await this.modal(b, b.done);
          break;
        }
        case 'heroOffer': {
          c.phase = 'hero';
          c.onChange();
          // RINT11 with the offer; it stays until the next state (ShowHeroHire main.c:24944,
          // PPC FUN_10065d24 SelectMusic(4))
          selectMusic(MUSIC.hero);
          const h = this.heroWindow(e.offer);
          const ans = await this.modal(h, h.done);
          await this.playEvents(c.send({ type: 'answerHero', hire: ans.hire, name: ans.name, female: ans.female }));
          break;
        }
        case 'heroPromoted': {
          c.phase = 'dialog';
          c.onChange();
          selectMusic(MUSIC.promote);
          const pw = new PromotionWindow(this.a, e);
          await this.modal(pw, pw.closed);
          selectMusic(MUSIC.turn);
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
          const w = this.cityWindow(e.city);
          await this.modal(w, w.done);
          break;
        }
        case 'aiTurn':
          this.aiStart(e.player);
          break;
        case 'aiProgress':
          this.aiProgress(e.player, e.progress);
          break;
        case 'aiShow':
          await this.aiShow(e);
          break;
        case 'aiStep':
          await this.aiStep(e);
          break;
        case 'battle':
          if (this.aiRun) await this.aiBattle(e);
          break;
        case 'aiTurnEnd':
          if (e.trace) this.onAiTrace(e.trace);
          await this.aiEnd(e.player);
          break;
        case 'sideEliminated':
          await this.notice([formatElim(this.a.dat[e.line] ?? '', this.ctl.state.players[e.player]?.name ?? '')]);
          break;
        case 'questFailed':
        case 'questCompleted':
          await this.questEvent(e);
          break;
        case 'peaceOffer':
          await this.peaceOffer();
          break;
        case 'gameWon':
          await this.gameWon(e.player);
          c.phase = 'over';
          break;
        case 'diplomacy':
          // FUN_1003cac4(DAT 581 / 580, 20 ticks) in the computer turn's info strip
          if (this.aiRun && c.ai) {
            const msg = formatElim(this.a.dat[e.war ? 581 : 580] ?? '', c.state.players[e.other]?.name ?? '');
            c.ai = { ...c.ai, msg };
            c.onChange();
            await this.tick(20);
          }
          break;
        case 'noHumanLeft':
          await this.notice([this.a.dat[215] ?? '', this.a.dat[216] ?? '']);
          if (this.ctl.state.over) this.ctl.phase = 'over';
          break;
        default:
          break;
      }
    }
  }

  /** The computer turn being played: its side, when its strip went up. */
  private aiRun: { player: number; start: number; moved: boolean } | null = null;

  /** main.c AdvanceToNextPlayer, a computer side: selection cleared, the buttons grey, the side's
   *  strip at 5 (ExecuteAITurn follows: aiProgress, aiShow / aiStep, battles, then aiTurnEnd). */
  private aiStart(player: number): void {
    const c = this.ctl;
    // the computer turn's tune, played once (main.c:33785 LoadAndPlayMusic(MUSIC_STATE_AITURN),
    // PPC FUN_100410ec SelectMusic(2)); the next side's turn keeps it while it lasts
    const noHuman = !c.state.players.some(p => p.alive && p.human);
    selectMusic(MUSIC.aiTurn, { noHuman });
    c.phase = 'ai';
    c.selection = null; c.preview = null;
    c.controlsLive = false;
    c.shortcutsLive = false;
    this.aiRun = { player, start: now(), moved: false };
    c.ai = { player, progress: 5 };
    this.onAiProgress(player, 5);
    c.onChange();
  }

  /** main.c AISetProgress: the strip's value, the info area redrawn. */
  private aiProgress(player: number, progress: number): void {
    const c = this.ctl;
    c.ai = { player, progress };
    this.onAiProgress(player, progress);
    c.onChange();
  }

  /** The map as the engine stood at an aiShow: the event's sparse armies (the shown stack at its
   *  record indexes) filled from the final state — the whole-table clone per shown move made
   *  computer turns crawl at 1000 records. */
  private aiFrame(e: Extract<GameEvent, { type: 'aiShow' }>): GameState {
    const st = this.ctl.state;
    const armies = st.armies.slice();
    for (const [i, a] of e.armies.entries()) {
      if (!a) continue;
      // armies that died later in the turn shorten the list: the numbers between are filled
      // with no one's, off the map, so that nothing reads a gap
      while (armies.length < i) armies.push({ ...a, x: -1, y: -1, owner: -1, group: 0 });
      armies[i] = a;
    }
    return {
      ...st,
      armies,
      cities: st.cities.map((ct, i) => (e.owners[i] === undefined || e.owners[i] === ct.owner ? ct : { ...ct, owner: e.owners[i]! })),
    };
  }

  /** main.c AIShowStack (PPC FUN_100651cc / FUN_10055c64): the computer's stack selected (the
   *  halo), RevealTile keeps it in view, the map redrawn, 1 tick. Fast speed does not wait. */
  private async aiShow(e: Extract<GameEvent, { type: 'aiShow' }>): Promise<void> {
    const c = this.ctl;
    const frame = this.aiFrame(e);
    const lead = frame.armies[e.lead];
    c.anim = null;
    c.display = { map: frame, info: frame, selection: lead ? { lead: e.lead, slots: buildStack(frame, c.w, e.lead) } : null, stepping: true };
    if (lead) c.reveal(lead.x, lead.y);
    c.onChange();
    await this.tick(1);
  }

  /** main.c AIAnimateStep: the shown stack one tile on, RevealTile, the map redrawn, 1 tick. */
  private async aiStep(e: Extract<GameEvent, { type: 'aiStep' }>): Promise<void> {
    const c = this.ctl;
    if (this.aiRun) this.aiRun.moved = true;
    c.anim = { armies: e.armies, at: e.at };
    if (c.display?.selection) c.display = { ...c.display, selection: { ...c.display.selection } };
    c.reveal(e.at.x, e.at.y);
    c.onChange();
    await this.tick(1);
  }

  /** main.c CheckAndResolveCombat for a computer attacker: shown when a human defends or the
   *  computer's moves are shown (not with Hidden Map); "<side>, you are being attacked!" in the
   *  info area for 15 ticks first, then the battle window with its kill steps, which closes on its
   *  own 50 ticks after the result lines (ShowBattle's BattleWait(50), no click). Fast speed shows
   *  only a human defender's battle, at its result. */
  private async aiBattle(e: Extract<GameEvent, { type: 'battle' }>): Promise<void> {
    const c = this.ctl;
    const humanDef = e.defSide >= 0 && e.defSide < 8 && c.state.players[e.defSide]?.human === true;
    const shown = !c.state.options.hiddenMap || c.state.players[e.attSide]?.observe === true;
    const fast = this.speedMode() === 'fast';
    if (!(humanDef || (shown && !fast))) return;
    if (this.aiRun) this.aiRun.moved = true;
    const run = this.aiRun;
    if (run && c.ai) {
      const name = e.defSide >= 0 && e.defSide < 8 ? c.state.players[e.defSide]?.name ?? '' : '';
      const msg = e.defSide >= 0 && e.defSide < 8 ? formatElim(this.a.dat[754] ?? '%s, you are being attacked!', name) : (this.a.dat[755] ?? '');
      c.ai = { ...c.ai, msg };
      c.onChange();
      await this.battleTicks(15);
    }
    c.phase = 'battle';
    c.onChange();
    const bw = new BattleWindow(this.a, e, { speed: this.speedMode() });
    this.wm.add(bw);
    if (!fast) {
      let lastKill = -1;
      while (bw.phase().kind !== 'result') {
        await this.battleTicks(1);
        bw.elapse(1);
        const ph = bw.phase();
        if (ph.kind === 'boom' && ph.kill !== lastKill) {
          lastKill = ph.kill;
          playSnd(soundForKill(e.kills[ph.kill]!.side));
        }
        c.onChange();
      }
      await this.battleTicks(50);
    }
    bw.close();
    this.wm.remove(bw);
    if (c.ai) { const { msg: _m, ...rest } = c.ai; void _m; c.ai = rest; }
    c.phase = 'ai';
    c.onChange();
  }

  /** The end of a computer side's turn (FUN_1000d808: the halo off): the strip at 100, held until
   *  105 ticks after its start and 60 after its end (PPC FUN_1000d808); then the strip goes. */
  private async aiEnd(player: number): Promise<void> {
    const c = this.ctl;
    const start = this.aiRun?.start ?? now();
    c.ai = { player, progress: 100 };
    this.onAiProgress(player, 100);
    c.anim = null;
    if (c.display) c.display = { ...c.display, selection: null };
    c.onChange();
    const end = now();
    if (this.speedMode() === 'quick')
      await this.pause((this.aiRun?.moved ? QUICK_HOLD_MOVED : QUICK_HOLD_IDLE) * TICK_MS);
    else await wait(Math.max(AI_HOLD_FROM_END * TICK_MS, start + AI_HOLD_FROM_START * TICK_MS - end));
    this.aiRun = null;
    c.ai = null;
    c.selection = null;   // FUN_1000d808: halo off
    c.onChange();
  }

  /** `n` ticks of a battle: the original's, 2.5x as fast in 'quick' mode (not used in fast). */
  private battleTicks(n: number): Promise<void> {
    return this.pause(n * TICK_MS / (this.speedMode() === 'quick' ? QUICK_BATTLE : 1));
  }

  /** `n` ticks at the original's pacing (none in fast mode). */
  private tick(n: number): Promise<void> {
    if (this.speedMode() === 'fast') return Promise.resolve();
    return this.pause(n * TICK_MS);
  }

  /** Game > End Turn (1900), the End Turn slot, Return / Enter: the selection goes, the engine's
   *  End Turn runs the other sides, then the next human turn plays. */
  async endTurn(): Promise<void> {
    const c = this.ctl;
    if (!ownTurn(c) || c.anim !== null || c.state.pending) return;
    c.selection = null; c.preview = null;
    c.controlsLive = false;
    c.shortcutsLive = false;
    const before = c.state;
    const events = c.send({ type: 'endTurn' });
    // the computer turns play over the map as it stood (each aiShow brings its own picture)
    if (events.some(e => e.type === 'aiTurn')) c.display = { map: before, info: before, selection: null };
    await this.play(events);
    this.onTurnEnded();
  }

  /** A menu command (or a control-window command the controller does not own). */
  command(cmd: number): void {
    if (!commandEnabled(this.ctl, cmd)) { this.beep(); return; }
    switch (cmd) {
      case CMD.endTurn: this.spawn(this.endTurn()); return;
      case CMD.moveAll: this.spawn(this.moveAll()); return;
      case CMD.undo: case CMD.moveGroup: case CMD.cancelPath: case CMD.nextGroup: case CMD.deselect:
      case CMD.leaveGroup: case CMD.defend:
        this.ctl.command(cmd);
        return;
      case CMD.search: this.spawn(this.search()); return;
      // a shortcut button's Save and End Turn: saving is the app's
      case CMD.saveAndEndTurn: this.onSaveAndEndTurn(); return;
      case CMD.inspectHeroes: this.spawn(this.dialog(() => this.inspectHeroes())); return;
      case CMD.heroLevels: this.spawn(this.dialog(() => { const w = new HeroLevelsWindow(this.a, this.ctl); return this.modal(w, w.done); })); return;
      case CMD.plantFlag:
        this.ctl.send({ type: 'plantFlag', army: flagBearer(this.ctl.state, this.ctl.w, this.ctl.selectedArmies().slice(0, 1)) });
        this.ctl.onChange();
        return;
      default:
        if (isInfoCommand(cmd)) this.spawn(this.showInfo(cmd));
        else if (!orderCommand(this.orders(), cmd) && !this.windowCommand(cmd)) this.beep();
    }
  }

  /** What the Orders menu's own flows use of this one (ordersflow.ts). */
  private orders(): OrdersHost {
    return {
      a: this.a, ctl: this.ctl,
      modal: (w, done) => this.modal(w, done),
      notice: lines => this.notice(lines),
      flow: body => this.spawn(this.dialog(body)),
    };
  }

  /** A Reports or History window. */
  private showInfo(cmd: number): Promise<void> {
    return this.dialog(() => {
      const { win, done } = this.info.window(this.ctl, cmd, this.wm);
      return this.modal(win, done);
    });
  }

  /** Runs a window the player opened, in the 'dialog' phase. */
  private async dialog(run: () => Promise<unknown>): Promise<void> {
    const c = this.ctl;
    this.running++;
    try {
      c.phase = 'dialog';
      c.onChange();
      await run();
    } finally {
      this.running--;
      if (this.running === 0) {
        c.phase = c.state.over ? 'over' : 'play';
        c.onChange();
      }
    }
  }

  /** A side's quest ends: the two "Alas!" lines, or View 4200 to the victory tune. */
  private async questEvent(e: GameEvent): Promise<void> {
    const c = this.ctl;
    if (e.type === 'questFailed') {
      await this.notice(e.lines.map(i => this.a.dat[i] ?? ''));
    } else if (e.type === 'questCompleted') {
      c.phase = 'dialog';
      c.onChange();
      selectMusic(MUSIC.victory);                     // FUN_10092484(3)
      const w = new QuestWindow(this.a, c, e);
      await this.modal(w, w.done);
    }
  }

  /** The quest after an item was taken (PPC FUN_10095330 / FUN_10053330). */
  private async itemQuest(): Promise<void> {
    const c = this.ctl;
    if (!questActive(c.state, c.state.current)) return;
    for (const e of c.send({ type: 'checkItemQuest' })) await this.questEvent(e);
  }

  /** Heroes > Inspect Heroes: the hero nearest the selected stack, or the view's middle, first. */
  private inspectHeroes(): Promise<void> {
    const c = this.ctl, lead = c.selection ? c.state.armies[c.selection.lead] : undefined;
    const middle = (v: number, size: number) => Math.trunc((v / c.tile() + size / 2) / 40);
    const focus = lead ? { x: lead.x, y: lead.y } : { x: middle(c.view.x, MAP_VIEW_W), y: middle(c.view.y, MAP_VIEW_H) };
    const w = new HeroInspectWindow(this.a, c, focus, (army, item, take) => {
      c.send({ type: take ? 'takeItem' : 'dropItem', army, item });
      c.rebuildSelection();                                      // a flying or movement item changes the stack
    });
    return this.modal(w, w.done).then(() => this.itemQuest());
  }

  /** The sage's "Items" (View 4130) and the three lines it answers with (DAT 353-356, 360). */
  private sageItems(armies: number[]): SageItems {
    const c = this.ctl, a = c.state.armies[armies[0]!];
    const finds: SageFind[] = a ? sageFinds(c.state, a.x, a.y) : [];
    return {
      any: finds.length > 0,
      choose: async () => {
        const w = new SageItemsWindow(this.a, c, finds);
        const site = await this.wm.run(w, w.done);
        if (site === null) return null;
        const dat = (i: number) => this.a.dat[i] ?? '';
        for (const e of c.send({ type: 'search', armies, sage: { choice: 'items', site } })) {
          if (e.type !== 'searched' || e.found?.kind !== 'sageItem') continue;
          const shown = e.found.site, f = finds.find(x => x.site === shown)!, city = c.state.cities[f.site]!;
          const what = f.kind === 'gold' ? dat(355) : f.kind === 'allies' ? dat(356)
            : formatLine(dat(353), c.state.items[f.item!]?.name ?? '');
          return { at: { x: city.x, y: city.y }, lines: [what, dat(354), formatLine(dat(360), city.name)] };
        }
        return null;
      },
    };
  }

  /** View 4500: the answer goes to the engine; a refusal is answered at once, then its page. */
  private async peaceOffer(): Promise<void> {
    const c = this.ctl;
    c.phase = 'dialog';
    c.onChange();
    const w = new PeaceWindow(this.a);
    w.onChange = () => c.onChange();
    await this.modal(w, w.closed);
    await this.playEvents(c.send({ type: 'answerPeace', accept: w.accepted }));
  }

  private async gameWon(player: number): Promise<void> {
    const c = this.ctl;
    // FUN_1003d094: a computer left alone is named (DAT 221) before the victory screen
    if (c.state.players[player]?.human !== true)
      await this.notice([formatElim(this.a.dat[221] ?? '', c.state.players[player]?.name ?? '')]);
    c.phase = 'dialog';
    c.onChange();
    const w = new ConquestWindow(this.a);
    await this.modal(w, w.closed);
  }

  /** Heroes > Search… and the "?" slot (PPC FUN_1005447c) for the selected stack. At a temple a
   *  stack with a hero first gets View 4110 (FUN_1004bd0c: the temple music, Bless or Quest); a
   *  stack without one is blessed at once (FUN_10052900); then View 1020 with DAT 334 ("We have
   *  already blessed thee!"), 335 ("Thou hast been blessed!") or 336 ("%d armies have been
   *  blessed!"). A ruin goes to searchRuin. */
  private async search(): Promise<void> {
    const c = this.ctl, armies = c.selectedArmies();
    const si = templeUnder(c.state, c.w, armies);
    if (si < 0) { await this.searchRuin(armies); return; }
    this.running++;
    try {
      if (stackHasHero(c.state, armies)) {
        c.phase = 'dialog';
        c.onChange();
        selectMusic(MUSIC.temple);
        const tw = new TempleWindow(this.a, c.state.cities[si]?.name ?? '', questOffered(c.state, armies));
        if (await this.modal(tw, tw.done) === 'quest') {
          c.send({ type: 'takeQuest', armies });
          if (questActive(c.state, c.state.current)) {
            const qw = new QuestWindow(this.a, c);
            await this.modal(qw, qw.done);
          }
          return;
        }
      }
      for (const e of c.send({ type: 'search', armies }))
        if (e.type === 'blessed')
          await this.notice([formatLine(this.a.dat[e.count === 0 ? 334 : e.count === 1 ? 335 : 336] ?? '', undefined, e.count)]);
    } finally {
      this.running--;
      if (this.running === 0) {
        c.phase = c.state.over ? 'over' : 'play';
        c.onChange();
      }
    }
  }

  /** The ruin search (FUN_100539e8): a sage gets View 4120; anything else is searched at once
   *  and View 4100 tells what happened, in the original's words (DAT 326-333). */
  private async searchRuin(armies: number[]): Promise<void> {
    const c = this.ctl, si = siteUnder(c.state, c.w, armies);
    if (si < 0) return;
    this.running++;
    try {
      c.phase = 'dialog';
      c.onChange();
      if (c.state.cities[si]!.site.kind === SITE_SAGE) {
        const money = () => {
          for (const e of c.send({ type: 'search', armies, sage: { choice: 'money' } }))
            if (e.type === 'searched' && e.found?.kind === 'sageMoney') return e.found.gold;
          return 0;
        };
        const sw = new SageWindow(this.a, c, money, at => { c.send({ type: 'search', armies, sage: { choice: 'maps', at } }); }, this.sageItems(armies));
        await this.modal(sw, sw.done);
        return;
      }
      for (const e of c.send({ type: 'search', armies })) {
        if (e.type !== 'searched') continue;
        const dat = (i: number) => this.a.dat[i] ?? '';
        // %s in order, then the number
        const say = (i: number, strs: string[], n = 0) => {
          let k = 0;
          return dat(i).replace(/%s|%d/g, m => (m === '%d' ? String(n) : strs[k++] ?? ''));
        };
        const lines: string[] = [];
        if (e.guardian) {
          const scn = c.w.scenario.scn, o = 0xf67 + e.guardian * 0x10;
          let g = '';
          for (let k = 0; k < 15 && scn[o + k]; k++) g += String.fromCharCode(scn[o + k]!);
          lines.push(say(/^[AEIOU]/.test(g) ? 329 : 326, [e.hero, g]), dat(e.slain ? 327 : 328));
        }
        const f = e.found;
        if (f?.kind === 'item') lines.push(say(330, [e.hero, c.state.items[f.item - 1]?.name ?? '']));
        else if (f?.kind === 'gold') lines.push(say(331, [e.hero], f.gold));
        else if (f?.kind === 'allies') {
          const unit = c.w.units[f.unit]?.name ?? '';
          lines.push(say(f.count <= 1 ? 332 : 333, [unit, e.hero], f.count));
        }
        if (e.slain) c.selection = null;
        else c.rebuildSelection();
        if (!lines.length) continue;
        const item = f?.kind === 'item';
        const win = new SearchWindow(this.a, lines, item);
        const answer = await this.modal(win, win.done);
        if (item && answer === 'done') c.send({ type: 'leaveItem', item: f.item });
        else if (item) await this.itemQuest();
      }
    } finally {
      this.running--;
      if (this.running === 0) {
        c.phase = c.state.over ? 'over' : 'play';
        c.onChange();
      }
    }
  }

  /** A ruin's or temple's details. */
  private async siteInfo(si: number): Promise<void> {
    const c = this.ctl;
    c.phase = 'dialog';
    c.onChange();
    this.running++;
    try {
      const win = new SiteWindow(this.a, c, si);
      await this.modal(win, win.done);
    } finally {
      this.running--;
      if (this.running === 0) {
        c.phase = c.state.over ? 'over' : 'play';
        c.onChange();
      }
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
      case 'signpost':
        if (this.ctl.phase === 'play') showSignpost(this.orders(), u.x, u.y);
        return;
      case 'siteInfo':
        if (this.ctl.phase === 'play') this.spawn(this.siteInfo(u.city));
        return;
      // the city window opens on its Info pane for a foreign city
      case 'cityInfo':
      case 'cityProduction':
        if (this.ctl.phase === 'play') this.spawn(this.play([{ type: 'cityProduction', city: u.city }]));
        return;
      case 'stackDialog':
        // G over a multi-record tile (main.c key 'g' -> ShowStackDialog, main.c:23917): the
        // modal group dialog; its OK commits through the engine, Cancel changes nothing
        if (this.ctl.selection && this.ctl.selection.slots.length > 1) this.spawn(this.stackDialog());
        return;
      // milestone 3 (combat, boats), milestone 5 (the Military Advisor, the help screens): placeholders that beep
      default:
        this.placeholder(u.kind);
        this.beep();
    }
  }

  /** ShowStackDialog (main.c:23917): the modal group dialog over the selected stack. */
  private async stackDialog(): Promise<void> {
    const c = this.ctl;
    if (!c.selection) return;
    c.phase = 'dialog';
    c.onChange();
    this.running++;
    try {
      const win = new StackWindow(this.a, c);
      await this.modal(win, win.closed);
    } finally {
      this.running--;
      if (this.running === 0) {
        c.phase = c.state.over ? 'over' : 'play';
        c.onChange();
      }
    }
  }

  private show(w: Win & { done: Promise<unknown> }): void {
    this.spawn(this.dialog(() => this.modal(w, w.done)));
  }

  /** View > Cities, Build, Production, Vectoring, Ruins: the city window on the city (or ruin)
   *  nearest the middle of the map view. */
  private viewCity(tab: number): void {
    const c = this.ctl, at = viewCentre(c);
    const city = tab === TAB_RUINS ? nearestSite(c, at) : tab === 0 ? nearestCity(c, at) : nearestOwnCity(c, at);
    if (city < 0) { this.beep(); return; }
    const w = this.cityWindow(city, tab);
    this.show(w);
  }

  /** Game > Game Settings: OK changes the sides; a side switched to computer play on its own
   *  turn plays at once. */
  private async gameSettings(): Promise<void> {
    const c = this.ctl;
    let events: GameEvent[] = [];
    await this.dialog(async () => {
      const w = new SettingsWindow(this.a, c);
      const players = await this.modal(w, w.done);
      if (players) events = c.send({ type: 'gameSettings', players });
    });
    if (events.length) await this.play(events);
  }

  /** The View and Game menus' windows; false for any other command. */
  private windowCommand(cmd: number): boolean {
    const c = this.ctl;
    if (cmd === CMD.cleanUp) { cleanUpWindows(c); return true; }
    if (cmd in PANEL_COMMANDS) { togglePanel(c, PANEL_COMMANDS[cmd]!); return true; }
    if (!((cmd >= CMD.armyBonuses && cmd <= CMD.stack) || cmd === CMD.gameSettings || cmd === CMD.shortcuts)) return false;
    switch (cmd) {
      case CMD.armyBonuses: this.show(new BonusWindow(this.a, c)); break;
      case CMD.items: this.show(new ItemsWindow(this.a, c)); break;
      case CMD.stack: this.spawn(this.stackDialog()); break;
      case CMD.gameSettings: this.spawn(this.gameSettings()); break;
      case CMD.shortcuts: this.show(new ShortcutsWindow(this.a, c)); break;
      default: this.viewCity(cmd - CMD.cities);
    }
    return true;
  }

  private placeholder(what: string): void {
    this.placeholders.push(what);
    if (this.placeholders.length > 50) this.placeholders.shift();
  }

  /** A battle or a treaty question from a move. The engine has already applied it; the windows
   *  show it late. Fast speed skips the WAR hold and the kill steps, so the result window is
   *  what an attack click leaves waiting. */
  private async combat(events: GameEvent[]): Promise<void> {
    this.running++;
    try {
      await this.combatInner(events);
    } finally {
      this.running--;
      if (this.running === 0) {
        const c = this.ctl;
        c.phase = c.state.over ? 'over' : 'play';
        c.onChange();
      }
    }
  }

  private async combatInner(events: GameEvent[]): Promise<void> {
    const treaty = events.find(e => e.type === 'treaty');
    if (treaty) { await this.askTreaty(); return; }
    const battle = events.find(e => e.type === 'battle');
    if (!battle || battle.type !== 'battle') return;
    const c = this.ctl;
    c.phase = 'battle';
    c.onChange();
    const human = c.state.players[battle.attSide]?.human !== false;
    // the WAR cry over the target tile, held ~2s for a human mover (FUN_1002d93c:
    // "snd WAR, played synchronously (~2 s), only for a human mover"); fast speed
    // skips the hold, and the sound with it
    const war = warIntro(human, this.speedMode());
    if (war) {
      playSnd(soundForWarIntro(human)!);
      c.warAt = battle.at;
      c.onChange();
      await this.battleTicks(war.ticks);
      c.warAt = null;
    }
    const bw = new BattleWindow(this.a, battle, { speed: this.speedMode() });
    if (this.speedMode() !== 'fast') {
      this.wm.add(bw);
      let lastKill = -1;
      while (bw.phase().kind !== 'result') {
        await this.battleTicks(1);
        bw.elapse(1);
        // each kill fires its sound once, at its boom step (ShowBattle's kill loop:
        // PlaySound(attDied ? SND_ARMY : SND_ARMY2), main.c:18227)
        const ph = bw.phase();
        if (ph.kind === 'boom' && ph.kill !== lastKill) {
          lastKill = ph.kill;
          playSnd(soundForKill(battle.kills[ph.kill]!.side));
        }
        c.onChange();
      }
    }
    if (c.display) c.display.map = null;
    await this.modal(bw, bw.closed);
    // map was cleared at the result lines; info stays until the report (or this sequence) ends
    c.rebuildSelection();

    const medal = events.find(e => e.type === 'medal');
    if (medal && medal.type === 'medal') {
      c.phase = 'dialog';
      c.onChange();
      // a human's medal plays RINT18, then the turn music again (AwardMedal main.c:17929 and
      // 17957; PPC FUN_1002f194 SelectMusic(8) for a side with gs+0xd0 == 0)
      const humanMedal = c.state.players[battle.attSide]?.human !== false;
      if (humanMedal) selectMusic(MUSIC.medal);
      const mw = new MedalWindow(this.a, c.w, medal.award, battle.attSide);
      await this.modal(mw, mw.closed);
      if (humanMedal) selectMusic(MUSIC.turn);
    }
    for (const e of events) await this.questEvent(e);   // FUN_1002fd74: before the Victory choice
    const d = c.state.decision;
    if (d && d.kind === 'victory') {
      c.phase = 'dialog';
      c.onChange();
      const vw = new VictoryWindow(this.a, d, c.state.cities[d.city]?.name ?? '');
      const choice = await this.modal(vw, vw.closed);
      await this.afterVictory(c.send({ type: 'answerVictory', choice }));
    } else c.display = null;
  }

  private async askTreaty(): Promise<void> {
    const c = this.ctl;
    if (c.state.decision?.kind !== 'treaty') return;
    c.phase = 'dialog';
    c.onChange();
    const lines = [738, 739, 740, 741, 742].map(i => this.a.dat[i] ?? '');
    const ask = new AskWindow(lines);
    const ans = await this.modal(ask, ask.closed);
    const more = c.send({ type: 'answerTreaty', yes: ans.yes });
    if (!ans.yes) { c.display = null; return; }
    await this.combatInner(more);
  }

  private async afterVictory(events: GameEvent[]): Promise<void> {
    const c = this.ctl;
    for (const e of events) {
      await this.questEvent(e);
      if (e.type === 'occupy') {
        // the capture notice's chord (ShowCityCaptureNotification's PlaySound(SND_CHORD),
        // main.c:17039); occupy is where the notice shows (CaptureCityFinish -> View 3800)
        playSnd(soundForCityCaptured());
        c.phase = 'city';
        c.controlsLive = true;
        c.onChange();
        const w = this.cityWindow(e.city);
        await this.modal(w, w.done);
        c.display = null;
      } else if (e.type === 'pillageReport') {
        c.phase = 'dialog';
        c.onChange();
        const pw = new PillageWindow(this.a, c.w, e, c.state.cities[e.city]?.name ?? '', c.state.current);
        await this.modal(pw, pw.closed);
        c.display = null;
      } else if (e.type === 'razed') {
        c.phase = 'dialog';
        c.onChange();
        const n = NoticeWindow.ruins(c.state.cities[e.city]?.name ?? '');
        await this.modal(n, n.closed);
        c.display = null;
      }
    }
  }

  /** View 1020. Phase stays 'dialog' until the click; the caller sets 'over' afterwards. */
  private async notice(lines: string[]): Promise<void> {
    const c = this.ctl;
    c.phase = 'dialog';
    c.onChange();
    const n = new NoticeWindow(lines);
    await this.modal(n, n.closed);
  }

  /** After Open / Revert / import: clear the freeze, then either play or resume a saved
   *  pending / decision dialog without rolling. */
  async resumeFromSave(): Promise<void> {
    const c = this.ctl;
    c.display = null;
    c.preview = null;
    c.warAt = null;
    if (c.state.pending) {
      const offer = c.state.pending;
      c.phase = 'hero';
      c.onChange();
      selectMusic(MUSIC.hero);   // the offer's RINT11, as when it first showed
      const h = this.heroWindow(offer);
      const ans = await this.modal(h, h.done);
      await this.play(c.send({ type: 'answerHero', hire: ans.hire, name: ans.name, female: ans.female }));
      return;
    }
    if (c.state.decision?.kind === 'peace') {
      this.running++;
      try {
        await this.peaceOffer();
      } finally {
        this.running--;
        if (this.running === 0) {
          c.phase = c.state.over ? 'over' : 'play';
          c.controlsLive = c.shortcutsLive = c.phase === 'play';
          c.onChange();
        }
      }
      return;
    }
    if (c.state.decision?.kind === 'victory') {
      c.phase = 'dialog';
      c.onChange();
      const d = c.state.decision;
      const vw = new VictoryWindow(this.a, d, c.state.cities[d.city]?.name ?? '');
      const choice = await this.modal(vw, vw.closed);
      this.running++;
      try {
        await this.afterVictory(c.send({ type: 'answerVictory', choice }));
      } finally {
        this.running--;
        if (this.running === 0) {
          c.phase = c.state.over ? 'over' : 'play';
          c.controlsLive = true;
          c.shortcutsLive = true;
          c.onChange();
        }
      }
      return;
    }
    if (c.state.decision?.kind === 'treaty') {
      this.running++;
      try {
        await this.askTreaty();
      } finally {
        this.running--;
        if (this.running === 0) {
          c.phase = c.state.over ? 'over' : 'play';
          c.controlsLive = true;
          c.shortcutsLive = true;
          c.onChange();
        }
      }
      return;
    }
    c.phase = c.state.over ? 'over' : 'play';
    c.controlsLive = true;
    c.shortcutsLive = true;
    c.onChange();
  }

  /** Runs a flow started by an event handler; a failure goes to onError. */
  spawn(p: Promise<void>): void { p.catch(err => this.onError(err)); }

  /** SysBeep -> the chord: main.c's invalid-move feedback is PlaySound(SND_CHORD)
   *  (define 192 "invalid move / error"; DirectAttackStep main.c:16078, no-path
   *  FUN_10017cb4 main.c:37965). */
  private beep(): void { this.beeps++; playSnd(soundForBeep()); }
}

function formatElim(dat: string, name: string): string {
  const i = dat.indexOf('%s');
  return i < 0 ? dat : dat.slice(0, i) + name + dat.slice(i + 2);
}
