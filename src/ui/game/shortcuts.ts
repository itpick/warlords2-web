// The control window's four shortcut buttons (Game > Shortcuts): which shortcut each one holds, an
// index into controlwin SHORTCUT_COMMANDS. The original keeps them in its 'Shor' 1000 resource;
// here localStorage does.
const KEY = 'wl2.shortcuts';
/** main.c sShortcutSlot: Search, Move All Armies, Inspect Heroes, End Turn. */
export const DEFAULT_SLOTS: readonly number[] = [23, 0, 20, 24];
const COUNT = 26;

let slots: number[] | null = null;

export function shortcutSlots(): readonly number[] {
  if (slots) return slots;
  slots = [...DEFAULT_SLOTS];
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(v) && v.length === 4 && v.every(n => Number.isInteger(n) && n >= 0 && n < COUNT)) slots = v as number[];
  } catch { /* no storage: the defaults */ }
  return slots;
}

export function setShortcutSlots(v: readonly number[]): void {
  slots = [...v];
  try { localStorage.setItem(KEY, JSON.stringify(slots)); } catch { /* this session only */ }
}
