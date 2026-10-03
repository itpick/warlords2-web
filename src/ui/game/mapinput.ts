// The map window's mouse and keys: main.c HandleMouseDown's map branch (the original's click
// dispatch on the map cursor, PPC FUN_1003b4a4 -> FUN_1000b3d8 / 68k CODE_046 FUN_00000436, and
// the TrackMouse of 68k CODE_023), its scroll bars, and the key handler (PPC FUN_1008330c). The
// game changes only through ctl.send() / ctl.command(); everything else is view state.
//
// A press is decided at its release (main.c TrackMouse, M2 preflight P17): with a stack selected
// the press starts tracking and a drag previews the path to the tile under the pointer; at the
// release a drag moves to the release tile, a click on the stack's own tile with orders cancels
// them, a click elsewhere with orders runs them, and any other click follows the cursor rules.
import { MAP_H, MAP_W, TILE } from '../../data/scenario';
import { scrollBarHit, scrollThumbAt, scrollValueAt, type ScrollPart, type ScrollState } from '../../gfx/chrome';
import { cityAt } from '../../engine/armies';
import { isAdjacentAttackTarget, previewPath } from '../../engine/move';
import { stackLeadAt } from '../../engine/stack';
import type { Point } from '../../engine/state';
import type { KeyEv, MouseEv } from '../events';
import type { GameController } from './controller';
import { Cur, mapCursorType } from './cursors';
import { HBAR, MAP_VIEW_H, MAP_VIEW_W, VBAR } from './layout';

/** main.c HandleMouseDown: the scroll bars' arrows move 3 tiles (scrollAmt). */
const SCROLL_TILES = 3;
/** main.c: an Option press becomes a pan after more than 4 px. */
const PAN_SLOP = 4;

