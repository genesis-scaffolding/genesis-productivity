/**
 * The grouping of a list.
 *
 * A group is a set of rows that share a value: the tasks of one
 * status, the tasks of one project, the tasks of one priority band.
 * The column that can group says what the value is and what the
 * group is called.
 */

/** The way a column groups its rows. */
export interface Grouping<T> {
  /** The key of the group the row is in. */
  value: (row: T) => string;
  /** The name of the group, for the group's header. */
  label: (row: T) => string;
  /**
   * The order of the groups, by their key.
   *
   * A column with a known set of values can say what order the
   * groups come in: the statuses, in the order the work moves. A
   * column without a known set (the projects) has no order, and its
   * groups come in the order they first appear.
   *
   * A key the order does not name is not lost. It comes after the
   * ones the order names, in the order it first appears, so a status
   * that is added later still has a place.
   */
  order?: string[];
}

/** The URL parameter the group-by lives in. */
export const GROUP_PARAM = "group";

/**
 * The value that says the rows are not grouped.
 *
 * A select item cannot carry an empty value, so the choice of no
 * grouping is a value of its own.
 */
export const GROUP_NONE = "none";

/**
 * The group-by of a query string.
 *
 * Absent means the rows are not grouped. An unknown value is treated
 * as no grouping: a hand-edited URL must not break the page.
 */
export function groupFromSearchParams(params: URLSearchParams): string | null {
  const raw = params.get(GROUP_PARAM);
  return raw === null || raw === "" ? null : raw;
}

/**
 * The query string of a group-by.
 *
 * A choice is written; the absence of a choice is left as it is.
 */
export function groupToSearchParams(group: string | null, params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  if (group === null || group === "") next.delete(GROUP_PARAM);
  else next.set(GROUP_PARAM, group);
  return next;
}

/** A group of rows. */
export interface RowGroup<T> {
  /** The key of the group. */
  key: string;
  /** The name of the group, for the group's header. */
  label: string;
  /** The rows of the group, in the order they came in. */
  rows: T[];
}

/**
 * The rows of a list, in groups.
 *
 * The rows keep their order inside a group. The groups come in the
 * order the grouping says, when it says one, and in the order they
 * first appear when it does not. The group of the rows with no value
 * comes last, because the leftovers read better after the named
 * groups than before them.
 */
export function groupRows<T>(rows: T[], grouping: Grouping<T>): Array<RowGroup<T>> {
  const groups = new Map<string, RowGroup<T>>();
  for (const row of rows) {
    const key = grouping.value(row);
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(row);
      continue;
    }
    groups.set(key, { key, label: grouping.label(row), rows: [row] });
  }

  const found = [...groups.values()];
  const order = grouping.order;

  const ranked = order
    ? (() => {
      const rank = new Map(order.map((key, index) => [key, index]));
      // The sort is stable, so the groups the order does not name keep
      // the order they first appeared in.
      return found.sort((left, right) => {
        const leftRank = rank.get(left.key);
        const rightRank = rank.get(right.key);
        if (leftRank === undefined && rightRank === undefined) return 0;
        if (leftRank === undefined) return 1;
        if (rightRank === undefined) return -1;
        return leftRank - rightRank;
      });
    })()
    : found;

  // The group of the rows with no value comes last.
  const named = ranked.filter((group) => group.key !== "");
  const empty = ranked.filter((group) => group.key === "");
  return [...named, ...empty];
}
