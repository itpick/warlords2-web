import { describe, expect, test } from 'vitest';
import { MenuBar } from '../../src/ui/menubar';
import { MenuTracker } from '../../src/ui/menus';
import { App } from '../../src/ui/app';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { displayLut } from '../../src/gfx/clut';
import { rect } from '../../src/gfx/bitmap';
import { loadPng } from '../util/loadpng';
import { diffFraction } from '../util/pixdiff';
import { arrowCursorMask, testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

const HEROES = 6, INSPECT = 1600, PLANT = 1601, LEVELS = 1602, SEARCH = 1603;
const enabledInShot = new Set([INSPECT, LEVELS]);

function setup(enabled: (c: number) => boolean = c => enabledInShot.has(c)) {
  const a = testAssets(), p = makeGamePort(a), bar = new MenuBar(a.menus);
  bar.layout(p);
  return { a, p, bar, t: new MenuTracker(bar, enabled) };
}

describe('menu tracking', () => {
  test('press on Heroes, drag to Hero Levels, release chooses it', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    expect(t.mouseDown(ev(r.left + 5, 8))).toBe(true);
    expect(t.open?.menuId).toBe(HEROES);
    t.mouseMove(ev(r.left + 20, 20 + 2 * 16 + 8));   // third row: items are 16 high from y 20
    expect(t.open?.item).toBe(2);
    expect(t.mouseUp(ev(r.left + 20, 20 + 2 * 16 + 8))).toBe(LEVELS);
    expect(t.open).toBe(null);
  });
  test('release on a disabled item chooses nothing', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    t.mouseDown(ev(r.left + 5, 8));
    t.mouseMove(ev(r.left + 20, 20 + 1 * 16 + 8));
    expect(t.open?.item).toBe(null);                                   // disabled rows do not highlight
    expect(t.mouseUp(ev(r.left + 20, 20 + 1 * 16 + 8))).toBe(null);   // Plant Flag, disabled
    expect(t.open).toBe(null);
    void PLANT; void SEARCH;
  });
  test('a click on a title keeps the menu open; the next click chooses', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    t.mouseDown(ev(r.left + 5, 8));
    expect(t.mouseUp(ev(r.left + 5, 8))).toBe(null);
    expect(t.open?.menuId).toBe(HEROES);
    t.mouseMove(ev(r.left + 20, 20 + 8));                 // sticky menus track the hover
    expect(t.open?.item).toBe(0);
    t.mouseDown(ev(r.left + 20, 20 + 8));
    expect(t.mouseUp(ev(r.left + 20, 20 + 8))).toBe(INSPECT);
    expect(t.open).toBe(null);
  });
  test('a sticky menu closes on a press outside it, or on its own title', () => {
    const { bar, t } = setup();
    const r = bar.titleRect(HEROES);
    t.mouseDown(ev(r.left + 5, 8)); t.mouseUp(ev(r.left + 5, 8));
    expect(t.mouseDown(ev(600, 400))).toBe(true);        // the press is used up closing the menu
    expect(t.open).toBe(null);
    expect(t.mouseUp(ev(600, 400))).toBe(null);
    t.mouseDown(ev(r.left + 5, 8)); t.mouseUp(ev(r.left + 5, 8));
    t.mouseDown(ev(r.left + 5, 8));
    expect(t.mouseUp(ev(r.left + 5, 8))).toBe(null);
    expect(t.open).toBe(null);
  });
  test('dragging along the bar switches menus; cancel closes without choosing', () => {
    const { bar, t } = setup();
    t.mouseDown(ev(bar.titleRect(HEROES).left + 5, 8));
    t.mouseMove(ev(bar.titleRect(7).left + 5, 8));
    expect(t.open?.menuId).toBe(7);
    t.cancel();
    expect(t.open).toBe(null);
  });
  test('the Help menu opens with no items', () => {
    const { bar, t } = setup();
    const help = bar.titleRect(-16490);
    t.mouseDown(ev(help.left + 3, 8));
    expect(t.open?.menuId).toBe(-16490);
    expect(t.mouseUp(ev(help.left + 3, 60))).toBe(null);
  });
  test('Shift-Command-L is Hero Levels; plain Command-L is not', () => {
    const { t } = setup();
    expect(t.keyEquivalent(kev('L', { command: true, shift: true }))).toBe(LEVELS);
    expect(t.keyEquivalent(kev('l', { command: true }))).toBe(null);
    expect(t.keyEquivalent(kev('P', { command: true, shift: true }))).toBe(null);   // disabled
    expect(t.keyEquivalent(kev('L', { shift: true }))).toBe(null);                  // no Command
  });
  test('items of a disabled menu are all disabled, by mouse and by key', () => {
    const { bar, t } = setup();
    bar.setEnabled(HEROES, false);
    expect(bar.isEnabled(HEROES)).toBe(false);
    expect(t.keyEquivalent(kev('L', { command: true, shift: true }))).toBe(null);
    const r = bar.titleRect(HEROES);
    t.mouseDown(ev(r.left + 5, 8));
    expect(t.mouseUp(ev(r.left + 20, 20 + 2 * 16 + 8))).toBe(null);
  });
});

