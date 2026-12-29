// The UI-side owner of a running game: the engine state, and the state only the screen has
// (the view origin, the selection, the path preview, the halo frame, the phase). The UI changes
// the game only through send() (engine commands); main.c keeps the same things in statics
// (sViewportX/sViewPixX, sSelectedArmy + the stack arrays, sDragPreview, sHaloFrame).
import { registerPanels } from './panels';
import { HERO } from '../../data/units';
import type { Assets } from '../../data/assets';
import type { World } from '../../data/world';
import { MAP_H, MAP_W, TILE } from '../../data/scenario';
import type { GameState, Point } from '../../engine/state';
import { apply, type Command, type GameEvent } from '../../engine/commands';
import { buildStack, selectedArmies, type StackSlot } from '../../engine/stack';
import { capitalXY } from '../../engine/armies';
import { previewPath } from '../../engine/move';
import { wait } from '../speed';
import type { WindowManager } from '../wm';
import type { ZoomLevel } from './wide';
import { ScaledPanel } from './scaled';
import { CLASSIC_LAYOUT, tileScale, type Layout } from './layout';
import { MapWindow } from './mapwin';
import { OverviewWindow } from './overview';
import { ControlWindow } from './controlwin';
import { InfoWindow } from './infowin';

export type Phase = 'play' | 'banner' | 'hero' | 'city' | 'ai' | 'remote' | 'busy' | 'battle' | 'dialog' | 'over';
export type Selection = { lead: number; slots: StackSlot[] };
/** What the map interaction asks of screens other tasks build (city window: Task 17; the rest
 *  milestone 3/5), and the SysBeep (sound is milestone 5). */
export type UiRequest =
  | { kind: 'beep' }
  | { kind: 'cityProduction'; city: number }                    // own city: the production pane
  | { kind: 'cityInfo'; city: number }                          // foreign city: the Info pane
  | { kind: 'siteInfo'; city: number }                          // ruin / temple
  | { kind: 'signpost'; x: number; y: number }                  // a signpost's two lines
  | { kind: 'advisor'; armies: number[]; at: Point }            // Shift-click, Military Advisor (FUN_10030e90)
  | { kind: 'attackDeferred'; armies: number[]; at: Point }     // combat is milestone 3
  | { kind: 'help' }                                            // the help screens (FUN_100402e0)
  | { kind: 'stackDialog' }                                     // G over a multi-record tile: ShowStackDialog (main.c:23917)
  | { kind: 'command'; id: number };                            // a menu command the map does not own

/** main.c PathAnimateStep: 3 ticks between steps. */
const STEP_TICKS_MS = 50;

/** RevealTile's box (PPC FUN_100836dc): up to 280 px around the tile stays in view. */
const REVEAL_BOX = 280;

