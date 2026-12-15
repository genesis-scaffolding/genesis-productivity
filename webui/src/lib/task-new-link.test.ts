import { describe, expect, it } from "vitest";

import { newTaskHref } from "./task-new-link";

/**
 * The URL of the add task page.
 *
 * The href is the contract between the button, the panel and the
 * page: all three read the same parameters, so the URL is compared
 * here as a whole.
 */

describe("the add task link", () => {
  it("carries the project, the assigned day, the scheduled moment and the way back", () => {
    const href = newTaskHref("/calendar?week=2026-12-14", {
      projectId: "p-1",
      assignedDate: "2026-12-18",
      scheduledStart: "2026-12-18T09:00",
    });

    expect(href).toBe(
      "/tasks/new?project=p-1&assigned=2026-12-18&scheduled=2026-12-18T09%3A00&returnTo=%2Fcalendar%3Fweek%3D2026-12-14",
    );
  });

  it("leaves out the defaults that are not set", () => {
    expect(newTaskHref("/tasks")).toBe("/tasks/new?returnTo=%2Ftasks");
    expect(newTaskHref("/tasks", { projectId: "p-1" })).toBe(
      "/tasks/new?project=p-1&returnTo=%2Ftasks",
    );
    expect(newTaskHref("/tasks", { assignedDate: "2026-12-18" })).toBe(
      "/tasks/new?assigned=2026-12-18&returnTo=%2Ftasks",
    );
  });
});
