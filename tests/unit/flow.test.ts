import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';
import { commandEnabled, menuTitles } from '../../src/ui/game/menus';
import { HELP_MENU_ID } from '../../src/ui/menubar';

const tick = () => new Promise(r => setTimeout(r, 0));
/** Let the flow run until it waits for the player (fast mode: waits resolve at once). */
async function settle(app: App) { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); }
async function toGame(seed = 1) {
  const app = new App(testAssets(), { seed });
  void app.run();
  app.render(); await tick();
  app.selectScenario('Erythea Campaign');
  app.key(kev('Enter')); await tick(); app.render();
  app.key(kev('Enter')); await settle(app); app.render();   // Begin Game
  return app;
}
async function click(app: App, x: number, y: number) { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); app.render(); }
/** Banner, Hire, Done: turn 1 is live. */
async function toPlay(seed = 1) {
  const app = await toGame(seed);
  for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) await click(app, x, y);
  return app;
}

describe('game start', () => {
  test('Begin Game opens the game with the turn-1 banner', async () => {
    const app = await toGame();
    expect(app.screenName).toBe('game');
    expect(app.drawnName).toBe('game');
    expect(app.game!.ctl.phase).toBe('banner');
    expect(app.game!.ctl.controlsLive).toBe(false);              // banner_t1_full.png: every button disabled
    expect(app.game!.ctl.view).toEqual({ x: 3072, y: 0 });        // centred on Mirea
    expect(app.menuBar.isEnabled(9)).toBe(false);               // Game menu off during the banner
    expect(app.menuBar.isEnabled(2)).toBe(true);
  });
  test('banner -> hero offer -> city window -> play', async () => {
    const app = await toGame();
    await click(app, 510, 320);
    expect(app.game!.ctl.phase).toBe('hero');
    expect(app.menuBar.isEnabled(3)).toBe(true);                // Edit with the name field
    await click(app, 703, 470);
    expect(app.game!.ctl.phase).toBe('city');
    expect(app.game!.ctl.state.pending).toBeNull();             // answerHero sent
    expect(app.game!.ctl.controlsLive).toBe(true);              // city_t1_full.png: treasury, Next lit
    expect(app.game!.ctl.shortcutsLive).toBe(false);            // ... the shortcut slots grey
    await click(app, 718, 455);
    expect(app.game!.ctl.phase).toBe('play');
    expect(app.game!.ctl.controlsLive).toBe(true);
    expect(app.game!.ctl.shortcutsLive).toBe(true);
    expect(app.wm.topModal()).toBeNull();                      // the city window was removed
    expect(app.menuBar.isEnabled(8)).toBe(false);               // History off on turn 1
    expect(app.menuBar.isEnabled(9)).toBe(true);
    expect(app.menuBar.isEnabled(3)).toBe(false);
  });
  test('End Turn button: seven AI turns, then the turn-2 banner', async () => {
    const app = await toPlay();
    await click(app, 939, 448);
    expect(app.game!.ctl.state.turn).toBe(2);
    expect(app.game!.ctl.phase).toBe('banner');
    expect(app.game!.ctl.view).toEqual({ x: 3072, y: 0 });
    expect(app.game!.ctl.ai).toBeNull();
    await click(app, 512, 330);
    expect(app.game!.ctl.phase).toBe('play');
    expect(app.menuBar.isEnabled(8)).toBe(true);                // History from turn 2
  });
  test('Command-E is End Turn once the game is live', async () => {
    const app = await toPlay();
    app.key(kev('e', { command: true })); await settle(app);
    expect(app.game!.ctl.state.turn).toBe(2);
  });
  test('Return ends the turn; its auto-repeat does not dismiss the banner', async () => {
    const app = await toPlay();
    app.key(kev('Enter')); await settle(app); app.render();
    expect(app.game!.ctl.state.turn).toBe(2);
    expect(app.game!.ctl.phase).toBe('banner');
    app.key(kev('Enter', {}, true)); await settle(app);
    expect(app.game!.ctl.phase).toBe('banner');
  });
  test('Command-E is not End Turn during the banner (the Game menu is off; the key only dismisses it, as any key)', async () => {
    const app = await toGame();
    app.key(kev('e', { command: true })); await settle(app);
    expect(app.game!.ctl.state.turn).toBe(1);
    expect(app.game!.ctl.phase).toBe('hero');
  });
  test('the info window shows each AI side, then holds (flow.aiShown)', async () => {
    const app = await toPlay();
    const seen: number[] = [];
    app.game!.flow.onAiProgress = (p, prog) => { if (prog === 100) seen.push(p); };
    await click(app, 939, 448);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  test('a click on the own city opens its production window and returns to play', async () => {
    const app = await toPlay();
    // Option-click on Mirea (86,8) (main.c:34880: an own city's production pane)
    app.mouseDown(ev(398, 380, { option: true })); app.mouseUp(ev(398, 380, { option: true })); await settle(app);
    expect(app.game!.ctl.phase).toBe('city');
    expect(app.screenName).toBe('game');
    await click(app, 718, 455);
    expect(app.game!.ctl.phase).toBe('play');
    expect(app.wm.topModal()).toBeNull();
  });
  test('the cursor hook reaches the app', async () => {
    const app = await toPlay();
    const ids: number[] = [];
    app.onCursor = id => ids.push(id);
    app.mouseMove(ev(398, 380));
    expect(ids.length).toBeGreaterThan(0);
  });
});

describe('menus per phase', () => {
  test('menu titles follow the phase table', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    const on = (r: Record<number, boolean>) => Object.entries(r).filter(([, v]) => v).map(([k]) => Number(k)).sort((a, b) => a - b);
    ctl.phase = 'banner';
    expect(on(menuTitles(ctl))).toEqual([HELP_MENU_ID, 2].sort((a, b) => a - b));
    ctl.phase = 'hero';
    expect(on(menuTitles(ctl))).toEqual([HELP_MENU_ID, 2, 3].sort((a, b) => a - b));   // File stays for New (the original greys it)
    ctl.phase = 'city';
    expect(on(menuTitles(ctl))).toEqual([HELP_MENU_ID, 2].sort((a, b) => a - b));      // File stays for New (the original greys it)
    ctl.phase = 'ai';
    expect(on(menuTitles(ctl))).toEqual([HELP_MENU_ID, 2, 9].sort((a, b) => a - b));
    ctl.phase = 'play';
    expect(on(menuTitles(ctl))).toEqual([HELP_MENU_ID, 2, 4, 5, 6, 7, 9].sort((a, b) => a - b));
    ctl.select(ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.x >= 0));
    expect(on(menuTitles(ctl))).toEqual([HELP_MENU_ID, 2, 3, 4, 5, 6, 7, 9].sort((a, b) => a - b));
  });
  test('commands: End Turn and Next Group on the own turn; Move / Cancel Path need a path; Deselect a selection', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    expect(commandEnabled(ctl, 1900)).toBe(true);
    expect(commandEnabled(ctl, 1405)).toBe(true);
    expect(commandEnabled(ctl, 1403)).toBe(true);
    expect(commandEnabled(ctl, 1402)).toBe(false);
    expect(commandEnabled(ctl, 1404)).toBe(false);
    expect(commandEnabled(ctl, 1408)).toBe(false);
    expect(commandEnabled(ctl, 1506)).toBe(ctl.state.options.diplomacy);
    expect(commandEnabled(ctl, 1500)).toBe(true);               // Reports
    const lead = ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.x >= 0);
    ctl.select(lead);
    expect(commandEnabled(ctl, 1408)).toBe(true);
    ctl.send({ type: 'setPath', armies: ctl.selectedArmies(), to: { x: 86, y: 14 } });
    expect(commandEnabled(ctl, 1402)).toBe(true);
    expect(commandEnabled(ctl, 1404)).toBe(true);
    ctl.phase = 'banner';
    expect(commandEnabled(ctl, 1900)).toBe(false);
  });
  test('Deselect Group from the menu', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    ctl.select(ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.x >= 0));
    app.command(1408);
    expect(ctl.selection).toBeNull();
  });
});

