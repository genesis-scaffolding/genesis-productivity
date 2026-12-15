/**
 * The URL of the add task page.
 *
 * The page is the deep link: the add task button's own href and the
 * panel's "Open the full page" link both point at it, and both carry
 * the parameters that say where the reader came from. One function,
 * so the two cannot drift.
 *
 * `returnTo` is the page the reader was on, with its query string,
 * so the way back goes back to the same list with the same filters.
 *
 * The defaults are the context the new task starts with: the project
 * it belongs to, the day it is assigned to, the moment it starts.
 * They are defaults and not a lock: the reader changes them in the
 * form, and the empty field is a value too.
 */
export interface TaskDefaults {
  /** The project the new task goes into. */
  projectId?: string | null;
  /** The assigned date the new task carries (`YYYY-MM-DD`). */
  assignedDate?: string | null;
  /** The scheduled start the new task carries (`YYYY-MM-DDTHH:mm`, local). */
  scheduledStart?: string | null;
}

/**
 * The href of the add task page.
 *
 * The parameters come in a fixed order, so the href is stable and
 * can be compared in a test: the project, the assigned date, the
 * scheduled start, and the way back. Only the parameters that are
 * set are written.
 */
export function newTaskHref(returnTo: string, defaults: TaskDefaults = {}): string {
  const { projectId, assignedDate, scheduledStart } = defaults;
  const params: string[] = [];
  if (projectId) params.push(`project=${encodeURIComponent(projectId)}`);
  if (assignedDate) params.push(`assigned=${encodeURIComponent(assignedDate)}`);
  if (scheduledStart) params.push(`scheduled=${encodeURIComponent(scheduledStart)}`);
  params.push(`returnTo=${encodeURIComponent(returnTo)}`);
  return `/tasks/new?${params.join("&")}`;
}
