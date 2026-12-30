import { describe, expect, it } from "vitest";

import { asyncStorageFor, createIdbStore, idbStoreFor, openDatabase } from "./idb";
import { fakeFactory } from "./idb-fake";

/**
 * The IndexedDB wrapper, against the in-memory fake.
 */
describe("the IndexedDB wrapper", () => {
  it("puts and gets a record", async () => {
    const store = idbStoreFor(fakeFactory());
    await store.put("outbox", "item-1", { id: "item-1", kind: "patch_task" });
    expect(await store.get("outbox", "item-1")).toEqual({ id: "item-1", kind: "patch_task" });
  });

  it("reads a missing record as undefined", async () => {
    const store = idbStoreFor(fakeFactory());
    expect(await store.get("outbox", "missing")).toBeUndefined();
  });

  it("deletes a record", async () => {
    const store = idbStoreFor(fakeFactory());
    await store.put("outbox", "item-1", { id: "item-1" });
    await store.delete("outbox", "item-1");
    expect(await store.get("outbox", "item-1")).toBeUndefined();
  });

  it("lists every record in a store", async () => {
    const store = idbStoreFor(fakeFactory());
    await store.put("outbox", "item-1", { id: "item-1" });
    await store.put("outbox", "item-2", { id: "item-2" });
    const rows = await store.list<{ id: string }>("outbox");
    expect(rows.map((row) => row.key).sort()).toEqual(["item-1", "item-2"]);
    expect(rows.map((row) => row.value.id).sort()).toEqual(["item-1", "item-2"]);
  });

  it("clears a store without touching another", async () => {
    const store = idbStoreFor(fakeFactory());
    await store.put("outbox", "item-1", { id: "item-1" });
    await store.put("query-cache", "genesis-query-cache", "{}");
    await store.clear("outbox");
    expect(await store.list("outbox")).toEqual([]);
    expect(await store.get("query-cache", "genesis-query-cache")).toBe("{}");
  });

  it("creates the two stores on first open", async () => {
    const factory = fakeFactory();
    const db = await openDatabase(factory);
    expect(db.objectStoreNames.contains("outbox")).toBe(true);
    expect(db.objectStoreNames.contains("query-cache")).toBe(true);
  });
});

describe("the AsyncStorage adapter", () => {
  it("round-trips a string under one key", async () => {
    const store = idbStoreFor(fakeFactory());
    const storage = asyncStorageFor(store, "query-cache");
    expect(await storage.getItem("genesis-query-cache")).toBeNull();
    await storage.setItem("genesis-query-cache", "{\"clientState\":{}}");
    expect(await storage.getItem("genesis-query-cache")).toBe("{\"clientState\":{}}");
    await storage.removeItem("genesis-query-cache");
    expect(await storage.getItem("genesis-query-cache")).toBeNull();
  });

  it("survives a fresh store instance over the same factory", async () => {
    const factory = fakeFactory();
    const first = createIdbStore(() => openDatabase(factory));
    await first.put("query-cache", "genesis-query-cache", "persisted");
    const second = createIdbStore(() => openDatabase(factory));
    expect(await second.get("query-cache", "genesis-query-cache")).toBe("persisted");
  });
});