import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox, hillMask } from '../util/masks';
import { ev } from '../util/events';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { MAP_CONTENT, MAP_VIEW_W, MAP_VIEW_H, CONTROL, INFO, OVERVIEW, VBAR, HBAR } from '../../src/ui/game/layout';
import type { GameController } from '../../src/ui/game/controller';
import { Cur, mapCursorType } from '../../src/ui/game/cursors';
import { BTN_RECT, Btn, buttonEnabled } from '../../src/ui/game/controlwin';
import { siteTile } from '../../src/ui/game/mapwin';
import { buildStack, stackLeadAt } from '../../src/engine/stack';
import { NO_MODS } from '../../src/ui/events';
import { WindowManager, type Win } from '../../src/ui/wm';

const VIEW = rect(MAP_CONTENT.left, MAP_CONTENT.top, MAP_CONTENT.left + MAP_VIEW_W, MAP_CONTENT.top + MAP_VIEW_H);
/** The halo of the stack on tile t: 31x30 at tile+(8,7) (main.c:9322). */
const halo = (c: GameController, tx: number, ty: number): Rect => {
  const x = MAP_CONTENT.left + tx * 40 - c.view.x + 8, y = MAP_CONTENT.top + ty * 40 - c.view.y + 7;
  return rect(x, y, x + 31, y + 30);
};
const all = [VIEW, CONTROL, INFO, OVERVIEW];
/** Extra masks per window: the overview's hill pixels are random content (the original's own
 *  pool roll, PPC FUN_10063af8; M2 Task 12). */
const extra = (g: { ctl: GameController }, r: Rect): Rect[] => (r === OVERVIEW ? hillMask(g.ctl.w) : []);
/** Screen point of the centre of tile (tx, ty). */
const at = (c: GameController, tx: number, ty: number): [number, number] =>
  [MAP_CONTENT.left + tx * 40 - c.view.x + 20, MAP_CONTENT.top + ty * 40 - c.view.y + 20];

