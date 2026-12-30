import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { backoffMs, createOutboxEngine } from "./outbox";
import { queryKeys } from "./keys";
import { createIdbStore, openDatabase } from "@/lib/idb";
import { fakeFactory } from "@/lib/idb-fake";
import { createOutboxStore, type EnqueueInput } from "@/lib/outbox-store";

/**
 * The replay engine against a fetch stub: order, `depends_on`,
 * per-status classification, backoff, the 409 "already
 * completed" removing the item, the 401 parking the queue, the
 * 404 dropping the item, and the invalidation after a replay.
 */

function freshStore() {
  const factory = fakeFactory();
  return createOutboxStore(createIdbStore(() => openDatabase(factory)));
}

function engineFor(store: ReturnType<typeof freshStore>, client: QueryClient) {
  return createOutboxEngine(client, store, () => 1000, () => 0.5);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const patchInput = (id: string, created_at: number, uid = "t-1"): EnqueueInput => ({
  id,
  kind: "patch_task",
  payload: { uid, status: "completed" },
  client_uid: null,
  depends_on: [],
  created_at,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the backoff", () => {
  it("doubles from 2 seconds and caps at 5 minutes", () => {
    expect(backoffMs(1, () => 0.5)).toBe(2000);
    expect(backoffMs(2, () => 0.5)).toBe(4000);
    expect(backoffMs(10, () => 0.5)).toBe(5 * 60 * 1000);
  });

  it("applies jitter within twenty percent", () => {
    expect(backoffMs(1, () => 0)).toBe(1600);
    expect(backoffMs(1, () => 1)).toBe(2400);
  });
});

describe("the drain", () => {
  it("sends in created_at order and removes landed items", async () => {
    const store = freshStore();
    const client = new QueryClient();
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ uid: "t-1" }))) as unknown as ReturnType<typeof vi.fn> & ((input: RequestInfo | URL) => Promise<Response>);
    vi.stubGlobal("fetch", fetchMock);
    await store.enqueue(patchInput("q-b", 200));
    await store.enqueue(patchInput("q-a", 100));

    await engineFor(store, client).drain();

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/v1/productivity/tasks/t-1",
      "/api/v1/productivity/tasks/t-1",
    ]);
    expect(await store.list()).toEqual([]);
  });

  it("invalidates the task list and detail after a replay", async () => {
    const store = freshStore();
    const client = new QueryClient();
    client.setQueryData(queryKeys.tasks.list("x"), { items: [], total: 0, offset: 0, limit: 50 });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ uid: "t-1" })));
    await store.enqueue(patchInput("q-1", 100));

    await engineFor(store, client).drain();

    expect(client.getQueryState(queryKeys.tasks.list("x"))?.isInvalidated).toBe(true);
  });

  it("waits for a dependency before sending", async () => {
    const store = freshStore();
    const client = new QueryClient();
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ uid: "t-new" }))) as unknown as ReturnType<typeof vi.fn> & ((input: RequestInfo | URL) => Promise<Response>);
    vi.stubGlobal("fetch", fetchMock);
    await store.enqueue({
      id: "q-create",
      kind: "create_task",
      payload: { title: "New" },
      client_uid: "t-new",
      depends_on: [],
      created_at: 100,
    });
    await store.enqueue({
      id: "q-start",
      kind: "start_session",
      payload: { label: "Work", mode: "countup", task_id: "t-new" },
      client_uid: "l-1",
      depends_on: ["q-create"],
      created_at: 200,
    });

    await engineFor(store, client).drain();

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/v1/productivity/tasks",
      "/api/v1/productivity/time_log",
    ]);
    expect(await store.list()).toEqual([]);
  });

  it("does not send a dependent whose dependency is still queued", async () => {
    const store = freshStore();
    const client = new QueryClient();
    const fetchMock = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetchMock);
    await store.enqueue({
      id: "q-create",
      kind: "create_task",
      payload: { title: "New" },
      client_uid: "t-new",
      depends_on: [],
      created_at: 100,
    });
    await store.enqueue({
      id: "q-start",
      kind: "start_session",
      payload: { label: "Work", mode: "countup", task_id: "t-new" },
      client_uid: "l-1",
      depends_on: ["q-create"],
      created_at: 200,
    });

    await engineFor(store, client).drain();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const remaining = await store.list();
    expect(remaining.map((item) => item.id).sort()).toEqual(["q-create", "q-start"]);
    expect(remaining.find((item) => item.id === "q-create")?.attempts).toBe(1);
  });

  it("drops the item on 409 already completed", async () => {
    const store = freshStore();
    const client = new QueryClient();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "Session already completed" }, 409)),
    );
    await store.enqueue({
      id: "q-stop",
      kind: "stop_session",
      payload: { uid: "l-1" },
      client_uid: null,
      depends_on: [],
      created_at: 100,
    });

    await engineFor(store, client).drain();

    expect(await store.list()).toEqual([]);
  });

  it("drops the item on 404", async () => {
    const store = freshStore();
    const client = new QueryClient();
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "Task not found" }, 404)));
    await store.enqueue(patchInput("q-1", 100));

    await engineFor(store, client).drain();

    expect(await store.list()).toEqual([]);
  });

  it("parks the item on a 422 with the message", async () => {
    const store = freshStore();
    const client = new QueryClient();
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "bad body" }, 422)));
    await store.enqueue(patchInput("q-1", 100));

    await engineFor(store, client).drain();

    const [item] = await store.list();
    expect(item?.parked).toBe(true);
    expect(item?.last_error).toBe("bad body");
  });

  it("parks the whole outbox on a 401 and discards nothing", async () => {
    const store = freshStore();
    const client = new QueryClient();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "Not authenticated" }, 401)),
    );
    await store.enqueue(patchInput("q-1", 100));
    await store.enqueue(patchInput("q-2", 200));

    await engineFor(store, client).drain();

    expect((await store.list()).map((item) => item.id).sort()).toEqual(["q-1", "q-2"]);
  });

  it("retries a 500 with backoff", async () => {
    const store = freshStore();
    const client = new QueryClient();
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "boom" }, 500)));
    await store.enqueue(patchInput("q-1", 100));

    await engineFor(store, client).drain();

    const [item] = await store.list();
    expect(item?.attempts).toBe(1);
    expect(item?.next_attempt).toBe(1000 + 2000);
    expect(item?.parked).toBe(false);
  });

  it("re-reads a 409 modified concurrently and drops when completed", async () => {
    const store = freshStore();
    const client = new QueryClient();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ detail: "Session was modified concurrently" }, 409))
      .mockResolvedValueOnce(jsonResponse({ uid: "l-1", status: "completed" }));
    vi.stubGlobal("fetch", fetchMock);
    await store.enqueue({
      id: "q-stop",
      kind: "stop_session",
      payload: { uid: "l-1" },
      client_uid: null,
      depends_on: [],
      created_at: 100,
    });

    await engineFor(store, client).drain();

    expect(await store.list()).toEqual([]);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/v1/productivity/time_log/l-1/stop",
      "/api/v1/productivity/time_log/l-1",
    ]);
  });

  it("re-queues a 409 modified concurrently when still running", async () => {
    const store = freshStore();
    const client = new QueryClient();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ detail: "Session was modified concurrently" }, 409))
      .mockResolvedValueOnce(jsonResponse({ uid: "l-1", status: "in-progress" }));
    vi.stubGlobal("fetch", fetchMock);
    await store.enqueue({
      id: "q-stop",
      kind: "stop_session",
      payload: { uid: "l-1" },
      client_uid: null,
      depends_on: [],
      created_at: 100,
    });

    await engineFor(store, client).drain();

    const [item] = await store.list();
    expect(item?.attempts).toBe(1);
    expect(item?.parked).toBe(false);
  });
});