describe('a selected stack with orders shows its remaining path (main.c:9357; screens2 t3sel)', () => {
  test('pendingPath: the rings to the ghost; none without orders or while a drag previews', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    const lead = ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.x >= 0);
    ctl.select(lead);
    expect(ctl.pendingPath()).toBeNull();
    ctl.send({ type: 'setPath', armies: ctl.selectedArmies(), to: { x: 86, y: 13 } });
    const pv = ctl.pendingPath()!;
    expect(pv.steps.at(-1)).toEqual({ x: 86, y: 13 });
    expect(pv.steps.length).toBeGreaterThan(1);
    ctl.preview = { steps: [{ x: 87, y: 8 }], cum: [1] };
    expect(ctl.pendingPath()).toBeNull();
    ctl.preview = null;
    ctl.anim = { armies: [lead], at: { x: 86, y: 9 } };          // no pending path while a move animates
    expect(ctl.pendingPath()).toBeNull();
    ctl.anim = null;
  });
});

describe('Move All Armies in the app (main.c MoveAllArmies: one group after the other)', () => {
  test('while group 1 walks, group 2 stands on its start; each group\'s start tile is revealed first', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    const hero = ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.types[0] === 28);
    const cav = ctl.state.armies.findIndex(a => a.owner === ctl.state.current && a.types[0] === 4);
    ctl.send({ type: 'setPath', armies: [hero], to: { x: 86, y: 11 } });
    ctl.send({ type: 'setPath', armies: [cav], to: { x: 86, y: 10 } });
    ctl.setView(0, 0);                                           // far from Mirea
    const snaps: { anim: number[] | null; lead: number; view: { x: number; y: number }; pos: Record<number, [number, number]> }[] = [];
    const prev = ctl.onChange;
    ctl.onChange = () => {
      const d = ctl.drawState();
      snaps.push({ anim: ctl.anim?.armies ?? null, lead: ctl.selection?.lead ?? -1, view: { ...ctl.view },
        pos: { [hero]: [d.armies[hero]!.x, d.armies[hero]!.y], [cav]: [d.armies[cav]!.x, d.armies[cav]!.y] } });
      prev();
    };
    app.command(1403); await settle(app);
    const firstAnim = snaps.find(s => s.anim !== null)!;
    const first = firstAnim.anim![0]!, other = first === hero ? cav : hero;
    expect(firstAnim.pos[other]).toEqual([86, 8]);              // not yet moved: drawn on its start
    // before each group walks, the view shows its start tile (86,8)
    for (const lead of [first, other]) {
      const sel = snaps.find(s => s.lead === lead && s.anim === null)!;
      expect(sel).toBeDefined();
      const tx = 86 * 40, ty = 8 * 40;
      expect(tx >= sel.view.x && tx + 40 <= sel.view.x + 776 && ty >= sel.view.y && ty + 40 <= sel.view.y + 710).toBe(true);
    }
    expect([ctl.state.armies[hero]!.y, ctl.state.armies[cav]!.y]).toEqual([11, 10]);
  });
});

