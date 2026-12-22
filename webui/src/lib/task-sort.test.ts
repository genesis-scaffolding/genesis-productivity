import { describe, expect, it } from "vitest";

import { nextSort } from "./query-params";
import {
  DEFAULT_TASK_COLUMNS,
  SORT_FIELD_TO_COLUMN,
  TASK_COLUMN_IDS,
  TASK_SORT_FIELDS,
  TASK_TABLE_DEFAULT_SORT,
  nextSortFor,
  sortDirectionOf,
  taskSortEqual,
  taskSortFromSearchParams,
  taskSortToSearchParams,
} from "./task-sort";

describe("the task sort", () => {
  it("is the shared default sort", () => {
    // The same three levels live in genesis/core/sorting.py, which the
    // API's task list uses as its default.
    expect(TASK_TABLE_DEFAULT_SORT).toEqual([
      { field: "assigned_date", direction: "asc" },
      { field: "priority", direction: "desc" },
      { field: "created", direction: "asc" },
    ]);
  });

  it("round-trips through the URL", () => {
    const params = taskSortToSearchParams(TASK_TABLE_DEFAULT_SORT);
    expect(params.getAll("sort")).toEqual([
      "assigned_date:asc",
      "priority:desc",
      "created:asc",
    ]);
    expect(taskSortFromSearchParams(params)).toEqual(TASK_TABLE_DEFAULT_SORT);
  });

  it("reads an empty query string as no sort", () => {
    expect(taskSortFromSearchParams(new URLSearchParams())).toEqual([]);
  });

  it("compares two sorts", () => {
    expect(taskSortEqual(TASK_TABLE_DEFAULT_SORT, TASK_TABLE_DEFAULT_SORT)).toBe(true);
    expect(taskSortEqual(TASK_TABLE_DEFAULT_SORT, [])).toBe(false);
  });

  it("makes a clicked column the primary sort", () => {
    expect(nextSortFor(TASK_TABLE_DEFAULT_SORT, "title")).toEqual([{ field: "title", direction: "asc" }]);
  });

  it("flips the direction of the primary sort", () => {
    expect(nextSortFor([{ field: "title", direction: "asc" }], "title")).toEqual([
      { field: "title", direction: "desc" },
    ]);
    expect(nextSortFor([{ field: "title", direction: "desc" }], "title")).toEqual([
      { field: "title", direction: "asc" },
    ]);
  });

  it("shares the rule with the generic query builder", () => {
    expect(nextSortFor(TASK_TABLE_DEFAULT_SORT, "title")).toEqual(nextSort(TASK_TABLE_DEFAULT_SORT, "title"));
  });

  it("reports the direction of a field", () => {
    expect(sortDirectionOf(TASK_TABLE_DEFAULT_SORT, "priority")).toBe("desc");
    expect(sortDirectionOf(TASK_TABLE_DEFAULT_SORT, "title")).toBe(null);
  });
});

describe("the task columns", () => {
  it("maps the sortable fields to the columns", () => {
    // The recurrence column is not sortable: the API has no sort field
    // for it. The tag column is (ADR-050).
    expect(Object.values(SORT_FIELD_TO_COLUMN)).toEqual([
      "title",
      "status",
      "priority",
      "project",
      "assigned",
      "deadline",
      "scheduled",
      "tags",
    ]);
    expect(TASK_COLUMN_IDS).toContain("recurrence");
  });

  it("sorts by the tags", () => {
    expect(TASK_SORT_FIELDS).toContain("tags");
    expect(SORT_FIELD_TO_COLUMN.tags).toBe("tags");
  });

  it("shows every column by default", () => {
    // The human asked for the whole set: the assigned date in
    // particular is the one he works by.
    expect(DEFAULT_TASK_COLUMNS).toEqual([
      "title",
      "status",
      "assigned",
      "deadline",
      "priority",
      "project",
      "scheduled",
      "recurrence",
      "tags",
    ]);
    expect([...DEFAULT_TASK_COLUMNS].sort()).toEqual([...TASK_COLUMN_IDS].sort());
  });
});
