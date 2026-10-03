// Input events of the game desktop, in screen coordinates on the 1024x768 desktop. The Mac's
// EventRecord modifiers: Shift, Option (altKey) and Command (metaKey, or Ctrl off the Mac).
export type Mods = { shift: boolean; option: boolean; command: boolean };
export const NO_MODS: Mods = { shift: false, option: false, command: false };
/** Screen coordinates on the 1024x768 desktop; `when` in ms (event time, for double clicks). */
export type MouseEv = { x: number; y: number; mods: Mods; when: number };
/** `key` is a KeyboardEvent.key value ('Enter', 'Escape', 'ArrowUp', 'f', ...); `repeat` is the
 *  event's auto-repeat flag. */
export type KeyEv = { key: string; repeat: boolean; mods: Mods };
