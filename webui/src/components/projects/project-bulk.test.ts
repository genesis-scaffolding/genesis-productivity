import { describe, expect, it } from "vitest";

import { buildProjectStatusItems } from "./project-bulk";

/**
 * The bulk payloads of the projects.
 *
 * The builders are pure functions, so the shape of the request is
 * pinned without a browser.
 */
describe("the project bulk payloads", () => {
  it("sends one item per selected project", () => {
    const items = buildProjectStatusItems(["p-1", "p-2"], "completed");
    expect(items).toEqual([
      { uid: "p-1", status: "completed" },
      { uid: "p-2", status: "completed" },
    ]);
  });

  it("sends the status as the wire value", () => {
    const items = buildProjectStatusItems(["p-1"], "in-progress");
    expect(items[0]?.status).toBe("in-progress");
    expect(Object.keys(items[0] ?? {})).toEqual(["uid", "status"]);
  });

  it("sends nothing for an empty selection", () => {
    expect(buildProjectStatusItems([], "canceled")).toEqual([]);
  });
});
