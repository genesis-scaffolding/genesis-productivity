import { useMemo } from "react";

import { useProjectsByIds } from "@/api/queries";
import type { ProjectOut } from "@/api/types";

/**
 * The projects of a selection, and the rows that are on the screen.
 *
 * The selection survives a page change and a filter change, so the
 * selected projects are not always the projects on the screen. The
 * ones that are not are read from the API, so the bulk bar can name
 * them before it acts on them.
 *
 * The rows are the caller's: a page that draws more than one table
 * passes the rows of all of them, so the bar names the projects that
 * are on the screen and marks the rest as not on it.
 */
export function useSelectedProjects(rows: ProjectOut[], selectedIds: ReadonlySet<string>) {
  const visibleIds = useMemo(() => new Set(rows.map((project) => project.uid)), [rows]);

  const offPageIds = useMemo(
    () => [...selectedIds].filter((uid) => !visibleIds.has(uid)),
    [selectedIds, visibleIds],
  );
  const offPageQueries = useProjectsByIds(offPageIds);

  const selectedProjects = useMemo(() => {
    const onPage = rows.filter((project) => selectedIds.has(project.uid));
    const offPage = offPageQueries
      .map((query) => query.data)
      .filter((project): project is ProjectOut => project !== undefined);
    return [...onPage, ...offPage];
  }, [rows, selectedIds, offPageQueries]);

  return { selectedProjects, visibleIds };
}
