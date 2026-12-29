// The map window's mouse and keys: main.c HandleMouseDown's map branch (the original's click
// dispatch on the map cursor, PPC FUN_1003b4a4 -> FUN_1000b3d8 / 68k CODE_046 FUN_00000436, and
// the TrackMouse of 68k CODE_023), its scroll bars, and the key handler (PPC FUN_1008330c). The
// game changes only through ctl.send() / ctl.command(); everything else is view state.
//
// A press is decided at its release (main.c TrackMouse, M2 preflight P17): with a stack selected
// the press starts tracking and a drag previews the path to the tile under the pointer (its
// destination kept UI-side in ctl.dragDest); at the release a drag moves to the release tile, a
// click on the stack's own tile with orders cancels them, a click elsewhere with orders runs
// them, and any other click dispatches on the map cursor type (FUN_1000b3d8).
import { MAP_H, MAP_W, T, TILE } from '../../data/scenario';
import { fogBit } from '../../engine/fog';
import { isRazed, terrainAt } from '../../engine/terrain';
import { scrollBarHit, scrollThumbAt, scrollValueAt, type ScrollPart, type ScrollState } from '../../gfx/chrome';
import { cityAt } from '../../engine/armies';
import { isAdjacentAttackTarget, previewPath } from '../../engine/move';
import { stackLeadAt } from '../../engine/stack';
import { SIGN_TERRAIN } from '../../engine/signposts';
import type { Point } from '../../engine/state';
import type { KeyEv, MouseEv } from '../events';
import type { GameController } from './controller';
import { Cur, mapCursorType } from './cursors';

/** The city whose 2x2 holds the tile, a razed one left out. */
function liveCityAt(c: GameController, x: number, y: number): number {
  const i = cityAt(c.state, x, y);
  return i >= 0 && !isRazed(c.state, c.w, c.state.cities[i]!) ? i : -1;
}

/** main.c HandleMouseDown: the scroll bars' arrows move 3 tiles (scrollAmt). */
const SCROLL_TILES = 3;
/** main.c: an Option press becomes a pan after more than 4 px. */
const PAN_SLOP = 4;

type Track =
  | { kind: 'map'; tile: Point; last: Point; dragged: boolean; e: MouseEv; select: boolean }
  | { kind: 'pan'; start: MouseEv; view: Point; dragged: boolean; tile: Point }
  | { kind: 'scroll'; vertical: boolean; part: ScrollPart; grab: number; lead: number };

/** Key -> step direction (0..7 = N, NE, E, SE, S, SW, W, NW): the arrows, Q W E / A D / Z X C
 *  and the numeric keypad layout 1-9 (PPC FUN_1008330c: the arrows become 8/4/6/2). */
const STEP_KEYS: Record<string, number> = {
  ArrowUp: 0, ArrowRight: 2, ArrowDown: 4, ArrowLeft: 6,
  q: 7, w: 0, e: 1, a: 6, d: 2, z: 5, x: 4, c: 3,
  '7': 7, '8': 0, '9': 1, '4': 6, '6': 2, '1': 5, '2': 4, '3': 3,
};

export class MapInput {
  private track: Track | null = null;
  constructor(readonly ctl: GameController) {}

  /** The controls take input: the human's turn is up (sControlsLive), no move is animating,
   *  and this device owns the turn (the 'remote' phase greys everything, the spec's Phase B). */
  private live(): boolean {
    const c = this.ctl, p = c.state.players[c.state.current];
    return c.controlsLive && c.phase === 'play' && c.anim === null && !c.remote && !!p?.human;
  }

  /** The selected stack's lead when it is the current side's. */
  private lead(): number {
    const c = this.ctl, sel = c.selection;
    if (!sel) return -1;
    const a = c.state.armies[sel.lead];
    return a && a.owner === c.state.current ? sel.lead : -1;
  }

  private bar(vertical: boolean): ScrollState {
    const v = this.ctl.view, L = this.ctl.layout, span = (n: number) => Math.trunc(n * this.ctl.tile());
    return vertical
      ? { value: v.y, max: span(MAP_H * TILE) - L.mapViewH, page: L.mapViewH }
      : { value: v.x, max: span(MAP_W * TILE) - L.mapViewW, page: L.mapViewW };
  }

