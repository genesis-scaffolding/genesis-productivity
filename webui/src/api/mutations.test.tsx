import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "./keys";
import {
  useBatchDeleteTasks,
  useBatchUpdateProjects,
  useBatchUpdateTasks,
  useCancelSeries,
  useCreateTask,
  useDeleteTask,
  useUpdateProject,
  useUpdateSeries,
  useUpdateTask,
} from "./mutations";
import type { CollectionPage, EventOut, ProjectOut, TaskOut } from "./types";

/**
 * The task mutations and the calendar's event list.
 *
 * A task with a scheduled start is an appointment: it keeps a shadow
 * VEVENT, and the calendar's day cards are fed by the event list. The
 * event list is a cache of its own, so every mutation that can create,
 * move or remove an appointment has to invalidate it. Without that the
 * calendar keeps the old appointments until the cache happens to
 * refetch.
 */

const CREATED: TaskOut = {
  uid: "t-9",
  title: "A new appointment",
  description: null,
  status: "needs-action",
  assigned_date: null,
  hard_deadline: null,
  scheduled_start: "2026-12-14T09:00:00.000Z",
  duration_minutes: 30,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: null,
  modified: null,
  recurrence: null,
    tags: [],
};

const WEEK = queryKeys.events.week("2026-12-14");

/**
 * The task list.
 *
 * A project that goes to a terminal status takes its open tasks with
 * it (ADR-022), so the task list is stale after that write. The
 * list is a query of its own, and the mutation that invalidates it
 * is pinned here.
 */
const TASK_LIST = queryKeys.tasks.list({ q: "" });

const PROJECT: ProjectOut = {
  uid: "p-1",
  name: "A project",
  description: null,
  status: "in-progress",
  start_date: null,
  deadline: null,
  created: null,
  modified: null,
  tags: [],
  backlog: null,
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/** The answer of a delete: 204, and no body. */
function noContentResponse(): Response {
  return new Response(null, { status: 204 });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The client, with the calendar's event list already in its cache. */
function seededClient(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData<CollectionPage<EventOut>>(WEEK, {
    items: [],
    total: 0,
    offset: 0,
    limit: 500,
  });
  client.setQueryData<CollectionPage<TaskOut>>(TASK_LIST, {
    items: [],
    total: 0,
    offset: 0,
    limit: 50,
  });
  return client;
}

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("the create of a task", () => {
  it("invalidates the event list, so the new appointment lands in its box", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(CREATED)),
    );
    const client = seededClient();

    const { result } = renderHook(() => useCreateTask(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      title: "A new appointment",
      scheduled_start: "2026-12-14T09:00",
    });

    // The event list is stale now, so the calendar's day cards refetch
    // and show the new appointment.
    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});

describe("the update of a task", () => {
  it("invalidates the event list, so a rescheduled appointment moves between the days", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(CREATED)),
    );
    const client = seededClient();

    const { result } = renderHook(() => useUpdateTask(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      uid: "t-9",
      body: { scheduled_start: "2026-12-16T09:00" },
    });

    // The appointment moved, so the calendar's day cards refetch and
    // show it on the new day.
    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});

describe("the delete of a task", () => {
  it("invalidates the event list, so the appointment of the deleted task is gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => noContentResponse()),
    );
    const client = seededClient();

    const { result } = renderHook(() => useDeleteTask(), { wrapper: wrapper(client) });

    await result.current.mutateAsync("t-9");

    // The appointment is gone, so the calendar's day cards refetch and
    // no longer carry it.
    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});

describe("the batch update of tasks", () => {
  it("invalidates the event list, so a rescheduled appointment moves between the days", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [CREATED], errors: [] })),
    );
    const client = seededClient();

    const { result } = renderHook(() => useBatchUpdateTasks(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      items: [{ uid: "t-9", scheduled_start: "2026-12-16T09:00" }],
    });

    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});

describe("the batch delete of tasks", () => {
  it("invalidates the event list, so the appointments of the deleted tasks are gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: ["t-9"], errors: [] })),
    );
    const client = seededClient();

    const { result } = renderHook(() => useBatchDeleteTasks(), { wrapper: wrapper(client) });

    await result.current.mutateAsync(["t-9"]);

    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});

describe("the batch update of projects", () => {
  it("invalidates the task list, so the cascade is not stale", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [PROJECT], errors: [] })),
    );
    const client = seededClient();

    const { result } = renderHook(() => useBatchUpdateProjects(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      items: [{ uid: "p-1", status: "completed" }],
    });

    // A project that goes to a terminal status takes its open tasks
    // with it, so the task list refetches.
    await waitFor(() => {
      expect(client.getQueryState(TASK_LIST)?.isInvalidated).toBe(true);
    });
  });
});

describe("the update of a project", () => {
  it("invalidates the task list when the project goes to a terminal status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(PROJECT)),
    );
    const client = seededClient();

    const { result } = renderHook(() => useUpdateProject(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      uid: "p-1",
      body: { status: "completed" },
    });

    // The cascade moved the project's open tasks, so the task list
    // refetches.
    await waitFor(() => {
      expect(client.getQueryState(TASK_LIST)?.isInvalidated).toBe(true);
    });
  });

  it("leaves the task list alone when the status is not terminal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(PROJECT)),
    );
    const client = seededClient();

    const { result } = renderHook(() => useUpdateProject(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      uid: "p-1",
      body: { status: "in-progress" },
    });

    // The tasks did not move, so the task list is still right.
    await waitFor(() => {
      expect(client.getQueryState(TASK_LIST)?.isInvalidated).toBe(false);
    });
  });
});

describe("the update of a series", () => {
  it("invalidates the event list, so the appointments of the occurrences follow the edit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [CREATED], errors: [] })),
    );
    const client = seededClient();

    const { result } = renderHook(() => useUpdateSeries(), { wrapper: wrapper(client) });

    await result.current.mutateAsync({
      uid: "r-1",
      body: { scheduled_start: "2026-12-16T09:00" },
    });

    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});

describe("the cancel of a series", () => {
  it("invalidates the event list, so the appointments of the cancelled occurrences are gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [], errors: [] })),
    );
    const client = seededClient();

    const { result } = renderHook(() => useCancelSeries(), { wrapper: wrapper(client) });

    await result.current.mutateAsync("r-1");

    await waitFor(() => {
      expect(client.getQueryState(WEEK)?.isInvalidated).toBe(true);
    });
  });
});
