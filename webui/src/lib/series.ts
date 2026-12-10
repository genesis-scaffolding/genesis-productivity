/**
 * The series vocabulary.
 *
 * The frequencies and the anchors are the API's wire values
 * (`src/genesis/entities/recurrence.py`), the labels are what the
 * browser shows.
 *
 * A pure module: no React, no provider, and nothing from the API
 * layer. The wire types are spelled out here, the way the journal
 * spells out the entry types.
 */

/** The frequencies a series can repeat at. */
export const SERIES_FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;

export type SeriesFrequency = (typeof SERIES_FREQUENCIES)[number];

/** The anchors a series can hang on. */
export const SERIES_ANCHORS = ["assigned_date", "hard_deadline", "scheduled_start"] as const;

export type SeriesAnchor = (typeof SERIES_ANCHORS)[number];

/** The statuses a series can be in. */
export const SERIES_STATUSES = ["active", "inactive", "finished", "cancelled"] as const;

export type SeriesStatus = (typeof SERIES_STATUSES)[number];

const FREQUENCY_LABELS: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
};

const FREQUENCY_PLURALS: Record<string, string> = {
  daily: "days",
  weekly: "weeks",
  monthly: "months",
  yearly: "years",
};

const ANCHOR_LABELS: Record<string, string> = {
  assigned_date: "Assigned date",
  hard_deadline: "Deadline",
  scheduled_start: "Scheduled start",
};

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  inactive: "Inactive",
  finished: "Finished",
  cancelled: "Cancelled",
};

/**
 * How often a series repeats.
 *
 * The frequency, and the interval when the interval is not one: a
 * series that repeats every two weeks is not a weekly series, so the
 * cell says what the series actually does.
 */
export function seriesRepeatsLabel(frequency: SeriesFrequency, interval: number): string {
  if (interval <= 1) return FREQUENCY_LABELS[frequency] ?? frequency;
  const unit = FREQUENCY_PLURALS[frequency] ?? "times";
  return `Every ${interval} ${unit}`;
}

/** The anchor a series hangs on, in words. */
export function seriesAnchorLabel(anchor: SeriesAnchor): string {
  return ANCHOR_LABELS[anchor] ?? anchor.replace(/_/g, " ");
}

/** The label of a status. An unknown status is shown as it is. */
export function seriesStatusLabel(status: string): string {
  return STATUS_LABELS[status.toLowerCase()] ?? status;
}
