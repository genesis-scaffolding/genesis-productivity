import { describe, expect, it } from "vitest";

import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  buildCollectionQuery,
  parseSort,
  parseSortEntry,
} from "./query-params";

describe("buildCollectionQuery", () => {
  it("sends the page size and the offset", () => {
    const query = buildCollectionQuery({ limit: 25, offset: 50 });
    expect(query.get("limit")).toBe("25");
    expect(query.get("offset")).toBe("50");
  });

  it("clamps the page size to the convention's bounds", () => {
    expect(buildCollectionQuery({ limit: 0 }).get("limit")).toBe("1");
    expect(buildCollectionQuery({ limit: 10_000 }).get("limit")).toBe(String(MAX_LIMIT));
  });

  it("drops a negative offset", () => {
    expect(buildCollectionQuery({ offset: -5 }).get("offset")).toBe("0");
  });

  it("sends the sort levels in order", () => {
    const query = buildCollectionQuery({
      sort: [
        { field: "hard_deadline", direction: "asc" },
        { field: "priority", direction: "desc" },
      ],
    });
    expect(query.getAll("sort")).toEqual(["hard_deadline:asc", "priority:desc"]);
  });

  it("sends the free-text filter", () => {
    expect(buildCollectionQuery({ q: " report " }).get("q")).toBe("report");
  });

  it("sends a repeated filter as repeated parameters", () => {
    const query = buildCollectionQuery({ filters: { status: ["needs-action", "in-progress"] } });
    expect(query.getAll("status")).toEqual(["needs-action", "in-progress"]);
  });

  it("sends the ranges as start and end", () => {
    const query = buildCollectionQuery({
      ranges: { hard_deadline: { start: "2026-01-01", end: "2026-01-31" } },
    });
    expect(query.get("hard_deadline_start")).toBe("2026-01-01");
    expect(query.get("hard_deadline_end")).toBe("2026-01-31");
  });

  it("leaves an unset filter out", () => {
    const query = buildCollectionQuery({ filters: { project_id: "", status: [] } });
    expect(query.has("project_id")).toBe(false);
    expect(query.has("status")).toBe(false);
  });

  it("sends a boolean filter as its value", () => {
    const query = buildCollectionQuery({ filters: { has_project: false, has_series: true } });
    expect(query.get("has_project")).toBe("false");
    expect(query.get("has_series")).toBe("true");
  });

  it("leaves an absent boolean filter out", () => {
    const query = buildCollectionQuery({ filters: { has_project: undefined } });
    expect(query.has("has_project")).toBe(false);
  });

  it("has a default page size", () => {
    expect(DEFAULT_LIMIT).toBe(50);
  });
});

describe("parseSort", () => {
  it("reads a bare field as ascending", () => {
    expect(parseSortEntry("created")).toEqual({ field: "created", direction: "asc" });
  });

  it("reads the direction", () => {
    expect(parseSortEntry("priority:desc")).toEqual({ field: "priority", direction: "desc" });
  });

  it("drops an unknown direction", () => {
    expect(parseSortEntry("priority:sideways")).toBeNull();
    expect(parseSort(["created", "priority:sideways"])).toEqual([{ field: "created", direction: "asc" }]);
  });

  it("drops an empty entry", () => {
    expect(parseSort([""])).toEqual([]);
  });
});
