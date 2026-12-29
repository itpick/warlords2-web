// Autosave: each ended turn goes into its own slot, on unless the Game menu turns it off.
import { afterEach, describe, expect, test } from 'vitest';
import { App, CMD_AUTOSAVE } from '../../src/ui/app';
import { MemorySaveStore } from '../../src/ui/saves';
import { autosaveOn, setAutosave, AUTOSAVE_SLOT } from '../../src/ui/autosave';
import { testAssets } from '../util/harness';
import { kev } from '../util/events';

const tick = () => new Promise(r => setTimeout(r, 0));

async function play(store: MemorySaveStore) {
  const app = new App(testAssets(), { seed: 1, store });
  const settle = async () => {
    for (let n = 0; n < 40; n++) {
      for (let i = 0; i < 200 && !(app.game?.flow.idle ?? true); i++) await tick();
      await tick(); app.render();
      if (app.game?.ctl.phase === 'play') return;
      app.key(kev('Enter'));
    }
  };
  void app.run(); app.render(); await tick();
  app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter')); await settle();
  return { app, settle };
}

describe('autosave', () => {
  afterEach(() => setAutosave(true));

  test('is on by default and writes its own slot when a turn ends', async () => {
    expect(autosaveOn()).toBe(true);
    const store = new MemorySaveStore();
    const { app, settle } = await play(store);
    expect(await store.list()).toEqual([]);
    app.command(1900); await settle();
    await tick();
    expect(await store.list()).toEqual([AUTOSAVE_SLOT]);
    expect(app.saveName).toBeNull();   // the player's own save name is untouched
  });

  test('the Game menu switch turns it off', async () => {
    const store = new MemorySaveStore();
    const { app, settle } = await play(store);
    app.command(CMD_AUTOSAVE);
    expect(autosaveOn()).toBe(false);
    app.command(1900); await settle();
    await tick();
    expect(await store.list()).toEqual([]);
  });
});
