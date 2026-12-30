import { describe, expect, it } from "vitest";

import { createIdbStore, openDatabase } from "./idb";
import { createOutboxStore, onOutboxChange } from "./outbox-store";
import { fakeFactory } from "./idb-fake";

/**
 * The outbox store against the in-memory fake: enqueue, read,
 * order, remove, change notification, and durability across a
 * simulated restart (a fresh store instance over the same fake).
 */

function freshOutbox(factory: IDBFactory = fakeFactory()) {
  return createOutboxStore(createIdbStore(() => openDatabase(factory)));
}

const input = (id: string, created_at: number) => ({
  id,
  kind: "patch_task" as const,
  payload: { uid: "t-1", status: "completed" },
  client_uid: null,
  depends_on: [],
  created_at,
});

describe("the outbox store", () => {
  it("enqueues with the defaults and reads it back", async () => {
    const outbox = freshOutbox();
    const item = await outbox.enqueue(input("q-1", 100));
    expect(item).toMatchObject({
      id: "q-1",
      kind: "patch_task",
      attempts: 0,
      last_error: null,
      next_attempt: null,
      parked: false,
    });
    expect(await outbox.get("q-1")).toEqual(item);
  });

  it("lists in created_at order, then by id", async () => {
    const outbox = freshOutbox();
    await outbox.enqueue(input("q-b", 200));
    await outbox.enqueue(input("q-a", 200));
    await outbox.enqueue(input("q-c", 100));
    expect((await outbox.list()).map((item) => item.id)).toEqual(["q-c", "q-a", "q-b"]);
  });

  it("removes an item", async () => {
    const outbox = freshOutbox();
    await outbox.enqueue(input("q-1", 100));
    await outbox.remove("q-1");
    expect(await outbox.get("q-1")).toBeUndefined();
  });

  it("notifies listeners after a write", async () => {
    const outbox = freshOutbox();
    let notifications = 0;
    const unsubscribe = onOutboxChange(() => {
      notifications += 1;
    });
    await outbox.enqueue(input("q-1", 100));
    await outbox.remove("q-1");
    expect(notifications).toBe(2);
    unsubscribe();
    await outbox.enqueue(input("q-2", 200));
    expect(notifications).toBe(2);
  });

  it("survives a simulated restart", async () => {
    const factory = fakeFactory();
    const first = freshOutbox(factory);
    await first.enqueue(input("q-1", 100));
    const second = freshOutbox(factory);
    expect((await second.list()).map((item) => item.id)).toEqual(["q-1"]);
  });

  it("clears the whole store", async () => {
    const outbox = freshOutbox();
    await outbox.enqueue(input("q-1", 100));
    await outbox.clear();
    expect(await outbox.list()).toEqual([]);
  });
});