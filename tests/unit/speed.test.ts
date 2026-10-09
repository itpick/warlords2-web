import { afterEach, expect, test, vi } from 'vitest';
import { GameFlow } from '../../src/ui/game/flow';
import { SPEED_KEY, setSpeed, speed, speedFor, wait } from '../../src/ui/speed';
import { heroAt } from '../util/game';
import { gameScreen } from '../util/gamescreen';

const g = globalThis as { window?: { localStorage: Storage } };
let prevWindow: { localStorage: Storage } | undefined;
let replaced = false;

function memStorage(): Storage {
  const mem = new Map<string, string>();
  const ls = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => { mem.clear(); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
  } as Storage;
  prevWindow = g.window;
  replaced = true;
  g.window = { localStorage: ls };
  return ls;
}

afterEach(() => {
  vi.useRealTimers();
  if (!replaced) return;
  if (prevWindow === undefined) delete g.window;
  else g.window = prevWindow;
  replaced = false;
});

test('speed choice: saved value, then ?speed=original, dev vs production', () => {
  expect(speedFor(true, '', null)).toBe('fast');
  expect(speedFor(true, '?speed=original', null)).toBe('original');
  expect(speedFor(true, '?scale=1&speed=original', null)).toBe('original');
  // a saved choice wins over the URL, including a reload that still has ?speed=original
  expect(speedFor(true, '?speed=original', 'fast')).toBe('fast');
  expect(speedFor(true, '', 'original')).toBe('original');
  expect(speedFor(true, '?speed=original', 'original')).toBe('original');
  // anything else is not a saved choice, so the URL still decides
  expect(speedFor(true, '?speed=original', 'nope')).toBe('original');
  expect(speedFor(true, '', '')).toBe('fast');
  // production defaults to original; the player can still choose fast
  expect(speedFor(false, '', null)).toBe('original');
  expect(speedFor(false, '?speed=fast', 'fast')).toBe('fast');
  // production: a saved choice or ?speed=fast turns fast mode on; the default stays original
  expect(speedFor(false, '', 'fast')).toBe('fast');
  expect(speedFor(false, '?speed=fast', null)).toBe('fast');
  expect(speedFor(false, '?speed=fast', 'original')).toBe('original');
  expect(speedFor(true, '?speed=fast', null)).toBe('fast');
  expect(speedFor(false, '?speed=original', null)).toBe('original');
});

test('setSpeed keeps the choice that speed() and wait() read', async () => {
  memStorage();
  expect(speed()).toBe('fast');
  vi.useFakeTimers();
  let fast = false;
  void wait(5000).then(() => { fast = true; });
  await Promise.resolve();
  expect(fast).toBe(true);

  setSpeed('original');
  expect(g.window!.localStorage.getItem(SPEED_KEY)).toBe('original');
  expect(speed()).toBe('original');
  let slow = false;
  void wait(5000).then(() => { slow = true; });
  await Promise.resolve();
  expect(slow).toBe(false);
  await vi.advanceTimersByTimeAsync(4999);
  expect(slow).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(slow).toBe(true);

  setSpeed('fast');
  expect(speed()).toBe('fast');
});

test('a flow built earlier uses the speed chosen before the next battle', async () => {
  memStorage();
  expect(speed()).toBe('fast');
  const h = heroAt(88, 16, 10);
  const screen = gameScreen(h.w, h.s, 'battle_victory.png', c => { c.controlsLive = true; });
  const q: Array<() => void> = [];
  // no pinned speed: construction must not freeze the fast default
  new GameFlow(screen.ctl.a, screen.wm, screen.ctl, { wait: () => new Promise(res => { q.push(res); }) });
  setSpeed('original');
  screen.ctl.select(h.hero);
  screen.ctl.runMove({ type: 'move', armies: [h.hero], to: { x: 88, y: 15 } });
  for (let i = 0; i < 40; i++) await Promise.resolve();
  expect(screen.ctl.warAt).toEqual({ x: 88, y: 15 });
  expect(q.length).toBe(1);
});
