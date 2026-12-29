// The pointer over the floating panels, and the touch view's docked right-hand column.
import { describe, expect, test } from 'vitest';
import { CLASSIC_LAYOUT, gameLayout } from '../../src/ui/game/layout';
import { App } from '../../src/ui/app';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

const tick = () => new Promise(r => setTimeout(r, 0));

describe('the pointer over a floating panel', () => {
  test('is the arrow, not the map cursor left behind (the boat over water)', async () => {
    const app = new App(testAssets(), { seed: 1 });
    const settle = async () => { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); app.render(); };
    void app.run(); app.render(); await tick();
    app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter')); await settle();
    for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(); }
    const ctl = app.game!.ctl, L = ctl.layout;
    ctl.setCursor(1002);
    app.mouseMove(ev(L.control.left + 30, L.control.top + 30));
    expect(ctl.cursorId).toBe(-1);
    ctl.setCursor(1002);
    app.idle();
    expect(ctl.cursorId).toBe(-1);
  });
});

describe('the docked column (touch view)', () => {
  test('the map stops beside the panels and the column runs to the bottom', () => {
    const L = gameLayout({ width: 1662, height: 768 }, 1, true);
    expect(L.mapContent.right).toBeLessThan(L.dock!.left);
    expect(L.dock).toEqual({ left: 1662 - 448 - 1, top: 0, right: 1662, bottom: 768 });
    expect(gameLayout({ width: 1662, height: 768 }, 1).dock).toBeUndefined();
  });

  test('the control panel is twice its size, the info panel three quarters of that, and everything fits the screen', () => {
    const L = gameLayout({ width: 1662, height: 768 }, 1, true), P = L.places!;
    expect(P.control.bottom - P.control.top).toBe(2 * (L.control.bottom - L.control.top));
    expect(P.info.bottom - P.info.top).toBe(Math.round(1.5 * (L.info.bottom - L.info.top)));
    expect([P.control.top - P.overview.bottom, P.info.top - P.control.bottom]).toEqual([5, 5]);
    expect(P.info.bottom).toBeLessThanOrEqual(768);
    expect(L.buttons!.left).toBeGreaterThan(P.overview.right);
    // the map's title stands over the page's buttons, beside the minimap
    expect([L.title!.left, L.title!.right, L.title!.bottom]).toEqual([L.buttons!.left, L.buttons!.right, L.buttons!.top]);
  });

  test('upright, the minimap and buttons are along the top, the other panels along the bottom', () => {
    const W = 1024, H = 2216, L = gameLayout({ width: W, height: H }, 1, true), P = L.places!;
    expect([L.mapContent.left, L.mapContent.right]).toEqual([0, W]);
    expect(P.overview.top).toBe(0);
    expect(L.mapContent.top).toBeGreaterThan(P.overview.bottom);
    expect(L.mapContent.bottom).toBeLessThan(Math.min(P.control.top, P.info.top));
    expect([P.control.bottom, P.info.bottom].every(b => b <= H)).toBe(true);
    expect(P.control.right).toBeLessThan(P.info.left);
    expect(P.info.right).toBe(W);
    // more than twice the panels' size, to be tapped
    expect(P.control.right - P.control.left).toBeGreaterThan(2 * 224);
    expect(L.buttons!.left).toBeGreaterThan(P.overview.right);
    expect(L.buttons!.right).toBe(W);
    expect(L.title!.top).toBe(0);
    expect(L.buttons!.top).toBe(L.title!.bottom);
  });

  test('the info panel is a quarter shorter, and the minimap takes the room', () => {
    for (const [W, H] of [[1024, 2216], [1600, 740]] as const) {
      const L = gameLayout({ width: W, height: H }, 1, true), P = L.places!;
      const shape = (r: { left: number; right: number; top: number; bottom: number }) => (r.bottom - r.top) / (r.right - r.left);
      expect(shape(P.info)).toBeCloseTo(0.75 * shape(L.info), 1);
      expect(P.info.bottom).toBeLessThanOrEqual(H);
    }
    const up = gameLayout({ width: 1024, height: 2216 }, 1, true).places!.overview;
    expect(up.right - up.left).toBeGreaterThanOrEqual(Math.round(1.75 * (CLASSIC_LAYOUT.overview.right - CLASSIC_LAYOUT.overview.left)));
  });

  test('the map has no title bar or scroll bars: it fills the screen from the top, edge to edge', () => {
    const L = gameLayout({ width: 1662, height: 768 }, 1, true), c = L.mapContent;
    expect([c.left, c.top]).toEqual([0, 0]);
    expect(L.mapViewW).toBe(c.right - c.left);
    expect(L.mapViewH).toBe(c.bottom - c.top);
    for (const r of [L.vbar, L.hbar, L.grow]) expect((r.right - r.left) * (r.bottom - r.top)).toBe(0);
  });
});

describe('a game in the touch view', () => {
  test('draws (its title needs a font the game has)', async () => {
    const app = new App(testAssets(), { seed: 1 });
    app.docked = true;
    app.setViewport(1662, 768);
    const settle = async () => { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); app.render(); };
    void app.run(); app.render(); await tick();
    app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter')); await settle();
    expect(app.game).toBeTruthy();
    expect(app.game!.ctl.mapName).toBe('Erythea Campaign');
    expect(() => app.render()).not.toThrow();
  });

  test('a press on an enlarged panel lands on the same spot of the panel', async () => {
    const app = new App(testAssets(), { seed: 1 });
    app.docked = true;
    app.setViewport(1662, 768);
    const settle = async () => { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); app.render(); };
    void app.run(); app.render(); await tick();
    app.selectScenario('Erythea Campaign'); app.key(kev('Enter')); await tick(); app.render(); app.key(kev('Enter')); await settle();
    for (let i = 0; i < 6 && app.game!.ctl.phase !== 'play'; i++) { app.key(kev('Enter')); await settle(); }
    const L = app.game!.ctl.layout, P = L.places!;
    // the minimap's top-left quarter scrolls the view there
    app.mouseDown(ev(P.overview.left + 10, P.overview.top + 10)); app.mouseUp(ev(P.overview.left + 10, P.overview.top + 10)); await settle();
    expect(app.game!.ctl.view).toEqual({ x: 0, y: 0 });
    // in trackpad mode too, a finger drags the minimap's view about
    app.trackpad = true;
    const at = (x: number, y: number) => ev(x, y);
    app.touch.down(at(P.overview.left + 20, P.overview.top + 20), 1);
    app.touch.move(at(P.overview.right - 5, P.overview.bottom - 5), 1);
    app.touch.up(at(P.overview.right - 5, P.overview.bottom - 5), 1);
    await settle();
    expect(app.game!.ctl.view.x).toBeGreaterThan(1000);
    expect(app.game!.ctl.view.y).toBeGreaterThan(1000);
  });
});
