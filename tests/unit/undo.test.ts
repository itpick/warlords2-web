// Edit > Undo takes back the last army move, when nothing but the move came of it.
import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { CMD, commandEnabled } from '../../src/ui/game/menus';
import { testAssets } from '../util/harness';
import { kev } from '../util/events';

const tick = () => new Promise(r => setTimeout(r, 0));

async function started() {
  const app = new App(testAssets(), { seed: 1 });
  const settle = async () => {
    for (let n = 0; n < 20; n++) {
      for (let i = 0; i < 200 && !(app.game?.flow.idle ?? true); i++) await tick();
      await tick(); app.render();
      if (app.game?.ctl.phase === 'play' && app.game.ctl.anim === null) return;
      if (app.game?.ctl.phase !== 'play') app.key(kev('Enter'));
    }
  };
  void app.run(); app.render(); await tick();
  app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter')); await settle();
  const ctl = app.game!.ctl;
  const lead = ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.x >= 0);
  return { app, ctl, lead, settle };
}

/** Moves the stack one tile in the first direction that takes it anywhere. */
async function step(t: Awaited<ReturnType<typeof started>>) {
  const { ctl, lead, settle } = t, from = { x: ctl.state.armies[lead]!.x, y: ctl.state.armies[lead]!.y };
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctl.runMove({ type: 'move', armies: [lead], to: { x: from.x + dx!, y: from.y + dy! } }, true);
    await settle();
    const a = ctl.state.armies[lead]!;
    if (a.x !== from.x || a.y !== from.y) return from;
  }
  throw new Error('the stack could not move');
}

describe('Undo', () => {
  test('puts the stack back with its moves, once', async () => {
    const t = await started(), { ctl, lead, app } = t;
    expect(commandEnabled(ctl, CMD.undo)).toBe(false);
    const mp = ctl.state.armies[lead]!.mp;
    const from = await step(t);
    expect(ctl.state.armies[lead]!.mp).toBeLessThan(mp);
    expect(commandEnabled(ctl, CMD.undo)).toBe(true);
    app.command(CMD.undo); await t.settle();
    const a = ctl.state.armies[lead]!;
    expect([a.x, a.y, a.mp]).toEqual([from.x, from.y, mp]);
    expect(commandEnabled(ctl, CMD.undo)).toBe(false);
  });

  test('is gone once the turn ends', async () => {
    const t = await started();
    await step(t);
    t.app.command(CMD.endTurn); await t.settle();
    expect(commandEnabled(t.ctl, CMD.undo)).toBe(false);
  });
});
