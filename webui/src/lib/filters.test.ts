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
  taskPresenceFromSearchParams,
  taskPresenceToSearchParam,
  taskTagsToSearchParams,
  statusFilterFromSearchParams,
  statusFilterToSearchParams,
  type TaskFilters,
} from "./filters";

describe("the filter codec", () => {
  it("round-trips a filter set", () => {
    const filters: TaskFilters = {
      status: ["needs-action", "in-progress"],
      project: "p-1",
      hasProject: "any",
      hasSeries: "any",
      tags: ["state:blocked", "review"],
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

  it("round-trips the repeated tag parameter", () => {
    const filters: TaskFilters = { ...EMPTY_TASK_FILTERS, tags: ["state:blocked", "review"] };
    const params = taskFiltersToSearchParams(filters);

    expect(params.getAll("tag")).toEqual(["state:blocked", "review"]);
    expect(taskFiltersFromSearchParams(params)).toEqual(filters);
  });

  it("writes no tag parameter when no tag is selected", () => {
    const params = taskFiltersToSearchParams(EMPTY_TASK_FILTERS);

    expect(params.has("tag")).toBe(false);
  });

  it("writes the tags of the filter set on their own", () => {
    // The routes write the tag parameter through the codec, without
    // the rest of the filter set (ADR-051).
    const params = taskTagsToSearchParams(["state:blocked", "review"]);

    expect(params.toString()).toBe("tag=state%3Ablocked&tag=review");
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

/**
 * The presence filters.
 *
 * They ask about a link: does the task belong to a project, is it an
 * occurrence of a recurrence series. The URL carries the answer as a
 * boolean, and its absence means the filter is not there.
 */
describe("the presence filters", () => {
  it("round-trips the two presence filters", () => {
    const filters: TaskFilters = { ...EMPTY_TASK_FILTERS, hasProject: "no", hasSeries: "yes" };
    const params = taskFiltersToSearchParams(filters);

    expect(params.get("has_project")).toBe("false");
    expect(params.get("has_series")).toBe("true");
    expect(taskFiltersFromSearchParams(params)).toEqual(filters);
  });

  it("writes no parameter when the filter says nothing", () => {
    const params = taskFiltersToSearchParams(EMPTY_TASK_FILTERS);

    expect(params.has("has_project")).toBe(false);
    expect(params.has("has_series")).toBe(false);
  });

  it("reads a presence filter of the query string", () => {
    const params = new URLSearchParams("has_project=true&has_series=false");

    expect(taskFiltersFromSearchParams(params).hasProject).toBe("yes");
    expect(taskFiltersFromSearchParams(params).hasSeries).toBe("no");
  });

  it("reads an absent presence filter as no filter", () => {
    expect(taskFiltersFromSearchParams(new URLSearchParams()).hasProject).toBe("any");
    expect(taskFiltersFromSearchParams(new URLSearchParams()).hasSeries).toBe("any");
  });

  it("reads a hand-edited presence filter as no filter", () => {
    expect(taskPresenceFromSearchParams("nope")).toBe("any");
    expect(taskPresenceFromSearchParams(null)).toBe("any");
  });

  it("writes the presence of a filter as a boolean", () => {
    expect(taskPresenceToSearchParam("yes")).toBe("true");
    expect(taskPresenceToSearchParam("no")).toBe("false");
    expect(taskPresenceToSearchParam("any")).toBeNull();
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
    expect(statusFilterFromSearchParams(params)).toEqual({
      statuses: ["needs-action", "in-progress"],
      all: false,
    });
  });

  it("reads the every-status marker", () => {
    const params = new URLSearchParams("status=all");
    expect(statusFilterFromSearchParams(params)).toEqual({ statuses: [], all: true });
  });

  it("never lets the every-status marker reach the API", () => {
    // The API has no "all" status: the marker is a URL-only thing, so
    // it wins over any other status the URL names.
    const params = new URLSearchParams("status=all&status=completed");
    expect(statusFilterFromSearchParams(params)).toEqual({ statuses: [], all: true });
  });

  it("reads an absent status as no selection", () => {
    expect(statusFilterFromSearchParams(new URLSearchParams())).toEqual({ statuses: [], all: false });
  });

  it("round-trips a selection", () => {
    const filter = { statuses: ["completed"], all: false };
    expect(statusFilterFromSearchParams(statusFilterToSearchParams(filter))).toEqual(filter);
  });

  it("round-trips the every-status marker", () => {
    const filter = { statuses: [], all: true };
    expect(statusFilterFromSearchParams(statusFilterToSearchParams(filter))).toEqual(filter);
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
