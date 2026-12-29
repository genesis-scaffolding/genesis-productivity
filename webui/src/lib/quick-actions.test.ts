import { describe, expect, it } from "vitest";

import { DEFAULT_FOCUS_DURATIONS } from "@/lib/focus-quick-starts";

import {
  MAX_QUICK_ACTIONS,
  addQuickAction,
  defaultQuickActionTokens,
  migrateQuickActionToken,
  moveQuickAction,
  parseQuickActionToken,
  quickActionCatalogue,
  quickActionToken,
  quickActionTokens,
  quickActionValue,
  removeQuickAction,
} from "./quick-actions";

/**
 * The quick actions of the phone's tray.
 *
 * A menu item is a reference: a kind and the kind's parameter,
 * stored as one token, `kind[:ref]` (ADR-057). The list is the
 * account's own, and the vocabulary lives here: the grammar, the
 * migration of the bare ids, the catalogue of what can be chosen,
 * the app's own list, the cap, and the order and membership helpers
 * the settings tab drives.
 */
describe("the token grammar", () => {
  it("parses a bare kind", () => {
    expect(parseQuickActionToken("task")).toEqual({ kind: "task", ref: null });
    expect(parseQuickActionToken("project")).toEqual({ kind: "project", ref: null });
    expect(parseQuickActionToken("contact")).toEqual({ kind: "contact", ref: null });
    expect(parseQuickActionToken("session-dialog")).toEqual({ kind: "session-dialog", ref: null });
  });

  it("parses a kind and a reference", () => {
    expect(parseQuickActionToken("journal:misc")).toEqual({ kind: "journal", ref: "misc" });
    expect(parseQuickActionToken("journal:daily")).toEqual({ kind: "journal", ref: "daily" });
    expect(parseQuickActionToken("session:work")).toEqual({ kind: "session", ref: "work" });
    expect(parseQuickActionToken("session:custom-reading-books")).toEqual({
      kind: "session",
      ref: "custom-reading-books",
    });
  });

  it("drops a token that is not a token", () => {
    expect(parseQuickActionToken("")).toBeNull();
    expect(parseQuickActionToken("nonsense")).toBeNull();
    expect(parseQuickActionToken("add-task")).toBeNull();
    expect(parseQuickActionToken("Add-Task")).toBeNull();
    expect(parseQuickActionToken("add task")).toBeNull();
    expect(parseQuickActionToken("add.task")).toBeNull();
    expect(parseQuickActionToken(":work")).toBeNull();
    expect(parseQuickActionToken("session:")).toBeNull();
    expect(parseQuickActionToken("task:extra")).toBeNull();
    expect(parseQuickActionToken("journal:")).toBeNull();
  });

  it("writes the token back", () => {
    expect(quickActionToken("task", null)).toBe("task");
    expect(quickActionToken("session", "work")).toBe("session:work");
    expect(quickActionToken("journal", "daily")).toBe("journal:daily");
  });
});

describe("the migration of the bare ids", () => {
  it("maps each legacy id to its token", () => {
    expect(migrateQuickActionToken("add-task")).toBe("task");
    expect(migrateQuickActionToken("new-journal")).toBe("journal:misc");
    expect(migrateQuickActionToken("custom-session")).toBe("session-dialog");
    expect(migrateQuickActionToken("work")).toBe("session:work");
    expect(migrateQuickActionToken("short-break")).toBe("session:short-break");
    expect(migrateQuickActionToken("long-break")).toBe("session:long-break");
    expect(migrateQuickActionToken("workout")).toBe("session:workout");
    expect(migrateQuickActionToken("play")).toBe("session:play");
    expect(migrateQuickActionToken("sleep")).toBe("session:sleep");
  });

  it("keeps a token that is already a token", () => {
    expect(migrateQuickActionToken("task")).toBe("task");
    expect(migrateQuickActionToken("session:work")).toBe("session:work");
    expect(migrateQuickActionToken("journal:daily")).toBe("journal:daily");
  });

  it("drops an unknown legacy id", () => {
    expect(migrateQuickActionToken("nonsense")).toBeNull();
    expect(migrateQuickActionToken("")).toBeNull();
  });
});

