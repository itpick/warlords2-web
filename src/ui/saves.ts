// Save slots the File menu reads and writes. MemorySaveStore is for unit tests; the browser
// uses IdbSaveStore. Names are the player's save names. The interface is async so both share
// one shape (the memory store returns resolved promises).

/** A slot and when it was last written (ms since the epoch); saves written before the time was
 *  recorded have none. */
export type SaveInfo = { name: string; savedAt?: number };

export interface SaveStore {
  list(): Promise<string[]>;
  /** Every slot with its save time, newest first (slots without a time last, by name). */
  entries(): Promise<SaveInfo[]>;
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
}

/** Newest first; slots without a time after them, by name. */
export function newestFirst(a: SaveInfo, b: SaveInfo): number {
  if (a.savedAt !== undefined && b.savedAt !== undefined) return b.savedAt - a.savedAt;
  if (a.savedAt !== undefined) return -1;
  if (b.savedAt !== undefined) return 1;
  return a.name.localeCompare(b.name);
}

/** The Load Game list's time: "Oct 9, 2026 3:42 PM" in the player's locale. */
export function formatSavedAt(t: number): string {
  const d = new Date(t);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} ${
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export class MemorySaveStore implements SaveStore {
  private readonly slots = new Map<string, { text: string; savedAt: number }>();
  constructor(private readonly now: () => number = () => Date.now()) {}
  list(): Promise<string[]> { return Promise.resolve([...this.slots.keys()]); }
  entries(): Promise<SaveInfo[]> {
    return Promise.resolve([...this.slots].map(([name, v]) => ({ name, savedAt: v.savedAt })).sort(newestFirst));
  }
  read(name: string): Promise<string | undefined> { return Promise.resolve(this.slots.get(name)?.text); }
  write(name: string, text: string): Promise<void> {
    this.slots.set(name, { text, savedAt: this.now() });
    return Promise.resolve();
  }
}
