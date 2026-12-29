// Autosave (web-only): the game is written to its own slot each time a turn ends, so a closed
// tab or a phone that drops the page loses nothing. On unless the Game menu turns it off.

export const AUTOSAVE_SLOT = 'Autosave';
const KEY = 'wl.autosave';

/** The choice for this page when storage is unavailable (unit tests, private mode). */
let memory = true;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function autosaveOn(): boolean {
  try {
    const saved = storage()?.getItem(KEY);
    if (saved === 'on' || saved === 'off') return saved === 'on';
  } catch { /* unreadable: the page's own choice stands */ }
  return memory;
}

export function setAutosave(on: boolean): void {
  memory = on;
  try { storage()?.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: until reload */ }
}
