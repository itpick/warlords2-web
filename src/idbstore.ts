// Browser IndexedDB save store: database `warlords2`, object store `saves`, key = name, value =
// { text, savedAt }. Saves written before the time was recorded are the bare JSON text, and
// still read (with no time).
import { newestFirst, type SaveInfo, type SaveStore } from './ui/saves';

type Stored = string | { text: string; savedAt: number };
const textOf = (v: unknown): string | undefined =>
  typeof v === 'string' ? v
    : v && typeof v === 'object' && typeof (v as { text?: unknown }).text === 'string' ? (v as { text: string }).text
    : undefined;
const timeOf = (v: unknown): number | undefined =>
  v && typeof v === 'object' && typeof (v as { savedAt?: unknown }).savedAt === 'number'
    ? (v as { savedAt: number }).savedAt : undefined;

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

  async entries(): Promise<SaveInfo[]> {
    const s = await this.store('readonly');
    const [keys, values] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
    return keys.map((k, i) => ({ name: String(k), savedAt: timeOf(values[i]) })).sort(newestFirst);
  }

  async read(name: string): Promise<string | undefined> {
    const s = await this.store('readonly');
    return textOf(await req(s.get(name)));
  }

  async write(name: string, text: string): Promise<void> {
    const s = await this.store('readwrite');
    const v: Stored = { text, savedAt: Date.now() };
    await req(s.put(v, name));
  }
}
