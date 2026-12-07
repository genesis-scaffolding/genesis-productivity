import { describe, expect, it } from "vitest";

import {
  EMPTY_TASK_FILTERS,
  offsetToPage,
  pageFromSearchParams,
  pageToOffset,
  statusSelectionLabel,
  taskFiltersEqual,
  taskFiltersFromSearchParams,
  taskFiltersToSearchParams,
  taskStatusFilterFromSearchParams,
  taskStatusFilterToSearchParams,
} from "./filters";

describe("the filter codec", () => {
  it("round-trips a filter set", () => {
    const filters = {
      status: ["needs-action", "in-progress"],
      project: "p-1",
      q: "report",
      from: "2026-01-01",
      to: "2026-01-31",
    };
    const params = taskFiltersToSearchParams(filters);
    expect(taskFiltersFromSearchParams(params)).toEqual(filters);
  });

  it("round-trips the empty filter set", () => {
    const params = taskFiltersToSearchParams(EMPTY_TASK_FILTERS);
    expect(taskFiltersFromSearchParams(params)).toEqual(EMPTY_TASK_FILTERS);
  });

  it("ignores an unknown parameter", () => {
    const params = new URLSearchParams("nope=1&q=report");
    expect(taskFiltersFromSearchParams(params)).toEqual({ ...EMPTY_TASK_FILTERS, q: "report" });
  });

  it("reads a repeated status", () => {
    const params = new URLSearchParams("status=needs-action&status=completed");
    expect(taskFiltersFromSearchParams(params).status).toEqual(["needs-action", "completed"]);
  });

  it("writes only the filters that are set", () => {
    const params = taskFiltersToSearchParams({ ...EMPTY_TASK_FILTERS, q: "report" });
    expect(params.toString()).toBe("q=report");
  });

  it("compares two filter sets", () => {
    expect(taskFiltersEqual(EMPTY_TASK_FILTERS, { ...EMPTY_TASK_FILTERS })).toBe(true);
    expect(taskFiltersEqual(EMPTY_TASK_FILTERS, { ...EMPTY_TASK_FILTERS, q: "x" })).toBe(false);
  });
});

describe("the pagination", () => {
  it("translates a page number into an offset", () => {
    expect(pageToOffset(1, 50)).toBe(0);
    expect(pageToOffset(3, 50)).toBe(100);
  });

  it("translates an offset into a page number", () => {
    expect(offsetToPage(0, 50)).toBe(1);
    expect(offsetToPage(100, 50)).toBe(3);
  });

  it("reads the page number of a query string", () => {
    expect(pageFromSearchParams(new URLSearchParams(""))).toBe(1);
    expect(pageFromSearchParams(new URLSearchParams("page=4"))).toBe(4);
    expect(pageFromSearchParams(new URLSearchParams("page=nope"))).toBe(1);
    expect(pageFromSearchParams(new URLSearchParams("page=0"))).toBe(1);
  });
});

describe("the status filter", () => {
  it("reads a repeated status", () => {
    const params = new URLSearchParams("status=needs-action&status=in-progress");
    expect(taskStatusFilterFromSearchParams(params)).toEqual({
      statuses: ["needs-action", "in-progress"],
      all: false,
    });
  });

  it("reads the every-status marker", () => {
    const params = new URLSearchParams("status=all");
    expect(taskStatusFilterFromSearchParams(params)).toEqual({ statuses: [], all: true });
  });

  it("reads an absent status as no selection", () => {
    expect(taskStatusFilterFromSearchParams(new URLSearchParams())).toEqual({ statuses: [], all: false });
  });

  it("round-trips a selection", () => {
    const filter = { statuses: ["completed"], all: false };
    expect(taskStatusFilterFromSearchParams(taskStatusFilterToSearchParams(filter))).toEqual(filter);
  });

  it("round-trips the every-status marker", () => {
    const filter = { statuses: [], all: true };
    expect(taskStatusFilterFromSearchParams(taskStatusFilterToSearchParams(filter))).toEqual(filter);
  });
});

/**
 * The label of a status selection.
 *
 * The control shows the selection on its trigger, so an active filter
 * is visible without reading the list.
 */
describe("the status selection's label", () => {
  it("says 'All' when every status is selected", () => {
    expect(statusSelectionLabel({ statuses: [], all: true })).toBe("All");
  });

  it("says 'All' when nothing is selected", () => {
    expect(statusSelectionLabel({ statuses: [], all: false })).toBe("All");
  });

  it("names the one status that is selected", () => {
    expect(statusSelectionLabel({ statuses: ["in-progress"], all: false })).toBe("In progress");
  });

  it("names the first status and counts the others", () => {
    expect(statusSelectionLabel({ statuses: ["needs-action", "in-progress"], all: false })).toBe(
      "Needs action +1",
    );
  });
});
