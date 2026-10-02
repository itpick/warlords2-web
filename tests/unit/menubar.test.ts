import { expect, test } from 'vitest';
import { setupHarness } from '../util/harness';
import { MenuBar } from '../../src/ui/menubar';
import { rect } from '../../src/gfx/bitmap';

test('menu bar at the picker matches the original, system parts blanked', () => {
  const h = setupHarness('screen');            // full 1024x768 port
  const mb = new MenuBar(h.menus);
  for (const id of h.menuIdsDisabledAtPicker) mb.setEnabled(id, false);   // File, Game, Help enabled
  mb.draw(h.port);
  const appleArea = rect(0, 0, 40, 20), rightArea = rect(816, 0, 1024, 20);
  // 816 = the clock's first ink in picker_full.png; the clock, the application menu and the
  // right screen corner (to x 1023) are the system area. x 470-815 (plain bar) is compared.
  expect(h.diff(rect(0, 0, 1024, 20), [appleArea, rightArea])).toBeLessThanOrEqual(0.005);
});

test('hitTitle finds the title under x; the blank system parts hit nothing', () => {
  const h = setupHarness('screen');
  const mb = new MenuBar(h.menus);
  mb.layout(h.port);
  expect(mb.hitTitle(50)).toBe(2);      // File
  expect(mb.hitTitle(300)).toBe(7);     // View
  expect(mb.hitTitle(450)).toBe(-16490); // Help (Mac OS 8.6 adds it after the app's menus)
  expect(mb.hitTitle(10)).toBeNull();   // the Apple-menu area is blank
  expect(mb.hitTitle(900)).toBeNull();  // clock / application menu area is blank
});

test('hitTitle after layout (no draw): each title centre hits its menu, blank bar hits nothing', () => {
  const h = setupHarness('screen');
  const mb = new MenuBar(h.menus);
  expect(() => mb.hitTitle(50)).toThrow(/layout/);
  mb.layout(h.port);
  // Title centres from the golden's ink extents (picker_full.png rows 1-17).
  const centres: [number, number][] = [[53, 2], [90, 3], [136, 4], [195, 5], [255, 6], [306, 7], [358, 8], [410, 9], [455, -16490]];
  for (const [x, id] of centres) expect(mb.hitTitle(x)).toBe(id);
  expect(mb.hitTitle(480)).toBeNull();   // plain bar right of Help
  expect(mb.hitTitle(700)).toBeNull();
});
