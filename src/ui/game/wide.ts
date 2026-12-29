// The wide screen mode's persisted choices (plan 2026-10-10-wide-mode.md): the wide toggle
// (localStorage wl.wide, on by default — it deviates from the original's fixed 1024x768 look,
// hence a toggle) and the map zoom (wl.zoom, level 1..3 = the whole 40 px tile, 3/4 and 1/2).
// The same shape as the speed control (src/ui/speed.ts): pure deciders for the tests, storage
// behind getters that look at window only (unit tests run in Node without one).
//
// ?wide=on / ?wide=off pins the toggle for a page load (a test escape hatch); ?scale=N (the
// pinned canvas scale the e2e suite drives through) implies classic — main.ts reads both.

export type WideChoice = 'on' | 'off';
/** localStorage key of the wide toggle. */
export const WIDE_KEY = 'wl.wide';
/** The map zoom levels: 1 = the original's 40 px tiles, 2 = 30, 3 = 20 (the scales 1, 0.75, 0.5);
 *  0 = 50 and -1 = 70 magnify, for the touch view's small screens only. */
export type ZoomLevel = -1 | 0 | 1 | 2 | 3;
/** localStorage key of the map zoom. */
export const ZOOM_KEY = 'wl.zoom';
/** The tile scale of each zoom level, level - 1 indexed: 40 px / 30 px / 20 px tiles. */
export const ZOOM_SCALES: readonly number[] = [1, 0.75, 0.5];

function savedChoice(saved: string | null): WideChoice | null {
  return saved === 'on' || saved === 'off' ? saved : null;
}

/** Decides the wide toggle from a saved choice and the page's query string (both injectable
 *  for tests): a saved choice wins, then ?wide=, then the default — on. */
export function wideFor(search: string, saved: string | null = null): boolean {
  const choice = savedChoice(saved);
  if (choice) return choice === 'on';
  const q = savedChoice(new URLSearchParams(search).get('wide'));
  if (q) return q === 'on';
  return true;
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

function stored(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function save(key: string, v: string): void {
  try {
    storage()?.setItem(key, v);
  } catch {
    // private mode: the click still switches until the page is reloaded
  }
}

/** The wide toggle the page starts with (the saved choice, else on). */
export function wideOn(): boolean {
  const search = typeof location === 'undefined' ? '' : location.search;
  return wideFor(search, stored(WIDE_KEY));
}

/** Remembers the wide toggle. The next wideOn() sees it, including after reload. */
export function setWide(on: boolean): void {
  save(WIDE_KEY, on ? 'on' : 'off');
}

function zoomLevel(v: string | null): ZoomLevel | null {
  return v !== null && ['-1', '0', '1', '2', '3'].includes(v) ? Number(v) as ZoomLevel : null;
}

/** Decides the map zoom from a saved choice and the page's query string (?zoom=1..3): a saved
 *  choice wins, then ?zoom=, then `fallback`: level 1, the original's 40 px tiles (the touch view
 *  passes its own, closer one). */
export function zoomFor(search: string, saved: string | null = null, fallback: ZoomLevel = 1): ZoomLevel {
  const choice = zoomLevel(saved);
  if (choice !== null) return choice;
  const q = zoomLevel(new URLSearchParams(search).get('zoom'));
  if (q !== null) return q;
  return fallback;
}

/** The map zoom the page starts with (the saved choice, else 1). */
export function zoomLevelSaved(fallback: ZoomLevel = 1): ZoomLevel {
  const search = typeof location === 'undefined' ? '' : location.search;
  return zoomFor(search, stored(ZOOM_KEY), fallback);
}

/** Remembers the map zoom. The next zoomLevelSaved() sees it, including after reload. */
export function setZoomLevel(z: ZoomLevel): void {
  save(ZOOM_KEY, String(z));
}