test('a failing flow reaches App.onError (main.ts: showError)', async () => {
  const app = await toPlay();
  const errs: unknown[] = [];
  app.onError = e => errs.push(e);
  app.game!.flow.spawn(Promise.reject(new Error('boom')));
  await tick();
  expect(errs).toHaveLength(1);
});

test('a failing Move Group (0x57A) reaches App.onError, thrown or rejected', async () => {
  const app = await toPlay();
  const errs: unknown[] = [];
  app.onError = e => errs.push(e);
  const ctl = app.game!.ctl;
  ctl.command(0x057d); await settle(app);                       // Next Group: a stack selected
  expect(ctl.selectedArmies().length).toBeGreaterThan(0);
  const send = ctl.send.bind(ctl);
  ctl.send = () => { throw new Error('engine'); };
  expect(() => ctl.command(0x057a)).not.toThrow();
  ctl.send = send;
  ctl.playMoveEvents = () => Promise.reject(new Error('anim'));
  ctl.command(0x057a);
  await tick();
  expect(errs.map(e => (e as Error).message)).toEqual(['engine', 'anim']);
});

test('the menu bar stays in front of the inactive map window: row 19 black under the banner (banner_t1_full.png)', async () => {
  const app = await toGame();
  expect(app.game!.ctl.phase).toBe('banner');
  app.render();
  const rgb = (x: number, y: number) => app.port.clut.rgb(app.port.pixels[y * 1024 + x]!);
  for (const x of [4, 40, 500, 806]) expect(rgb(x, 19)).toEqual([0, 0, 0]);
});
