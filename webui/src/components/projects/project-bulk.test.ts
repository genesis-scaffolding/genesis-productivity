import { describe, expect, it } from "vitest";

import type { BulkPayload } from "@/components/bulk/bulk-action";
import { projectActions, projectBatchItems, projectPatch } from "./project-bulk";

/**
 * The bulk payloads of the projects.
 *
 * The builders are pure functions, so the shape of the request is
 * pinned without a browser.
 */

/** A payload with the status set. */
const STATUS: BulkPayload = { status: { kind: "status", value: "completed" } };

describe("the project bulk payloads", () => {
  it("sends one item per selected project", () => {
    const items = projectBatchItems(["p-1", "p-2"], STATUS);

    expect(items).toEqual([
      { uid: "p-1", status: "completed" },
      { uid: "p-2", status: "completed" },
    ]);
  });

  it("sends the status as the wire value", () => {
    const items = projectBatchItems(["p-1"], { status: { kind: "status", value: "in-progress" } });

    expect(items[0]?.status).toBe("in-progress");
    expect(Object.keys(items[0] ?? {})).toEqual(["uid", "status"]);
  });

  it("sends nothing for an empty selection", () => {
    expect(projectBatchItems([], STATUS)).toEqual([]);
  });

  it("leaves a field the reader did not touch out of the patch", () => {
    const patch = projectPatch(STATUS);

    expect(Object.keys(patch)).toEqual(["status"]);
    expect("deadline" in patch).toBe(false);
  });

  it("sends the deadline as the day form", () => {
    expect(projectPatch({ deadline: { kind: "date", value: "2026-12-08" } })).toEqual({
      deadline: "2026-12-08",
    });
  });

  it("clears the deadline with an explicit null", () => {
    expect(projectPatch({ deadline: { kind: "date", value: null } })).toEqual({ deadline: null });
  });

  it("never sends a clear_* key", () => {
    const patch = projectPatch({ deadline: { kind: "date", value: null } });

    for (const key of Object.keys(patch)) {
      expect(key.startsWith("clear_")).toBe(false);
    }
  });

  it("sets the status and the deadline in one patch", () => {
    const patch = projectPatch({
      status: { kind: "status", value: "in-progress" },
      deadline: { kind: "date", value: "2026-12-08" },
    });

    expect(patch).toEqual({ status: "in-progress", deadline: "2026-12-08" });
  });
});

/**
 * The action set of the projects.
 *
 * The projects page has no delete: there is no batch delete route
 * for the projects.
 */
describe("the project action set", () => {
  const actions = projectActions();

  it("offers the status and the deadline", () => {
    expect(actions.map((action) => action.id)).toEqual(["status", "deadline"]);
  });

  it("offers no delete", () => {
    expect(actions.some((action) => action.type === "delete")).toBe(false);
  });

  it("makes the status fast", () => {
    const status = actions.find((action) => action.id === "status");

    expect(status?.type !== "delete" && status?.fast).toBe(true);
  });

  it("gives every field a hint of its own", () => {
    for (const action of actions) {
      if (action.type === "delete") continue;
      for (const field of action.fields) {
        expect(field.hint, `${field.id} has no hint`).toBeTruthy();
      }
    }
  });
});
