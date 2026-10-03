import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { apply } from '../../src/engine/commands';
import { stackLeadAt, buildStack } from '../../src/engine/stack';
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
