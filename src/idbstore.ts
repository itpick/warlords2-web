// Browser IndexedDB save store: database `warlords2`, object store `saves`, key = name, value = JSON text.
import type { SaveStore } from './ui/saves';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('idb'));
  });
}

export class IdbSaveStore implements SaveStore {
  private readonly dbp: Promise<IDBDatabase>;

  constructor() {
    this.dbp = new Promise((resolve, reject) => {
      const open = indexedDB.open('warlords2', 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error('idb open'));
    });
  }

  private async store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    const db = await this.dbp;
    return db.transaction('saves', mode).objectStore('saves');
  }

  async list(): Promise<string[]> {
    const s = await this.store('readonly');
    const keys = await req(s.getAllKeys());
    return keys.map(k => String(k));
  }

  async read(name: string): Promise<string | undefined> {
    const s = await this.store('readonly');
    const v = await req(s.get(name));
    return typeof v === 'string' ? v : undefined;
  }

  async write(name: string, text: string): Promise<void> {
    const s = await this.store('readwrite');
    await req(s.put(text, name));
  }
}
