import { describe, expect, it } from "vitest";

import { projectPills, splitProjectName } from "./project";

/**
 * The project pills.
 *
 * The tags first, the backlog type after them. An un-migrated
 * project with a name prefix falls back to the prefix pill.
 */
describe("the project pills", () => {
  it("splits a legacy name prefix off the label", () => {
    expect(splitProjectName("[genesis] Genesis Productivity")).toEqual({
      prefix: "genesis",
      label: "Genesis Productivity",
    });
    expect(splitProjectName("No prefix")).toEqual({ prefix: "", label: "No prefix" });
  });

  it("shows the tags of a project", () => {
    expect(projectPills({ name: "Project", tags: ["se", "backlog"], backlog: null })).toEqual([
      "se",
      "backlog",
    ]);
  });

  it("shows the backlog type after the tags", () => {
    expect(projectPills({ name: "Project", tags: [], backlog: { type: "se" } })).toEqual(["se"]);
  });

  it("falls back to the legacy name prefix", () => {
    expect(projectPills({ name: "[genesis] Project", tags: [], backlog: null })).toEqual(["genesis"]);
  });

  it("shows nothing for a plain project", () => {
    expect(projectPills({ name: "Project", tags: [], backlog: null })).toEqual([]);
  });
});
