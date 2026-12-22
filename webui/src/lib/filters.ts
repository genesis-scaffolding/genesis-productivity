/**
 * The filter codec: the URL's filter state, in both directions.
 *
 * It is separate from the query builder (`lib/query-params.ts`)
 * because the URL is the *user's* filter state and the API's
 * parameters are the *server's* shape. The translation lives in one
 * place: `page` (1-based, in the URL) becomes `offset = (page - 1) *
 * limit`.
 */

import { statusLabel } from "./status";

/**
 * The three states of a presence filter.
 *
 * A presence filter asks about a link: does the task belong to a
 * project, is it an occurrence of a recurrence series. "any" is the
 * absence of the filter (the list shows every task), and "yes" and
 * "no" are the two answers.
 */
export type TaskPresence = "any" | "yes" | "no";

export interface TaskFilters {
  /** The statuses, as a list. */
  status: string[];
  /** The project uid. */
  project: string;
  /** Whether the task is linked to a project. */
  hasProject: TaskPresence;
  /** Whether the task is an occurrence of a recurrence series. */
  hasSeries: TaskPresence;
  /**
   * The tags, as a list.
   *
   * The tag filter is a multi-select: an empty list means every tag,
   * and the selection is an OR (the tasks that carry one of the
   * tags).
   */
  tags: string[];
  /** The free-text filter. */
  q: string;
  /** The start of the deadline window (`YYYY-MM-DD`). */
  from: string;
  /** The end of the deadline window (`YYYY-MM-DD`). */
  to: string;
}

export const EMPTY_TASK_FILTERS: TaskFilters = {
  status: [],
  project: "",
  hasProject: "any",
  hasSeries: "any",
  tags: [],
  q: "",
  from: "",
  to: "",
};

/** The marker of the "every status" selection. */
export const STATUS_FILTER_ALL = "all";

/**
 * The status filter of a list.
 *
 * The status filter has three states: a set of statuses, "every
 * status", and "not chosen yet". The third one is the default a list
 * page starts with (the two open statuses), and the page writes it
 * into the URL on the first render, so the URL always says what the
 * table is showing. "Every status" is written as one `status=all`
 * parameter, so it survives a reload and a shared link.
 */
export interface StatusFilter {
  /** The selected statuses. Empty when every status is selected. */
  statuses: string[];
  /** True when every status is selected. */
  all: boolean;
}

/**
 * The label of a status selection.
 *
 * The status control shows the selection on its trigger, so an active
 * filter is visible without reading the list: the name of the first
 * status and the number of the others, or "All" when nothing is
 * selected (which means every status).
 */
export function statusSelectionLabel(status: StatusFilter): string {
  if (status.all || status.statuses.length === 0) return "All";
  const [first, ...rest] = status.statuses;
  const name = first === undefined ? "All" : statusLabel(first);
  return rest.length > 0 ? `${name} +${rest.length}` : name;
}

/** The status filter of a query string. */
export function statusFilterFromSearchParams(params: URLSearchParams): StatusFilter {
  const raw = params.getAll("status").filter((value) => value !== "");
  // The every-status marker is a URL-only thing: the API has no such
  // status, so it must never reach it, whatever else the URL says.
  if (raw.includes(STATUS_FILTER_ALL)) {
    return { statuses: [], all: true };
  }
  return { statuses: raw, all: false };
}

/** The query string of a status filter. */
export function statusFilterToSearchParams(filter: StatusFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.all) {
    params.set("status", STATUS_FILTER_ALL);
    return params;
  }
  for (const status of filter.statuses) {
    params.append("status", status);
  }
  return params;
}

/**
 * The presence filter of a query string's parameter.
 *
 * The parameter carries the answer as a boolean: `true` is "yes" and
 * `false` is "no". Anything else is the absence of the filter, so a
 * hand-edited URL cannot break the page.
 */
