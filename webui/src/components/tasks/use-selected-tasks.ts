import { useMemo } from "react";

import { useTasksByIds } from "@/api/queries";
import type { TaskOut } from "@/api/types";

/**
 * The tasks of a selection, and the rows that are on the screen.
 *
 * The selection survives a page change and a filter change, so the
 * selected tasks are not always the tasks on the screen. The ones
 * that are not are read from the API, so the bulk bar can name them
 * before it acts on them.
 *
 * The rows are the caller's: a page that draws more than one table
 * passes the rows of all of them, so the bar names the tasks that
 * are on the screen and marks the rest as not on it.
 */
export function useSelectedTasks(rows: TaskOut[], selectedIds: ReadonlySet<string>) {
  const visibleIds = useMemo(() => new Set(rows.map((task) => task.uid)), [rows]);

  const offPageIds = useMemo(
    () => [...selectedIds].filter((uid) => !visibleIds.has(uid)),
    [selectedIds, visibleIds],
  );
  const offPageQueries = useTasksByIds(offPageIds);

  const selectedTasks = useMemo(() => {
    const onPage = rows.filter((task) => selectedIds.has(task.uid));
    const offPage = offPageQueries
      .map((query) => query.data)
      .filter((task): task is TaskOut => task !== undefined);
    return [...onPage, ...offPage];
  }, [rows, selectedIds, offPageQueries]);

  return { selectedTasks, visibleIds };
}
