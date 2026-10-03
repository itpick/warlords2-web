import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { apply } from '../../src/engine/commands';
import { stackLeadAt, buildStack, movableArmyRemains } from '../../src/engine/stack';
import { BUTTON_COMMANDS, Btn, buttonEnabled } from '../../src/ui/game/controlwin';
import { CONTROL, INFO } from '../../src/ui/game/layout';

// Both shots show the strip complete (the side's AI has finished and the turn is in its hold):
// Stone Giants at 3 s and Kingdoms at 10 s after End Turn.
const AI_T3S = { player: 1, progress: 100 };
const AI_T10S = { player: 5, progress: 100 };

describe('turn 1, no selection (map_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
  test('control window: Next, pad (not centre), help, Move All, Inspect Heroes, End Turn lit', () => {
    expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005);
  });
  test('info window: 1 city, 234gp, 38gp, 4gp', () => {
    expect(g.diff(INFO)).toBeLessThanOrEqual(0.005);
  });
});

describe('Mirea stack selected (select_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'select_t1_full.png', c => {
    c.controlsLive = true;
    const lead = stackLeadAt(c.state, w, 86, 8, 0);
    c.selection = { lead, slots: buildStack(c.state, w, lead) };
  });
  test('control window with a selection', () => { expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005); });
  test('stack panel: hero 14 (check), Heavy Cav. 16 faded (X), Group Move 14', () => {
    expect(g.diff(INFO, [cursorBox(398, 380)])).toBeLessThanOrEqual(0.005);
  });
});

test('after the walk: one ring, "01" (step3_t1_full.png)', () => {
  const { w, s } = turn1();
  const lead = stackLeadAt(s, w, 86, 8, 0);
  let t = s;
  for (const [x, y] of [[86, 11], [87, 11], [88, 11], [89, 11]] as const) t = apply(t, { type: 'move', armies: [lead], to: { x, y } }, w).state;
  const g = gameScreen(w, t, 'step3_t1_full.png', c => {
    c.controlsLive = true;
    c.selection = { lead, slots: buildStack(c.state, w, lead) };
  });
  expect(g.diff(INFO)).toBeLessThanOrEqual(0.005);
  expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005);    // Move and Cancel Path lit: a path is pending
});

describe('banner up: controls not live (banner_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'banner_t1_full.png', c => { c.controlsLive = false; });
  test('every button disabled', () => { expect(g.diff(CONTROL)).toBeLessThanOrEqual(0.005); });
  test('info window is plain marble', () => { expect(g.diff(INFO)).toBeLessThanOrEqual(0.005); });
});

describe('AI progress strip', () => {
  for (const [golden, ai] of [['ai_t3s_full.png', AI_T3S], ['ai_t10s_full.png', AI_T10S]] as const) {
    test(golden, () => {
      const { w, s } = turn1();
      const g = gameScreen(w, s, golden, c => { c.controlsLive = false; c.ai = ai; });
      expect(g.diff(INFO, [cursorBox(939, 448)])).toBeLessThanOrEqual(0.005);
    });
  }
});

