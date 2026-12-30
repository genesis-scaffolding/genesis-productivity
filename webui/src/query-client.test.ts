import { describe, expect, it } from "vitest";

import { BUILD_ID, isPersistedQuery, PERSIST_MAX_AGE } from "./query-client";
import { queryKeys } from "./api/keys";

/**
 * The persistence predicate (ADR-060 D2): only the task list and
 * the running session are dehydrated. Every other family stays
 * memory-only, including the session and the configuration the
 * guard seeds.
 */

function queryWith(key: readonly unknown[]) {
  return { queryKey: key } as never;
}

describe("the persistence predicate", () => {
  it("dehydrates the task list", () => {
    expect(isPersistedQuery(queryWith(queryKeys.tasks.list("limit=50")))).toBe(true);
  });

  it("dehydrates the running session", () => {
    expect(isPersistedQuery(queryWith(queryKeys.timeLog.active))).toBe(true);
  });

  it("does not dehydrate the session or the configuration", () => {
    expect(isPersistedQuery(queryWith(queryKeys.session.current))).toBe(false);
    expect(isPersistedQuery(queryWith(queryKeys.config.all))).toBe(false);
  });

  it("does not dehydrate task details, tags or other families", () => {
    expect(isPersistedQuery(queryWith(queryKeys.tasks.detail("t-1")))).toBe(false);
    expect(isPersistedQuery(queryWith(queryKeys.tasks.tags))).toBe(false);
    expect(isPersistedQuery(queryWith(queryKeys.timeLog.list({})))).toBe(false);
    expect(isPersistedQuery(queryWith(queryKeys.projects.listPrefix))).toBe(false);
    expect(isPersistedQuery(queryWith(queryKeys.statistics.all))).toBe(false);
  });
});

describe("the persistence constants", () => {
  it("keeps the max age at 7 days", () => {
    expect(PERSIST_MAX_AGE).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("has a buster", () => {
    expect(typeof BUILD_ID).toBe("string");
    expect(BUILD_ID.length).toBeGreaterThan(0);
  });
});