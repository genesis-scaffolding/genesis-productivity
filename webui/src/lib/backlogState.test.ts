import { describe, expect, it } from "vitest";

import {
  BACKLOG_STATE_TAG_PREFIX,
  backlogStateTag,
  currentBacklogState,
  stateFromBacklogTag,
  tagsAfterStateChoice,
} from "./backlogState";

/**
 * The backlog-state tag of a task.
 *
 * The state is one of the task's tags, written as `state:<state>`.
 * The select is a single choice: choosing a state replaces the
 * previous state tag and leaves the free-form tags alone.
 */
describe("the backlog-state tag", () => {
  it("writes a state as a prefixed tag", () => {
    expect(backlogStateTag("doing")).toBe("state:doing");
  });

  it("reads a state back from its tag", () => {
    expect(stateFromBacklogTag("state:doing")).toBe("doing");
    expect(stateFromBacklogTag("doing")).toBeNull();
    expect(stateFromBacklogTag("state:")).toBeNull();
  });

  it("carries no state when the task has no state tag", () => {
    expect(currentBacklogState(["se", "ready"])).toBeNull();
    expect(currentBacklogState([])).toBeNull();
  });

  it("carries the state when the task has a state tag", () => {
    expect(currentBacklogState(["se", "state:doing"])).toBe("doing");
  });

  it("choosing a state replaces the previous state tag", () => {
    expect(tagsAfterStateChoice(["se", "state:idea"], "doing")).toEqual(["se", "state:doing"]);
  });

  it("choosing a state adds the tag when there was none", () => {
    expect(tagsAfterStateChoice(["se"], "idea")).toEqual(["se", "state:idea"]);
  });

  it("choosing no state clears the state tag and keeps the rest", () => {
    expect(tagsAfterStateChoice(["se", "state:doing"], null)).toEqual(["se"]);
  });

  it("keeps every free-form tag", () => {
    const tags = ["se", "in-review", "needs-triage"];
    expect(tagsAfterStateChoice(tags, "done")).toEqual([...tags, `${BACKLOG_STATE_TAG_PREFIX}done`]);
  });
});