export class GameController {
  state: GameState;
  /** Map origin in view pixels at the current zoom (classic: map pixels, sViewportX*40 +
   *  sViewPixX; the zoom scales the tiles, so the origin scrolls in view px). */
  view: Point = { x: 0, y: 0 };
  /** The map zoom (1 = the original's 40 px tiles, 2 = 30, 3 = 20); 1 unless wide mode sets it. */
  zoom: ZoomLevel = 1;
  /** The layout the windows draw (the classic constants unless wide mode installs one). */
  layout: Layout = CLASSIC_LAYOUT;
  selection: Selection | null = null;
  /** Drag or hover path preview (main.c:9260 sDragPreview / sPreviewCum): the steps after the
   *  lead's tile and the cumulative cost of each. */
  preview: { steps: Point[]; cum: number[] } | null = null;
  /** The destination of a drag in progress (UI-side until the release; the control window
   *  lights Move and Cancel Path from it, as the original does while the button is held). */
  dragDest: Point | null = null;
  /** 0..3, PICT 1002 frame (main.c:36000 sHaloFrame). */
  haloFrame = 0;
  phase: Phase = 'play';
  /** sControlsLive: the control and info windows show the stack / treasury. */
  controlsLive = false;
  /** The control window's shortcut slots follow the menu commands' enabled state, which MacApp
   *  updates only from the main event loop: they stay grey from the banner on until the player
   *  has the controls, even while the turn-1 production window shows the rest of the controls
   *  live (city_t1_full.png: Next, the pad and Help lit, the slots grey, the treasury drawn). */
  shortcutsLive = true;
  /** The computer side whose turn runs and its strip (main.c sAITurnPlayer / sAIProgress); `msg`
   *  is main.c sInfoMsg ("<side>, you are being attacked!") shown over it for 15 ticks. */
  ai: { player: number; progress: number; msg?: string } | null = null;
  /** The claimed human side whose turn runs on ANOTHER device (multiplayer's 'remote' phase):
   *  the controls grey, the turn strip and the info panel highlight the side (the spec's
   *  Phase B "the UI locks like the AI turns do"; the strip already tracks ctl.ai). */
  remote: { player: number } | null = null;
  /** The multiplayer viewer (the claimed side, the spec's Phase C): whose fog bits the map
   *  renders (Hidden Map per side on remote devices). -1 = no claimed side (the hot-seat's
   *  own-turn fog through s.current, or a spectator's unmasked view). */
  viewer = -1;
  onChange: () => void = () => {};
  /** The map cursor shown (crsr 1000 + MapCursorType; -1 = the arrow / unknown) and its hook. */
  cursorId = -1;
  onCursor: (id: number) => void = () => {};
  /** The step animation in progress (resolved when none). */
  animating: Promise<void> = Promise.resolve();
  /** While a move animates: the moving records are drawn on `at` (main.c PathAnimateStep draws
   *  the map after each step). */
  anim: { armies: number[]; at: Point } | null = null;
  /** Records whose moves the engine has made but the screen has not played yet (Move All's later
   *  groups): drawn on their start tile until their turn comes. */
  held = new Map<number, Point>();
  /** The current save slot's name (null until Save As / Open); the map window title. */
  saveName: string | null = null;
  /** Pre-command snapshot while a battle or treaty is shown late. `map` is the killed-over
   *  picture (null once the result lines are up); `info` keeps the pre-battle MP until the
   *  battle window closes. `selection` is the stack as it was, drawn on `map`. */
  display: { map: GameState | null; info: GameState | null; selection: Selection | null; stepping?: boolean } | null = null;
  /** PICT 10003 centred on this tile while the WAR hold runs (null otherwise). */
  warAt: Point | null = null;
  /** GameFlow plays a battle or treaty in these events. A controller with no flow ignores it. */
  onCombat: (events: GameEvent[]) => Promise<void> = async () => {};
  /** Screens and sounds the interaction asks for (city windows, advisor, beep, ...). */
  onUi: (u: UiRequest) => void = () => {};
  /** Return / Enter and the End Turn slot (Task 18 wires it). */
  onEndTurn: () => void = () => {};
  /** A move command that failed (an engine throw or a failed animation): GameFlow routes it to
   *  its onError (main.ts showError). */
  onError: (err: unknown) => void = err => { console.error(err); };

  constructor(readonly a: Assets, readonly w: World, state: GameState) {
    this.state = state;
  }

  private clampView(px: number, py: number): Point {
    // the map spans MAP*TILE view px at scale 1, MAP*TILE*sc at the zoom; the origin clamps to
    // it (no tile quantisation: the original keeps sViewportX + sViewPixX, a within-tile offset)
    const sc = this.tile(), L = this.layout;
    const maxX = Math.trunc(MAP_W * TILE * sc) - L.mapViewW, maxY = Math.trunc(MAP_H * TILE * sc) - L.mapViewH;
    return { x: Math.max(0, Math.min(Math.round(px), maxX)), y: Math.max(0, Math.min(Math.round(py), maxY)) };
  }

  /** main.c:1872 CenterViewportOn: the tile's centre to the middle of the view, clamped to the map
   *  (measured on the original: Erythea, Mirea (86,8) -> origin (3072,0); the zoomed view centres
   *  on the same tile through the scaled size). */
  centerOn(tx: number, ty: number): void {
    const sc = this.tile(), L = this.layout;
    const px = tx * TILE * sc + (TILE * sc - L.mapViewW) / 2, py = ty * TILE * sc + (TILE * sc - L.mapViewH) / 2;
    this.view = this.clampView(px, py);
  }

  /** Where the city at capital tile (tx, ty) - its 2x2's top left - is on the screen. */
  cityOnScreen(tx: number, ty: number): Point {
    const sc = this.tile(), L = this.layout;
    return {
      x: L.mapContent.left + Math.round((tx + 1) * TILE * sc) - this.view.x,
      y: L.mapContent.top + Math.round((ty + 1) * TILE * sc) - this.view.y,
    };
  }

