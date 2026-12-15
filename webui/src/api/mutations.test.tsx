import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "./keys";
import { useCreateTask } from "./mutations";
import type { CollectionPage, EventOut, TaskOut } from "./types";

/**
 * The create of a task.
 *
 * A task with a scheduled start is an appointment: it keeps a shadow
 * VEVENT, and the calendar's day cards are fed by the event list. So
 * the create has to invalidate the event list as well, or the new
 * appointment does not land in the box it was created from.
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
};

const WEEK = queryKeys.events.week("2026-12-14");

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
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
