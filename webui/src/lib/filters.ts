/**
 * The filter codec: the URL's filter state, in both directions.
 *
 * It is separate from the query builder (`lib/query-params.ts`)
 * because the URL is the *user's* filter state and the API's
 * parameters are the *server's* shape. The translation lives in one
 * place: `page` (1-based, in the URL) becomes `offset = (page - 1) *
 * limit`.
 */

export interface TaskFilters {
  /** The statuses, as a list. */
  status: string[];
  /** The project uid. */
  project: string;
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
  q: "",
  from: "",
  to: "",
};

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
    q: params.get("q") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  };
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
  if (filters.q) params.set("q", filters.q);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  return params;
}

/** True when two filter sets mean the same thing. */
export function taskFiltersEqual(left: TaskFilters, right: TaskFilters): boolean {
  return taskFiltersToSearchParams(left).toString() === taskFiltersToSearchParams(right).toString();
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
