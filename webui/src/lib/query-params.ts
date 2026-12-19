/**
 * The collection query builder: the client-side half of ADR-038's
 * convention Q.
 *
 * It turns a typed filter object into the query string the API
 * expects: `limit`, `offset`, `sort`, `q`, the repeated equality
 * parameters and the `_start` / `_end` ranges.
 *
 * It is a pure function, so it lives in `lib/` and is unit tested
 * without React. One builder, used by every list page.
 */

/** One sort level: a field and a direction. */
export interface SortSpec {
  field: string;
  direction: "asc" | "desc";
}

/** The equality filters. A list is sent as a repeated parameter. */
export type EqualityFilters = Record<string, string | string[] | boolean | undefined>;

/** One range filter: the two ends of a window. */
export interface RangeFilter {
  start?: string;
  end?: string;
}

export interface CollectionParams {
  /** The page size. The API's default is 50 and its maximum is 500. */
  limit?: number;
  /** The number of rows to skip. */
  offset?: number;
  /** The sort levels, in order. */
  sort?: SortSpec[];
  /** The free-text filter. */
  q?: string;
  /** The equality filters. */
  filters?: EqualityFilters;
  /** The range filters, keyed by the field name. */
  ranges?: Record<string, RangeFilter | undefined>;
}

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 500;

/**
 * Return the query string the API expects.
 *
 * The rules are the convention's: the page size is between 1 and 500,
 * the offset is not negative, a sort entry is `field` or
 * `field:direction`, a repeated filter is sent as a repeated
 * parameter, and a range is sent as `<field>_start` and
 * `<field>_end`.
 */
export function buildCollectionQuery(params: CollectionParams): URLSearchParams {
  const query = new URLSearchParams();

  if (params.limit !== undefined) {
    const limit = Math.min(Math.max(Math.trunc(params.limit), 1), MAX_LIMIT);
    query.set("limit", String(limit));
  }

  if (params.offset !== undefined) {
    const offset = Math.max(Math.trunc(params.offset), 0);
    query.set("offset", String(offset));
  }

  for (const entry of params.sort ?? []) {
    if (!entry.field) continue;
    query.append("sort", `${entry.field}:${entry.direction}`);
  }

  const q = params.q?.trim();
  if (q) {
    query.set("q", q);
  }

  for (const [field, value] of Object.entries(params.filters ?? {})) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== "") query.append(field, item);
      }
      continue;
    }
    if (value === "") continue;
    query.set(field, String(value));
  }

  for (const [field, range] of Object.entries(params.ranges ?? {})) {
    if (!range) continue;
    if (range.start) query.set(`${field}_start`, range.start);
    if (range.end) query.set(`${field}_end`, range.end);
  }

  return query;
}

/**
 * Parse a sort entry of the query string.
 *
 * A bare field name means ascending.
 */
export function parseSortEntry(entry: string): SortSpec | null {
  const [rawField, rawDirection] = entry.split(":", 2);
  const field = rawField?.trim() ?? "";
  if (!field) return null;
  const direction = (rawDirection ?? "asc").trim().toLowerCase();
  if (direction !== "asc" && direction !== "desc") return null;
  return { field, direction };
}

/**
 * The sort of a query string.
 *
 * A bare field name means ascending. An unknown direction is
 * dropped, not thrown: the URL is the user's state, and a
 * hand-edited URL must not break the page.
 */
export function parseSort(entries: string[]): SortSpec[] {
  const parsed: SortSpec[] = [];
  for (const entry of entries) {
    const spec = parseSortEntry(entry);
    if (spec) parsed.push(spec);
  }
  return parsed;
}

/**
 * The sort of a query string's `sort` parameters.
 */
export function sortFromSearchParams(params: URLSearchParams): SortSpec[] {
  return parseSort(params.getAll("sort"));
}

/**
 * A query string with the sort written into it.
 *
 * The sort is a repeated parameter: `?sort=name:asc&sort=created:desc`.
 * The levels are in order, and the first is the primary sort.
 */
export function sortToSearchParams(sort: SortSpec[], params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete("sort");
  for (const level of sort) {
    next.append("sort", `${level.field}:${level.direction}`);
  }
  return next;
}

/**
 * The sort of a header click.
 *
 * A click on a column that is not the primary sort makes it the
 * primary sort, ascending. A click on the primary sort flips its
 * direction. The rule is generic, so every table shares it.
 */
export function nextSort(current: SortSpec[], field: string): SortSpec[] {
  const primary = current[0];
  if (primary && primary.field === field) {
    return [{ field, direction: primary.direction === "asc" ? "desc" : "asc" }];
  }
  return [{ field, direction: "asc" }];
}
