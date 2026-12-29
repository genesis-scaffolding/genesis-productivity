import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS_TAB,
  SETTINGS_TABS,
  ownedSections,
  settingsTabFromSearchParams,
  settingsTabFromValue,
  tabSections,
  unownedSections,
} from "./settings";

/**
 * The settings page's tabs.
 *
 * The tab is URL state, the first tab is the default, and a tab that
 * is not in the registry falls back to the first one.
 */
describe("the settings tabs", () => {
  it("has seven tabs in a fixed order", () => {
    expect(SETTINGS_TABS.map((tab) => tab.id)).toEqual([
      "general",
      "notifications",
      "focus",
      "tasks",
      "quick-actions",
      "setup",
      "data",
    ]);
    expect(SETTINGS_TABS.map((tab) => tab.label)).toEqual([
      "General",
      "Notifications",
      "Focus",
      "Tasks",
      "Quick actions",
      "Setup",
      "Data",
    ]);
  });

  it("reads the tab out of the query string", () => {
    expect(settingsTabFromValue("focus")).toBe("focus");
    expect(settingsTabFromSearchParams(new URLSearchParams("tab=focus"))).toBe("focus");
  });

  it("falls back to the first tab", () => {
    expect(settingsTabFromValue(null)).toBe(DEFAULT_SETTINGS_TAB);
    expect(settingsTabFromValue("")).toBe(DEFAULT_SETTINGS_TAB);
    // The old links of the page: they land on the first tab.
    expect(settingsTabFromValue("config")).toBe(DEFAULT_SETTINGS_TAB);
    expect(settingsTabFromValue("backup")).toBe(DEFAULT_SETTINGS_TAB);
    expect(settingsTabFromSearchParams(new URLSearchParams("tab=nonsense"))).toBe(
      DEFAULT_SETTINGS_TAB,
    );
  });

  it("owns a section in one tab only", () => {
    const owned = ownedSections();
    expect(new Set(owned).size).toBe(owned.length);
    expect(tabSections("focus")).toEqual(["focus", "session_types"]);
    expect(tabSections("quick-actions")).toEqual(["quick_actions"]);
    expect(tabSections("data")).toEqual([]);
  });

  it("leaves a section no tab owns to the other settings", () => {
    expect(unownedSections(["ntfy", "focus", "brandnew"])).toEqual(["brandnew"]);
    expect(unownedSections(["ntfy", "focus", "game", "recurrence", "onboarding"])).toEqual([]);
    expect(unownedSections(["ntfy", "focus", "game", "recurrence", "onboarding", "quick_actions"])).toEqual([]);
  });
});
