// The pointer over the floating panels, and the touch view's docked right-hand column.
import { describe, expect, test } from 'vitest';
import { gameLayout } from '../../src/ui/game/layout';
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
    expect(L.mapContent.right).toBeLessThan(L.overview.left - 1);
    expect(L.dock).toEqual({ left: L.overview.left - 1, top: 0, right: 1662, bottom: 768 });
    expect(gameLayout({ width: 1662, height: 768 }, 1).dock).toBeUndefined();
  });

  test('the panels have no title bars: they stack flush from the top (no menu bar)', () => {
    const L = gameLayout({ width: 1662, height: 768 }, 1, true);
    expect(L.overview.top).toBe(0);
    expect([L.control.top - L.overview.bottom, L.info.top - L.control.bottom]).toEqual([5, 5]);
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
    expect(() => app.render()).not.toThrow();
  });
});
