import type { TaskStatus, TaskUpdateBody } from "@/api/types";
import { parseDateTimeInput, parseDayInput } from "@/lib/datetime";

/**
 * The bulk actions of the task table.
 *
 * The identifiers are the actions the bulk bar offers. The payload
 * builders are pure functions, so the shape of every bulk request is
 * unit tested without a browser.
 *
 * The date action is one action with three fields: the assigned
 * date, the deadline and the scheduled start. Each field has its own
 * state, and the fields are independent of each other.
 */
export type TaskBulkActionId =
  | "status"
  | "assign-project"
  | "dates"
  | "unassign-project"
  | "delete";

/** One item of a batch update. */
export interface TaskBatchItem {
  uid: string;
}

/**
 * The payload of the "set the status" action.
 *
 * One request carries every selected task: the items are the same
 * shape the single-item patch uses.
 */
export function buildStatusItems(uids: string[], status: TaskStatus): Array<TaskBatchItem & { status: TaskStatus }> {
  return uids.map((uid) => ({ uid, status }));
}

/** The payload of the "assign a project" action. */
export function buildAssignProjectItems(
  uids: string[],
  projectId: string,
): Array<TaskBatchItem & { project_id: string }> {
  return uids.map((uid) => ({ uid, project_id: projectId }));
}

/**
 * The payload of the "unassign a project" action.
 *
 * The field is cleared with an explicit `null` (ADR-038's convention
 * P), never with a `clear_*` flag: the flag is retired, and the batch
 * route and the single-item route behave identically because of it.
 */
export function buildUnassignProjectItems(uids: string[]): Array<TaskBatchItem & { project_id: null }> {
  return uids.map((uid) => ({ uid, project_id: null }));
}

/** The body of the batch delete. */
export function buildDeleteBody(uids: string[]): { uids: string[] } {
  return { uids };
}

/**
 * The summary of a batch outcome.
 *
 * The batch is not atomic: the server applies the items in order and
 * reports the refused one per item. The summary is what the toast
 * says: "8 applied, 1 failed".
 */
export function summarizeBatch(applied: number, errors: number): string {
  if (errors === 0) return `${applied} applied`;
  return `${applied} applied, ${errors} failed`;
}

// ---------------------------------------------------------------------------
// The dates
// ---------------------------------------------------------------------------

/**
 * The three date fields of the bulk date panel.
 *
 * The deadline is a day on the wire (`hard_deadline_date`, the form
 * the API snaps to the end of the day), the assigned date is a day
 * (`assigned_date`) and the scheduled start is a local datetime on the
 * way in and a UTC instant on the wire (`scheduled_start`).
 */
export type TaskBulkDateField = "assigned" | "deadline" | "scheduled";

/**
 * The state of one date field.
 *
 * Three states, and only three:
 *
 * - `untouched`: the key is absent from the body, so the field keeps
 *   the value it has;
 * - `set`: the key carries the value;
 * - `cleared`: the key carries an explicit `null`, which clears the
 *   field (ADR-038's convention P).
 *
 * The same field can never carry a value and a `null` at once: the
 * state is one value, so the two are exclusive by construction.
 */
export type BulkDateState =
  | { kind: "untouched" }
  | { kind: "set"; value: string }
  | { kind: "cleared" };

/** The states of the three date fields. */
export type BulkDateFields = Partial<Record<TaskBulkDateField, BulkDateState>>;

/** The patch of the three date fields. */
export type BulkDatePatch = Partial<
  Pick<TaskUpdateBody, "assigned_date" | "hard_deadline_date" | "scheduled_start">
>;

/**
 * The draft of one date field: what the input shows.
 *
 * The draft is the raw text of the input, because a date input and a
 * datetime input speak two formats and the user types in the one the
 * browser shows. The parsed value travels with it: the deadline and
 * the assigned date are days, and the scheduled start is a UTC
 * instant.
 */
export interface BulkDateDraft {
  /** The raw text of the input. */
  raw: string;
  /** The user touched the field. An untouched field is not patched. */
  touched: boolean;
  /** The wire value, when the raw text is a valid date. */
  value?: string;
  /** The parse error, when the raw text is not a valid date. */
  error?: string;
}

/** The drafts of the three date fields. */
export type BulkDateDrafts = Record<TaskBulkDateField, BulkDateDraft>;

