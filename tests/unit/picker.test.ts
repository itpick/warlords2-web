import { expect, test } from 'vitest';
import { screenHarness, arrowCursorMask } from '../util/harness';
import { PickerScreen } from '../../src/ui/picker';
import { rect } from '../../src/gfx/bitmap';
import { ev, kev } from '../util/events';

// picker_full.png: the arrow cursor's top-left (mask origin) is at screen (359,411).
const CURSOR = arrowCursorMask(359, 411);
const WIN = rect(270, 212, 271 + 482 + 1, 213 + 362 + 1);   // content (271,213) 482x362 + plainDBox frame

test('picker with Isles of Sorcery selected matches the original window', () => {
  const h = screenHarness();
  const s = new PickerScreen(h.assets);
  s.selected = h.assets.scenarios.findIndex(x => x.name === 'Isles of Sorcery');
  h.drawScreen(s);
  const d = h.diffScreen(WIN, CURSOR);
  if (d > 0.005 || process.env.DUMP) h.dump('picker-window', WIN);
  if (process.env.DUMP) console.log('picker-window', d);
  expect(d).toBeLessThanOrEqual(0.005);
});

test('default selection is the last scenario (Tutoria)', () => {
  const h = screenHarness();
  const s = new PickerScreen(h.assets);
  expect(s.selected).toBe(h.assets.scenarios.length - 1);
  expect(h.assets.scenarios[s.selected]!.name).toBe('Tutoria');
});

test('Return resolves the selected scenario', async () => {
  const h = screenHarness();
  const s = new PickerScreen(h.assets);
  s.key(kev('Enter'));
  await expect(s.done).resolves.toEqual({ kind: 'scenario', index: h.assets.scenarios.length - 1 });
});

test('Escape cancels', async () => {
  const s = new PickerScreen(screenHarness().assets);
  s.key(kev('Escape'));
  await expect(s.done).resolves.toEqual({ kind: 'cancel' });
});

test('arrow keys move the selection within the list', () => {
  const h = screenHarness();
  const s = new PickerScreen(h.assets);
  const last = h.assets.scenarios.length - 1;
  s.key(kev('ArrowDown')); expect(s.selected).toBe(last);
  s.key(kev('ArrowUp')); expect(s.selected).toBe(last - 1);
  for (let i = 0; i < 20; i++) s.key(kev('ArrowUp'));
  expect(s.selected).toBe(0);
});

test('clicking a row selects it; clicking the selected row loads it', async () => {
  const h = screenHarness();
  const s = new PickerScreen(h.assets);
  // row 1 (Erythea): local y 111 + 18 .. 147, x in 16..170; screen = local + (271,213)
  s.mouseDown(ev(271 + 60, 213 + 111 + 18 + 5));
  expect(s.selected).toBe(1);
  s.mouseDown(ev(271 + 60, 213 + 111 + 18 + 5));
  await expect(s.done).resolves.toEqual({ kind: 'scenario', index: 1 });
});

test('Use Random Map resolves random; Use Selected Scenario resolves the selection', async () => {
  const a = screenHarness().assets;
  const r = new PickerScreen(a);
  r.mouseDown(ev(271 + 100, 213 + 300));
  await expect(r.done).resolves.toEqual({ kind: 'random' });
  const s = new PickerScreen(a);
  s.selected = 2;
  s.mouseDown(ev(271 + 100, 213 + 335));
  await expect(s.done).resolves.toEqual({ kind: 'scenario', index: 2 });
});

test('done resolves once: later events are ignored', async () => {
  const s = new PickerScreen(screenHarness().assets);
  s.key(kev('Escape')); s.key(kev('Enter'));
  await expect(s.done).resolves.toEqual({ kind: 'cancel' });
});
