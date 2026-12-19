import { describe, expect, it } from "vitest";

import { backLinkLabel, isSafeInternalPath, safeInternalPath, taskDetailHref } from "./navigation";

/**
 * The navigation safety.
 *
 * A path from the URL is user input. `//evil.com` is a
 * protocol-relative URL: the browser leaves this origin with it.
 */
describe("the internal path check", () => {
  it("accepts a path of this origin", () => {
    expect(isSafeInternalPath("/tasks")).toBe(true);
    expect(isSafeInternalPath("/tasks?status=open&page=2")).toBe(true);
    expect(isSafeInternalPath("/")).toBe(true);
  });

  it("rejects a protocol-relative URL", () => {
    expect(isSafeInternalPath("//evil.com")).toBe(false);
    expect(isSafeInternalPath("//evil.com/path")).toBe(false);
  });

  it("rejects the backslash spelling of a protocol-relative URL", () => {
    expect(isSafeInternalPath("/\\evil.com")).toBe(false);
  });

  it("rejects a value that is not a path", () => {
    expect(isSafeInternalPath("https://evil.com")).toBe(false);
    expect(isSafeInternalPath("evil.com")).toBe(false);
    expect(isSafeInternalPath("")).toBe(false);
    expect(isSafeInternalPath(null)).toBe(false);
    expect(isSafeInternalPath(undefined)).toBe(false);
  });

  it("rejects a path with a control character", () => {
    expect(isSafeInternalPath("/tasks\n//evil.com")).toBe(false);
    expect(isSafeInternalPath("/tasks\r")).toBe(false);
  });

  it("falls back to the caller's own path", () => {
    expect(safeInternalPath("//evil.com", "/tasks")).toBe("/tasks");
    expect(safeInternalPath(null, "/tasks")).toBe("/tasks");
    expect(safeInternalPath("/journal?page=2", "/tasks")).toBe("/journal?page=2");
  });
});

/**
 * The href of a task's own page.
 *
 * The way back travels in the href, so the link out of a list can
 * carry the list it came from.
 */
describe("the href of a task's own page", () => {
  it("carries the way back", () => {
    expect(taskDetailHref("t-1", "/calendar?week=2026-09-07&day=2026-09-09")).toBe(
      "/tasks/t-1?returnTo=%2Fcalendar%3Fweek%3D2026-09-07%26day%3D2026-09-09",
    );
  });

  it("escapes a uid that needs it", () => {
    expect(taskDetailHref("t 1/2", "/tasks")).toBe("/tasks/t%201%2F2?returnTo=%2Ftasks");
  });
});

/**
 * The words for a back link.
 *
 * A back link says where it takes you. The person is deciding where
 * to land, and the name of the place is the decision.
 */
describe("the words for a back link", () => {
  it("names the list", () => {
    expect(backLinkLabel("/tasks")).toBe("the tasks");
    expect(backLinkLabel("/tasks?status=needs-action")).toBe("the tasks");
    expect(backLinkLabel("/journal")).toBe("the journal");
    expect(backLinkLabel("/calendar")).toBe("the calendar");
  });

  it("names the one thing", () => {
    expect(backLinkLabel("/tasks/t-1")).toBe("the task");
    expect(backLinkLabel("/projects/p-1")).toBe("the project");
    expect(backLinkLabel("/projects/p-1/edit")).toBe("the project");
  });

  it("names Today", () => {
    expect(backLinkLabel("/")).toBe("Today");
    expect(backLinkLabel("/?status=needs-action")).toBe("Today");
  });

  it("falls back to back for a place it does not know", () => {
    expect(backLinkLabel("/somewhere/new")).toBe("back");
  });
});
