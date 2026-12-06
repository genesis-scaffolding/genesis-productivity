/**
 * The status enums and their tones.
 *
 * The values are the API's wire values (`src/genesis/entities/task.py`
 * and `project.py`); the labels are what the browser shows.
 *
 * A pure module: no React, no provider.
 */

/** The tones a status badge can carry. */
export type StatusTone = "neutral" | "brand" | "success" | "danger";

export const TASK_STATUSES = ["needs-action", "in-progress", "completed", "canceled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PROJECT_STATUSES = ["needs-action", "in-progress", "completed", "canceled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

const STATUS_LABELS: Record<string, string> = {
  "needs-action": "Needs action",
  "in-progress": "In progress",
  completed: "Completed",
  canceled: "Canceled",
};

const STATUS_TONES: Record<string, StatusTone> = {
  "needs-action": "brand",
  "in-progress": "neutral",
  completed: "success",
  canceled: "danger",
};

/** The label of a status. An unknown status is shown as it is. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** The tone of a status. An unknown status is neutral. */
export function statusTone(status: string): StatusTone {
  return STATUS_TONES[status] ?? "neutral";
}
