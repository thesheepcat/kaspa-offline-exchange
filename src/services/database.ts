/** A key-value store of texts. `write` resolves only when all changes are on disk, and changes all keys or none. */
export interface Database {
  load(): Promise<Map<string, string>>;
  /** A null value deletes the key. */
  write(changes: ReadonlyMap<string, string | null>): Promise<void>;
}

const NAME = 'kox';
const STORE = 'records';

/**
 * IndexedDB with strict durability. Not localStorage: Chromium writes that to disk with a delay, and data was lost when
 * the app was killed 15 seconds after saving (see tests/e2e/durability.spec.ts).
 */
export class IndexedDatabase implements Database {
  private connection: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error ?? new Error('Cannot open the database'));
      request.onsuccess = () => {
        const database = request.result;
        database.onclose = () => (this.connection = null); // closed by the browser: open again at the next use
        resolve(database);
      };
    }).catch((error: unknown) => {
      this.connection = null;
      throw error;
    });
    return this.connection;
  }

  private async run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
    const transaction = (await this.open()).transaction(STORE, mode, { durability: 'strict' });
    return new Promise((resolve, reject) => {
      const result = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () => reject(transaction.error ?? new Error('The transaction was aborted'));
    });
  }

  load(): Promise<Map<string, string>> {
    return this.run('readonly', (store) => {
      const keys = store.getAllKeys() as IDBRequest<string[]>;
      const values = store.getAll() as IDBRequest<string[]>;
      return () => new Map(keys.result.map((key, index) => [key, values.result[index]]));
    });
  }

  write(changes: ReadonlyMap<string, string | null>): Promise<void> {
    return this.run('readwrite', (store) => {
      for (const [key, value] of changes) {
        if (value === null) store.delete(key);
        else store.put(value, key);
      }
      return () => undefined;
    });
  }
}