  mouseDown(e: MouseEv): void {
    const L = this.ctl.layout;
    for (const vertical of [true, false]) {
      const r = vertical ? L.vbar : L.hbar, s = this.bar(vertical);
      const part = scrollBarHit(r, vertical, s, e.x, e.y);
      if (!part) continue;
      const pos = vertical ? e.y : e.x, lead = scrollThumbAt(r, vertical, s);
      this.track = { kind: 'scroll', vertical, part, grab: pos - lead, lead };
      if (part !== 'thumb') this.scrollBy(vertical, part);
      return;
    }
    const tile = this.ctl.tileAt(e.x, e.y);
    if (!tile || !this.live()) return;
    if (e.mods.option) {
      this.track = { kind: 'pan', start: e, view: { ...this.ctl.view }, dragged: false, tile };
      this.ctl.setCursor(1000 + Cur.Option);
      return;
    }
    this.track = { kind: 'map', tile, last: tile, dragged: false, e, select: this.selectsOther(tile, e) };
  }

  /** The press is cursor 5 on another own stack while one is selected (Shift held: PPC
   *  FUN_1003b4a4 returns 5 over an own army at distance >= 1 only with GetKeys 0x38). 68k
   *  CODE_046 FUN_00000436 case 5 makes the tracker with command 0x834, not the move tracker
   *  0x57A, and PPC FUN_100a03b0 selects the clicked stack (FUN_10021524) as the tracker is made:
   *  no path preview, no pending orders run, a drag selects as a click does. */
  private selectsOther(tile: Point, e: MouseEv): boolean {
    const lead = this.lead();
    if (lead < 0) return false;
    const a = this.ctl.state.armies[lead]!;
    if (a.x === tile.x && a.y === tile.y) return false;
    return mapCursorType(this.ctl, tile, e.mods) === Cur.Select;
  }

  mouseMove(e: MouseEv, down: boolean): void {
    const t = this.track;
    if (!down || !t) { this.hover(e); return; }
    if (t.kind === 'scroll') {
      if (t.part === 'thumb') t.lead = (t.vertical ? e.y : e.x) - t.grab;
      return;
    }
    if (t.kind === 'pan') {
      // main.c: view = start - d in whole tiles once the pointer moved more than 4 px (a tile
      // of view px at the current zoom)
      const dx = e.x - t.start.x, dy = e.y - t.start.y, tpx = TILE * this.ctl.tile();
      if (Math.abs(dx) > PAN_SLOP || Math.abs(dy) > PAN_SLOP) t.dragged = true;
      if (t.dragged) {
        const c = this.ctl;
        c.setView(t.view.x - Math.trunc(dx / tpx) * tpx, t.view.y - Math.trunc(dy / tpx) * tpx);
        c.onChange();
      }
      return;
    }
    // a press with a stack selected: the path to the tile under the pointer, once it left the
    // pressed tile (main.c:35120 TracePreviewPath; sDragPreview)
    const lead = this.lead();
    if (lead < 0 || t.select) return;
    const tile = this.ctl.tileAt(e.x, e.y);
    if (!tile) return;
    if (tile.x !== t.tile.x || tile.y !== t.tile.y) t.dragged = true;
    if (t.dragged && (tile.x !== t.last.x || tile.y !== t.last.y)) {
      const c = this.ctl, a = c.state.armies[lead]!;
      t.last = tile;
      // the drag's destination is UI-side until the release (M2 review ruling): Move and Cancel
      // Path light from it while the button is held (mapdrag_mid_full.png); back on the stack's
      // own tile there is none
      const own = tile.x === a.x && tile.y === a.y;
      c.dragDest = own ? null : tile;
      c.preview = own ? null : previewPath(c.state, c.w, c.selectedArmies(), tile);
      c.onChange();
    }
  }

  mouseUp(e: MouseEv): void {
    const t = this.track;
    this.track = null;
    if (!t) return;
    if (t.kind === 'scroll') {
      if (t.part === 'thumb' && !e.cancelled) {
        const L = this.ctl.layout;
        const r = t.vertical ? L.vbar : L.hbar, v = scrollValueAt(r, t.vertical, this.bar(t.vertical), t.lead);
        const snapped = Math.trunc(v / this.ctl.tile() / TILE) * TILE * this.ctl.tile();   // main.c: sViewportY = value, sViewPixY = 0
        const c = this.ctl;
        if (t.vertical) c.setView(c.view.x, snapped); else c.setView(snapped, c.view.y);
        c.onChange();
      }
      return;
    }
    const c = this.ctl;
    if (c.preview || c.dragDest) { c.preview = null; c.dragDest = null; c.onChange(); }
    if (t.kind === 'pan') c.setCursor(-1);   // main.c: the default cursor, sShownCrsrId = -1
    if (e.cancelled) return;                 // a lost pointer: nothing happens, nothing to undo
    if (t.kind === 'pan') {
      if (t.dragged) return;
      // Option-click (no drag) on an own city: its production pane (main.c:34880)
      const ci = liveCityAt(c, t.tile.x, t.tile.y);
      if (ci >= 0 && c.state.cities[ci]!.owner === c.state.current) {
        c.onUi({ kind: 'cityProduction', city: ci });
        return;
      }
      this.click(t.tile, false, t.start);
      return;
    }
    if (t.dragged && !t.select) this.dragRelease(t.last);
    else this.click(t.tile, false, t.e);
    // the cursor at the release for the new selection (the original recomputes it every idle)
    if (this.ctl.tileAt(e.x, e.y)) this.hover(e);
  }

