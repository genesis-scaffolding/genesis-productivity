/**
 * The narrow IndexedDB wrapper of the offline capability (ADR-060).
 *
 * One database, `genesis`, with two object stores: `query-cache`
 * for the persisted Query client and `outbox` for the pending
 * writes (D8). The surface is the five operations the two stores
 * need: `get`, `put`, `delete`, `list`, `clear` over a named
 * store. The database is opened lazily and once per factory.
 *
 * The `IDBFactory` is a seam: the production code passes the
 * browser's, the unit tests pass an in-memory fake, because
 * jsdom has no IndexedDB. No new dependency.
 */

export const DB_NAME = "genesis";
export const QUERY_CACHE_STORE = "query-cache";
export const OUTBOX_STORE = "outbox";
const DB_VERSION = 1;

export interface IdbStore {
  /** The record under `key`, or `undefined` when there is none. */
  get<T>(store: string, key: string): Promise<T | undefined>;
  put<T>(store: string, key: string, value: T): Promise<void>;
  delete(store: string, key: string): Promise<void>;
  list<T>(store: string): Promise<Array<{ key: string; value: T }>>;
  clear(store: string): Promise<void>;
}

const connectionsByFactory = new WeakMap<object, Promise<IDBDatabase>>();

/** Open the database for a factory, creating the two stores on first use. */
export function openDatabase(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  let existing = connectionsByFactory.get(factory);
  if (!existing) {
    existing = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(QUERY_CACHE_STORE)) {
          db.createObjectStore(QUERY_CACHE_STORE);
        }
        // Plain key stores: the narrow `put` always passes an
        // explicit key, which a keyPath store would refuse.
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    connectionsByFactory.set(factory, existing);
  }
  return existing;
}

function requestPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionPromise(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

/** Build the narrow store over a database opener. */
export function createIdbStore(open: () => Promise<IDBDatabase>): IdbStore {
  return {
    async get<T>(store: string, key: string): Promise<T | undefined> {
      const db = await open();
      return requestPromise<T | undefined>(db.transaction(store, "readonly").objectStore(store).get(key));
    },

    async put<T>(store: string, key: string, value: T): Promise<void> {
      const db = await open();
      const transaction = db.transaction(store, "readwrite");
      transaction.objectStore(store).put(value, key);
      await transactionPromise(transaction);
    },

    async delete(store: string, key: string): Promise<void> {
      const db = await open();
      const transaction = db.transaction(store, "readwrite");
      transaction.objectStore(store).delete(key);
      await transactionPromise(transaction);
    },

    async list<T>(store: string): Promise<Array<{ key: string; value: T }>> {
      const db = await open();
      const request = db.transaction(store, "readonly").objectStore(store).openCursor();
      const rows: Array<{ key: string; value: T }> = [];
      return new Promise((resolve, reject) => {
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            rows.push({ key: String(cursor.key), value: cursor.value as T });
            cursor.continue();
          } else {
            resolve(rows);
          }
        };
        request.onerror = () => reject(request.error);
      });
    },

    async clear(store: string): Promise<void> {
      const db = await open();
      const transaction = db.transaction(store, "readwrite");
      transaction.objectStore(store).clear();
      await transactionPromise(transaction);
    },
  };
}

/** The production store over the browser's IndexedDB. */
export const idbStore: IdbStore = createIdbStore(() => openDatabase());

/** A store over a given factory, for tests. */
export function idbStoreFor(factory: IDBFactory): IdbStore {
  return createIdbStore(() => openDatabase(factory));
}

/**
 * The TanStack `AsyncStorage` adapter over one named store.
 *
 * The persister (`query-client.ts`) reads and writes the whole
 * dehydrated client under one key; the adapter is the only
 * IndexedDB surface it sees.
 */
export function asyncStorageFor(store: IdbStore, name: string) {
  return {
    async getItem(key: string): Promise<string | null> {
      const value = await store.get<string>(name, key);
      return value ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      await store.put(name, key, value);
    },
    async removeItem(key: string): Promise<void> {
      await store.delete(name, key);
    },
  };
}