import { expect, test } from 'vitest';
import { setupHarness } from '../util/harness';
import { MenuBar } from '../../src/ui/menubar';
import { rect } from '../../src/gfx/bitmap';

test('menu bar at the picker matches the original, system parts blanked', () => {
  const h = setupHarness('screen');            // full 1024x768 port
  const mb = new MenuBar(h.menus);
  for (const id of h.menuIdsDisabledAtPicker) mb.setEnabled(id, false);   // File, Game, Help enabled
  mb.draw(h.port);
  const appleArea = rect(0, 0, 40, 20), rightArea = rect(780, 0, 1024, 20);
  if (process.env.DUMP) { h.dump('menubar', rect(0, 0, 1024, 20)); console.log(h.diff(rect(0, 0, 1024, 20), [appleArea, rightArea])); }
  expect(h.diff(rect(0, 0, 1024, 20), [appleArea, rightArea])).toBeLessThanOrEqual(0.005);
});

test('hitTitle finds the title under x; the blank system parts hit nothing', () => {
  const h = setupHarness('screen');
  const mb = new MenuBar(h.menus);
  mb.draw(h.port);
  expect(mb.hitTitle(50)).toBe(2);      // File
  expect(mb.hitTitle(300)).toBe(7);     // View
  expect(mb.hitTitle(450)).toBe(-16490); // Help (Mac OS 8.6 adds it after the app's menus)
  expect(mb.hitTitle(10)).toBeNull();   // the Apple-menu area is blank
  expect(mb.hitTitle(900)).toBeNull();  // clock / application menu area is blank
});