  /** The zoom's tile scale: 1, 3/4 or 1/2 (40 / 30 / 20 px tiles on screen). */
  tile(): number { return tileScale(this.zoom); }

  /** The scenario's name, for the touch view's title over the map. */
  mapName = '';
  /** The closest level: 1 (the original size), or -1 on the touch view (main.ts via App). */
  minZoom: ZoomLevel = 1;

  /** Sets the zoom level, keeping the map point at the view's centre centred. */
  setZoom(z: ZoomLevel): void {
    this.zoomAt(z, { x: Math.trunc(this.layout.mapViewW / 2), y: Math.trunc(this.layout.mapViewH / 2) });
  }

  /** Zooms to level `z` (1..3), keeping the map point under the view-local `focus` under it. */
  zoomAt(z: ZoomLevel, focus: Point): void {
    const old = this.tile(), sc = tileScale(z);
    this.zoom = z;
    // the map pixel under the focus (v/old + f/old tiles) keeps its screen spot: the view origin
    // moves from v to (v + f) * sc/old - f, then clamps (which may pull the focus point)
    const k = sc / old;
    this.view = this.clampView((this.view.x + focus.x) * k - focus.x, (this.view.y + focus.y) * k - focus.y);
  }

  /** Zooms one step in (1) / out (-1) around the view-local `focus` (or the view centre). True when the
   *  level changed (already at the end: nothing moves). */
  zoomStep(dir: 1 | -1, focus?: Point | null): boolean {
    const z = Math.max(this.minZoom, Math.min(3, this.zoom - dir)) as ZoomLevel;
    if (z === this.zoom) return false;
    this.zoomAt(z, focus ?? { x: Math.trunc(this.layout.mapViewW / 2), y: Math.trunc(this.layout.mapViewH / 2) });
    return true;
  }

  /** Sets the view origin in pixels, clamped to the map. */
  setView(px: number, py: number): void {
    this.view = this.clampView(px, py);
  }

  /** crsr 1000 + type, set only when the id changes (PPC FUN_10083144, main.c SetCrsrId). */
  setCursor(id: number): void {
    if (id === this.cursorId) return;
    this.cursorId = id;
    this.onCursor(id);
  }

  /** The state the map draws: during a step animation the moving records stand on the step. */
  /** The info window: the pre-battle snapshot until the battle window's follow-up clears it. */
  infoState(): GameState {
    return this.display?.info ?? this.drawState();
  }

  drawState(): GameState {
    const base = this.display?.map ?? this.state;
    const an = this.anim, held = this.held;
    if (!an && held.size === 0) return base;
    // a computer's move (main.c AIAnimateStep) steps over the snapshot its aiShow drew
    if (base !== this.state && (!an || !this.display?.stepping)) return base;
    return {
      ...base,
      armies: base.armies.map((a, i) => {
        if (an && an.armies.includes(i)) return { ...a, x: an.at.x, y: an.at.y };
        const h = held.get(i);
        return h ? { ...a, x: h.x, y: h.y } : a;
      }),
    };
  }

  /** Selects the stack led by `lead` (main.c: sSelectedArmy, BuildStackArrays, SelectGroupFlags
   *  = PPC FUN_10055c64 through the 'select' command, which marks the group visited). */
  select(lead: number): void {
    const slots = buildStack(this.state, this.w, lead);
    this.selection = { lead, slots };
    this.preview = null;
    this.send({ type: 'select', armies: selectedArmies(slots) });
  }

  deselect(): void {
    this.selection = null;
    this.preview = null;
    this.onChange();
  }

  /** main.c:9357: a selected stack with a pending order and no drag preview shows its remaining
   *  path the same way (rings, the ghost on the destination; the original's turn-3 shot,
   *  screens2 t3sel). Recomputed only when the state or the selection changes. */
  pendingPath(): { steps: Point[]; cum: number[] } | null {
    const sel = this.selection, a = sel ? this.state.armies[sel.lead] : undefined;
    if (!sel || !a || this.preview || this.ai || this.anim || a.orders === 0 || a.dest.x < 0) return null;
    const c = this.pendingCache;
    if (c && c.state === this.state && c.sel === sel) return c.pv;
    const pv = previewPath(this.state, this.w, this.selectedArmies(), a.dest);
    this.pendingCache = { state: this.state, sel, pv };
    return pv;
  }
  private pendingCache: { state: GameState; sel: Selection; pv: { steps: Point[]; cum: number[] } | null } | null = null;

