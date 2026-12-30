/**
 * The settings page's tabs.
 *
 * The page is a set of category tabs, and the categories are the
 * sections the configuration document already has (ADR-047). The
 * registry below is the one place that says which tab owns which
 * section, so the page does not grow a line of code for a new
 * setting.
 *
 * The tab is URL state (`?tab=`), so a tab is linkable and the back
 * button works. The first tab is the default and drops the parameter,
 * and a tab that is not in the registry falls back to the first one:
 * the URL is the reader's state, and a hand-edited URL must not break
 * the page.
 *
 * The module is pure: no React, no fetch. It is a leaf, and it is
 * unit tested without the DOM.
 */

/** The id of a settings tab. */
export type SettingsTabId =
  | "general"
  | "notifications"
  | "focus"
  | "tasks"
  | "quick-actions"
  | "setup"
  | "data";

/** One tab of the settings page. */
export interface SettingsTab {
  /** The id in the query string. */
  id: SettingsTabId;
  /** The name on the tab. */
  label: string;
  /** The document sections the tab owns. */
  sections: string[];
}

/**
 * The tabs, in the order they are shown.
 *
 * The Data tab owns no section: it holds the backup tools, which the
 * page draws itself.
 */
export const SETTINGS_TABS: ReadonlyArray<SettingsTab> = [
  { id: "general", label: "General", sections: ["game"] },
  { id: "notifications", label: "Notifications", sections: ["ntfy"] },
  { id: "focus", label: "Focus", sections: ["focus", "session_types"] },
  { id: "tasks", label: "Tasks", sections: ["recurrence"] },
  { id: "quick-actions", label: "Quick actions", sections: ["quick_actions"] },
  { id: "setup", label: "Setup", sections: ["onboarding"] },
  { id: "data", label: "Data", sections: [] },
];

/** The tab the page opens on, and the one an unknown tab falls back to. */
export const DEFAULT_SETTINGS_TAB: SettingsTabId = "general";

/**
 * The tab a value of the query string names.
 *
 * An unknown value falls back to the first tab: a bookmark to a tab
 * that is gone lands on the page, not on an error.
 */
export function settingsTabFromValue(value: string | null | undefined): SettingsTabId {
  const found = SETTINGS_TABS.find((tab) => tab.id === value);
  return found ? found.id : DEFAULT_SETTINGS_TAB;
}

/** The tab of a query string. */
export function settingsTabFromSearchParams(params: URLSearchParams): SettingsTabId {
  return settingsTabFromValue(params.get("tab"));
}

/** The sections a tab owns. */
export function tabSections(tab: SettingsTabId): string[] {
  return SETTINGS_TABS.find((entry) => entry.id === tab)?.sections ?? [];
}

/** Every section a tab owns. */
export function ownedSections(): string[] {
  return SETTINGS_TABS.flatMap((tab) => tab.sections);
}

/**
 * The sections of the document that no tab owns.
 *
 * A section no tab owns lands in the "Other settings" group of the
 * General tab, so a new section in the API is never a setting the
 * reader cannot reach.
 */
export function unownedSections(sections: ReadonlyArray<string>): string[] {
  const owned = ownedSections();
  return sections.filter((section) => !owned.includes(section));
}
