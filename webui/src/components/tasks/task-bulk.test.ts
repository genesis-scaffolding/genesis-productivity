import { describe, expect, it } from "vitest";

import {
  buildAssignProjectItems,
  buildDeleteBody,
  buildStatusItems,
  buildUnassignProjectItems,
  summarizeBatch,
} from "./task-bulk";

describe("the bulk payloads", () => {
  it("sends one item per selected task", () => {
    const items = buildStatusItems(["t-1", "t-2"], "completed");
    expect(items).toEqual([
      { uid: "t-1", status: "completed" },
      { uid: "t-2", status: "completed" },
    ]);
  });

  it("assigns a project", () => {
    expect(buildAssignProjectItems(["t-1"], "p-1")).toEqual([{ uid: "t-1", project_id: "p-1" }]);
  });

  it("unassigns a project with an explicit null", () => {
    const items = buildUnassignProjectItems(["t-1", "t-2"]);
    expect(items).toEqual([
      { uid: "t-1", project_id: null },
      { uid: "t-2", project_id: null },
    ]);
    // The retired spelling must not come back.
    for (const item of items) {
      expect(Object.keys(item)).toEqual(["uid", "project_id"]);
      expect("clear_project_id" in item).toBe(false);
    }
  });

  it("sends the uids of a delete", () => {
    expect(buildDeleteBody(["t-1", "t-2"])).toEqual({ uids: ["t-1", "t-2"] });
  });

  it("summarizes the outcome of a batch", () => {
    expect(summarizeBatch(10, 0)).toBe("10 applied");
    expect(summarizeBatch(8, 1)).toBe("8 applied, 1 failed");
  });
});
