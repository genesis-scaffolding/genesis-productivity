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
 * `project` is the project the new task belongs to, when the button
 * was pressed on a project's page.
 */
export function newTaskHref(returnTo: string, projectId?: string | null): string {
  const project = projectId ? `project=${encodeURIComponent(projectId)}&` : "";
  return `/tasks/new?${project}returnTo=${encodeURIComponent(returnTo)}`;
}
