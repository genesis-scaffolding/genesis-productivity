import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { queryKeys } from "./keys";
import { setTaskStatusInCache } from "./queries";
import type { CollectionPage, TaskOut } from "./types";

/**
 * The optimistic write of the task's status.
 *
 * The tick writes the cache before the request answers, so the helper
 * has to reach every list that holds the task and the task's own
 * detail, and leave everything else alone.
 */

function task(uid: string, status: TaskOut["status"]): TaskOut {
  return {
    uid,
    title: `The task ${uid}`,
    description: null,
    status,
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
  };
}

const PAGE: CollectionPage<TaskOut> = {
  items: [task("t-1", "needs-action"), task("t-2", "in-progress")],
  total: 2,
  offset: 0,
  limit: 50,
};

function seededClient(): QueryClient {
  const client = new QueryClient();
  client.setQueryData(queryKeys.tasks.list("a"), structuredClone(PAGE));
  client.setQueryData(queryKeys.tasks.list("b"), structuredClone(PAGE));
  client.setQueryData(queryKeys.tasks.detail("t-1"), task("t-1", "needs-action"));
  return client;
}

describe("the task's status, in the cache", () => {
  it("writes the status into every list and the detail", () => {
    const client = seededClient();

    setTaskStatusInCache(client, "t-1", "completed", "2026-12-11T10:00:00Z");

    for (const key of [queryKeys.tasks.list("a"), queryKeys.tasks.list("b")] as const) {
      const data = client.getQueryData<CollectionPage<TaskOut>>(key);
      const item = data?.items.find((candidate) => candidate.uid === "t-1");
      expect(item?.status).toBe("completed");
      expect(item?.completed_at).toBe("2026-12-11T10:00:00Z");
    }
    const detail = client.getQueryData<TaskOut>(queryKeys.tasks.detail("t-1"));
    expect(detail?.status).toBe("completed");
    expect(detail?.completed_at).toBe("2026-12-11T10:00:00Z");
  });

  it("leaves the other rows alone", () => {
    const client = seededClient();

    setTaskStatusInCache(client, "t-1", "completed", "2026-12-11T10:00:00Z");

    const data = client.getQueryData<CollectionPage<TaskOut>>(queryKeys.tasks.list("a"));
    const other = data?.items.find((candidate) => candidate.uid === "t-2");
    expect(other?.status).toBe("in-progress");
    expect(other?.completed_at).toBeNull();
  });

  it("writes nothing into a list that does not hold the task", () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.tasks.list("a"), {
      items: [task("t-9", "needs-action")],
      total: 1,
      offset: 0,
      limit: 50,
    });

    setTaskStatusInCache(client, "t-1", "completed", "2026-12-11T10:00:00Z");

    const data = client.getQueryData<CollectionPage<TaskOut>>(queryKeys.tasks.list("a"));
    expect(data?.items[0]?.status).toBe("needs-action");
  });

  it("reverts the row, and clears the completed time", () => {
    const client = seededClient();
    setTaskStatusInCache(client, "t-1", "completed", "2026-12-11T10:00:00Z");

    // The refused request comes back: the row is the way it was.
    setTaskStatusInCache(client, "t-1", "needs-action", null);

    const data = client.getQueryData<CollectionPage<TaskOut>>(queryKeys.tasks.list("a"));
    const item = data?.items.find((candidate) => candidate.uid === "t-1");
    expect(item?.status).toBe("needs-action");
    expect(item?.completed_at).toBeNull();
    const detail = client.getQueryData<TaskOut>(queryKeys.tasks.detail("t-1"));
    expect(detail?.status).toBe("needs-action");
    expect(detail?.completed_at).toBeNull();
  });
});
