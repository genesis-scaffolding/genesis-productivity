import { describe, expect, it } from "vitest";

import { DEFAULT_FOCUS_DURATIONS } from "@/lib/focus-quick-starts";

import {
  ADD_TASK_ACTION_ID,
  CUSTOM_SESSION_ACTION_ID,
  MAX_QUICK_ACTIONS,
  NEW_JOURNAL_ACTION_ID,
  addQuickAction,
  defaultQuickActionIds,
  isSessionAction,
  moveQuickAction,
  quickActionCatalogue,
  quickActionIds,
  quickActionKindLabel,
  quickActionValue,
  removeQuickAction,
} from "./quick-actions";

/**
 * The quick actions of the phone's tray.
 *
 * The list is the account's own, and the vocabulary lives here: the
 * catalogue of what can be chosen, the app's own list, the parse of
 * the stored value, the cap, and the order and membership helpers
 * the settings tab drives.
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

  it("groups the catalogue by kind", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(catalogue.find((action) => action.id === "add-task")?.kind).toBe("create");
    expect(catalogue.find((action) => action.id === "new-journal")?.kind).toBe("journal");
    expect(catalogue.find((action) => action.id === "custom-session")?.kind).toBe("session");
    expect(catalogue.find((action) => action.id === "work")?.kind).toBe("session");
    expect(quickActionKindLabel("create")).toBe("Create");
    expect(quickActionKindLabel("journal")).toBe("Journal");
    expect(quickActionKindLabel("session")).toBe("Sessions");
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

describe("the order and membership helpers", () => {
  it("moves a token up", () => {
    expect(moveQuickAction(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
  });

  it("moves a token down", () => {
    expect(moveQuickAction(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
  });

  it("keeps the rest of the order when moving", () => {
    expect(moveQuickAction(["a", "b", "c", "d"], "c", -1)).toEqual(["a", "c", "b", "d"]);
  });

  it("does nothing when moving the first token up", () => {
    expect(moveQuickAction(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
  });

  it("does nothing when moving the last token down", () => {
    expect(moveQuickAction(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
  });

  it("does nothing for an unknown token", () => {
    expect(moveQuickAction(["a", "b"], "z", -1)).toEqual(["a", "b"]);
  });

  it("appends an added token", () => {
    expect(addQuickAction(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  });

  it("does not add a token that is already there", () => {
    expect(addQuickAction(["a", "b"], "a")).toEqual(["a", "b"]);
  });

  it("does not grow a list at the cap", () => {
    const full = Array.from({ length: MAX_QUICK_ACTIONS }, (_, index) => `a${index}`);

    expect(addQuickAction(full, "new")).toEqual(full);
  });

  it("removes a token and keeps the order of the rest", () => {
    expect(removeQuickAction(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("removes nothing for an unknown token", () => {
    expect(removeQuickAction(["a", "b"], "z")).toEqual(["a", "b"]);
  });
});
