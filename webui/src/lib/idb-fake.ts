/**
 * The in-memory IndexedDB fake (ADR-060).
 *
 * jsdom has no IndexedDB, so the fake implements the request
 * surface `openDatabase` and the store use: `open`, `get`, `put`,
 * `delete`, `clear`, `openCursor`, and the transaction completion
 * events. Written in the repository, in the `notifications.test.ts`
 * pattern: a narrow interface and a hand-written in-memory
 * implementation, no new dependency.
 */

interface FakeRequest<T> {
  result: T;
  error: unknown;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}

function fakeRequest<T>(result: T): FakeRequest<T> {
  const request: FakeRequest<T> = {
    result,
    error: null,
    onsuccess: null,
    onerror: null,
  };
  queueMicrotask(() => request.onsuccess?.());
  return request;
}

class FakeObjectStore {
  constructor(
    private readonly records: Map<string, unknown>,
    private readonly keyPath: string | null,
  ) {}

  get(key: string): FakeRequest<unknown> {
    return fakeRequest(this.records.get(key));
  }

  put(value: unknown, key?: string): FakeRequest<unknown> {
    const recordKey = key ?? (this.keyPath ? String((value as Record<string, unknown>)[this.keyPath]) : "");
    this.records.set(recordKey, value);
    return fakeRequest(undefined);
  }

  delete(key: string): FakeRequest<unknown> {
    this.records.delete(key);
    return fakeRequest(undefined);
  }

  clear(): FakeRequest<unknown> {
    this.records.clear();
    return fakeRequest(undefined);
  }

  openCursor(): FakeRequest<{ key: string; value: unknown; continue: () => void } | undefined> {
    const entries = [...this.records.entries()];
    let index = 0;
    const request: FakeRequest<{ key: string; value: unknown; continue: () => void } | undefined> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    const step = () => {
      const entry = entries[index];
      if (!entry) {
        request.result = undefined;
      } else {
        index += 1;
        request.result = { key: entry[0], value: entry[1], continue: step };
      }
      queueMicrotask(() => request.onsuccess?.());
    };
    queueMicrotask(step);
    return request;
  }
}

class FakeTransaction {
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  error: unknown = null;

  constructor(private readonly stores: Map<string, FakeObjectStore>) {}

  objectStore(name: string): FakeObjectStore {
    const store = this.stores.get(name);
    if (!store) throw new Error(`no store ${name}`);
    return store;
  }

  finish() {
    queueMicrotask(() => this.oncomplete?.());
  }
}

class FakeDatabase {
  objectStoreNames: { contains: (name: string) => boolean } = {
    contains: (name) => this.stores.has(name),
  };
  stores = new Map<string, FakeObjectStore>();

  createObjectStore(name: string, options?: { keyPath?: string }) {
    this.stores.set(name, new FakeObjectStore(new Map(), options?.keyPath ?? null));
  }

  // The transaction surface only needs the stores; the mode and
  // the name are accepted for parity with IndexedDB.
  transaction(): FakeTransaction {
    const transaction = new FakeTransaction(this.stores);
    queueMicrotask(() => transaction.finish());
    return transaction;
  }
}

class FakeFactory {
  private readonly database = new FakeDatabase();

  // The name and version are accepted for parity with IndexedDB;
  // the fake holds one database. `onupgradeneeded` is set by
  // `openDatabase` before the request resolves, and the fake
  // dispatches it on first open, before `onsuccess`.
  open(): FakeRequest<FakeDatabase> & { onupgradeneeded?: () => void } {
    const request: FakeRequest<FakeDatabase> & { onupgradeneeded?: () => void } = {
      result: this.database,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      if (this.database.stores.size === 0) {
        request.onupgradeneeded?.();
      }
      request.onsuccess?.();
    });
    return request;
  }
}

function fakeFactory(): IDBFactory {
  return new FakeFactory() as unknown as IDBFactory;
}


export { fakeFactory };
