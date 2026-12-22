import { describe, expect, it } from "vitest";

import type { BulkPayload } from "@/components/bulk/bulk-action";
import { summarizeBatch, taskActions, taskBatchItems, taskPatch } from "./task-bulk";

/**
 * The bulk payloads of the tasks.
 *
 * The builders are pure functions, so the shape of the request is
 * pinned without a browser.
 */

/** A payload with the status set. */
const STATUS: BulkPayload = { status: { kind: "status", value: "completed" } };

describe("the task bulk payloads", () => {
  it("sends one item per selected task", () => {
    const items = taskBatchItems(["t-1", "t-2"], STATUS);

    expect(items).toEqual([
      { uid: "t-1", status: "completed" },
      { uid: "t-2", status: "completed" },
    ]);
  });

  it("sends nothing for an empty selection", () => {
    expect(taskBatchItems([], STATUS)).toEqual([]);
  });

  it("leaves a field the reader did not touch out of the patch", () => {
    const patch = taskPatch(STATUS);

    expect(Object.keys(patch)).toEqual(["status"]);
    expect("project_id" in patch).toBe(false);
    expect("assigned_date" in patch).toBe(false);
    expect("hard_deadline_date" in patch).toBe(false);
    expect("scheduled_start" in patch).toBe(false);
  });

  it("never sends a clear_* key", () => {
    const patch = taskPatch({
      status: { kind: "status", value: "completed" },
      project: { kind: "project", value: null },
      deadline: { kind: "date", value: null },
      appointment: { kind: "appointment", value: null },
    });

    for (const key of Object.keys(patch)) {
      expect(key.startsWith("clear_")).toBe(false);
    }
  });

  it("unsets the project with an explicit null, not with an absent key", () => {
    const patch = taskPatch({ project: { kind: "project", value: null } });

    expect(patch).toEqual({ project_id: null });
  });

  it("assigns the project with its uid", () => {
    expect(taskPatch({ project: { kind: "project", value: "p-1" } })).toEqual({ project_id: "p-1" });
  });

  it("clears the deadline with an explicit null", () => {
    expect(taskPatch({ deadline: { kind: "date", value: null } })).toEqual({
      hard_deadline_date: null,
    });
  });

  it("sends the deadline as the day form, never as hard_deadline", () => {
    const patch = taskPatch({ deadline: { kind: "date", value: "2026-12-08" } });

    expect(patch).toEqual({ hard_deadline_date: "2026-12-08" });
    expect("hard_deadline" in patch).toBe(false);
  });

  it("sends the assigned date as the day form", () => {
    expect(taskPatch({ "assigned-date": { kind: "date", value: "2026-12-08" } })).toEqual({
      assigned_date: "2026-12-08",
    });
  });

  it("sends the appointment's start and its duration together", () => {
    const patch = taskPatch({
      appointment: {
        kind: "appointment",
        value: { start: "2026-12-08T09:30.000Z", durationMinutes: 30 },
      },
    });

    expect(patch).toEqual({
      scheduled_start: "2026-12-08T09:30.000Z",
      duration_minutes: 30,
    });
  });

  it("clears the appointment with two explicit nulls", () => {
    const patch = taskPatch({ appointment: { kind: "appointment", value: null } });

    expect(patch).toEqual({ scheduled_start: null, duration_minutes: null });
  });

  it("sets one field and clears another in one patch", () => {
    const patch = taskPatch({
      status: { kind: "status", value: "in-progress" },
      deadline: { kind: "date", value: null },
    });

    expect(patch).toEqual({ status: "in-progress", hard_deadline_date: null });
  });

  it("summarizes the outcome of a batch", () => {
    expect(summarizeBatch(10, 0)).toBe("10 applied");
    expect(summarizeBatch(8, 1)).toBe("8 applied, 1 failed");
  });
});

/**
 * The action set of the tasks.
 *
 * The set is data: the bar draws the descriptors and nothing else.
 */
describe("the task action set", () => {
  const actions = taskActions({ projects: [], count: 3, onDelete: () => true });

  it("offers the six actions of the tasks", () => {
    expect(actions.map((action) => action.id)).toEqual([
      "status",
      "project",
      "deadline",
      "assigned-date",
      "appointment",
      "delete",
    ]);
  });

  it("makes the status and the assigned date fast, and the rest slow", () => {
    const fast = actions.filter((action) => action.type !== "delete" && action.fast === true);

    expect(fast.map((action) => action.id)).toEqual(["status", "assigned-date"]);
  });

  it("never makes the project fast: an unset is one stray tap away", () => {
    const project = actions.find((action) => action.id === "project");

    expect(project?.type !== "delete" && project?.fast).toBeFalsy();
  });

  it("names the count in the delete button", () => {
    const remove = actions.find((action) => action.type === "delete");

    expect(remove?.label).toBe("Delete the 3 tasks");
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
