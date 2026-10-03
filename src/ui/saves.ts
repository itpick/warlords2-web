// Save slots the File menu reads and writes. MemorySaveStore is for unit tests; the browser
// uses IdbSaveStore (Task 14). Names are the player's save names.
export interface SaveStore {
  list(): string[];
  read(name: string): string | undefined;
  write(name: string, text: string): void;
}

export class MemorySaveStore implements SaveStore {
  private readonly slots = new Map<string, string>();
  list(): string[] { return [...this.slots.keys()]; }
  read(name: string): string | undefined { return this.slots.get(name); }
  write(name: string, text: string): void { this.slots.set(name, text); }
}
