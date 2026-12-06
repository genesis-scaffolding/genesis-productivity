/**
 * The journal's vocabulary.
 *
 * The entry types are the API's wire values
 * (`src/genesis/journal/facade.py`), the labels are what the browser
 * shows.
 *
 * A pure module: no React, no provider.
 */

/** The journal entry types. */
export const JOURNAL_ENTRY_TYPES = [
  "daily",
  "briefing",
  "weekly",
  "monthly",
  "yearly",
  "project",
  "task",
  "misc",
] as const;

export type JournalEntryType = (typeof JOURNAL_ENTRY_TYPES)[number];

/**
 * The types that own a period.
 *
 * These are the five entries the "Today" row opens or creates. The
 * period anchor is the API's rule (`GET
 * /api/v1/productivity/journals/period`), not the browser's: the day
 * for a daily or a briefing entry, the Monday for a weekly one, the
 * first of the month for a monthly one and January 1 for a yearly one.
 */
export const PERIODIC_JOURNAL_TYPES = ["daily", "briefing", "weekly", "monthly", "yearly"] as const;

export type PeriodicJournalType = (typeof PERIODIC_JOURNAL_TYPES)[number];

const TYPE_LABELS: Record<string, string> = {
  daily: "Daily",
  briefing: "Briefing",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
  project: "Project",
  task: "Task",
  misc: "Misc",
};

/** The label of a type. An unknown type is shown as it is. */
export function journalTypeLabel(type: string | null | undefined): string {
  if (!type) return "None";
  return TYPE_LABELS[type] ?? type;
}

/** True when the type is one of the eight the API knows. */
export function isJournalEntryType(value: string): value is JournalEntryType {
  return (JOURNAL_ENTRY_TYPES as readonly string[]).includes(value);
}
