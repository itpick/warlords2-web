// Test helpers: MouseEv/KeyEv values with no modifiers unless given.
import { NO_MODS, type KeyEv, type Mods, type MouseEv } from '../../src/ui/events';
export const ev = (x: number, y: number, mods: Partial<Mods> = {}, when = 0): MouseEv => ({ x, y, mods: { ...NO_MODS, ...mods }, when });
export const kev = (key: string, mods: Partial<Mods> = {}, repeat = false): KeyEv => ({ key, repeat, mods: { ...NO_MODS, ...mods } });