/** The drafts of a panel nobody touched: nothing is patched. */
export function emptyBulkDateDrafts(): BulkDateDrafts {
  return {
    assigned: { raw: "", touched: false },
    deadline: { raw: "", touched: false },
    scheduled: { raw: "", touched: false },
  };
}

/**
 * Read the raw text of one date field.
 *
 * The parsing is the one of the inline cell editors
 * (`webui/src/lib/datetime.ts`): a day for the assigned date and the
 * deadline, a local datetime for the scheduled start. A value that is
 * not a date is refused, and the refusal is carried by the draft
 * instead of throwing: the panel shows it and the apply is refused.
 */
export function parseBulkDateDraft(field: TaskBulkDateField, raw: string): BulkDateDraft {
  const text = raw.trim();
  if (text === "") return { raw, touched: true };
  try {
    const value = field === "scheduled" ? parseDateTimeInput(text) : parseDayInput(text);
    if (value === null) return { raw, touched: true };
    return { raw, touched: true, value };
  } catch (error) {
    return {
      raw,
      touched: true,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * The state of one draft.
 *
 * A draft nobody touched is `untouched`. A draft the user emptied is
 * `cleared`: the user asked for no value, so the field is cleared with
 * an explicit `null`. A draft with a value is `set`. A draft with a
 * bad value is `untouched`: nothing is sent, and the panel refuses
 * the apply.
 */
export function bulkDateState(draft: BulkDateDraft): BulkDateState {
  if (!draft.touched) return { kind: "untouched" };
  if (draft.raw.trim() === "") return { kind: "cleared" };
  if (draft.value === undefined) return { kind: "untouched" };
  return { kind: "set", value: draft.value };
}

/** The states of the three drafts. The untouched fields are absent. */
export function bulkDateFields(drafts: BulkDateDrafts): BulkDateFields {
  const fields: BulkDateFields = {};
  for (const field of ["assigned", "deadline", "scheduled"] as const) {
    const state = bulkDateState(drafts[field]);
    if (state.kind !== "untouched") fields[field] = state;
  }
  return fields;
}

/** True when one of the drafts carries a value the panel cannot read. */
export function bulkDateDraftsHaveError(drafts: BulkDateDrafts): boolean {
  return (["assigned", "deadline", "scheduled"] as const).some(
    (field) => drafts[field].error !== undefined,
  );
}

/**
 * The patch of the touched date fields.
 *
 * Only the touched fields are in the patch: a field the user did not
 * touch is absent, so the server does not patch it. A cleared field
 * carries an explicit `null`, never a `clear_*` flag: the flags are
 * retired (ADR-038, convention P).
 */
export function bulkDatePatch(fields: BulkDateFields): BulkDatePatch {
  const patch: BulkDatePatch = {};

  const assigned = fields.assigned;
  if (assigned?.kind === "set") patch.assigned_date = assigned.value;
  else if (assigned?.kind === "cleared") patch.assigned_date = null;

  const deadline = fields.deadline;
  if (deadline?.kind === "set") patch.hard_deadline_date = deadline.value;
  else if (deadline?.kind === "cleared") patch.hard_deadline_date = null;

  const scheduled = fields.scheduled;
  if (scheduled?.kind === "set") patch.scheduled_start = scheduled.value;
  else if (scheduled?.kind === "cleared") patch.scheduled_start = null;

  return patch;
}

/**
 * The payload of the "set the dates" action.
 *
 * One request carries every selected task, and every item carries the
 * same patch: the fields the user touched and nothing else. One
 * request can set one field and clear another, because they are
 * different keys.
 */
export function buildDateItems(
  uids: string[],
  fields: BulkDateFields,
): Array<TaskBatchItem & TaskUpdateBody> {
  const patch = bulkDatePatch(fields);
  return uids.map((uid) => ({ uid, ...patch }));
}

/**
 * What the user chose in the bulk surface.
 *
 * The surface is presentational: it collects the choice and reports
 * it, and the bar turns it into a request.
 */
export type TaskBulkChoice = TaskBulkUpdateChoice | { kind: "delete" };

/**
 * A choice that is one batch update.
 *
 * The delete is not one of them: it is its own request.
 */
export type TaskBulkUpdateChoice =
  | { kind: "status"; status: TaskStatus }
  | { kind: "assign-project"; projectId: string }
  | { kind: "unassign-project" }
  | { kind: "dates"; fields: BulkDateFields };