test('titleRect: the highlight spans the title less 6 px to plus 7 px, rows 0-18', () => {
  const { bar } = setup();
  expect(bar.titleRect(HEROES)).toEqual(rect(227, 0, 285, 19));   // heroes_menu_full.png
  expect(bar.menu(-16490).items).toEqual([]);
});

test('open Heroes menu matches the original (heroes_menu_full.png)', () => {
  const { p, bar, t } = setup();
  // the bar as in the shot: Edit disabled, the rest enabled
  for (const m of [2, 4, 5, 6, 7, 8, 9]) bar.setEnabled(m, true);
  bar.setEnabled(3, false);
  bar.draw(p);
  const r = bar.titleRect(HEROES);
  t.mouseDown(ev(r.left + 5, 8));
  t.draw(p);
  const gold = loadPng('tests/golden/heroes_menu_full.png');
  const ours = presentRgba(p, displayLut());
  // The highlighted title (227..284, rows 0-18) and the bar right of it, the pull-down frame
  // (227,19)-(402,85) and its 1-px shadow (column 402, row 85), measured in
  // heroes_menu_full.png. The two corners the shadow leaves open show the game behind the menu
  // (not drawn here) and are masked. The arrow's tip is at (255,10).
  const area = rect(227, 0, 403, 86);
  const behind = [rect(402, 20, 403, 21), rect(227, 85, 229, 86)];
  expect(diffFraction(ours, gold, area, [...arrowCursorMask(254, 9), ...behind])).toBeLessThanOrEqual(0.005);
});

describe('App menus', () => {
  const tick = () => new Promise(r => setTimeout(r, 0));
  test('menus take the press before the modal picker; File opens at the picker', async () => {
    const app = new App(testAssets());
    void app.run(); app.render(); await tick();
    const file = app.menuBar.titleRect(2);
    expect(app.mouseDown(ev(file.left + 5, 8))).toBeUndefined();   // no beep: the bar is not "outside the modal"
    expect(app.menus.open?.menuId).toBe(2);
    app.mouseUp(ev(file.left + 5, 8));
    expect(app.menus.open?.menuId).toBe(2);   // sticky
    app.mouseDown(ev(600, 700));              // closes the menu; the picker does not see it
    app.mouseUp(ev(600, 700));
    expect(app.menus.open).toBe(null);
    expect(app.screenName).toBe('picker');
  });
  test('a cancelled pointer closes the menu without choosing', async () => {
    const app = new App(testAssets());
    let chosen: number | null = null;
    app.commandEnabled = () => true;
    app.command = c => { chosen = c; };
    void app.run(); app.render(); await tick();
    const file = app.menuBar.titleRect(2);
    app.mouseDown(ev(file.left + 5, 8));
    app.mouseMove(ev(file.left + 20, 20 + 8));
    app.cancelDrag();
    expect(app.menus.open).toBe(null);
    expect(chosen).toBe(null);
  });
  test('a chosen item and a Command key reach App.command', async () => {
    const app = new App(testAssets());
    const chosen: number[] = [];
    app.commandEnabled = c => c === 20 || c === 36;
    app.command = c => { chosen.push(c); };
    void app.run(); app.render(); await tick();
    const file = app.menuBar.titleRect(2);
    app.mouseDown(ev(file.left + 5, 8));
    app.mouseMove(ev(file.left + 20, 20 + 16 + 8));   // Open…
    app.mouseUp(ev(file.left + 20, 20 + 16 + 8));
    expect(app.key(kev('q', { command: true }))).toBe(true);
    expect(app.key(kev('s', { command: true }))).toBe(false);   // Save: disabled
    expect(chosen).toEqual([20, 36]);
  });
  test('until the command table exists nothing is enabled', () => {
    const app = new App(testAssets());
    expect(app.commandEnabled(1900)).toBe(false);
  });
});