export function taskPresenceFromSearchParams(raw: string | null): TaskPresence {
  if (raw === "true") return "yes";
  if (raw === "false") return "no";
  return "any";
}

/**
 * The query string's spelling of a presence filter.
 *
 * "any" is the absence of the parameter: the URL says nothing about
 * the link, and the list shows every task.
 */
export function taskPresenceToSearchParam(presence: TaskPresence): string | null {
  if (presence === "yes") return "true";
  if (presence === "no") return "false";
  return null;
}

/**
 * Return the filters of a query string.
 *
 * An unknown parameter is ignored: the URL is the user's state, and a
 * hand-edited URL must not break the page.
 */
export function taskFiltersFromSearchParams(params: URLSearchParams): TaskFilters {
  return {
    status: params.getAll("status").filter((value) => value !== ""),
    project: params.get("project") ?? "",
    hasProject: taskPresenceFromSearchParams(params.get("has_project")),
    hasSeries: taskPresenceFromSearchParams(params.get("has_series")),
    tags: params.getAll("tag").filter((value) => value !== ""),
    q: params.get("q") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  };
}

/**
 * The query string of the tag filter.
 *
 * The tag filter is a multi-select, so it is a repeated parameter:
 * `?tag=state:blocked&tag=review`. The codec owns the spelling, so
 * a route that writes the parameter does not spell it by hand.
 */
export function taskTagsToSearchParams(tags: string[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const tag of tags) {
    if (tag !== "") params.append("tag", tag);
  }
  return params;
}

/**
 * Return the query string of a filter set.
 *
 * Only the filters that are set are written, so a URL stays short and
 * two filter sets that mean the same thing produce the same URL.
 */
export function taskFiltersToSearchParams(filters: TaskFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const status of filters.status) {
    if (status !== "") params.append("status", status);
  }
  if (filters.project) params.set("project", filters.project);
  const hasProject = taskPresenceToSearchParam(filters.hasProject);
  if (hasProject !== null) params.set("has_project", hasProject);
  const hasSeries = taskPresenceToSearchParam(filters.hasSeries);
  if (hasSeries !== null) params.set("has_series", hasSeries);
  for (const [key, value] of taskTagsToSearchParams(filters.tags)) params.append(key, value);
  if (filters.q) params.set("q", filters.q);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  return params;
}

/** True when two filter sets mean the same thing. */
export function taskFiltersEqual(left: TaskFilters, right: TaskFilters): boolean {
  return taskFiltersToSearchParams(left).toString() === taskFiltersToSearchParams(right).toString();
}

/**
 * The filters of the journal list.
 *
 * The type filter is a multi-select, so it is a repeated parameter:
 * `?type=daily&type=weekly`. An empty list means every type.
 */
export interface JournalFilters {
  /** The entry types. */
  type: string[];
  /** The free-text filter. */
  q: string;
}

export const EMPTY_JOURNAL_FILTERS: JournalFilters = { type: [], q: "" };

/** Return the journal filters of a query string. */
export function journalFiltersFromSearchParams(params: URLSearchParams): JournalFilters {
  return {
    type: params.getAll("type").filter((value) => value !== ""),
    q: params.get("q") ?? "",
  };
}

/** Return the query string of a journal filter set. */
export function journalFiltersToSearchParams(filters: JournalFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const type of filters.type) {
    if (type !== "") params.append("type", type);
  }
  if (filters.q) params.set("q", filters.q);
  return params;
}

/** The page number of a query string (1-based). */
export function pageFromSearchParams(params: URLSearchParams): number {
  const raw = Number.parseInt(params.get("page") ?? "1", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

/** The offset of a page number. */
export function pageToOffset(page: number, limit: number): number {
  return Math.max(page - 1, 0) * limit;
}

/** The page number of an offset. */
export function offsetToPage(offset: number, limit: number): number {
  if (limit <= 0) return 1;
  return Math.floor(offset / limit) + 1;
}