type Track =
  | { kind: 'map'; tile: Point; last: Point; dragged: boolean; e: MouseEv; saved: { orders: number; dest: Point } | null }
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

  /** The controls take input: the human's turn is up (sControlsLive) and no move is animating. */
  private live(): boolean {
    const c = this.ctl, p = c.state.players[c.state.current];
    return c.controlsLive && c.phase === 'play' && c.anim === null && !!p?.human;
  }

  /** The selected stack's lead when it is the current side's. */
  private lead(): number {
    const c = this.ctl, sel = c.selection;
    if (!sel) return -1;
    const a = c.state.armies[sel.lead];
    return a && a.owner === c.state.current ? sel.lead : -1;
  }

  private bar(vertical: boolean): ScrollState {
    const v = this.ctl.view;
    return vertical
      ? { value: v.y, max: MAP_H * TILE - MAP_VIEW_H, page: MAP_VIEW_H }
      : { value: v.x, max: MAP_W * TILE - MAP_VIEW_W, page: MAP_VIEW_W };
  }

  mouseDown(e: MouseEv): void {
    for (const vertical of [true, false]) {
      const r = vertical ? VBAR : HBAR, s = this.bar(vertical);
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
    this.track = { kind: 'map', tile, last: tile, dragged: false, e, saved: null };
  }

  mouseMove(e: MouseEv, down: boolean): void {
    const t = this.track;
    if (!down || !t) { this.hover(e); return; }
    if (t.kind === 'scroll') {
      if (t.part === 'thumb') t.lead = (t.vertical ? e.y : e.x) - t.grab;
      return;
    }
    if (t.kind === 'pan') {
      // main.c: view = start - d in whole tiles once the pointer moved more than 4 px
      const dx = e.x - t.start.x, dy = e.y - t.start.y;
      if (Math.abs(dx) > PAN_SLOP || Math.abs(dy) > PAN_SLOP) t.dragged = true;
      if (t.dragged) {
        const c = this.ctl;
        c.setView(t.view.x - Math.trunc(dx / TILE) * TILE, t.view.y - Math.trunc(dy / TILE) * TILE);
        c.onChange();
      }
      return;
    }
    // a press with a stack selected: the path to the tile under the pointer, once it left the
    // pressed tile (main.c:35120 TracePreviewPath; sDragPreview)
    const lead = this.lead();
    if (lead < 0) return;
    const tile = this.ctl.tileAt(e.x, e.y);
    if (!tile) return;
    if (tile.x !== t.tile.x || tile.y !== t.tile.y) t.dragged = true;
    if (t.dragged && (tile.x !== t.last.x || tile.y !== t.last.y)) {
      const c = this.ctl, armies = c.selectedArmies();
      t.last = tile;
      // the drag sets the path to the tile under the pointer (FUN_100416f4): Move and Cancel Path
      // light while the button is held (mapdrag_mid_full.png)
      if (!t.saved) { const a = c.state.armies[lead]!; t.saved = { orders: a.orders, dest: { ...a.dest } }; }
      c.send({ type: 'setPath', armies, to: tile });
      c.preview = previewPath(c.state, c.w, armies, tile);
      c.onChange();
    }
  }

  mouseUp(e: MouseEv): void {
    const t = this.track;
    this.track = null;
    if (!t) return;
    if (t.kind === 'scroll') {
      if (t.part === 'thumb' && !e.cancelled) {
        const r = t.vertical ? VBAR : HBAR, v = scrollValueAt(r, t.vertical, this.bar(t.vertical), t.lead);
        const snapped = Math.trunc(v / TILE) * TILE;   // main.c: sViewportY = value, sViewPixY = 0
        const c = this.ctl;
        if (t.vertical) c.setView(c.view.x, snapped); else c.setView(snapped, c.view.y);
        c.onChange();
      }
      return;
    }
    if (this.ctl.preview) { this.ctl.preview = null; this.ctl.onChange(); }
    if (e.cancelled) {
      // a lost pointer: no move, and the orders the drag replaced come back
      if (t.kind === 'map' && t.saved) {
        const armies = this.ctl.selectedArmies();
        if (t.saved.orders !== 0) this.ctl.send({ type: 'setPath', armies, to: t.saved.dest });
        else this.ctl.send({ type: 'cancelPath', armies });
      }
      return;
    }
    if (t.kind === 'pan') {
      this.ctl.setCursor(-1);   // main.c: the default cursor, sShownCrsrId = -1
      if (t.dragged) return;
      // Option-click (no drag) on an own city: its production pane (main.c:34880)
      const ci = cityAt(this.ctl.state, t.tile.x, t.tile.y);
      if (ci >= 0 && this.ctl.state.cities[ci]!.owner === this.ctl.state.current) {
        this.ctl.onUi({ kind: 'cityProduction', city: ci });
        return;
      }
      this.click(t.tile, false, t.start);
      return;
    }
    this.click(t.dragged ? t.last : t.tile, t.dragged, t.e);
  }

  /** The release of a map press at `tile` (main.c:35147-35450). */
  private click(tile: Point, dragged: boolean, e: MouseEv): void {
    const c = this.ctl, s = c.state, cur = s.current, shift = e.mods.shift;
    const lead = this.lead(), sel = lead >= 0 ? s.armies[lead]! : undefined;
    const armies = c.selectedArmies();

    // 68k CODE_023 TrackMouse: a click (no drag) with orders pending cancels them on the own tile
    // and runs them elsewhere (an adjacent attack target is the attack whatever the orders)
    if (!dragged && sel && sel.orders !== 0 && !isAdjacentAttackTarget(s, lead, tile.x, tile.y)) {
      if (sel.x === tile.x && sel.y === tile.y) {
        c.send({ type: 'cancelPath', armies });
        c.preview = null;
      } else void c.playMoveEvents(c.send({ type: 'runOrders', armies }));
      return;
    }

    let clicked = stackLeadAt(s, c.w, tile.x, tile.y, cur);
    if (clicked >= 0 && sel && sel.x === tile.x && sel.y === tile.y) clicked = lead;   // re-click on the selection
    if (clicked >= 0) {
      if (clicked !== lead) {
        // cursor 5 needs no selection or Shift; with a stack selected another own stack is a move
        if (!sel || shift) {
          c.select(clicked);
          c.reveal(tile.x, tile.y);
          c.onChange();
          return;
        }
      } else {
        // re-click on the selected stack (cursor 5 -> 0x834 re-selects it); a city under it opens
        const ci = cityAt(s, tile.x, tile.y);
        if (ci >= 0) c.onUi({ kind: s.cities[ci]!.owner === cur ? 'cityProduction' : 'cityInfo', city: ci });
        return;
      }
    } else {
      const ci = cityAt(s, tile.x, tile.y);
      if (ci >= 0) {
        const own = s.cities[ci]!.owner === cur;
        if (own && (!sel || shift)) { c.onUi({ kind: 'cityProduction', city: ci }); return; }
        if (!own && !sel) { c.onUi({ kind: 'cityInfo', city: ci }); return; }
      }
    }

    if (!sel) {
      // no stack and no selection: a ruin or temple (cursor 7)
      const site = s.cities.findIndex((k, i) => i >= s.cityCount && k.sType >= 2 && k.x === tile.x && k.y === tile.y);
      if (site >= 0) c.onUi({ kind: 'siteInfo', city: site });
      return;
    }

    const dx = tile.x - sel.x, dy = tile.y - sel.y;
    const adjacent = Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && dx * dx + dy * dy > 0;
    const target = adjacent && isAdjacentAttackTarget(s, lead, tile.x, tile.y);
    if (!dragged && target) {
      // cursor 9: Shift with the Military Advisor shows only the advisor (FUN_10030e90)
      if (shift && s.options.militaryAdvisor) { c.onUi({ kind: 'advisor', armies, at: tile }); return; }
      // cursor 8/10: the attack (FUN_1002da54; combat is milestone 3: attackDeferred)
      void c.playMoveEvents(c.send({ type: 'move', armies, to: tile }));
      return;
    }
    if (!adjacent && !dragged) {
      // cursor 3: a foreign city out of a single step's reach opens its Info pane
      const ci = cityAt(s, tile.x, tile.y);
      if (ci >= 0 && s.cities[ci]!.owner !== cur) { c.onUi({ kind: 'cityInfo', city: ci }); return; }
    }
    if (e.mods.command) { c.send({ type: 'setPath', armies, to: tile }); return; }   // cursor 11
    if (target) {
      // a drag onto an adjacent foreign stack or city is a path, never an attack (no click)
      c.send({ type: 'setPath', armies, to: tile });
      void c.playMoveEvents(c.send({ type: 'runOrders', armies }));
      return;
    }
    void c.playMoveEvents(c.send({ type: 'move', armies, to: tile }));
  }

  /** The button-up motion: the map cursor (main.c:37150 SetCrsrId(1000 + MapCursorType)). The
   *  original draws no path on hover (hover_t2_full.png: only the pending order's ghost). */
  private hover(e: MouseEv): void {
    const tile = this.ctl.tileAt(e.x, e.y);
    if (!tile || !this.live()) { this.ctl.setCursor(-1); return; }
    this.ctl.setCursor(1000 + mapCursorType(this.ctl, tile, e.mods));
  }

  /** main.c HandleMouseDown's scroll-bar branch: arrows 3 tiles, page areas a viewful of whole
   *  tiles; the value lands on a tile (sViewPix = 0). */
  private scrollBy(vertical: boolean, part: ScrollPart): void {
    const c = this.ctl, page = Math.trunc((vertical ? MAP_VIEW_H : MAP_VIEW_W) / TILE);
    const step = part === 'up' ? -SCROLL_TILES : part === 'down' ? SCROLL_TILES : part === 'pageUp' ? -page : page;
    const tile = Math.max(0, Math.trunc((vertical ? c.view.y : c.view.x) / TILE) + step) * TILE;
    if (vertical) c.setView(c.view.x, tile); else c.setView(tile, c.view.y);
    c.onChange();
  }

  /** PPC FUN_1008330c's keys, with a stack selected: steps; S / 5 and Space centre on the stack
   *  (FUN_1003fe04); Backspace / Delete Cancel Path; Tab Leave Group (0x57E). Return / Enter end
   *  the turn with or without a selection. */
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
      void c.playMoveEvents(c.send({ type: 'step', armies: c.selectedArmies(), dir }), true);
      return true;
    }
    if (k === 's' || k === '5' || k === ' ') {
      const a = c.state.armies[lead]!;
      c.centerOn(a.x, a.y);
      c.onChange();
      return true;
    }
    if (k === 'Backspace' || k === 'Delete') { c.command(0x057c); return true; }
    return false;
  }
}
