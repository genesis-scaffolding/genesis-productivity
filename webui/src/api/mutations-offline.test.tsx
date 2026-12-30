import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isQueuedWrite,
  useCreateTask,
  useStartFocusSession,
  useStopFocusSession,
  useUpdateTask,
} from "./mutations";
import { queryKeys } from "./keys";
import type { CollectionPage, TaskOut } from "./types";
import { outboxStore } from "@/lib/outbox-store";

/** A task the cache holds, so the optimistic write has a row to patch. */
const CACHED_TASK: TaskOut = {
  uid: "t-1",
  title: "A cached task",
  description: null,
  status: "needs-action",
  assigned_date: null,
  hard_deadline: null,
  scheduled_start: null,
  duration_minutes: null,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: null,
  modified: null,
  recurrence: null,
  tags: [],
};

/** The list key the seeded row sits under. */
const TASK_LIST_KEY = queryKeys.tasks.list({ q: "" });

/** Seed a list holding one task, the way the table reads it. */
function seedTaskList(client: QueryClient) {
  client.setQueryData<CollectionPage<TaskOut>>(TASK_LIST_KEY, {
    items: [CACHED_TASK],
    total: 1,
    offset: 0,
    limit: 50,
  });
}

/**
 * The offline branch of the Phase 2 writes (ADR-060 D6, plan 4.6):
 * a network failure enqueues and the mutation resolves; an HTTP
 * error does not enqueue and the mutation rejects. The outbox
 * used here is the production one, but the fetch stub rejects
 * before any IndexedDB access would matter, so the tests run
 * against a stubbed store.
 */

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

const enqueueSpy = vi.fn(async (input: Record<string, unknown>) => ({ id: "q-1", ...input }));
const engineSpy = { scheduleDrain: vi.fn() };

vi.mock("@/lib/outbox-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/outbox-store")>();
  return {
    ...actual,
    outboxStore: {
      ...actual.outboxStore,
      enqueue: (input: Parameters<typeof actual.outboxStore.enqueue>[0]) =>
        enqueueSpy(input) as ReturnType<typeof actual.outboxStore.enqueue>,
      list: async () => [],
    },
  };
});

vi.mock("./outbox-queue", () => ({
  getOutboxEngine: () => engineSpy,
  queueWrite: (input: Record<string, unknown>) => enqueueSpy(input),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  enqueueSpy.mockClear();
  engineSpy.scheduleDrain.mockClear();
});

describe("the offline branch of useUpdateTask", () => {
  it("enqueues and resolves on a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useUpdateTask(), { wrapper: wrapper(client) });

    await expect(
      result.current.mutateAsync({ uid: "t-1", body: { status: "completed" } }),
    ).resolves.toBeDefined();
    await waitFor(() => {
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "patch_task",
          payload: { uid: "t-1", status: "completed" },
        }),
      );
    });
    expect(engineSpy.scheduleDrain).toHaveBeenCalled();
  });

  it("does not enqueue and rejects on an HTTP 422", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: "bad body" }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useUpdateTask(), { wrapper: wrapper(client) });

    await expect(
      result.current.mutateAsync({ uid: "t-1", body: { status: "completed" } }),
    ).rejects.toThrow("bad body");
    expect(enqueueSpy).not.toHaveBeenCalled();
  });

  it("keeps the optimistic row and writes no detail cache when queued", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seedTaskList(client);
    const { result } = renderHook(() => useUpdateTask(), { wrapper: wrapper(client) });

    const outcome = await result.current.mutateAsync({
      uid: "t-1",
      body: { status: "completed" },
    });
    expect(isQueuedWrite(outcome)).toBe(true);

    // The optimistic write stands: the row reads completed, and
    // it is not reverted when the write queues.
    const list = client.getQueryData<CollectionPage<TaskOut>>(TASK_LIST_KEY);
    expect(list?.items[0]?.status).toBe("completed");

    // The queued result has no uid, so it must not land in the
    // detail cache under `detail(undefined)`, and it must not
    // write the real detail either: the replay invalidates it.
    expect(client.getQueryData(queryKeys.tasks.detail("t-1"))).toBeUndefined();
    expect(
      client.getQueryData(queryKeys.tasks.detail(undefined as unknown as string)),
    ).toBeUndefined();
    // The settled handler does not invalidate either: the
    // optimistic row is the current state, and a refetch attempt
    // offline would only fail.
    expect(client.getQueryState(TASK_LIST_KEY)?.isInvalidated).toBeFalsy();
  });
});

