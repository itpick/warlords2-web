// The UI-side owner of a running game: the engine state, and the state only the screen has
// (the view origin, the selection, the path preview, the halo frame, the phase). The UI changes
// the game only through send() (engine commands); main.c keeps the same things in statics
// (sViewportX/sViewPixX, sSelectedArmy + the stack arrays, sDragPreview, sHaloFrame).
import type { Assets } from '../../data/assets';
import type { World } from '../../data/world';
import { MAP_H, MAP_W, TILE } from '../../data/scenario';
import type { GameState, Point } from '../../engine/state';
import { apply, type Command, type GameEvent } from '../../engine/commands';
import type { StackSlot } from '../../engine/stack';
import type { WindowManager } from '../wm';
import { MAP_CONTENT, MAP_VIEW_H, MAP_VIEW_W } from './layout';
import { MapWindow } from './mapwin';
import { OverviewWindow } from './overview';
import { ControlWindow } from './controlwin';
import { InfoWindow } from './infowin';

export type Phase = 'play' | 'banner' | 'hero' | 'city' | 'ai' | 'busy';
export type Selection = { lead: number; slots: StackSlot[] };

/** RevealTile's box (PPC FUN_100836dc): up to 280 px around the tile stays in view. */
const REVEAL_BOX = 280;

export class GameController {
  state: GameState;
  /** Map origin in pixels (sViewportX*40 + sViewPixX, ...). */
  view: Point = { x: 0, y: 0 };
  selection: Selection | null = null;
  /** Drag or hover path preview (main.c:9260 sDragPreview / sPreviewCum): the steps after the
   *  lead's tile and the cumulative cost of each. */
  preview: { steps: Point[]; cum: number[] } | null = null;
  /** 0..3, PICT 1002 frame (main.c:36000 sHaloFrame). */
  haloFrame = 0;
  phase: Phase = 'play';
  /** sControlsLive: the control and info windows show the stack / treasury. */
  controlsLive = false;
  ai: { player: number; progress: number } | null = null;
  onChange: () => void = () => {};

  constructor(readonly a: Assets, readonly w: World, state: GameState) {
    this.state = state;
  }

  private clampView(px: number, py: number): Point {
    const maxX = MAP_W * TILE - MAP_VIEW_W, maxY = MAP_H * TILE - MAP_VIEW_H;
    return { x: Math.max(0, Math.min(px, maxX)), y: Math.max(0, Math.min(py, maxY)) };
  }

  /** main.c:1872 CenterViewportOn: the tile's centre to the middle of the view, clamped to the map
   *  (measured on the original: Erythea, Mirea (86,8) -> origin (3072,0)). */
  centerOn(tx: number, ty: number): void {
    const px = tx * TILE + TILE / 2 - Math.trunc(MAP_VIEW_W / 2), py = ty * TILE + TILE / 2 - Math.trunc(MAP_VIEW_H / 2);
    this.view = this.clampView(px, py);
  }

  /** main.c:1903 RevealTile (PPC FUN_100836dc / 68k CODE_067 FUN_00000340): keep a <=280px box
   *  centred on the tile visible. Nothing scrolls when the box is already in view; a tile off
   *  screen is centred; otherwise the view scrolls the minimum (MacApp TScroller::RevealRect). */
  reveal(tx: number, ty: number): void {
    const viewW = MAP_VIEW_W, viewH = MAP_VIEW_H;
    let vl = this.view.x, vt = this.view.y;
    const bw = Math.min(viewW, REVEAL_BOX), bh = Math.min(viewH, REVEAL_BOX);
    const tl = tx * TILE, tt = ty * TILE;
    const bl = tl + Math.trunc((TILE - bw) / 2), bt = tt + Math.trunc((TILE - bh) / 2);
    if (bl >= vl && bt >= vt && bl + bw <= vl + viewW && bt + bh <= vt + viewH) return;
    if (!(tl >= vl && tt >= vt && tl + TILE <= vl + viewW && tt + TILE <= vt + viewH)) {
      vl = tl + Math.trunc((TILE - viewW) / 2);
      vt = tt + Math.trunc((TILE - viewH) / 2);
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

  /** Screen point -> tile, or null outside the map view (main.c:33900). */
  tileAt(x: number, y: number): Point | null {
    const lx = x - MAP_CONTENT.left, ly = y - MAP_CONTENT.top;
    if (lx < 0 || ly < 0 || lx >= MAP_VIEW_W || ly >= MAP_VIEW_H) return null;
    return { x: Math.trunc((lx + this.view.x) / TILE), y: Math.trunc((ly + this.view.y) / TILE) };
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
  panelState(): 'blank' | 'treasury' | 'stack' | 'ai' {
    if (this.ai) return 'ai';
    if (!this.controlsLive) return 'blank';
    return this.selection && this.selection.slots.length > 0 ? 'stack' : 'treasury';
  }

  /** apply() a command, keep the new state, return its events. */
  send(c: Command): GameEvent[] {
    const r = apply(this.state, c, this.w);
    this.state = r.state;
    this.onChange();
    return r.events;
  }
}

/** The game's windows (main.c:35700-35790): the map document and the overview, control and
 *  info floaters. */
export function openGameWindows(wm: WindowManager, ctl: GameController): void {
  wm.add(new MapWindow(ctl));
  wm.add(new OverviewWindow(ctl));
  wm.add(new ControlWindow(ctl));
  wm.add(new InfoWindow(ctl));
}
