import { describe, expect, it } from "vitest";

import {
  bulkDateFields,
  buildAssignProjectItems,
  buildDateItems,
  buildDeleteBody,
  buildStatusItems,
  buildUnassignProjectItems,
  emptyBulkDateDrafts,
  parseBulkDateDraft,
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

/**
 * The bulk date payloads.
 *
 * The three date fields are independent, and each of them has three
 * states: untouched (the key is absent from the body), set (the key
 * carries a value) and cleared (the key carries an explicit `null`).
 */
describe("the bulk date payloads", () => {
  it("sends one item per selected task, with only the touched fields", () => {
    const items = buildDateItems(["t-1", "t-2"], {
      assigned: { kind: "set", value: "2026-12-08" },
    });

    expect(items).toEqual([
      { uid: "t-1", assigned_date: "2026-12-08" },
      { uid: "t-2", assigned_date: "2026-12-08" },
    ]);
  });

  it("leaves a field the user did not touch out of the body", () => {
    const items = buildDateItems(["t-1"], {
      assigned: { kind: "set", value: "2026-12-08" },
    });

    expect(Object.keys(items[0] as object)).toEqual(["uid", "assigned_date"]);
    expect("hard_deadline_date" in (items[0] as object)).toBe(false);
    expect("scheduled_start" in (items[0] as object)).toBe(false);
  });

  it("clears a field with an explicit null", () => {
    const items = buildDateItems(["t-1"], {
      deadline: { kind: "cleared" },
    });

    expect(items).toEqual([{ uid: "t-1", hard_deadline_date: null }]);
  });

  it("never sends a clear_* key", () => {
    const items = buildDateItems(["t-1"], {
      assigned: { kind: "set", value: "2026-12-08" },
      deadline: { kind: "cleared" },
      scheduled: { kind: "cleared" },
    });

    for (const item of items) {
      for (const key of Object.keys(item)) {
        expect(key.startsWith("clear_")).toBe(false);
      }
    }
  });

  it("sets one field and clears another in one request", () => {
    const items = buildDateItems(["t-1", "t-2"], {
      assigned: { kind: "set", value: "2026-12-08" },
      deadline: { kind: "cleared" },
    });

    expect(items).toEqual([
      { uid: "t-1", assigned_date: "2026-12-08", hard_deadline_date: null },
      { uid: "t-2", assigned_date: "2026-12-08", hard_deadline_date: null },
    ]);
  });

  it("sends the deadline as the day form, never as hard_deadline", () => {
    const items = buildDateItems(["t-1"], {
      deadline: { kind: "set", value: "2026-12-08" },
    });

    expect(items[0]).toEqual({ uid: "t-1", hard_deadline_date: "2026-12-08" });
    expect("hard_deadline" in (items[0] as object)).toBe(false);
  });

  it("reads the days and the local datetime with the shared parser", () => {
    expect(parseBulkDateDraft("assigned", "2026-12-08")).toEqual({
      raw: "2026-12-08",
      touched: true,
      value: "2026-12-08",
    });

    // The scheduled start is a local datetime in, a UTC instant out.
    const scheduled = parseBulkDateDraft("scheduled", "2026-12-08T09:30");
    expect(scheduled.value).toBe(new Date(2026, 11, 8, 9, 30).toISOString());
  });

  it("refuses a value that is not a date", () => {
    const draft = parseBulkDateDraft("assigned", "the eighth of December");
    expect(draft.error).toBeDefined();
    expect(draft.value).toBeUndefined();
  });

  it("turns the drafts into the three states", () => {
    const drafts = {
      ...emptyBulkDateDrafts(),
      assigned: parseBulkDateDraft("assigned", "2026-12-08"),
      deadline: { raw: "", touched: true },
    };

    expect(bulkDateFields(drafts)).toEqual({
      assigned: { kind: "set", value: "2026-12-08" },
      deadline: { kind: "cleared" },
    });
  });

  it("leaves an untouched field out of the states", () => {
    expect(bulkDateFields(emptyBulkDateDrafts())).toEqual({});
  });
});
