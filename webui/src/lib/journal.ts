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

/**
 * What a period points at: the entry that owns it, or the entry to write.
 *
 * The rule is the journals page's "New entry" drop-down, ported
 * into one resolver so the drop-down and the `?period=` parameter
 * cannot disagree (plan round 3, section 6.3): an entry in the
 * answer means "open it"; no entry means "write one, on the date
 * the answer names".
 */
export type JournalPeriodTarget =
  | { kind: "open"; uid: string }
  | { kind: "create"; type: PeriodicJournalType; date: string };

/**
 * The minimal shape of the period's answer the resolver reads.
 *
 * The leaf declares its own shape, the way
 * `lib/focus-quick-starts.ts` declares `ConfigFieldValue`: the
 * page passes the query's answer, and the resolver stays pure.
 * The entry's uid is optional because a hand-typed answer, or a
 * malformed one, may hold an entry without it; the resolver treats
 * it as no entry.
 */
export interface JournalPeriodAnswer {
  /** The date the period's anchor names, when the answer landed. */
  date?: string;
  /** The entry that owns the period, when there is one. */
  entry?: { uid?: string } | null;
}

/**
 * Resolve a period's answer into a target.
 *
 * An entry in the answer means "open it". No entry means "write
 * one, on the date the answer names", and an answer that has not
 * landed names today: the reader asked for the entry of the
 * current period, and the browser's today is the best the page has
 * before the answer arrives.
 */
export function journalPeriodTarget(
  type: PeriodicJournalType,
  period: JournalPeriodAnswer | undefined,
  today: string,
): JournalPeriodTarget {
  const entry = period?.entry;
  if (entry && typeof entry.uid === "string" && entry.uid !== "") {
    return { kind: "open", uid: entry.uid };
  }
  const date = period?.date ?? today;
  return { kind: "create", type, date };
}