  /** Rebuilds the stack arrays at the lead's tile (BuildStackArrays after a move), keeping the
   *  lead; the selection ends when the lead is gone. */
  rebuildSelection(): void {
    const sel = this.selection;
    if (!sel) return;
    const a = this.state.armies[sel.lead];
    if (!a || a.x < 0) { this.selection = null; return; }
    this.selection = { lead: sel.lead, slots: buildStack(this.state, this.w, sel.lead) };
  }

  /** The human side's turn starts (Task 18's GameFlow calls this before the banner; the engine's
   *  beginHumanTurn already ran inside the command): nothing selected, the view on the side's
   *  capital (main.c:1872 CenterViewportOn), the controls live. */
  beginHumanTurn(player: number): void {
    this.selection = null;
    this.preview = null;
    this.anim = null;
    const cap = capitalXY(this.state, player);
    this.centerOn(cap.x, cap.y);
    this.controlsLive = true;
    this.onChange();
  }

  /** Sends a move-type command and plays its events without awaiting them (a click, a key, the
   *  Move button); a throw from the engine or a rejected animation goes to onError. */
  runMove(c: Command, keep = false): void {
    try {
      this.playMoveEvents(this.send(c), keep).catch(err => this.onError(err));
    } catch (err) {
      this.onError(err);
    }
  }

  /** Plays the events of a move-type command (click, drag, step, Move Group): each committed step
   *  animates (main.c PathAnimateStep: RevealTile, redraw, 3 ticks); the stack stays selected
   *  unless it stopped short of the target (deselected, orders kept), or `keep` (a step key:
   *  PPC FUN_100a0b08 never deselects); noPath beeps (FUN_10017cb4), the selection stays. */
  playMoveEvents(events: GameEvent[], keep = false): Promise<void> {
    let deselect = false;
    const path: Point[] = [];
    let movers: number[] = [];
    for (const e of events) {
      switch (e.type) {
        case 'moved': path.push(...e.path); movers = e.armies; break;
        case 'stoppedShort': if (!keep) deselect = true; break;
        case 'moveRefused': if (e.reason === 'noPath') this.onUi({ kind: 'beep' }); break;
        case 'battle': case 'treaty': case 'medal': break;   // played by onCombat after the steps
        default: break;
      }
    }
    this.preview = null;
    const combat = events.some(e => e.type === 'battle' || e.type === 'treaty');
    // removeArmy slides every later record down, so the pre-battle lead index is a
    // different stack afterwards. The survivors stand on the battle tile.
    const battle = events.find(e => e.type === 'battle');
    if (battle && battle.type === 'battle' && this.selection) {
      const at = battle.at;
      let idx = this.state.armies.findIndex(a => a.x === at.x && a.y === at.y && a.owner === battle.attSide && a.types[0] === HERO);
      if (idx < 0) idx = this.state.armies.findIndex(a => a.x === at.x && a.y === at.y && a.owner === battle.attSide && a.types[0] !== 0xff);
      this.selection = idx >= 0 ? { ...this.selection, lead: idx } : null;
    }
    const finish = () => {
      this.anim = null;
      this.rebuildSelection();
      const lead = this.selection ? this.state.armies[this.selection.lead] : undefined;
      if (lead) this.reveal(lead.x, lead.y);
      if (deselect) this.selection = null;
      this.onChange();
    };
    if (path.length === 0 && !combat) { finish(); return this.animating; }
    this.animating = (async () => {
      for (const st of path) {
        this.anim = { armies: movers, at: st };
        this.reveal(st.x, st.y);
        this.onChange();
        await wait(STEP_TICKS_MS);
      }
      finish();
      if (combat) await this.onCombat(events);
    })();
    return this.animating;
  }

  /** The control window's commands and the order keys (MacApp command numbers, menus.json):
   *  Move Group 0x57A, Cancel Path 0x57C, Next Group 0x57D, Leave Group 0x57E, Defend 0x57F, Deselect 0x580,
   *  End Turn 0x76C; anything else goes to onUi (menus / later milestones). */
  command(id: number): void {
    const armies = this.selectedArmies();
    switch (id) {
      case 0x057a: if (armies.length) this.runMove({ type: 'runOrders', armies }); return;
      case 0x057c: if (armies.length) { this.send({ type: 'cancelPath', armies }); this.preview = null; } return;
      case 0x65: this.undo(); return;   // Edit > Undo
      case 0x057d: this.nextGroupEvents(this.send({ type: 'nextGroup' })); return;
      case 0x057f: if (armies.length) this.nextGroupEvents(this.send({ type: 'defend', armies })); return;
      case 0x057e: this.nextGroupEvents(this.send({ type: 'leaveGroup', armies })); return;
      case 0x0580: this.deselect(); return;
      case 0x076c: this.onEndTurn(); return;
      default: this.onUi({ kind: 'command', id });
    }
  }