describe("the offline branch of useStopFocusSession", () => {
  it("enqueues and resolves on a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useStopFocusSession(), { wrapper: wrapper(client) });

    await expect(result.current.mutateAsync({ uid: "l-1" })).resolves.toBeDefined();
    await waitFor(() => {
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "stop_session",
          payload: expect.objectContaining({ uid: "l-1" }),
        }),
      );
    });
  });

  it("stamps completed_at at queue time when the caller did not supply one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useStopFocusSession(), { wrapper: wrapper(client) });

    const before = Date.now();
    await expect(
      result.current.mutateAsync({ uid: "l-1", body: { category: "work" } }),
    ).resolves.toBeDefined();
    const after = Date.now();
    await waitFor(() => {
      expect(enqueueSpy).toHaveBeenCalled();
    });
    const payload = enqueueSpy.mock.calls.at(-1)?.[0]?.payload as
      | { completed_at?: string; category?: string }
      | undefined;
    expect(payload?.category).toBe("work");
    expect(typeof payload?.completed_at).toBe("string");
    const stamped = Date.parse(payload?.completed_at ?? "");
    expect(Number.isNaN(stamped)).toBe(false);
    expect(stamped).toBeGreaterThanOrEqual(before - 5_000);
    expect(stamped).toBeLessThanOrEqual(after + 5_000);
  });

  it("keeps a caller-supplied completed_at verbatim", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useStopFocusSession(), { wrapper: wrapper(client) });

    await expect(
      result.current.mutateAsync({
        uid: "l-1",
        body: { category: "work", completed_at: "2026-01-02T03:04:05.000Z" },
      }),
    ).resolves.toBeDefined();
    await waitFor(() => {
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "stop_session",
          payload: expect.objectContaining({
            uid: "l-1",
            completed_at: "2026-01-02T03:04:05.000Z",
          }),
        }),
      );
    });
  });

  it("does not invalidate the time log or statistics when queued", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(queryKeys.timeLog.active, []);
    client.setQueryData(queryKeys.statistics.all, {});
    const { result } = renderHook(() => useStopFocusSession(), { wrapper: wrapper(client) });

    const outcome = await result.current.mutateAsync({ uid: "l-1" });
    expect(isQueuedWrite(outcome)).toBe(true);
    expect(client.getQueryState(queryKeys.timeLog.active)?.isInvalidated).toBeFalsy();
    expect(client.getQueryState(queryKeys.statistics.all)?.isInvalidated).toBeFalsy();
  });

  it("does not enqueue and rejects on 409 already completed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: "Session already completed" }), {
          status: 409,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useStopFocusSession(), { wrapper: wrapper(client) });

    await expect(result.current.mutateAsync({ uid: "l-1" })).rejects.toThrow("Session already completed");
    expect(enqueueSpy).not.toHaveBeenCalled();
  });
});

describe("the offline branch of useCreateTask", () => {
  it("enqueues a create with a client uid and resolves", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useCreateTask(), { wrapper: wrapper(client) });

    await expect(result.current.mutateAsync({ title: "Offline" })).resolves.toBeDefined();
    await waitFor(() => {
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "create_task",
          client_uid: expect.stringMatching(/^t-[a-z0-9]{6}$/),
          payload: expect.objectContaining({ title: "Offline" }),
        }),
      );
    });
  });

  it("does not enqueue and rejects on an HTTP 422", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: "bad body" }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useCreateTask(), { wrapper: wrapper(client) });

    await expect(result.current.mutateAsync({ title: "Offline" })).rejects.toThrow("bad body");
    expect(enqueueSpy).not.toHaveBeenCalled();
  });

  it("writes no detail cache and invalidates nothing when queued", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(TASK_LIST_KEY, { items: [], total: 0, offset: 0, limit: 50 });
    const { result } = renderHook(() => useCreateTask(), { wrapper: wrapper(client) });

    const outcome = await result.current.mutateAsync({ title: "Offline" });
    expect(isQueuedWrite(outcome)).toBe(true);
    if (!isQueuedWrite(outcome)) throw new Error("expected a queued result");
    expect(outcome.uid).toMatch(/^t-[a-z0-9]{6}$/);
    if (typeof outcome.uid !== "string") throw new Error("expected a queued uid");

    // The fake result must not enter the detail cache under its
    // client uid: the task does not exist server-side yet.
    expect(client.getQueryData(queryKeys.tasks.detail(outcome.uid))).toBeUndefined();
    expect(client.getQueryState(TASK_LIST_KEY)?.isInvalidated).toBeFalsy();
  });
});

describe("the offline branch of useStartFocusSession", () => {
  it("enqueues a start with a client uid, the real start and the replay marker", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useStartFocusSession(), { wrapper: wrapper(client) });

    await expect(
      result.current.mutateAsync({ label: "Work", mode: "countup" }),
    ).resolves.toBeDefined();
    await waitFor(() => {
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "start_session",
          client_uid: expect.stringMatching(/^l-[a-z0-9]{6}$/),
          payload: expect.objectContaining({ replay: true, start: expect.any(String) }),
        }),
      );
    });
  });

  it("does not invalidate the time log when queued", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(queryKeys.timeLog.active, []);
    const { result } = renderHook(() => useStartFocusSession(), { wrapper: wrapper(client) });

    const outcome = await result.current.mutateAsync({ label: "Work", mode: "countup" });
    expect(isQueuedWrite(outcome)).toBe(true);
    expect(client.getQueryState(queryKeys.timeLog.active)?.isInvalidated).toBeFalsy();
  });
});

describe("the outbox store surface", () => {
  it("is importable from the test", () => {
    expect(typeof outboxStore.enqueue).toBe("function");
  });
});