// Speed mode: development builds run fast (no waits) unless the URL has ?speed=original;
// production builds always keep the original's pacing. Every timed pause in a screen goes
// through wait(), so the mode is decided in one place.

export type Speed = 'fast' | 'original';

/** Decides the mode from the build kind and the page's query string (both injectable for tests). */
export function speedFor(dev: boolean, search: string): Speed {
  if (!dev) return 'original';
  return new URLSearchParams(search).get('speed') === 'original' ? 'original' : 'fast';
}

export function speed(): Speed {
  const search = typeof location === 'undefined' ? '' : location.search;
  return speedFor(import.meta.env.DEV, search);
}

/** A pause of `ms` at the original's pacing; resolves at once in fast mode. */
export function wait(ms: number): Promise<void> {
  if (speed() === 'fast' || ms <= 0) return Promise.resolve();
  return new Promise(res => setTimeout(res, ms));
}
