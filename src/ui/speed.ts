// Speed mode: development builds run fast (no waits) by default; production builds keep the
// original's pacing by default. Every timed pause in a screen goes through wait(), so the
// mode is decided in one place.
//
// Three modes: 'original' (the original's pacing), 'quick' (shown as "Fast": armies walk at the
// original's pace, but battles run 2.5x as fast and computer sides follow each other closely) and
// 'fast' (shown as "Faster": no waits or animations; the value predates the label).
//
// The speed control (main.ts, both builds) stores the choice in localStorage, and a saved
// choice wins. On a fresh load with nothing saved, ?speed=original / ?speed=fast pick one.

export type Speed = 'fast' | 'quick' | 'original';

/** localStorage key for the speed control. */
export const SPEED_KEY = 'wl.speed';

function savedChoice(saved: string | null): Speed | null {
  return saved === 'fast' || saved === 'quick' || saved === 'original' ? saved : null;
}

/** Decides the mode from the build kind, a saved choice, and the page's query string
 *  (all injectable for tests). A saved choice wins; then ?speed=; then the build's default
 *  (fast in development, original in production). */
export function speedFor(dev: boolean, search: string, saved: string | null = null): Speed {
  const choice = savedChoice(saved);
  if (choice) return choice;
  const q = savedChoice(new URLSearchParams(search).get('speed'));
  if (q) return q;
  return dev ? 'fast' : 'original';
}

/** The page's storage. Unit tests run in Node, whose localStorage getter warns, so this
 *  looks at window only (absent there). */
function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function stored(): string | null {
  try {
    return storage()?.getItem(SPEED_KEY) ?? null;
  } catch {
    return null;
  }
}

export function speed(): Speed {
  const search = typeof location === 'undefined' ? '' : location.search;
  return speedFor(import.meta.env.DEV, search, stored());
}

/** Remembers the player's choice. The next speed() and wait() see it, including after reload. */
export function setSpeed(mode: Speed): void {
  try {
    storage()?.setItem(SPEED_KEY, mode);
  } catch {
    // private mode: the click still switches until the page is reloaded
  }
}

/** A pause of `ms` at the original's pacing; resolves at once in fast mode. */
export function wait(ms: number): Promise<void> {
  if (speed() === 'fast' || ms <= 0) return Promise.resolve();
  return new Promise(res => setTimeout(res, ms));
}
