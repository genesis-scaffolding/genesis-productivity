import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { toDayInput } from "@/lib/datetime";

import { queryKeys } from "./keys";
import { patchTaskInCache, taskAfterPatch } from "./queries";
import type { CollectionPage, TaskOut } from "./types";

/**
 * The optimistic write of a task's patch.
 *
 * The tick (and every other inline edit) writes the cache before the
 * request answers, so the helper has to reach every list that holds
 * the task and the task's own detail, and leave everything else
 * alone. The image it writes is the task after the patch, the way the
 * server applies the patch.
 */

function task(overrides: Partial<TaskOut> = {}): TaskOut {
  return {
    uid: "t-1",
    title: "The task",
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
    ...overrides,
  };
}

const PAGE: CollectionPage<TaskOut> = {
  items: [task(), task({ uid: "t-2", status: "in-progress" })],
  total: 2,
  offset: 0,
  limit: 50,
};

function seededClient(): QueryClient {
  const client = new QueryClient();
  client.setQueryData(queryKeys.tasks.list("a"), structuredClone(PAGE));
  client.setQueryData(queryKeys.tasks.list("b"), structuredClone(PAGE));
  client.setQueryData(queryKeys.tasks.detail("t-1"), task());
  return client;
}

function heldBy(client: QueryClient, uid: string): TaskOut | undefined {
  for (const [, data] of client.getQueriesData<CollectionPage<TaskOut>>({
    queryKey: queryKeys.tasks.all,
  })) {
    const found = (data?.items ?? []).find((candidate) => candidate.uid === uid);
    if (found) return found;
  }
  return undefined;
}

describe("taskAfterPatch: the patch's fields, the server's way", () => {
  it("applies the patch's fields and keeps the task's own", () => {
    const base = task({ title: "One", priority: 3, assigned_date: "2026-12-01" });

    const next = taskAfterPatch(base, { title: "Two" });

    expect(next.title).toBe("Two");
    expect(next.priority).toBe(3);
    expect(next.assigned_date).toBe("2026-12-01");
  });

  it("clears a field the patch sends as null", () => {
    const base = task({ priority: 1, project_id: "p-1" });

    const next = taskAfterPatch(base, { priority: null, project_id: null });

    expect(next.priority).toBeNull();
    expect(next.project_id).toBeNull();
  });

  it("stamps completed_at when the status moves into completed", () => {
    const base = task();
    const before = Date.now();

    const next = taskAfterPatch(base, { status: "completed" });

    expect(next.status).toBe("completed");
    expect(next.completed_at).toBeTypeOf("string");
    expect(new Date(next.completed_at as string).getTime()).toBeGreaterThanOrEqual(before);
  });

  it("keeps an earlier completed_at when a completed task is patched", () => {
    const base = task({ status: "completed", completed_at: "2026-12-01T00:00:00Z" });

    const next = taskAfterPatch(base, { status: "completed" });

    // A move into completed stamps the time only when it is not set
    // yet: the task was already completed, and that time is the one
    // that counts.
    expect(next.completed_at).toBe("2026-12-01T00:00:00Z");
  });

  it("clears completed_at when the status moves out of completed", () => {
    const base = task({ status: "completed", completed_at: "2026-12-11T00:00:00Z" });

    const next = taskAfterPatch(base, { status: "in-progress" });

    expect(next.status).toBe("in-progress");
    expect(next.completed_at).toBeNull();
  });

  it("leaves completed_at alone when the patch does not touch the status", () => {
    const base = task({ status: "completed", completed_at: "2026-12-01T00:00:00Z" });

    const next = taskAfterPatch(base, { title: "Renamed" });

    expect(next.completed_at).toBe("2026-12-01T00:00:00Z");
    expect(next.title).toBe("Renamed");
  });

  it("snaps a deadline day to the end of the day, the way the API does", () => {
    const base = task();

    const next = taskAfterPatch(base, { hard_deadline_date: "2026-12-20" });

    // The stored form is the end of that day, in the browser's
    // timezone: 23:59:59, and the day it reads back as is the day the
    // user picked.
    const stored = new Date(next.hard_deadline as string);
    expect(toDayInput(stored)).toBe("2026-12-20");
    expect([stored.getHours(), stored.getMinutes(), stored.getSeconds()]).toEqual([23, 59, 59]);
  });

  it("clears the deadline when the patch sends a null day", () => {
    const base = task({ hard_deadline: "2026-12-20T13:29:59+10:30" });

    const next = taskAfterPatch(base, { hard_deadline_date: null });

    expect(next.hard_deadline).toBeNull();
  });

  it("touches the modified field", () => {
    const base = task();
    const before = Date.now();

    const next = taskAfterPatch(base, { title: "Touched" });

    expect(new Date(next.modified as string).getTime()).toBeGreaterThanOrEqual(before);
  });
});

describe("patchTaskInCache: the image, into every cache that holds it", () => {
  it("writes the image into every list and the detail", () => {
    const client = seededClient();
    const patched = task({ title: "Renamed" });

    patchTaskInCache(client, "t-1", patched);

    for (const key of [queryKeys.tasks.list("a"), queryKeys.tasks.list("b")] as const) {
      const data = client.getQueryData<CollectionPage<TaskOut>>(key);
      expect(data?.items.find((candidate) => candidate.uid === "t-1")?.title).toBe("Renamed");
    }
    expect(client.getQueryData<TaskOut>(queryKeys.tasks.detail("t-1"))?.title).toBe("Renamed");
  });

  it("leaves the other rows alone", () => {
    const client = seededClient();

    patchTaskInCache(client, "t-1", task({ title: "Renamed" }));

    const data = client.getQueryData<CollectionPage<TaskOut>>(queryKeys.tasks.list("a"));
    expect(data?.items.find((candidate) => candidate.uid === "t-2")?.status).toBe("in-progress");
  });

  it("writes nothing into a list that does not hold the task", () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.tasks.list("a"), {
      items: [task({ uid: "t-9" })],
      total: 1,
      offset: 0,
      limit: 50,
    });

    patchTaskInCache(client, "t-1", task({ title: "Renamed" }));

    expect(heldBy(client, "t-9")?.title).toBe("The task");
  });

  it("reverts the row, and the completed time with it", () => {
    const client = seededClient();
    const original = task();
    const completed = taskAfterPatch(original, { status: "completed" });

    patchTaskInCache(client, "t-1", completed);
    expect(heldBy(client, "t-1")?.status).toBe("completed");

    // The refused request comes back: the row is the way it was.
    patchTaskInCache(client, "t-1", original);
    expect(heldBy(client, "t-1")?.status).toBe("needs-action");
    expect(heldBy(client, "t-1")?.completed_at).toBeNull();
    expect(client.getQueryData<TaskOut>(queryKeys.tasks.detail("t-1"))?.status).toBe(
      "needs-action",
    );
  });
});
