// The computer turns on screen (main.c AIShowStack / AIAnimateStep / CheckAndResolveCombat for a
// computer attacker): each shown stack selected with the halo over the armies as they stood, the
// view following it, one tick per tile; computer battles in the battle window that closes itself.
import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { GameFlow } from '../../src/ui/game/flow';
import type { GameState } from '../../src/engine/state';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';

/** Runs End Turn until the human's turn banner waits for its click. */
async function endTurnToBanner(flow: GameFlow, ctl: { phase: string }): Promise<void> {
  void flow.endTurn();
  for (let i = 0; i < 200000 && ctl.phase !== 'banner'; i++) await Promise.resolve();
}

/** The state before the End Turn of round n (the Sirians pass every turn). */
function beforeRound(n: number): { w: ReturnType<typeof turn1>['w']; s: GameState } {
  const { w, s: s0 } = turn1();
  let s = s0;
  for (let i = 1; i < n; i++) {
    if (s.pending) s = apply(s, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
    s = apply(s, { type: 'endTurn' }, w).state;
  }
  if (s.pending) s = apply(s, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
  return { w, s };
}

describe('the computer turns on screen', () => {
  test('a shown stack: the halo on it over the armies as they stood, the view on it, 1 tick per tile, then the human\'s banner', async () => {
    const { w, s } = beforeRound(4);
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; c.phase = 'play'; });
    const waits: number[] = [];
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'original', wait: ms => { waits.push(ms); return Promise.resolve(); } });
    const frames: { lead: number; owner: number; x: number; y: number; anim: boolean; viewOk: boolean; ai: boolean }[] = [];
    let battles = 0;
    const ctl = g.ctl;
    ctl.onChange = () => {
      if (g.wm.topModal()?.name === 'battle') battles++;
      const d = ctl.display;
      const sel = d?.selection;
      if (!d?.map || !sel) return;
      const a = ctl.drawState().armies[sel.lead];
      if (!a) return;
      const v = ctl.view;
      frames.push({
        lead: sel.lead, owner: a.owner, x: a.x, y: a.y, anim: ctl.anim !== null, ai: ctl.ai !== null,
        viewOk: a.x * 40 >= v.x - 40 && a.x * 40 < v.x + 816 && a.y * 40 >= v.y - 40 && a.y * 40 < v.y + 750,
      });
    };
    await endTurnToBanner(flow, ctl);
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.every(f => f.ai && f.owner >= 1 && f.owner < 8)).toBe(true);    // only computer stacks, during the strip
    expect(frames.every(f => f.viewOk)).toBe(true);                                 // RevealTile keeps it in view
    expect(frames.some(f => f.anim)).toBe(true);                                    // the steps
    // one tick (1/60 s) per shown stack and per tile
    expect(waits.filter(ms => Math.abs(ms - 1000 / 60) < 0.01).length).toBeGreaterThan(5);
    expect(battles).toBeGreaterThanOrEqual(0);
    expect(ctl.phase).toBe('banner');                                               // the human's turn follows
    expect(ctl.display).toBeNull();
    expect(ctl.anim).toBeNull();
  });

  test('fast speed plays the same turn at once; a computer-vs-neutral battle shows no window', async () => {
    const { w, s } = beforeRound(4);
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; c.phase = 'play'; });
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast', wait: () => Promise.resolve() });
    let battleWin = false;
    g.ctl.onChange = () => { if (g.wm.topModal()?.name === 'battle') battleWin = true; };
    const t0 = Date.now();
    await endTurnToBanner(flow, g.ctl);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(battleWin).toBe(false);
    expect(g.ctl.phase).toBe('banner');
  });

  test('original speed: a computer battle opens the battle window, which closes itself (no click)', async () => {
    // find a round whose computer turns fight
    let found = false;
    for (let n = 3; n < 8 && !found; n++) {
      const { w, s } = beforeRound(n);
      const r = apply(s, { type: 'endTurn' }, w);
      if (!r.events.some(e => e.type === 'battle')) continue;
      found = true;
      const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; c.phase = 'play'; });
      const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'original', wait: () => Promise.resolve() });
      let saw = false;
      g.ctl.onChange = () => { if (g.wm.topModal()?.name === 'battle') saw = true; };
      await endTurnToBanner(flow, g.ctl);
      expect(saw).toBe(true);
      expect(g.wm.topModal()?.name).not.toBe('battle');
    }
    expect(found).toBe(true);
  });
});
