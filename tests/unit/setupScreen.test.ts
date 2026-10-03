import { expect, test } from 'vitest';
import { screenHarness, arrowCursorMask } from '../util/harness';
import { SetupScreen } from '../../src/ui/setup';
import { newSetup } from '../../src/engine/setup';
import { rect } from '../../src/gfx/bitmap';
import { ev, kev } from '../util/events';
import { WindowManager } from '../../src/ui/wm';

type H = ReturnType<typeof screenHarness>;
const erythea = (h: H) => h.assets.scenarios.findIndex(s => s.name.startsWith('Erythea'));
// setup_full.png: the arrow cursor's mask origin is screen (370,324), over the Sirians radio.
const CURSOR = arrowCursorMask(370, 324);

test('Game Setup (Erythea, Sirians clicked) matches the original window', () => {
  const h = screenHarness('setup');
  const st = newSetup(h.assets.scenarios[erythea(h)]!, erythea(h));
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  // The golden was taken with the cursor on the Sirians radio after clicking it: the original
  // then rates the 7 Knights (25%); before any side/level click it shows 79% (main.c:7504).
  s.mouseDown(ev(370, 324));
  h.drawScreen(s);
  // content plus the altDBoxProc frame and its 2px shadow
  const win = rect(w.left - 1, w.top - 1, w.right + 3, w.bottom + 3);
  const d = h.diffScreen(win, CURSOR);
  if (d > 0.005 || process.env.DUMP) h.dump('setup-window', win);
  if (process.env.DUMP) console.log('setup-window', d);
  expect(d).toBeLessThanOrEqual(0.005);
  expect(h.textAt(w.left + 10, w.top + 220, 162, 19)).toBe('Difficulty Rating 25%');
});

test('before any side or level click the rating has no computer players (79%)', () => {
  const h = screenHarness('setup');
  const st = newSetup(h.assets.scenarios[erythea(h)]!, erythea(h));
  h.drawScreen(new SetupScreen(h.assets, st));
  const w = h.setupWindowRect();
  expect(h.textAt(w.left + 10, w.top + 220, 162, 19)).toBe('Difficulty Rating 79%');
});

test('newSetup defaults: first used side human, others knight, unused off, Beginner', () => {
  const h = screenHarness('setup');
  const idx = h.assets.scenarios.findIndex(s => s.name === 'Isles of Sorcery');
  const isles = newSetup(h.assets.scenarios[idx]!, idx);
  expect(isles.scenario).toBe(idx);
  expect(isles.selectedSide).toBe(0);
  expect(isles.sides.map(s => s.level)).toEqual(['human', 'off', 'off', 'off', 'knight', 'knight', 'off', 'knight']);
  expect(isles.computerLevel).toBe('knight');
  expect(isles.preset).toBe('beginner');
  expect(isles.greatest).toBe(false);
});

test('clicking Warlord updates the rating to 79%', () => {
  const h = screenHarness('setup');
  const st = newSetup(h.assets.scenarios[erythea(h)]!, erythea(h));
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  s.mouseDown(ev(w.left + 179 + 14 + 6, w.top + 48 + 54 + 6));     // 'com2' radio
  expect(s.state.computerLevel).toBe('warlord');
  expect(s.state.sides.filter(x => x.level === 'warlord')).toHaveLength(7);
  h.drawScreen(s);
  expect(h.textAt(w.left + 10, w.top + 220, 162, 19)).toContain('79');
});

test('clicking Knight rates 25%, Lord 52%', () => {
  const h = screenHarness('setup');
  const st = newSetup(h.assets.scenarios[erythea(h)]!, erythea(h));
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  s.mouseDown(ev(w.left + 179 + 14 + 6, w.top + 48 + 37 + 6));     // 'com1'
  h.drawScreen(s);
  expect(h.textAt(w.left + 10, w.top + 220, 162, 19)).toBe('Difficulty Rating 52%');
  s.mouseDown(ev(w.left + 179 + 14 + 6, w.top + 48 + 20 + 6));     // 'com0'
  h.drawScreen(s);
  expect(h.textAt(w.left + 10, w.top + 220, 162, 19)).toBe('Difficulty Rating 25%');
});

