import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox, hillMask } from '../util/masks';
import { CityWindow, CITY_CONTENT } from '../../src/ui/game/citywin';
import { softShadowFrame } from '../../src/gfx/chrome';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';
import type { GameState } from '../../src/engine/state';
import type { UiRequest } from '../../src/ui/game/controller';

const MIREA = 1;
/** Mirea's slot stats as the original showed them (unjittered DAT values; jitter is random per game).
 *  Checked against w.units: Heavy Inf. (1) 3/2/5/8, Heavy Cav. (4) 4/3/8/16, Catapults (10)
 *  2/4/16/16 (strength/turns/cost/move). */
function unjittered(s: GameState): GameState {
  const t = structuredClone(s), m = t.cities[MIREA]!;
  m.slotStrength = [3, 4, 2, m.slotStrength[3]!]; m.slotTurns = [2, 3, 4, m.slotTurns[3]!];
  m.slotCost = [5, 8, 16, m.slotCost[3]!]; m.slotMove = [8, 16, 16, m.slotMove[3]!];
  return t;
}
function cityScreen(golden: string, opts?: ConstructorParameters<typeof CityWindow>[3]) {
  const { w, s } = turn1();
  const g = gameScreen(w, unjittered(s), golden, c => { c.controlsLive = true; });
  const cw = new CityWindow(testAssets(), g.ctl, MIREA, opts);
  g.wm.add(cw);
  // the overview's hills are random content (M2 Task 12): masked at the window's 'over' (20,20)
  const hills = hillMask(w, CITY_CONTENT.left + 20, CITY_CONTENT.top + 20);
  return { g, cw, hills };
}
const SLOT1 = [249 + 245 + 8 + 16, 150 + 20 + 82 + 15] as const;
const STOP = [249 + 245 + 218, 150 + 20 + 98] as const;
const DONE = [718, 455] as const;

test('Mirea, nothing produced (city_t1_full.png)', () => {
  const { g, hills } = cityScreen('city_t1_full.png');
  g.draw();
  expect(g.diff(softShadowFrame(CITY_CONTENT), [cursorBox(705, 475), ...hills])).toBeLessThanOrEqual(0.005);
});

test('Heavy Inf. chosen (cityprod_t1_full.png)', () => {
  const { g, cw, hills } = cityScreen('cityprod_t1_full.png');
  cw.mouseDown!(ev(...SLOT1)); cw.mouseUp!(ev(...SLOT1));
  expect(cw.selected).toBe(1);
  g.draw();
  expect(g.diff(softShadowFrame(CITY_CONTENT), [cursorBox(520, 265), ...hills])).toBeLessThanOrEqual(0.005);
});

test('Done sends the choice; Done without a change sends nothing', async () => {
  const a = cityScreen('city_t1_full.png');
  a.cw.mouseDown!(ev(...SLOT1)); a.cw.mouseUp!(ev(...SLOT1));
  a.cw.mouseDown!(ev(...DONE)); a.cw.mouseUp!(ev(...DONE));   // Done, as the script clicks it
  await expect(a.cw.done).resolves.toEqual({ unitType: 1 });
  const m = a.g.ctl.state.cities[MIREA]!;
  expect([m.production, m.progress]).toEqual([1, 2]);
  const b = cityScreen('city_t1_full.png');
  const before = b.g.ctl.state;
  b.cw.mouseDown!(ev(...DONE)); b.cw.mouseUp!(ev(...DONE));
  await expect(b.cw.done).resolves.toBe(null);
  expect(b.g.ctl.state).toBe(before);
});

test('Done on the current production keeps the countdown (no setProduction)', async () => {
  const { g, cw } = cityScreen('city_t1_full.png');
  g.ctl.send({ type: 'setProduction', city: MIREA, unitType: 4 });
  // a running countdown, part way down (the engine counts it down at turn start)
  const s = structuredClone(g.ctl.state); s.cities[MIREA]!.progress = 1; g.ctl.state = s;
  const c2 = new CityWindow(testAssets(), g.ctl, MIREA);
  g.wm.remove(cw); g.wm.add(c2);
  expect(c2.selected).toBe(4);
  c2.mouseDown!(ev(...DONE)); c2.mouseUp!(ev(...DONE));
  await expect(c2.done).resolves.toBe(null);
  expect(g.ctl.state.cities[MIREA]!.progress).toBe(1);
});

test('STOP then Done sends -1; Escape cancels; a cancelled release fires nothing', async () => {
  const a = cityScreen('city_t1_full.png');
  a.g.ctl.send({ type: 'setProduction', city: MIREA, unitType: 1 });
  const cw = new CityWindow(testAssets(), a.g.ctl, MIREA);
  a.g.wm.add(cw);
  cw.mouseDown!(ev(...STOP)); cw.mouseUp!(ev(...STOP));
  expect(cw.selected).toBe(-1);
  cw.mouseDown!(ev(...DONE)); cw.mouseUp!({ ...ev(...DONE), cancelled: true });
  let settled = false;
  void cw.done.then(() => { settled = true; });
  await Promise.resolve();
  expect(settled).toBe(false);
  cw.key!(kev('Return'));
  await expect(cw.done).resolves.toEqual({ unitType: -1 });
  expect(a.g.ctl.state.cities[MIREA]!.production).toBe(-1);

  const b = cityScreen('city_t1_full.png');
  b.cw.mouseDown!(ev(...SLOT1)); b.cw.mouseUp!(ev(...SLOT1));
  b.cw.key!(kev('Escape'));
  await expect(b.cw.done).resolves.toBe(null);
  expect(b.g.ctl.state.cities[MIREA]!.production).toBe(-1);
});

test('the tabs switch panes; the Production tab re-selects nothing (citywin panes)', () => {
  const { g, cw } = cityScreen('city_t1_full.png');
  const ui: UiRequest[] = [];
  g.ctl.onUi = u => ui.push(u);
  // Info -> Build -> Vectoring, each a pane switch with no beep; back to Production
  for (const want of [0, 1, 3]) {
    const x = 249 + 252 + 47 * want + 20, y = 150 + 287 + 20;
    cw.mouseDown!(ev(x, y)); cw.mouseUp!(ev(x, y));
    expect(cw.tab).toBe(want);
  }
  const x = 249 + 252 + 47 * 2 + 20, y = 150 + 287 + 20;
  cw.mouseDown!(ev(x, y)); cw.mouseUp!(ev(x, y));
  expect(cw.tab).toBe(2);
  expect(ui).toEqual([]);
});

test('original speed: keys are ignored for the first 30 ticks', async () => {
  let t = 1000;
  const { cw } = cityScreen('city_t1_full.png', { speed: 'original', now: () => t });
  expect(cw.key!(kev('Escape'))).toBe(true);
  let settled = false;
  void cw.done.then(() => { settled = true; });
  await Promise.resolve();
  expect(settled).toBe(false);
  t += 600;
  cw.key!(kev('Escape'));
  await expect(cw.done).resolves.toBe(null);
});
