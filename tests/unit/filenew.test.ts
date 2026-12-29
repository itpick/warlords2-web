// File > New is always there: from a game it asks Save / Don't Save / Cancel, then starts over.
import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { CMD } from '../../src/ui/game/menus';
import { AskWindow } from '../../src/ui/game/askwin';
import { MemorySaveStore } from '../../src/ui/saves';
import { testAssets } from '../util/harness';
import { kev } from '../util/events';
import { NO_MODS } from '../../src/ui/events';

const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };

async function started() {
  const store = new MemorySaveStore(), app = new App(testAssets(), { seed: 1, store });
  let restarts = 0;
  app.restart = () => { restarts++; };
  void app.run(); app.render(); await tick();
  app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter'));
  for (let n = 0; n < 40; n++) {
    for (let i = 0; i < 200 && !(app.game?.flow.idle ?? true); i++) await tick();
    await tick(); app.render();
    if (app.game?.ctl.phase === 'play') break;
    app.key(kev('Enter'));
  }
  const ask = () => (app as any).wm.topModal() as AskWindow;
  /** Presses the middle of one of the question's buttons. */
  const press = async (which: 'yes' | 'no' | 'other') => {
    app.render();
    const w = ask(), r = w.buttons[which]!, c = w.content;
    const at = { x: c.left + ((r.left + r.right) >> 1), y: c.top + ((r.top + r.bottom) >> 1), mods: NO_MODS, when: 0 };
    app.mouseDown(at); app.mouseUp(at); await settle();
  };
  return { app, store, ask, press, restarts: () => restarts };
}

describe('File > New', () => {
  test('is enabled at turn start and under a dialog phase', async () => {
    const { app } = await started();
    for (const phase of ['play', 'city', 'hero', 'ai', 'battle', 'dialog'] as const) {
      app.game!.ctl.phase = phase; app.render();
      expect(app.commandEnabled(CMD.newGame), phase).toBe(true);
      expect((app as any).menuBar.isEnabled(2), phase).toBeTruthy();
    }
    app.game!.ctl.phase = 'city';
    expect(app.commandEnabled(CMD.save)).toBe(false);
  });

  test('Cancel keeps the game', async () => {
    const t = await started();
    t.app.command(CMD.newGame); await settle();
    await t.press('no');
    expect(t.restarts()).toBe(0);
    expect(t.ask()).toBeNull();
  });

  test("Don't Save starts over without writing", async () => {
    const t = await started();
    t.app.command(CMD.newGame); await settle();
    await t.press('other');
    expect(t.restarts()).toBe(1);
    expect(await t.store.entries()).toEqual([]);
  });

  test('Save asks a name, writes it and starts over; a cancelled name stays', async () => {
    const t = await started();
    t.app.command(CMD.newGame); await settle();
    await t.press('yes');
    t.app.render(); t.app.key(kev('Escape')); await settle();
    expect(t.restarts()).toBe(0);
    t.app.command(CMD.newGame); await settle();
    await t.press('yes');
    t.app.render(); t.app.key(kev('Enter')); await settle();
    expect((await t.store.entries()).map(e => e.name)).toEqual(['untitled']);
    expect(t.restarts()).toBe(1);
  });
});
