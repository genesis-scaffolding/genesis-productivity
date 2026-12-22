/**
 * The task sort spec and the column map.
 *
 * The default sort is the shared task-table sort: the assigned date
 * ascending, the priority descending and the creation date ascending.
 * The same three levels live in `genesis/core/sorting.py`, which the
 * API's task list uses as its default; the SPA sends them as three
 * `sort` entries, so the two surfaces cannot drift.
 *
 * The sort lives in the URL: a sorted task list is shareable, and the
 * back button restores it.
 */

import { parseSort, type SortSpec } from "./query-params";

/**
 * The default sort of the task tables.
 *
 * The levels, in order:
 *
 * 1. `assigned_date` ascending, a missing assigned date sorts last;
 * 2. `priority` descending, a missing priority sorts as 5;
 * 3. `created` ascending, a missing creation date sorts last.
 *
 * The assigned date is the primary sort because it is the date the
 * human works by: it is when a task belongs in his week. The two
 * levels below it break the ties, so the order is the same on every
 * page.
 */
export const TASK_TABLE_DEFAULT_SORT: SortSpec[] = [
  { field: "assigned_date", direction: "asc" },
  { field: "priority", direction: "desc" },
  { field: "created", direction: "asc" },
];

/** The fields the task table may be sorted by. */
export const TASK_SORT_FIELDS = [
  "title",
  "status",
  "priority",
  "project_id",
  "assigned_date",
  "hard_deadline",
  "scheduled_start",
  "created",
  "tags",
] as const;

/** The columns of the task table. */
export const TASK_COLUMN_IDS = [
  "title",
  "status",
  "priority",
  "project",
  "deadline",
  "assigned",
  "scheduled",
  "recurrence",
  "tags",
] as const;

/** The id of one task-table column. */
export type TaskColumnId = (typeof TASK_COLUMN_IDS)[number];

/**
 * The columns the table shows when the user has not chosen any.
 *
 * Every column is on by default: the human asked for the whole set,
 * and the assigned date in particular is the one he works by. A task
 * hides what it does not have, so a column of dashes is a cheap way
 * to lose a fact.
 */
export const DEFAULT_TASK_COLUMNS: TaskColumnId[] = [
  "title",
  "status",
  "assigned",
  "deadline",
  "priority",
  "project",
  "scheduled",
  "recurrence",
  "tags",
];

/** The column of a sort field, when the field is a column. */
export const SORT_FIELD_TO_COLUMN: Record<string, TaskColumnId> = {
  title: "title",
  status: "status",
  priority: "priority",
  project_id: "project",
  assigned_date: "assigned",
  hard_deadline: "deadline",
  scheduled_start: "scheduled",
  tags: "tags",
};

/** The sort of a query string. An empty query string means no sort. */
export function taskSortFromSearchParams(params: URLSearchParams): SortSpec[] {
  return parseSort(params.getAll("sort"));
}

/** The query string of a sort. */
export function taskSortToSearchParams(sort: SortSpec[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const level of sort) {
    params.append("sort", `${level.field}:${level.direction}`);
  }
  return params;
}

/** True when two sorts mean the same thing. */
export function taskSortEqual(left: SortSpec[], right: SortSpec[]): boolean {
  return taskSortToSearchParams(left).toString() === taskSortToSearchParams(right).toString();
}

/**
 * The sort of a header click.
 *
 * A click on a column that is not the primary sort makes it the
 * primary sort, ascending. A click on the primary sort flips its
 * direction.
 */
export function nextSortFor(current: SortSpec[], field: string): SortSpec[] {
  const primary = current[0];
  if (primary && primary.field === field) {
    return [{ field, direction: primary.direction === "asc" ? "desc" : "asc" }];
  }
  return [{ field, direction: "asc" }];
}

/** The direction of a field in a sort, if the field is in the sort. */
export function sortDirectionOf(sort: SortSpec[], field: string): "asc" | "desc" | null {
  return sort.find((level) => level.field === field)?.direction ?? null;
}
