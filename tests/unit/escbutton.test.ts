// The touch view's title area is its Escape key: a press there cancels a path or lets go of the
// stack, in trackpad mode too (the finger itself presses it).
import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { testAssets } from '../util/harness';
import { kev } from '../util/events';
import { NO_MODS } from '../../src/ui/events';

const tick = () => new Promise(r => setTimeout(r, 0));

async function started() {
  const app = new App(testAssets(), { seed: 1 });
  app.docked = true;
  app.setViewport(1024, 2216);
  void app.run(); app.render(); await tick();
  app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter'));
  for (let n = 0; n < 40; n++) {
    for (let i = 0; i < 200 && !(app.game?.flow.idle ?? true); i++) await tick();
    await tick(); app.render();
    if (app.game?.ctl.phase === 'play') break;
    app.key(kev('Enter'));
  }
  return app;
}

describe('the Esc button over the title', () => {
  test('lets go of the selected stack, by click or by finger in trackpad mode', async () => {
    const app = await started(), ctl = app.game!.ctl, t = ctl.layout.title!;
    const at = { x: (t.left + t.right) >> 1, y: (t.top + t.bottom) >> 1, mods: NO_MODS, when: 0 };
    for (const press of [
      () => { app.mouseDown(at); app.mouseUp(at); },
      () => { app.trackpad = true; app.touch.down(at, 1); app.touch.up(at, 1); },
    ]) {
      ctl.command(0x057d); app.render();   // Next Group picks one
      expect(ctl.selection).not.toBeNull();
      press();
      expect(ctl.selection).toBeNull();
    }
  });
});
