// Game Setup: the preset popup, Edit Options and More Choices (Views 3021 and 3020).
import { expect, test } from 'vitest';
import { screenHarness } from '../util/harness';
import { SetupScreen } from '../../src/ui/setup';
import { EditOptionsScreen } from '../../src/ui/editoptions';
import { newSetup, canBegin, PRESETS } from '../../src/engine/setup';
import { ev } from '../util/events';
import type { Win } from '../../src/ui/wm';

const make = () => {
  const h = screenHarness('setup');
  const i = h.assets.scenarios.findIndex(s => s.name === 'Isles of Sorcery');
  const s = new SetupScreen(h.assets, newSetup(h.assets.scenarios[i]!, i));
  const at = (x: number, y: number) => ev(s.origin.x + x, s.origin.y + y);
  const click = (x: number, y: number) => { s.mouseDown(at(x, y)); s.mouseUp(at(x, y)); };
  return { h, s, at, click };
};

test('a click opens the preset popup, a second click picks a preset', () => {
  const { h, s, click } = make();
  click(200, 160);                      // the popup box: Beginner is current, the menu stays open
  h.drawScreen(s);
  click(220, 160 + 32);                 // two rows down: Advanced
  expect(s.state.preset).toBe('advanced');
  expect(s.state.options).toEqual(PRESETS.advanced);
});

test('press, drag and release picks a preset too', () => {
  const { h, s, at } = make();
  s.mouseDown(at(200, 160));
  h.drawScreen(s);
  s.mouseMove(at(220, 160 + 16));
  s.mouseUp(at(220, 160 + 16));
  expect(s.state.preset).toBe('intermediate');
});

test('Edit Options opens its window; OK keeps the edits, Cancel drops them', async () => {
  const { s, click } = make();
  let dlg!: EditOptionsScreen;
  s.openDialog = <T>(w: Win, done: Promise<T>) => { dlg = w as EditOptionsScreen; return done; };
  const press = (x: number, y: number) => dlg.mouseDown(ev(dlg.origin.x + x, dlg.origin.y + y));
  click(200, 190);
  press(214, 170);                      // Quests
  press(130, 310);                      // OK
  await dlg.done; await Promise.resolve();
  expect(s.state.options.quests).toBe(true);
  expect(s.state.preset).toBe('custom');
  click(200, 190);
  press(214, 170);
  press(50, 310);                       // Cancel
  await dlg.done; await Promise.resolve();
  expect(s.state.options.quests).toBe(true);
});

test('More Choices: a roller cycles a side, Fewer Choices comes back', () => {
  const { h, s, click } = make();
  click(70, 262);                       // More Choices
  expect(s.more).toBe(true);
  h.drawScreen(s);
  const before = s.state.sides.map(x => x.level);
  click(100, 40);                       // side 0's roller: Human -> Knight
  expect(s.state.sides[0]!.level).toBe('knight');
  expect(s.state.sides.slice(1).map(x => x.level)).toEqual(before.slice(1));
  expect(canBegin(s.state)).toBe(false);          // no human left
  for (let k = 0; k < 4; k++) click(100, 40);     // Lord, Warlord, Off, Human
  expect(s.state.sides[0]!.level).toBe('human');
  click(420, 282);                      // Fewer Choices
  expect(s.more).toBe(false);
  expect(s.state.selectedSide).toBe(0);
});