test('an unused side cannot be selected', () => {
  const h = screenHarness('setup');
  const isles = h.assets.scenarios.findIndex(s => s.name === 'Isles of Sorcery');
  const st = newSetup(h.assets.scenarios[isles]!, isles);
  const unused = st.sides.findIndex(s => !s.used);
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  s.mouseDown(ev(w.left + 9 + 22 + 4, w.top + 48 + 20 + unused * 17 + 6));
  expect(s.state.selectedSide).not.toBe(unused);
  expect(s.state.sides[unused]!.level).toBe('off');
});

test('selecting a side makes it the human and the old one a computer', () => {
  const h = screenHarness('setup');
  const st = newSetup(h.assets.scenarios[erythea(h)]!, erythea(h));
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  s.mouseDown(ev(w.left + 9 + 22 + 4, w.top + 48 + 20 + 3 * 17 + 6));
  expect(s.state.selectedSide).toBe(3);
  expect(s.state.sides[3]!.level).toBe('human');
  expect(s.state.sides[0]!.level).toBe('knight');
});

test('I am the Greatest sets the Computer Level to Warlord; unchecking only clears the flag', () => {
  const h = screenHarness('setup');
  const st = newSetup(h.assets.scenarios[erythea(h)]!, erythea(h));
  const s = new SetupScreen(h.assets, st);
  const w = h.setupWindowRect();
  const grea = [w.left + 179 + 14 + 6, w.top + 132 + 80 + 6] as const;
  s.mouseDown(ev(...grea));
  expect(s.state.greatest).toBe(true);
  expect(s.state.computerLevel).toBe('warlord');
  expect(s.state.sides.filter(x => x.level === 'warlord')).toHaveLength(7);
  s.mouseDown(ev(...grea));
  expect(s.state.greatest).toBe(false);
  expect(s.state.computerLevel).toBe('warlord');
});

test('Begin Game and Return resolve the setup; Escape cancels', async () => {
  const h = screenHarness('setup');
  const w = h.setupWindowRect();
  const a = new SetupScreen(h.assets, newSetup(h.assets.scenarios[erythea(h)]!, erythea(h)));
  h.drawScreen(a);
  a.mouseDown(ev(w.left + 204 + 70, w.top + 248 + 14));
  await expect(a.done).resolves.toEqual({ kind: 'setup', state: a.state });

  const b = new SetupScreen(h.assets, newSetup(h.assets.scenarios[erythea(h)]!, erythea(h)));
  h.drawScreen(b);
  b.key(kev('Enter'));
  await expect(b.done).resolves.toMatchObject({ kind: 'setup' });

  const c = new SetupScreen(h.assets, newSetup(h.assets.scenarios[erythea(h)]!, erythea(h)));
  h.drawScreen(c);
  c.key(kev('Escape'));
  await expect(c.done).resolves.toEqual({ kind: 'cancel' });
});

test('More Choices and Edit Options do nothing in M1', async () => {
  const h = screenHarness('setup');
  const w = h.setupWindowRect();
  const s = new SetupScreen(h.assets, newSetup(h.assets.scenarios[erythea(h)]!, erythea(h)));
  h.drawScreen(s);
  s.mouseDown(ev(w.left + 13 + 60, w.top + 252 + 10));
  s.mouseDown(ev(w.left + 179 + 16 + 60, w.top + 132 + 49 + 10));
  const r = await Promise.race([s.done, Promise.resolve('pending')]);
  expect(r).toBe('pending');
});

test('one Enter cannot resolve two screens: keys before the screen is shown, and auto-repeats, are ignored', async () => {
  // the guard lives in the window manager (controller ruling, Task 3 fix round 1)
  const h = screenHarness('setup');
  const s = new SetupScreen(h.assets, newSetup(h.assets.scenarios[erythea(h)]!, erythea(h)));
  const wm = new WindowManager();
  wm.add(s);
  wm.key(kev('Enter'));                    // the Enter that finished the picker, delivered before the first draw
  wm.draw(h.port);
  wm.key(kev('Enter', {}, true));  // the same key held down
  expect(await Promise.race([s.done, Promise.resolve('pending')])).toBe('pending');
  wm.key(kev('Enter'));                    // a fresh press after the screen is up
  await expect(s.done).resolves.toMatchObject({ kind: 'setup' });
});
