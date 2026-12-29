import { describe, expect, it } from "vitest";

import { DEFAULT_FOCUS_DURATIONS } from "@/lib/focus-quick-starts";

import {
  ADD_TASK_ACTION_ID,
  CUSTOM_SESSION_ACTION_ID,
  MAX_QUICK_ACTIONS,
  NEW_JOURNAL_ACTION_ID,
  defaultQuickActionIds,
  isSessionAction,
  quickActionCatalogue,
  quickActionIds,
  quickActionValue,
} from "./quick-actions";

/**
 * The quick actions of the phone's tray.
 *
 * The list is the account's own, and the vocabulary lives here: the
 * catalogue of what can be chosen, the app's own list, the parse of
 * the stored value and the cap.
 */
describe("the quick actions", () => {
  it("offers the three fixed actions and the six quick starts", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(catalogue.map((action) => action.id)).toEqual([
      "add-task",
      "new-journal",
      "custom-session",
      "work",
      "short-break",
      "long-break",
      "workout",
      "play",
      "sleep",
    ]);
  });

  it("keeps the app's own list at add a task and the quick starts", () => {
    expect(defaultQuickActionIds()).toEqual([
      "add-task",
      "work",
      "short-break",
      "long-break",
      "workout",
      "play",
      "sleep",
    ]);
  });

  it("caps the list at the length of the app's own list", () => {
    expect(MAX_QUICK_ACTIONS).toBe(7);
    expect(MAX_QUICK_ACTIONS).toBe(defaultQuickActionIds().length);
  });

  it("says which actions start a session", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(isSessionAction(ADD_TASK_ACTION_ID)).toBe(false);
    expect(isSessionAction(NEW_JOURNAL_ACTION_ID)).toBe(false);
    expect(isSessionAction(CUSTOM_SESSION_ACTION_ID)).toBe(true);
    for (const quickStart of ["work", "short-break", "long-break", "workout", "play", "sleep"]) {
      expect(isSessionAction(quickStart)).toBe(true);
    }
    // The action itself says the same thing.
    expect(catalogue.find((action) => action.id === "work")?.session).toBe(true);
    expect(catalogue.find((action) => action.id === "add-task")?.session).toBe(false);
  });

  it("gives the app's own list when nothing is stored", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionIds(null, catalogue)).toEqual(defaultQuickActionIds());
    expect(quickActionIds(undefined, catalogue)).toEqual(defaultQuickActionIds());
  });

  it("reads the stored list", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionIds("add-task,new-journal", catalogue)).toEqual([
      "add-task",
      "new-journal",
    ]);
  });

  it("drops an id it does not know", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionIds("add-task,nonsense", catalogue)).toEqual(["add-task"]);
  });

  it("drops a repeated id", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionIds("add-task,add-task,work", catalogue)).toEqual(["add-task", "work"]);
  });

  it("reads an empty list as nothing chosen", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionIds("", catalogue)).toEqual([]);
  });

  it("cuts a list that is longer than the cap", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    const chosen = quickActionIds("add-task,new-journal,custom-session,work,sleep,play,workout", catalogue);

    expect(chosen).toHaveLength(MAX_QUICK_ACTIONS);
  });

  it("writes the list back as one string", () => {
    expect(quickActionValue(["add-task", "work"])).toBe("add-task,work");
    expect(quickActionValue([])).toBe("");
  });
});