  /** The Path button (PPC FUN_1003fe94): with no destination, or the stack off screen, centre on
   *  the stack; else toggle: centre on the destination unless the view is already centred there
   *  (gs+0x17E/0x180, the centre tile), then back on the stack. */
  centreToggle(): void {
    const sel = this.selection, a = sel ? this.state.armies[sel.lead] : undefined;
    if (!a) return;
    const sc = this.tile(), v = this.view, L = this.layout;
    const l = Math.trunc(v.x / sc / TILE), t = Math.trunc(v.y / sc / TILE);
    const r = Math.trunc((v.x + L.mapViewW - 1) / sc / TILE), b = Math.trunc((v.y + L.mapViewH - 1) / sc / TILE);
    const cx = Math.trunc((v.x + Math.trunc(L.mapViewW / 2)) / sc / TILE), cy = Math.trunc((v.y + Math.trunc(L.mapViewH / 2)) / sc / TILE);
    if (a.dest.x < 0 || a.dest.y < 0 || a.x < l || a.x > r || a.y < t || a.y > b) this.centerOn(a.x, a.y);
    else if (cx === a.dest.x && cy === a.dest.y) this.centerOn(a.x, a.y);
    else this.centerOn(a.dest.x, a.dest.y);
    this.onChange();
  }

  /** Next Group's result: the picked group selected (its lead first), the view centred on it;
   *  nothing left: no selection. */
  private nextGroupEvents(events: GameEvent[]): void {
    for (const e of events) {
      if (e.type === 'nextGroupSelected') {
        const lead = e.armies[0]!;
        this.selection = { lead, slots: buildStack(this.state, this.w, lead) };
        this.preview = null;
        const a = this.state.armies[lead]!;
        this.centerOn(a.x, a.y);   // main.c SelectNextArmy: CenterViewportOn
      } else if (e.type === 'nothingToSelect') this.selection = null;
    }
    this.onChange();
  }

  /** main.c:1903 RevealTile (PPC FUN_100836dc / 68k CODE_067 FUN_00000340): keep a <=280px box
   *  centred on the tile visible. Nothing scrolls when the box is already in view; a tile off
   *  screen is centred; otherwise the view scrolls the minimum (MacApp TScroller::RevealRect).
   *  The box and the view size are view px at the current zoom (the box keeps its tile count). */
  reveal(tx: number, ty: number): void {
    const sc = this.tile(), viewW = this.layout.mapViewW, viewH = this.layout.mapViewH;
    const box = Math.round(REVEAL_BOX * sc);
    let vl = this.view.x, vt = this.view.y;
    const bw = Math.min(viewW, box), bh = Math.min(viewH, box);
    const tl = tx * TILE * sc, tt = ty * TILE * sc;                       // the tile in view px
    const bl = tl + Math.trunc((TILE * sc - bw) / 2), bt = tt + Math.trunc((TILE * sc - bh) / 2);
    if (bl >= vl && bt >= vt && bl + bw <= vl + viewW && bt + bh <= vt + viewH) return;
    if (!(tl >= vl && tt >= vt && tl + TILE * sc <= vl + viewW && tt + TILE * sc <= vt + viewH)) {
      vl = tl + Math.trunc((TILE * sc - viewW) / 2);
      vt = tt + Math.trunc((TILE * sc - viewH) / 2);
    } else {
      let d = bl + bw - (vl + viewW);
      if (d < 1) { d = bl - vl; if (d > 0) d = 0; }
      vl += d;
      d = bt + bh - (vt + viewH);
      if (d < 1) { d = bt - vt; if (d > 0) d = 0; }
      vt += d;
    }
    this.view = this.clampView(vl, vt);
  }

  /** Screen point -> tile, or null outside the map view (main.c:33900). The zoom: the view's
   *  pixels are TILE*sc, so the view-local point and the origin both divide by the scale. */
  tileAt(x: number, y: number): Point | null {
    const sc = this.tile(), L = this.layout;
    const lx = x - L.mapContent.left, ly = y - L.mapContent.top;
    if (lx < 0 || ly < 0 || lx >= L.mapViewW || ly >= L.mapViewH) return null;
    return { x: Math.trunc((lx + this.view.x) / sc / TILE), y: Math.trunc((ly + this.view.y) / sc / TILE) };
  }

