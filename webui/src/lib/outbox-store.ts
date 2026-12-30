import { idbStore, type IdbStore, OUTBOX_STORE } from "./idb";

/**
 * The outbox: the durable queue of writes made offline (ADR-060 D3).
 *
 * One IndexedDB record per pending write, in the `outbox` store.
 * The store is separate from the query cache (D8), so clearing the
 * read cache on sign-out cannot throw a queued write away.
 *
 * The change notification is in-process only: a module-level
 * listener set, called after every write. The banner and the row
 * marker subscribe to it. The cross-tab case is not covered; a
 * second tab sees the queue on the next 30 second tick.
 */

export type OutboxKind = "create_task" | "patch_task" | "start_session" | "stop_session";

export interface OutboxItem {
  /** The item's own id. The store's key. */
  id: string;
  /** What the write is. The payload's shape follows the kind. */
  kind: OutboxKind;
  /** The exact request body that will be sent. */
  payload: unknown;
  /** The UID the server is asked to use. Set for the creates. */
  client_uid: string | null;
  /** The ids of the items that must land first. */
  depends_on: string[];
  /** When the item was enqueued, in epoch milliseconds. */
  created_at: number;
  /** How many times the engine has tried to send it. */
  attempts: number;
  /** The last failure, as a message. Null until the item fails. */
  last_error: string | null;
  /** When the engine may try again. Null when never tried. */
  next_attempt: number | null;
  /** True when the item is parked: surfaced, not retried. */
  parked: boolean;
}

/** The fields a caller supplies when enqueueing. */
export type EnqueueInput = Omit<OutboxItem, "attempts" | "last_error" | "next_attempt" | "parked">;

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function onOutboxChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function createOutboxStore(store: IdbStore = idbStore) {
  return {
    async enqueue(input: EnqueueInput): Promise<OutboxItem> {
      const item: OutboxItem = {
        ...input,
        attempts: 0,
        last_error: null,
        next_attempt: null,
        parked: false,
      };
      await store.put(OUTBOX_STORE, item.id, item);
      notify();
      return item;
    },

    async get(id: string): Promise<OutboxItem | undefined> {
      return store.get<OutboxItem>(OUTBOX_STORE, id);
    },

    async list(): Promise<OutboxItem[]> {
      const rows = await store.list<OutboxItem>(OUTBOX_STORE);
      return rows
        .map((row) => row.value)
        .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },

    async update(item: OutboxItem): Promise<void> {
      await store.put(OUTBOX_STORE, item.id, item);
      notify();
    },

    async remove(id: string): Promise<void> {
      await store.delete(OUTBOX_STORE, id);
      notify();
    },

    async clear(): Promise<void> {
      await store.clear(OUTBOX_STORE);
      notify();
    },
  };
}

/** The production outbox over the browser's IndexedDB. */
export const outboxStore = createOutboxStore();

/** The outbox lifetime: 30 days, matching the session cookie. */
export const OUTBOX_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;