describe("the catalogue", () => {
  it("offers the fixed actions and the six session types", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(catalogue.map((action) => action.token)).toEqual([
      "task",
      "journal:misc",
      "journal:daily",
      "journal:weekly",
      "journal:monthly",
      "journal:yearly",
      "project",
      "contact",
      "session-dialog",
      "session:work",
      "session:short-break",
      "session:long-break",
      "session:workout",
      "session:play",
      "session:sleep",
    ]);
  });

  it("groups the catalogue by kind", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(catalogue.find((action) => action.token === "task")?.kind).toBe("task");
    expect(catalogue.find((action) => action.token === "journal:daily")?.kind).toBe("journal");
    expect(catalogue.find((action) => action.token === "project")?.kind).toBe("project");
    expect(catalogue.find((action) => action.token === "contact")?.kind).toBe("contact");
    expect(catalogue.find((action) => action.token === "session-dialog")?.kind).toBe("session-dialog");
    expect(catalogue.find((action) => action.token === "session:work")?.kind).toBe("session");
  });

  it("keeps the session items on the session types", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    const work = catalogue.find((action) => action.token === "session:work");
    expect(work?.sessionType?.id).toBe("work");
    expect(work?.sessionType?.label).toBe("Work");
    expect(work?.sessionType?.durationMinutes).toBe(25);
    // The account's own types land in the catalogue too.
    const withCustom = quickActionCatalogue(
      DEFAULT_FOCUS_DURATIONS,
      JSON.stringify([
        {
          id: "custom-reading-books",
          label: "Reading books",
          mode: "countdown",
          duration_minutes: 30,
          category: "learning",
          icon: "book-open",
        },
      ]),
    );
    expect(withCustom.map((action) => action.token)).toContain("session:custom-reading-books");
  });

  it("says which items start a session, by the kind", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    for (const action of catalogue) {
      expect(action.session).toBe(action.kind === "session");
    }
  });

  it("keeps the app's own list at add a task and the six session types", () => {
    expect(defaultQuickActionTokens(DEFAULT_FOCUS_DURATIONS)).toEqual([
      "task",
      "session:work",
      "session:short-break",
      "session:long-break",
      "session:workout",
      "session:play",
      "session:sleep",
    ]);
  });

  it("caps the list at the length of the app's own list", () => {
    expect(MAX_QUICK_ACTIONS).toBe(7);
    expect(MAX_QUICK_ACTIONS).toBe(defaultQuickActionTokens().length);
  });
});

describe("the stored list", () => {
  it("gives the app's own list when nothing is stored", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens(null, catalogue)).toEqual(defaultQuickActionTokens());
    expect(quickActionTokens(undefined, catalogue)).toEqual(defaultQuickActionTokens());
  });

  it("reads the stored list", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens("task,journal:misc", catalogue)).toEqual(["task", "journal:misc"]);
  });

  it("migrates a bare id on the read side", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens("add-task,new-journal,work", catalogue)).toEqual([
      "task",
      "journal:misc",
      "session:work",
    ]);
  });

  it("drops a token it does not know", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens("task,nonsense", catalogue)).toEqual(["task"]);
  });

  it("drops a repeated token", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens("task,task,session:work", catalogue)).toEqual([
      "task",
      "session:work",
    ]);
  });

  it("drops a reference to a session type that is gone", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens("session:custom-gone,task", catalogue)).toEqual(["task"]);
  });

  it("reads an empty list as nothing chosen", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    expect(quickActionTokens("", catalogue)).toEqual([]);
  });

  it("cuts a list that is longer than the cap", () => {
    const catalogue = quickActionCatalogue(DEFAULT_FOCUS_DURATIONS);

    const chosen = quickActionTokens(
      "task,journal:misc,journal:daily,project,contact,session-dialog,session:work,session:play",
      catalogue,
    );

    expect(chosen).toHaveLength(MAX_QUICK_ACTIONS);
  });

  it("writes the list back as one string", () => {
    expect(quickActionValue(["task", "session:work"])).toBe("task,session:work");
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
