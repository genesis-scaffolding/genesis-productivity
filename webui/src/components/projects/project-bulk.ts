import type { ProjectStatus } from "@/api/types";

/**
 * The bulk actions of the project table.
 *
 * The identifiers are the actions the bulk bar offers. The payload
 * builders are pure functions, so the shape of every bulk request is
 * unit tested without a browser.
 *
 * The union is where the next action goes: "delete", "deadline",
 * "tags".
 */
export type ProjectBulkActionId = "status";

/** One item of a batch update. */
export interface ProjectBatchItem {
  uid: string;
}

/**
 * The payload of the "set the status" action.
 *
 * One request carries every selected project: the items are the same
 * shape the single-item patch uses.
 */
export function buildProjectStatusItems(
  uids: string[],
  status: ProjectStatus,
): Array<ProjectBatchItem & { status: ProjectStatus }> {
  return uids.map((uid) => ({ uid, status }));
}

/**
 * What the user chose in the bulk surface.
 *
 * The surface is presentational: it collects the choice and reports
 * it, and the bar turns it into a request.
 */
export type ProjectBulkChoice = { kind: "status"; status: ProjectStatus };
