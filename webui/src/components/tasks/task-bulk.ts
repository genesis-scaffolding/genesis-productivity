import type { TaskStatus } from "@/api/types";

/**
 * The bulk actions of the task table.
 *
 * The identifiers are the actions the bulk bar offers. The payload
 * builders are pure functions, so the shape of every bulk request is
 * unit tested without a browser.
 */
export type TaskBulkActionId = "status" | "assign-project" | "unassign-project" | "delete";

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
