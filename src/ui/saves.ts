// Save slots the File menu reads and writes. MemorySaveStore is for unit tests; the browser
// uses IdbSaveStore. Names are the player's save names. The interface is async so both share
// one shape (the memory store returns resolved promises).
export interface SaveStore {
  list(): Promise<string[]>;
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
}

export class MemorySaveStore implements SaveStore {
  private readonly slots = new Map<string, string>();
  list(): Promise<string[]> { return Promise.resolve([...this.slots.keys()]); }
  read(name: string): Promise<string | undefined> { return Promise.resolve(this.slots.get(name)); }
  write(name: string, text: string): Promise<void> {
    this.slots.set(name, text);
    return Promise.resolve();
  }
}