describe('turn 1 (full_t1_t3)', () => {
  test('select the Mirea stack, move down the road, step east twice, refused third', async () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'move_t1_full.png', c => { c.controlsLive = true; });
    g.click(398, 380);                                  // select (86,8)
    expect(g.ctl.selection?.slots.length).toBe(2);
    g.click(398, 500); await g.settle();                // (86,11)
    for (const r of all) expect(g.diff(r, [cursorBox(398, 500), halo(g.ctl, 86, 11), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
    g.click(438, 500); await g.settle();
    g.use('step1_t1_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(438, 500), halo(g.ctl, 87, 11), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
    g.click(478, 500); await g.settle();
    g.use('step2_t1_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(478, 500), halo(g.ctl, 88, 11), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
    g.click(518, 500); await g.settle();
    g.use('step3_t1_full.png');
    expect(g.ctl.selection).not.toBe(null);             // the original keeps it selected
    for (const r of all) expect(g.diff(r, [cursorBox(518, 500), halo(g.ctl, 88, 11), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
  });
});

describe('turn 2 (full_t1_t3)', () => {
  async function turn2() {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 't2_full.png', c => { c.controlsLive = true; });
    g.click(398, 380); g.click(398, 500); await g.settle();
    g.click(438, 500); await g.settle(); g.click(478, 500); await g.settle(); g.click(518, 500); await g.settle();
    g.endTurnForTest();                                 // engine endTurn + the human's turn start (no banner)
    return g;
  }
  test('turn 2 starts centred on Mirea, nothing selected', async () => {
    const g = await turn2();
    for (const r of all) expect(g.diff(r, [cursorBox(512, 330), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
  });
  test('hover over (91,13) with the hero selected: the cursor only, no path (the pending order\'s ghost)', async () => {
    const g = await turn2();
    g.click(478, 500); g.move(598, 580);
    g.use('hover_t2_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(598, 580), halo(g.ctl, 88, 11), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
  });
  test('army drag: preview while held, move on release to (90,13) with "08"', async () => {
    const g = await turn2();
    g.click(478, 500);
    g.press(478, 500); g.drag(518, 540); g.drag(558, 580);
    g.use('armydrag_mid_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(558, 580), halo(g.ctl, 88, 11), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
    g.release(558, 580); await g.settle();
    g.use('armydrag_end_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(558, 580), halo(g.ctl, 90, 13), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
  });
  test('map drag past Myre: preview, then the stack stops short at (89,15) and is deselected', async () => {
    const g = await turn2();
    g.click(478, 500); g.press(478, 500); g.drag(558, 580); g.release(558, 580); await g.settle();
    g.press(300, 660); g.drag(250, 660); g.drag(200, 660);
    g.use('mapdrag_mid_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(200, 660), halo(g.ctl, 90, 13), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
    g.release(200, 660); await g.settle();
    expect(g.ctl.selection).toBe(null);
    g.use('mapdrag_end_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(200, 660), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
  });
  test('overview drag recentres the map', async () => {
    const g = await turn2();
    g.click(478, 500); g.press(478, 500); g.drag(558, 580); g.release(558, 580); await g.settle();
    g.press(300, 660); g.drag(200, 660); g.release(200, 660); await g.settle();
    g.press(900, 150); g.drag(930, 180); g.drag(960, 210); g.release(960, 210);
    g.use('minidrag_end_full.png');
    for (const r of all) expect(g.diff(r, [cursorBox(960, 210), ...extra(g, r)])).toBeLessThanOrEqual(0.005);
  });
});

describe('click rules (main.c TrackMouse, P17)', () => {
  function selected() {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    g.click(398, 380);
    return g;
  }
  test('a press alone neither moves nor cancels; a click on the own tile with orders cancels them', async () => {
    const g = selected();
    const lead = g.ctl.selection!.lead;
    const a = () => g.ctl.state.armies[lead]!;
    g.click(...at(g.ctl, 86, 14), { command: true });    // cursor 11: the orders only
    expect(a()).toMatchObject({ x: 86, y: 8, orders: 1, dest: { x: 86, y: 14 } });
    const [x, y] = at(g.ctl, a().x, a().y);
    g.press(x, y);
    expect(a().orders).toBe(1);
    g.release(x, y);
    expect(a().orders).toBe(0);
    expect(a().dest).toEqual({ x: -1, y: -1 });
  });
  test('a cancelled drag touches no engine state (fortified two-unit stack, different destinations)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    const lead = stackLeadAt(g.ctl.state, w, 86, 8, 0);
    const other = g.ctl.state.armies.findIndex((a, i) => i !== lead && a.x === 86 && a.y === 8 && a.owner === 0);
    expect(other).toBeGreaterThanOrEqual(0);
    // test setup: both fortified, each with its own pending destination; both selected
    const st0 = structuredClone(g.ctl.state);
    Object.assign(st0.armies[lead]!, { fortify: 1, orders: 1, dest: { x: 86, y: 12 } });
    Object.assign(st0.armies[other]!, { fortify: 1, orders: 1, dest: { x: 88, y: 12 } });
    g.ctl.state = st0;
    g.ctl.selection = { lead, slots: buildStack(st0, w, lead).map(sl => ({ ...sl, group: 0, selected: true })) };
    const before = g.ctl.state;
    g.press(398, 380); g.drag(398, 500);
    expect(g.ctl.preview).not.toBe(null);
    expect(g.ctl.dragDest).toEqual({ x: 86, y: 11 });
    g.wm.cancelDrag();
    expect(g.ctl.state).toBe(before);                    // no command was sent
    expect(g.ctl.state.armies[lead]).toMatchObject({ x: 86, y: 8, fortify: 1, orders: 1, dest: { x: 86, y: 12 } });
    expect(g.ctl.state.armies[other]).toMatchObject({ x: 86, y: 8, fortify: 1, orders: 1, dest: { x: 88, y: 12 } });
    expect(g.ctl.preview).toBe(null);
    expect(g.ctl.dragDest).toBe(null);
  });
  test('a drag lights Move and Cancel Path from its UI-side destination; back on the own tile it is gone', () => {
    const g = selected();
    expect(buttonEnabled(g.ctl, Btn.Move)).toBe(false);
    g.press(398, 380); g.drag(398, 500);
    expect(g.ctl.state.armies[g.ctl.selection!.lead]!.orders).toBe(0);
    expect(buttonEnabled(g.ctl, Btn.Move)).toBe(true);
    expect(buttonEnabled(g.ctl, Btn.Dele)).toBe(true);
    g.drag(398, 380);
    expect(g.ctl.dragDest).toBe(null);
    expect(g.ctl.preview).toBe(null);
    expect(buttonEnabled(g.ctl, Btn.Move)).toBe(false);
    g.release(398, 380);
    expect(g.ctl.state.armies[g.ctl.selection!.lead]).toMatchObject({ x: 86, y: 8, orders: 0 });
  });
  test('a click elsewhere with orders pending runs the stored orders, not the clicked tile', async () => {
    const g = selected();
    const lead = g.ctl.selection!.lead;
    g.click(...at(g.ctl, 86, 10), { command: true });
    g.click(...at(g.ctl, 88, 9)); await g.settle();
    expect(g.ctl.state.armies[lead]).toMatchObject({ x: 86, y: 10 });
  });
  test('a click on a distant foreign city with a stack selected opens its info (event), no move', () => {
    const g = selected();
    const seen: string[] = [];
    g.ctl.onUi = u => seen.push(u.kind);
    const lead = g.ctl.selection!.lead, s = g.ctl.state;
    const foreign = s.cities.findIndex((c, i) => i < s.cityCount && c.owner !== s.current && Math.abs(c.x - 86) < 8 && Math.abs(c.y - 8) < 8);
    expect(foreign).toBeGreaterThanOrEqual(0);
    const c = s.cities[foreign]!;
    g.click(...at(g.ctl, c.x, c.y));
    expect(seen).toContain('cityInfo');
    expect(g.ctl.state.armies[lead]!.x).toBe(86);
  });
  test('Option-drag pans the view in whole tiles; a small one does not', () => {
    const g = selected();
    const v0 = { ...g.ctl.view };
    g.press(400, 400, { option: true }); g.drag(403, 402);
    expect(g.ctl.view).toEqual(v0);
    g.drag(400 + 85, 400 + 45);
    expect(g.ctl.view).toEqual({ x: Math.max(0, v0.x - 80), y: Math.max(0, v0.y - 40) });
    g.release(485, 445);
    expect(g.ctl.selection).not.toBe(null);
  });
});

describe('click dispatch on the map cursor (PPC FUN_1000b3d8 on FUN_1003b4a4)', () => {
  function plain() {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    const ui: string[] = [];
    g.ctl.onUi = u => ui.push(u.kind);
    return { g, ui };
  }
  /** A tile in reach of the view: centre on it, return its screen point. */
  const show = (g: ReturnType<typeof plain>['g'], t: { x: number; y: number }) => { g.ctl.centerOn(t.x, t.y); return at(g.ctl, t.x, t.y); };
  test('Shift-click with no selection: own stack, own city, foreign city, ruin do nothing (type 0)', () => {
    const { g, ui } = plain();
    const s = g.ctl.state;
    const foreign = s.cities.findIndex((c, i) => i < s.cityCount && c.owner !== s.current);
    const ruin = s.cities.findIndex((c, i) => i >= s.cityCount && mapCursorType(g.ctl, c, NO_MODS) === Cur.Ruin);
    expect(ruin).toBeGreaterThanOrEqual(0);
    const tiles = [{ x: 86, y: 8 }, { x: 87, y: 9 }, s.cities[foreign]!, s.cities[ruin]!];
    for (const t of tiles) {
      expect(mapCursorType(g.ctl, t, { ...NO_MODS, shift: true })).toBe(Cur.None);
      g.click(...show(g, t), { shift: true });
    }
    expect(ui).toEqual([]);
    expect(g.ctl.selection).toBe(null);
    // without Shift: the production pane, the Info pane, the site, the selection
    g.click(...show(g, { x: 87, y: 9 }));
    g.click(...show(g, s.cities[foreign]!));
    g.click(...show(g, s.cities[ruin]!));
    expect(ui).toEqual(['cityProduction', 'cityInfo', 'siteInfo']);
    g.click(...show(g, { x: 86, y: 8 }));
    expect(g.ctl.selection).not.toBe(null);
  });
  test('Command-click: an empty tile sets the path only; a distant foreign army is type 0 (nothing)', () => {
    const { g } = plain();
    g.click(398, 380);
    const lead = g.ctl.selection!.lead, s = g.ctl.state;
    const foe = s.armies.findIndex(a => a.owner !== s.current && a.x >= 0 && a.types[0] !== 0xff &&
      Math.max(Math.abs(a.x - 86), Math.abs(a.y - 8)) >= 3);
    expect(foe).toBeGreaterThanOrEqual(0);
    const f = s.armies[foe]!;
    expect(mapCursorType(g.ctl, f, { ...NO_MODS, command: true })).toBe(Cur.None);
    g.click(...show(g, f), { command: true });
    expect(g.ctl.state.armies[lead]).toMatchObject({ orders: 0, dest: { x: -1, y: -1 } });
    g.ctl.centerOn(86, 8);
    g.click(...at(g.ctl, 86, 13), { command: true });
    expect(g.ctl.state.armies[lead]).toMatchObject({ x: 86, y: 8, orders: 1, dest: { x: 86, y: 13 } });
  });
  test('Hidden Map: an unexplored tile is type 0, a click on it does nothing', () => {
    const { g, ui } = plain();
    const st = structuredClone(g.ctl.state);
    st.options.hiddenMap = true;
    st.fogExplored.fill(0);                                // test setup: nothing explored
    g.ctl.state = st;
    expect(mapCursorType(g.ctl, { x: 86, y: 8 }, NO_MODS)).toBe(Cur.None);
    g.click(398, 380);
    expect(g.ctl.selection).toBe(null);
    expect(ui).toEqual([]);
  });
});

describe('site tiles (PPC FUN_10039ec8)', () => {
  const opts = (quests: boolean) => ({ options: { quests } }) as never;
  const site = (sType: number, hard: number, known: number) => ({ sType, site: { hard, known } });
  test('temple 11; not hidden 12; hidden unknown with quests 9; hidden known, or quests off, 10', () => {
    expect(siteTile(opts(true), site(2, 1, 0), 0)).toBe(11);
    expect(siteTile(opts(true), site(3, 0, 0), 0)).toBe(12);
    expect(siteTile(opts(true), site(3, 1, 0b10), 0)).toBe(9);
    expect(siteTile(opts(true), site(3, 1, 0b10), 1)).toBe(10);
    expect(siteTile(opts(false), site(3, 1, 0), 0)).toBe(10);
  });
});

describe('map cursor (PPC FUN_1003b4a4)', () => {
  test('types and the CSS cursor id', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    const ids: number[] = [];
    g.ctl.onCursor = id => ids.push(id);
    expect(mapCursorType(g.ctl, { x: 86, y: 8 }, NO_MODS)).toBe(Cur.Select);
    expect(mapCursorType(g.ctl, { x: 86, y: 8 }, { ...NO_MODS, option: true })).toBe(Cur.Option);
    g.move(398, 380);
    expect(g.ctl.cursorId).toBe(1005);
    g.move(399, 381);
    expect(ids).toEqual([1005]);                           // set only when the id changes
    g.click(398, 380);
    expect(mapCursorType(g.ctl, { x: 86, y: 11 }, NO_MODS)).toBe(Cur.Move);
    expect(mapCursorType(g.ctl, { x: 86, y: 11 }, { ...NO_MODS, command: true })).toBe(Cur.SetPath);
    g.move(398, 500);
    expect(g.ctl.cursorId).toBe(1006);
    g.modifiers({ ...NO_MODS, option: true });           // a modifier change alone updates it
    expect(g.ctl.cursorId).toBe(1004);
  });
});

describe('Shift over another own stack (PPC FUN_1003b4a4 cursor 5, 68k FUN_00000436 case 5 -> 0x834)', () => {
  /** Turn 1 with the Mirea stack split: the infantry (78) stays on (86,8), Sir Gregor (80) on (86,10). */
  function split() {
    const { w, s } = turn1();
    const t = structuredClone(s);
    Object.assign(t.armies[80]!, { x: 86, y: 10 });
    const g = gameScreen(w, t, 'map_t1_full.png', c => { c.controlsLive = true; });
    g.click(...at(g.ctl, 86, 8));
    expect(g.ctl.selection?.lead).toBe(78);
    return g;
  }
  const SHIFT = { ...NO_MODS, shift: true };
  test('with a selection: legs without Shift, Select with Shift; a Shift key change alone switches it', () => {
    const g = split();
    expect(mapCursorType(g.ctl, { x: 86, y: 10 }, NO_MODS)).toBe(Cur.Move);
    expect(mapCursorType(g.ctl, { x: 86, y: 10 }, SHIFT)).toBe(Cur.Select);
    g.move(...at(g.ctl, 86, 10));
    expect(g.ctl.cursorId).toBe(1000 + Cur.Move);
    g.modifiers(SHIFT);                                     // Shift down, no pointer motion
    expect(g.ctl.cursorId).toBe(1000 + Cur.Select);
    g.modifiers(NO_MODS);                                   // Shift up
    expect(g.ctl.cursorId).toBe(1000 + Cur.Move);
  });
  test('Shift-click selects that stack instead (FUN_10021524 replaces the selection); nothing moves', () => {
    const g = split();
    g.modifiers(SHIFT);
    g.move(...at(g.ctl, 86, 10));
    expect(g.ctl.cursorId).toBe(1000 + Cur.Select);
    g.click(...at(g.ctl, 86, 10));
    expect(g.ctl.selection?.lead).toBe(80);
    expect(g.ctl.selectedArmies()).toEqual([80]);
    expect(g.ctl.state.armies[78]).toMatchObject({ x: 86, y: 8 });
    // the idle pass after the release: Shift over the selected stack itself is type 0
    expect(g.ctl.cursorId).toBe(1000 + Cur.None);
    g.modifiers(NO_MODS);
    expect(g.ctl.cursorId).toBe(1000 + Cur.Select);
  });
  test('Shift-click with orders pending selects; the orders are not run', () => {
    const g = split();
    g.click(...at(g.ctl, 86, 13), { command: true });       // a path, not walked
    expect(g.ctl.state.armies[78]).toMatchObject({ x: 86, y: 8, orders: 1 });
    g.click(...at(g.ctl, 86, 10), { shift: true });
    expect(g.ctl.selection?.lead).toBe(80);
    expect(g.ctl.state.armies[78]).toMatchObject({ x: 86, y: 8, orders: 1, dest: { x: 86, y: 13 } });
  });
  test('a Shift press dragged off the stack still selects it (the 0x834 tracker); no preview, no move', () => {
    const g = split();
    g.press(...at(g.ctl, 86, 10), { shift: true });
    g.drag(...at(g.ctl, 86, 12));
    expect(g.ctl.preview).toBe(null);
    g.release(...at(g.ctl, 86, 12));
    expect(g.ctl.selection?.lead).toBe(80);
    expect(g.ctl.state.armies[78]).toMatchObject({ x: 86, y: 8 });
  });
  test('grouping: the legs click joins the stacks on one tile, Grp groups them, the group moves as one', async () => {
    const g = split();
    g.click(...at(g.ctl, 86, 10)); await g.settle();        // legs: 78 walks onto Sir Gregor's tile
    expect(g.ctl.state.armies[78]).toMatchObject({ x: 86, y: 10 });
    expect(g.ctl.selection?.lead).toBe(78);
    expect(g.ctl.selection!.slots.map(sl => sl.army).sort()).toEqual([78, 80]);
    if (!g.ctl.selection!.slots.every(sl => sl.selected)) g.click(INFO.left + 190, INFO.top + 85);   // Grp
    expect(g.ctl.selectedArmies().sort()).toEqual([78, 80]);
    g.click(...at(g.ctl, 86, 12)); await g.settle();
    expect(g.ctl.state.armies[78]).toMatchObject({ x: 86, y: 12 });
    expect(g.ctl.state.armies[80]).toMatchObject({ x: 86, y: 12 });
  });
});

describe('WindowManager idle', () => {
  test('re-delivers the resting pointer as a hover (the cursor follows without motion); not while dragging', () => {
    const wm = new WindowManager();
    const moves: boolean[] = [];
    const w: Win = { name: 'x', layer: 'document', frame: () => rect(0, 0, 100, 100), draw: () => {}, mouseMove: (_e, down) => moves.push(down) };
    wm.add(w);
    wm.idle();                                             // no pointer yet
    expect(moves).toEqual([]);
    wm.mouseMove(ev(5, 5)); wm.idle();
    expect(moves).toEqual([false, false]);
    wm.mouseDown(ev(5, 5)); wm.idle();                     // captured: no hover
    expect(moves).toEqual([false, false]);
    wm.mouseUp(ev(6, 6)); wm.idle();
    expect(moves).toEqual([false, false, false]);
  });
});

describe('keys', () => {
  function selected() {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    g.click(398, 380);
    return g;
  }
  test('D steps east, 2 steps south, the selection stays', async () => {
    const g = selected();
    const lead = g.ctl.selection!.lead;
    g.key('d'); await g.settle();
    expect(g.ctl.state.armies[lead]).toMatchObject({ x: 87, y: 8 });
    g.key('2'); await g.settle();
    expect(g.ctl.state.armies[lead]).toMatchObject({ x: 87, y: 9 });
    expect(g.ctl.selection?.lead).toBe(lead);
  });
  test('Space and S centre on the stack; Backspace cancels the path; Tab is Leave Group', async () => {
    const g = selected();
    const lead = g.ctl.selection!.lead;
    g.ctl.view = { x: 0, y: 0 };
    g.key(' ');
    const centred = { ...g.ctl.view };
    expect(centred).not.toEqual({ x: 0, y: 0 });
    g.ctl.view = { x: 0, y: 0 };
    g.key('s');
    expect(g.ctl.view).toEqual(centred);
    g.click(...at(g.ctl, 86, 14), { command: true });
    expect(g.ctl.state.armies[lead]!.orders).toBe(1);
    g.key('Backspace');
    expect(g.ctl.state.armies[lead]!.orders).toBe(0);
    g.key('Tab');
    expect(g.ctl.state.armies[lead]!.fortify & 0x40).toBe(0x40);
  });
  test('Escape cancels a pending path and keeps the selection; with none it deselects', () => {
    const g = selected();
    const lead = g.ctl.selection!.lead;
    g.click(...at(g.ctl, 86, 14), { command: true });
    expect(g.ctl.state.armies[lead]!.orders).not.toBe(0);
    g.key('Escape');
    expect(g.ctl.state.armies[lead]).toMatchObject({ orders: 0, dest: { x: -1, y: -1 } });
    expect(g.ctl.selection?.lead).toBe(lead);
    g.key('Escape');
    expect(g.ctl.selection).toBe(null);
  });
  test('Return asks for End Turn', () => {
    const g = selected();
    let ended = 0;
    g.ctl.onEndTurn = () => { ended++; };
    g.key('Enter');
    expect(ended).toBe(1);
  });
});

describe('scroll bars, overview, control and info windows', () => {
  function plain() {
    const { w, s } = turn1();
    return gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
  }
  test('v bar arrows scroll 3 tiles; the page area a viewful', () => {
    const g = plain();
    const v0 = g.ctl.view.y;
    g.click(VBAR.left + 7, VBAR.bottom - 8);              // down arrow
    expect(g.ctl.view.y).toBe((Math.trunc(v0 / 40) + 3) * 40);
    const v1 = g.ctl.view.y;
    g.click(VBAR.left + 7, VBAR.bottom - 40);             // page down (below the thumb)
    expect(g.ctl.view.y).toBe((Math.trunc(v1 / 40) + Math.trunc(MAP_VIEW_H / 40)) * 40);
    const h0 = g.ctl.view.x;
    g.click(HBAR.left + 8, HBAR.top + 7);                 // left arrow
    expect(g.ctl.view.x).toBe((Math.trunc(h0 / 40) - 3) * 40);
  });
  test('overview press recentres on the tile under the pointer', () => {
    const g = plain();
    g.click(OVERVIEW.left + 100, OVERVIEW.top + 120);
    const got = { ...g.ctl.view };
    g.ctl.centerOn(50, 60);
    expect(got).toEqual(g.ctl.view);
  });
  test('control buttons act on release over the button; Next Group selects; Deselect clears', () => {
    const g = plain();
    const [l, t] = BTN_RECT[Btn.Next]!;
    g.press(CONTROL.left + l + 5, CONTROL.top + t + 5);
    expect(g.ctl.selection).toBe(null);
    g.release(CONTROL.left + l + 5, CONTROL.top + t + 5);
    expect(g.ctl.selection).not.toBe(null);
    const [dl, dt] = BTN_RECT[Btn.Desel]!;
    g.press(CONTROL.left + dl + 5, CONTROL.top + dt + 5);
    g.release(CONTROL.left + 2, CONTROL.top + 2);         // released off the button: nothing
    expect(g.ctl.selection).not.toBe(null);
    g.click(CONTROL.left + dl + 5, CONTROL.top + dt + 5);
    expect(g.ctl.selection).toBe(null);
  });
  test('scroll pad moves 3 tiles; its centre centres on the selection', () => {
    const g = plain();
    g.ctl.view = { x: 400, y: 400 };
    g.click(CONTROL.left + 168 + 24, CONTROL.top + 6 + 40);   // bottom-centre cell: down
    expect(g.ctl.view).toEqual({ x: 400, y: 520 });
    g.ctl.centerOn(86, 8);
    g.click(398, 380);
    g.ctl.view = { x: 0, y: 0 };
    g.click(CONTROL.left + 168 + 24, CONTROL.top + 6 + 24);   // centre cell
    const ref = { ...g.ctl.view };
    g.ctl.centerOn(86, 8);
    expect(ref).toEqual(g.ctl.view);
  });
  test('stack panel: a ring click toggles the slot into the group; Grp groups all', () => {
    const g = plain();
    g.click(398, 380);
    const sel = () => g.ctl.selection!.slots.map(sl => sl.selected);
    expect(sel()).toEqual([true, false]);
    g.click(INFO.left + 8 + 47 + 10, INFO.top + 2 + 10);  // slot 1's ring
    expect(sel()).toEqual([true, true]);
    g.click(INFO.left + 190, INFO.top + 85);              // Grp: all selected -> ungroup all
    expect(sel()).toEqual([true, false]);
    g.click(INFO.left + 190, INFO.top + 85);              // group all
    expect(sel()).toEqual([true, true]);
    expect(g.ctl.selectedArmies().length).toBe(2);
  });

  test("G opens the stack group dialog (main.c key 'g' -> ShowStackDialog); OK commits, Escape leaves", async () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    const { GameFlow } = await import('../../src/ui/game/flow');
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { wait: () => Promise.resolve() });
    void flow;
    g.click(398, 380);
    const sel = () => g.ctl.selection!.slots.map(sl => sl.selected);
    expect(sel()).toEqual([true, false]);
    g.key('g');                                   // the dialog opens (a modal 'stack' window)
    await Promise.resolve(); await Promise.resolve();
    const top = g.wm.topModal();
    expect(top?.name).toBe('stack');
    // toggle the second slot in, then OK commits through the engine
    const win = top as unknown as { slots: { selected: boolean }[]; mouseDown: (e: { x: number; y: number }) => void; key: (e: { key: string }) => boolean; content: { left: number; top: number } };
    const sx = win.content.left + 36, sy = win.content.top + 93;   // View 3620 'che1'
    win.mouseDown({ x: sx, y: sy });              // slot 1: into the group
    expect(win.slots.map(sl => sl.selected)).toEqual([true, true]);
    win.key({ key: 'Return' });                   // OK: StackCommitGroups
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(g.ctl.selection!.slots.map(sl => sl.selected)).toEqual([true, true]);
    expect(g.ctl.selectedArmies().length).toBe(2);
    // a second G opens again; Escape leaves the groups as they are
    g.key('g');
    await Promise.resolve(); await Promise.resolve();
    const win2 = g.wm.topModal() as unknown as { key: (e: { key: string }) => boolean; slots: { selected: boolean }[] };
    expect(win2?.slots.map(sl => sl.selected)).toEqual([true, true]);
    win2.key({ key: 'Escape' });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(g.ctl.selection!.slots.map(sl => sl.selected)).toEqual([true, true]);
  });
});

describe('WindowManager cancelled drag', () => {
  test('cancelDrag delivers the release flagged cancelled', () => {
    const wm = new WindowManager();
    const ups: (boolean | undefined)[] = [];
    const w: Win = { name: 'x', layer: 'document', frame: () => rect(0, 0, 100, 100), draw: () => {}, mouseUp: e => ups.push(e.cancelled) };
    wm.add(w);
    wm.mouseDown(ev(5, 5)); wm.mouseUp(ev(6, 6));
    wm.mouseDown(ev(5, 5)); wm.mouseMove(ev(7, 7)); wm.cancelDrag();
    expect(ups).toEqual([undefined, true]);
  });
});
