/**
 * IndexedDB key-value store for the brush library (database "particle-drawing-library", store "kv"). The key
 * does not depend on the project. IndexedDB is per browser origin: localhost:5176, 127.0.0.1:5176 and
 * [::1]:5179 each see their own library (the panel says so when no folder is linked).
 */
import type { KV } from './library';

const DB = 'particle-drawing-library';
const STORE = 'kv';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IdbKV implements KV {
  private db: Promise<IDBDatabase>;

  constructor(factory: IDBFactory = indexedDB, name = DB) {
    this.db = new Promise((resolve, reject) => {
      const open = factory.open(name, 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error('The brush library database is blocked by another tab'));
    });
  }

  private async store(mode: IDBTransactionMode) {
    return (await this.db).transaction(STORE, mode).objectStore(STORE);
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await req((await this.store('readonly')).get(key))) as T | undefined;
  }
  async set(key: string, value: unknown): Promise<void> {
    await req((await this.store('readwrite')).put(value, key));
  }
  async delete(key: string): Promise<void> {
    await req((await this.store('readwrite')).delete(key));
  }
  async keys(prefix = ''): Promise<string[]> {
    const all = (await req((await this.store('readonly')).getAllKeys())) as IDBValidKey[];
    return all.map(String).filter((k) => k.startsWith(prefix));
  }
}

/** IndexedDB when the browser has it, else null (caller falls back to memory). */
export function openLibraryKV(): KV | null {
  try {
    return typeof indexedDB !== 'undefined' ? new IdbKV(indexedDB) : null;
  } catch {
    return null;
  }
}