  /** The tile's screen top-left inside the map view at the current zoom (the inverse of
   *  tileAt's mapping; the map window's drawing and the preview go through it). */
  tileScreen(tx: number, ty: number): Point {
    const sc = this.tile();
    return { x: Math.trunc(tx * TILE * sc - this.view.x), y: Math.trunc(ty * TILE * sc - this.view.y) };
  }

  /** The selected records (selected slots of the selection, lead first). */
  selectedArmies(): number[] {
    const sel = this.selection;
    if (!sel) return [];
    const ids = sel.slots.filter(sl => sl.selected).map(sl => sl.army);
    return ids.includes(sel.lead) ? [sel.lead, ...ids.filter(i => i !== sel.lead)] : ids;
  }

  /** What the info window shows (main.c HandleUpdate, info area): the AI strip while a computer
   *  side moves (sAITurnPlayer >= 0), else nothing while the controls are not live, the stack
   *  panel with a selection, the treasury otherwise. */
  panelState(): 'blank' | 'treasury' | 'stack' | 'ai' | 'remote' {
    if (this.ai) return 'ai';
    if (this.remote) return 'remote';
    if (!this.controlsLive) return 'blank';
    return this.selection && this.selection.slots.length > 0 ? 'stack' : 'treasury';
  }

  /** The last move, kept while it can still be taken back: only while the state is the one it
   *  left, so anything done since (another command, a turn, a load) drops it. */
  private lastMove: { before: GameState; after: GameState; selection: GameController['selection'] } | null = null;

  canUndo(): boolean { return this.lastMove !== null && this.lastMove.after === this.state; }

  /** Edit > Undo (as the C remake's "reverse last army move"): the stack goes back with the
   *  moves it had. */
  undo(): void {
    if (!this.canUndo()) return;
    const { before, selection } = this.lastMove!;
    this.lastMove = null;
    this.state = before;
    this.selection = selection;
    this.preview = null;
    this.display = null;
    const a = selection ? before.armies[selection.lead] : undefined;
    if (a) this.centerOn(a.x, a.y);
    this.onChange();
  }

  /** Keeps a move for Undo when nothing but the move came of it: no fight, treaty, medal or
   *  city taken, no die rolled (none can be rerolled) and, with Hidden Map, nothing revealed. */
  private remember(c: Command, before: GameState, events: GameEvent[], selection: GameController['selection']): void {
    const after = this.state;
    const plain = (c.type === 'move' || c.type === 'runOrders')
      && events.some(e => e.type === 'moved') && events.every(e => e.type === 'moved' || e.type === 'stoppedShort')
      && after.rng === before.rng && after.cities.every((city, i) => city.owner === before.cities[i]!.owner)
      && (!after.options.hiddenMap || after.fogExplored.every((v, i) => v === before.fogExplored[i]));
    this.lastMove = plain ? { before, after, selection } : null;
  }

  /** apply() a command, keep the new state, return its events. In a net game the app
   *  replaces this with the session's send (the host applies; a client relays). */
  send: (c: Command) => GameEvent[] = (c: Command): GameEvent[] => {
    const before = this.state;
    const sel = this.selection;
    const r = apply(before, c, this.w);
    this.state = r.state;
    this.remember(c, before, r.events, sel);
    if (r.events.some(e => e.type === 'battle'))
      this.display = { map: before, info: before, selection: sel };
    else if (r.events.some(e => e.type === 'treaty'))
      this.display = { map: null, info: before, selection: null };
    this.onChange();
    return r.events;
  }
}

/** The game's windows (main.c:35700-35790): the map document and the overview, control and
 *  info floaters. */
export function openGameWindows(wm: WindowManager, ctl: GameController): void {
  wm.add(new MapWindow(ctl));
  const panels = {
    overview: new ScaledPanel(new OverviewWindow(ctl), ctl, 'overview'),
    control: new ScaledPanel(new ControlWindow(ctl), ctl, 'control'),
    info: new ScaledPanel(new InfoWindow(ctl), ctl, 'info'),
  };
  wm.add(panels.overview); wm.add(panels.control); wm.add(panels.info);
  registerPanels(wm, ctl, panels);
}