  /** A drag released on `tile` with a stack selected: the path there and the move (main.c:35147
   *  sClickWasDrag; a drag never attacks: onto an adjacent foreign city or stack it is a path). */
  private dragRelease(tile: Point): void {
    const c = this.ctl, s = c.state, lead = this.lead(), armies = c.selectedArmies();
    if (lead < 0) return;
    const a = s.armies[lead]!;
    if (a.x === tile.x && a.y === tile.y) return;
    if (isAdjacentAttackTarget(s, lead, tile.x, tile.y)) {
      c.send({ type: 'setPath', armies, to: tile });
      c.runMove({ type: 'runOrders', armies });
      return;
    }
    c.runMove({ type: 'move', armies, to: tile });
  }

  /** A click (no drag) on `tile`: 68k CODE_023 TrackMouse's pending-orders branch, then the
   *  original's dispatch on the map cursor (PPC FUN_1000b3d8 switching on FUN_1003b4a4). */
  private click(tile: Point, dragged: boolean, e: MouseEv): void {
    void dragged;
    const c = this.ctl, s = c.state, cur = s.current;
    const lead = this.lead(), sel = lead >= 0 ? s.armies[lead]! : undefined;
    const armies = c.selectedArmies();
    const type = mapCursorType(c, tile, e.mods);

    // Orders pending, and this tile is not the attack: the stack's own tile cancels them. An
    // adjacent tile is a step onto that tile (the original's turn-3 click at [478, 660] spends
    // the one step and does not walk the stored path). A distant tile runs the stored path.
    // Shift on another own stack (cursor 5) is the select tracker 0x834 instead (selectsOther).
    const selectOther = type === Cur.Select && !!sel && (sel.x !== tile.x || sel.y !== tile.y);
    if (sel && sel.orders !== 0 && !selectOther && !isAdjacentAttackTarget(s, lead, tile.x, tile.y)) {
      if (sel.x === tile.x && sel.y === tile.y) {
        c.send({ type: 'cancelPath', armies });
        c.preview = null;
      } else {
        const dx = tile.x - sel.x, dy = tile.y - sel.y;
        const adjacent = dx >= -1 && dx <= 1 && dy >= -1 && dy <= 1;
        c.runMove(adjacent ? { type: 'move', armies, to: tile } : { type: 'runOrders', armies });
      }
      return;
    }

    switch (type) {
      case Cur.Boat: case Cur.Move:                       // 0x57A: the path and the move
      case Cur.Attack: case Cur.AttackTreaty:             // FUN_1002da54
        if (armies.length) c.runMove({ type: 'move', armies, to: tile });
        return;
      case Cur.City: {                                    // the city window
        const ci = liveCityAt(c, tile.x, tile.y);
        if (ci >= 0) c.onUi({ kind: s.cities[ci]!.owner === cur ? 'cityProduction' : 'cityInfo', city: ci });
        return;
      }
      case Cur.Select: {                                  // 0x834: select the stack
        // FUN_10021524: the clicked tile's stack REPLACES the selection (FUN_10055c64 takes
        // only records on that one tile), Shift-click included; stacks on two tiles are never
        // one group - they join by moving onto one tile, then the stack panel groups them
        if (sel && sel.x === tile.x && sel.y === tile.y) {
          // re-click on the selection: the city under it opens (main.c)
          const ci = liveCityAt(c, tile.x, tile.y);
          if (ci >= 0) c.onUi({ kind: s.cities[ci]!.owner === cur ? 'cityProduction' : 'cityInfo', city: ci });
          return;
        }
        const clicked = stackLeadAt(s, c.w, tile.x, tile.y, cur);
        if (clicked < 0) return;
        c.select(clicked);
        c.reveal(tile.x, tile.y);
        c.onChange();
        return;
      }
      case Cur.Ruin: {
        const site = s.cities.findIndex((k, i) => i >= s.cityCount && k.sType >= 2 && k.x === tile.x && k.y === tile.y);
        if (site >= 0) c.onUi({ kind: 'siteInfo', city: site });
        return;
      }
      case Cur.Advisor:                                    // FUN_10030e90, no attack
        c.onUi({ kind: 'advisor', armies, at: tile });
        return;
      case Cur.SetPath:
        if (armies.length) c.send({ type: 'setPath', armies, to: tile });
        return;
      default:                                             // 0 nothing, 4 Option
        return;
    }
  }