// PPC FUN_1003d734 (PPC_0002.c:2990-3080): the control window's enable rules.
describe('enable rules (PPC FUN_1003d734)', () => {
  test('no movable army left (all defending or skipped): Next and Leave dim, Deselect lit', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    for (const a of t.armies) if (a.owner === t.current) a.fortify |= 0x40;   // Leave Group on every record
    expect(movableArmyRemains(t, t.current)).toBe(false);
    expect(movableArmyRemains(s, s.current)).toBe(true);
    const lead = stackLeadAt(t, w, 86, 8, 0);
    const g = gameScreen(w, t, 'map_t1_full.png', c => { c.controlsLive = true; c.selection = { lead, slots: buildStack(c.state, w, lead) }; });
    expect(buttonEnabled(g.ctl, Btn.Next)).toBe(false);
    expect(buttonEnabled(g.ctl, Btn.Leave)).toBe(false);
    expect(buttonEnabled(g.ctl, Btn.Desel)).toBe(true);
  });
  test('a destination with no steps left lights Delete but not Move', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const lead = stackLeadAt(t, w, 86, 8, 0);
    const a = t.armies[lead]!;
    a.dest = { x: a.x, y: a.y }; a.orders = 0;
    const g = gameScreen(w, t, 'map_t1_full.png', c => { c.controlsLive = true; c.selection = { lead, slots: buildStack(c.state, w, lead) }; });
    expect(buttonEnabled(g.ctl, Btn.Dele)).toBe(true);
    expect(buttonEnabled(g.ctl, Btn.Move)).toBe(false);
  });
  test('Path is the centre toggle (FUN_1003fe94) and Help the help screens (FUN_100402e0), not commands', () => {
    expect(BUTTON_COMMANDS[Btn.Path]).toEqual({ kind: 'ui', action: 'centreToggle' });
    expect(BUTTON_COMMANDS[Btn.Help]).toEqual({ kind: 'ui', action: 'help' });
    expect(BUTTON_COMMANDS[Btn.Dele]).toEqual({ kind: 'command', id: 0x057c });
  });
});

// FUN_100419b0 (PPC_0002.c:5213-5217) / FUN_10018180 (PPC_0001.c:12520-12523): on its
// destination the stack's +0x12/+0x14 go to -1, so the cancel-path button goes dim.
describe('destination after a move', () => {
  const live = (w: ReturnType<typeof turn1>['w'], t: ReturnType<typeof turn1>['s'], lead: number) =>
    gameScreen(w, t, 'map_t1_full.png', c => { c.controlsLive = true; c.selection = { lead, slots: buildStack(c.state, w, lead) }; });
  test('arrived: destination cleared, Delete and Move dim', () => {
    const { w, s } = turn1();
    const lead = stackLeadAt(s, w, 86, 8, 0);
    const t = apply(s, { type: 'move', armies: [lead], to: { x: 86, y: 11 } }, w).state;
    const a = t.armies[lead]!;
    expect([a.x, a.y]).toEqual([86, 11]);
    expect(a.dest).toEqual({ x: -1, y: -1 });
    expect(a.orders).toBe(0);
    const g = live(w, t, lead);
    expect(buttonEnabled(g.ctl, Btn.Dele)).toBe(false);
    expect(buttonEnabled(g.ctl, Btn.Move)).toBe(false);
  });
  test('stopped short: destination kept, Delete and Move lit', () => {
    const { w, s } = turn1();
    const lead = stackLeadAt(s, w, 86, 8, 0);
    let t = s;
    for (const [x, y] of [[86, 11], [87, 11], [88, 11], [89, 11]] as const) t = apply(t, { type: 'move', armies: [lead], to: { x, y } }, w).state;
    const a = t.armies[lead]!;
    expect([a.x, a.y]).toEqual([88, 11]);
    expect(a.dest).toEqual({ x: 89, y: 11 });
    const g = live(w, t, lead);
    expect(buttonEnabled(g.ctl, Btn.Dele)).toBe(true);
    expect(buttonEnabled(g.ctl, Btn.Move)).toBe(true);
  });
});

test('after Cancel Path the destination is cleared and Delete dims', () => {
  const { w, s } = turn1();
  const lead = stackLeadAt(s, w, 86, 8, 0);
  const p = apply(s, { type: 'setPath', armies: [lead], to: { x: 89, y: 11 } }, w).state;
  const t = apply(p, { type: 'cancelPath', armies: [lead] }, w).state;
  expect(t.armies[lead]!.dest).toEqual({ x: -1, y: -1 });
  const g = gameScreen(w, t, 'map_t1_full.png', c => { c.controlsLive = true; c.selection = { lead, slots: buildStack(c.state, w, lead) }; });
  expect(buttonEnabled(g.ctl, Btn.Dele)).toBe(false);
  expect(buttonEnabled(g.ctl, Btn.Move)).toBe(false);
});
