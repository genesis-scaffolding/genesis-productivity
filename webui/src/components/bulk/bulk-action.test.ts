import { describe, expect, it } from "vitest";

import { bulkDraftsHaveError, bulkPayload } from "./bulk-action";

/**
 * The pure helpers of the contract.
 *
 * They turn the drafts of the form into the payload of the request,
 * and they say when the reader has to fix something.
 */
describe("the payload of the drafts", () => {
  it("carries the fields the reader touched", () => {
    const payload = bulkPayload({
      status: { kind: "set", value: { kind: "status", value: "completed" } },
    });

    expect(payload).toEqual({ status: { kind: "status", value: "completed" } });
  });

  it("leaves the untouched fields out: they keep their value", () => {
    const payload = bulkPayload({
      status: { kind: "untouched" },
      deadline: { kind: "set", value: { kind: "date", value: null } },
    });

    expect(Object.keys(payload)).toEqual(["deadline"]);
  });

  it("leaves the invalid fields out: they are never sent", () => {
    const payload = bulkPayload({
      deadline: { kind: "invalid", error: "not a date" },
    });

    expect(payload).toEqual({});
  });

  it("tells a clear from a value", () => {
    const payload = bulkPayload({
      project: { kind: "set", value: { kind: "project", value: null } },
    });

    expect(payload.project).toEqual({ kind: "project", value: null });
  });
});

describe("the error of the drafts", () => {
  it("is false when every draft is fine", () => {
    expect(
      bulkDraftsHaveError({
        status: { kind: "untouched" },
        deadline: { kind: "set", value: { kind: "date", value: "2026-12-08" } },
      }),
    ).toBe(false);
  });

  it("is true when one draft carries a value the reader has to fix", () => {
    expect(
      bulkDraftsHaveError({
        status: { kind: "untouched" },
        deadline: { kind: "invalid", error: "not a date" },
      }),
    ).toBe(true);
  });
});