  /** A long press: the details of what is on the tile, whatever is selected. */
  inspect(e: MouseEv): void {
    const c = this.ctl, s = c.state, tile = c.tileAt(e.x, e.y);
    if (!tile || !this.live()) return;
    if (s.options.hiddenMap && !fogBit(s.fogExplored, s.current, tile.x, tile.y)) return;
    const site = s.cities.findIndex((k, i) => i >= s.cityCount && k.sType >= 2 && k.x === tile.x && k.y === tile.y);
    if (site >= 0 && terrainAt(s, c.w, tile.x, tile.y) === T.RUIN) { c.onUi({ kind: 'siteInfo', city: site }); return; }
    const ci = liveCityAt(c, tile.x, tile.y);
    if (ci >= 0) c.onUi({ kind: s.cities[ci]!.owner === s.current ? 'cityProduction' : 'cityInfo', city: ci });
    else this.signpost(tile);
  }

  /** A signpost tile the side has seen, none of its own stacks on it: its lines (FUN_1000b3d8's
   *  information branch, terrain 9). A click does not read it in the original either. */
  private signpost(tile: Point): void {
    const c = this.ctl, s = c.state;
    if (s.options.hiddenMap && !fogBit(s.fogExplored, s.current, tile.x, tile.y)) return;
    if (tile.x < 0 || tile.x >= MAP_W || tile.y < 0 || tile.y >= MAP_H) return;
    if (stackLeadAt(s, c.w, tile.x, tile.y, s.current) >= 0) return;
    if (terrainAt(s, c.w, tile.x, tile.y) === SIGN_TERRAIN) c.onUi({ kind: 'signpost', x: tile.x, y: tile.y });
  }

  /** The button-up motion: the map cursor (main.c:37150 SetCrsrId(1000 + MapCursorType)). The
   *  original draws no path on hover (hover_t2_full.png: only the pending order's ghost). */
  private hover(e: MouseEv): void {
    const tile = this.ctl.tileAt(e.x, e.y);
    if (!tile || !this.live()) { this.ctl.setCursor(-1); return; }
    this.ctl.setCursor(1000 + mapCursorType(this.ctl, tile, e.mods));
  }

  /** main.c HandleMouseDown's scroll-bar branch: arrows 3 tiles, page areas a viewful of whole
   *  tiles; the value lands on a tile (sViewPix = 0). Steps are tiles of view px at the zoom. */
  private scrollBy(vertical: boolean, part: ScrollPart): void {
    const c = this.ctl, tpx = TILE * c.tile(), page = Math.trunc((vertical ? c.layout.mapViewH : c.layout.mapViewW) / tpx);
    const step = part === 'up' ? -SCROLL_TILES : part === 'down' ? SCROLL_TILES : part === 'pageUp' ? -page : page;
    const tile = Math.max(0, Math.trunc((vertical ? c.view.y : c.view.x) / tpx) + step) * tpx;
    if (vertical) c.setView(c.view.x, tile); else c.setView(tile, c.view.y);
    c.onChange();
  }

  /** PPC FUN_1008330c's keys, with a stack selected: steps; S / 5 and Space centre on the stack
   *  (FUN_1003fe04); Backspace / Delete Cancel Path; Escape cancels a pending path (0x57C) or
   *  else Deselect (0x580, main.c key 0x1B); Tab Leave Group (0x57E). Return / Enter end the
   *  turn with or without a selection. */
  key(e: KeyEv): boolean {
    if (!this.live()) return false;
    const c = this.ctl;
    if (e.key === 'Enter' || e.key === 'Return') { c.command(0x076c); return true; }
    if (e.key === 'Tab') { c.command(0x057e); return true; }   // with nothing selected: Next Group only
    const lead = this.lead();
    if (lead < 0) return false;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const dir = STEP_KEYS[k];
    if (dir !== undefined) {
      c.runMove({ type: 'step', armies: c.selectedArmies(), dir }, true);
      return true;
    }
    if (k === 's' || k === '5' || k === ' ') {
      const a = c.state.armies[lead]!;
      c.centerOn(a.x, a.y);
      c.onChange();
      return true;
    }
    // G = Group Stack (main.c key 'g': ShowStackDialog when the tile holds more than one
    // record; the dialog edits the groups and commits on OK, ui/game/stackwin.ts)
    if (k === 'g') {
      if (c.selection && c.selection.slots.length > 1) c.onUi({ kind: 'stackDialog' });
      return true;
    }
    if (k === 'Backspace' || k === 'Delete') { c.command(0x057c); return true; }
    // main.c key 0x1B: order length (army+0x32) cancels the path; otherwise the stack is deselected
    if (k === 'Escape') { c.command(c.state.armies[lead]!.orders !== 0 ? 0x057c : 0x0580); return true; }
    return false;
  }
}
