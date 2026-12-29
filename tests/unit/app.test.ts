import { expect, test } from 'vitest';
import { App, gameSeed, macSeed } from '../../src/ui/app';
import { present } from '../../src/gfx/present';
import { displayLut } from '../../src/gfx/clut';
import { testAssets } from '../util/harness';
import { speedFor } from '../../src/ui/speed';
import { ev, kev } from '../util/events';
import { SetupScreen } from '../../src/ui/setup';

const tick = () => new Promise(r => setTimeout(r, 0));

function boot() {
  const app = new App(testAssets());
  void app.run();
  app.render();
  return app;
}

test('the app boots to the drawn picker, menus 3-8 disabled', async () => {
  const app = boot();
  await tick();
  expect(app.screenName).toBe('picker');
  expect(app.drawnName).toBe('picker');
  const lut = displayLut(), at = (x: number, y: number) => lut[app.port.clut.rgb(app.port.pixels[y * 1024 + x]!)[0]];
  expect(at(44, 5)).toBe(0);     // "File" stem, enabled (picker_full.png)
  expect(Math.abs(at(79, 5)! - 150)).toBeLessThanOrEqual(2);   // "Edit" stem, disabled: 150 in picker_full.png
});

test('one Enter press on the picker does not also finish Game Setup', async () => {
  const app = boot();
  app.key(kev('Enter', {}, false));
  await tick();
  expect(app.screenName).toBe('setup');
  // the same key held down: auto-repeats reach only the current screen, which ignores them
  app.key(kev('Enter', {}, true));
  app.render();
  app.key(kev('Enter', {}, true));
  await tick();
  expect(app.screenName).toBe('setup');
  expect(app.drawnName).toBe('setup');
  // a fresh press once Setup is up begins the game
  app.key(kev('Enter', {}, false));
  await tick();
  expect(app.screenName).toBe('game');
});

test('setup is created for the chosen scenario index', async () => {
  const app = boot();
  const isles = testAssets().scenarios.findIndex(s => s.name === 'Isles of Sorcery');
  app.selectScenario('Isles of Sorcery');
  app.key(kev('Enter'));
  await tick();
  app.render();
  expect(app.setup?.scenario).toBe(isles);
  app.key(kev('Enter'));
  await tick();
  app.render();
  expect(app.drawnName).toBe('game');
  expect(app.game!.ctl.w.scenario.file).toBe(testAssets().scenarios[isles]!.file);
});

test('the scenario index and a clicked side reach app.setup (Game Setup returns a new state)', async () => {
  const app = boot();
  const isles = testAssets().scenarios.findIndex(s => s.name === 'Isles of Sorcery');
  app.selectScenario('Isles of Sorcery');
  app.key(kev('Enter'));
  await tick();
  app.render();
  const s = app.wm.topModal() as SetupScreen;
  expect(s).toBeInstanceOf(SetupScreen);
  const before = app.setup;
  // Isles of Sorcery: side 4 is used (newSetup defaults 'human, off, off, off, knight, ...')
  s.mouseDown(ev(s.origin.x + 9 + 22 + 4, s.origin.y + 48 + 20 + 4 * 17 + 6));
  app.key(kev('Enter'));
  await tick();
  expect(app.screenName).toBe('game');
  expect(app.game!.ctl.state.current).toBe(4);                // the game starts for the clicked side
  expect(app.setup).not.toBe(before);
  expect(app.setup?.scenario).toBe(isles);
  expect(app.setup?.selectedSide).toBe(4);
  expect(app.setup?.sides[4]!.level).toBe('human');
  expect(before?.selectedSide).toBe(0);
});

test('Use Random Map reaches the placeholder; Escape in Setup goes back to the picker', async () => {
  const app = boot();
  app.mouseDown(ev(271 + 100, 213 + 300));   // 'Rand' (15,292)-(187,312) in the picker window
  await tick(); app.render();
  expect(app.screenName).toBe('placeholder');
  app.key(kev('Enter')); await tick(); app.render();
  expect(app.screenName).toBe('picker');   // the generator is not built: back to choose a scenario
  const b = boot();
  b.key(kev('Enter')); await tick(); b.render();
  b.key(kev('Escape')); await tick();
  expect(b.screenName).toBe('picker');
});

test('present maps index -> clut -> display gamma into ImageData', () => {
  const app = new App(testAssets());
  void app.run(); app.render();
  const data = new Uint8ClampedArray(1024 * 768 * 4);
  const ctx = { putImageData: (img: { data: Uint8ClampedArray }) => data.set(img.data), createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) };
  const lut = displayLut();
  present(app.port, ctx as unknown as CanvasRenderingContext2D, lut);
  const i = 500 + 10 * 1024, c = app.port.clut.rgb(app.port.pixels[i]!);
  expect([data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]]).toEqual([lut[c[0]], lut[c[1]], lut[c[2]], 255]);
  expect(data[(500 + 10 * 1024) * 4]).toBe(231);   // menu bar face, as in picker_full.png
});

test('speed: dev is fast unless ?speed=original; production is always original', () => {
  expect(speedFor(true, '')).toBe('fast');
  expect(speedFor(true, '?speed=original')).toBe('original');
  expect(speedFor(true, '?scale=1&speed=original')).toBe('original');
  expect(speedFor(false, '')).toBe('original');
  expect(speedFor(false, '?speed=fast')).toBe('fast');
});

test('seed 0 (and 2^31-1) is the Park-Miller fixed point: mapped to 1, every other seed kept', () => {
  expect([gameSeed(0), gameSeed(0x7fffffff), gameSeed(1), gameSeed(12345)]).toEqual([1, 1, 1, 12345]);
  expect(gameSeed(macSeed(-2082844800 * 1000))).toBe(1);       // the clock at 1904-01-01 gives 0
});

test('a pinned seed 0 starts the game on seed 1', async () => {
  const app = new App(testAssets(), { seed: 0 });
  void app.run();
  app.render(); await tick();
  app.selectScenario('Erythea Campaign');
  app.key(kev('Enter')); await tick(); app.render();
  app.key(kev('Enter')); await tick();
  expect(app.seed).toBe(1);
  expect(app.game!.ctl.state.rng).not.toBe(0);
});

test('Game > Turn Music Off / On, right under Sound Volumes…, switches the music at the picker (and the item says what it will do)', async () => {
  const { musicEnabled, setMusicEnabled } = await import('../../src/audio/music');
  const { CMD_MUSIC } = await import('../../src/ui/app');
  setMusicEnabled(true);
  const app = boot();
  await tick();
  const items = app.menuBar.menu(9).items;
  const at = items.findIndex(it => it.command === 1908);
  expect(items[at + 1]).toMatchObject({ command: CMD_MUSIC, text: 'Turn Music Off' });
  expect(app.commandEnabled(CMD_MUSIC)).toBe(true);
  // choose it with the mouse: press on the Game title, release on the item
  const r = app.menuBar.titleRect(9);
  app.mouseDown(ev(r.left + 5, 8));
  app.mouseMove(ev(r.left + 20, 20 + (at + 1) * 16 + 8));
  app.mouseUp(ev(r.left + 20, 20 + (at + 1) * 16 + 8));
  expect(musicEnabled()).toBe(false);
  expect(items[at + 1]!.text).toBe('Turn Music On');
  app.command(CMD_MUSIC);
  expect(musicEnabled()).toBe(true);
  expect(items[at + 1]!.text).toBe('Turn Music Off');
});
