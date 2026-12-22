import { useEffect, useMemo } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";

import { useProjectSummary, useTaskList } from "@/api/queries";
import { EntityDetailNotFound, EntityDetailSkeleton } from "@/components/detail/EntityDetailStates";
import { ProjectDetailPanel } from "@/components/projects/ProjectDetailPanel";
import { TaskTable } from "@/components/tasks/TaskTable";
import {
  pageFromSearchParams,
  pageToOffset,
  taskFiltersFromSearchParams,
  taskTagsToSearchParams,
  statusFilterFromSearchParams,
  statusFilterToSearchParams,
  type TaskFilters as TaskFilterSet,
  type StatusFilter,
} from "@/lib/filters";
import { DEFAULT_LIMIT, type SortSpec } from "@/lib/query-params";
import { safeInternalPath } from "@/lib/navigation";
import { TASK_TABLE_DEFAULT_SORT, taskSortFromSearchParams } from "@/lib/task-sort";

/**
 * The project detail.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * pasting `/projects/<uid>` into a fresh tab opens the project. The
 * back link is a link too, and it points at the project list.
 *
 * The route owns the URL: the task table's filters, its sort and its
 * page are the reader's, and they live in the query string. The panel
 * owns the project's own meaning, and the shared frame owns the
 * layout.
 */

/** The page size of the task table. */
const PAGE_SIZE = DEFAULT_LIMIT;

/** The statuses the task table starts with: the two open ones. */
const DEFAULT_STATUSES = ["needs-action", "in-progress"];

/**
 * The project detail.
 */
export function ProjectDetail() {
  const { uid } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const summaryQuery = useProjectSummary(uid);

  const filters = taskFiltersFromSearchParams(searchParams);
  const status = statusFilterFromSearchParams(searchParams);
  const sort = taskSortFromSearchParams(searchParams);
  const page = pageFromSearchParams(searchParams);

  const hasSort = searchParams.getAll("sort").length > 0;
  const hasStatus = searchParams.has("status");

  // The URL always says what the table is showing: the default sort
  // and the default status selection are written into it on the first
  // render, with a replace, so the history keeps one entry.
  const needsDefaults = !hasSort || !hasStatus;
  useEffect(() => {
    if (!needsDefaults) return;
    const next = new URLSearchParams(searchParams);
    if (!hasSort) {
      for (const level of TASK_TABLE_DEFAULT_SORT) {
        next.append("sort", `${level.field}:${level.direction}`);
      }
    }
    if (!hasStatus) {
      for (const value of DEFAULT_STATUSES) next.append("status", value);
    }
    setSearchParams(next, { replace: true });
  }, [needsDefaults, hasSort, hasStatus, searchParams, setSearchParams]);

  const effectiveSort = hasSort ? sort : TASK_TABLE_DEFAULT_SORT;
  const effectiveStatus = hasStatus ? (status.all ? undefined : status.statuses) : DEFAULT_STATUSES;

  // The project's tasks: the same task list, with the project as a
  // fixed filter. The project filter control is hidden, because the
  // project is not the user's choice here.
  const tasksQuery = useTaskList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: effectiveSort,
    status: effectiveStatus,
    project_id: uid,
    tag: filters.tags.length > 0 ? filters.tags : undefined,
    q: filters.q || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
  });

  const rows = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data]);
  // The count is undefined until the query answers: a zero would
  // say "there is nothing", and the browser does not know that yet.
  const total = tasksQuery.data?.total;

  const backTo = safeInternalPath(searchParams.get("returnTo"), "/projects");

  function writeParams(update: (next: URLSearchParams) => void, keepPage = false) {
    const next = new URLSearchParams(searchParams);
    update(next);
    if (!keepPage) next.delete("page");
    setSearchParams(next);
  }

  function setFilters(next: TaskFilterSet) {
    writeParams((params) => {
      params.delete("q");
      params.delete("from");
      params.delete("to");
      if (next.q) params.set("q", next.q);
      if (next.from) params.set("from", next.from);
      if (next.to) params.set("to", next.to);
      // The tag filter is a repeated parameter, and the codec owns
      // its spelling (ADR-051).
      params.delete("tag");
      for (const [key, value] of taskTagsToSearchParams(next.tags)) params.append(key, value);
    });
  }

  function setStatus(next: StatusFilter) {
    writeParams((params) => {
      params.delete("status");
      for (const [key, value] of statusFilterToSearchParams(next)) params.append(key, value);
    });
  }

  function setSort(next: SortSpec[]) {
    writeParams((params) => {
      params.delete("sort");
      for (const level of next) params.append("sort", `${level.field}:${level.direction}`);
    });
  }

  function goToPage(next: number) {
    writeParams(
      (params) => {
        if (next <= 1) params.delete("page");
        else params.set("page", String(next));
      },
      true,
    );
  }

  if (summaryQuery.isPending) {
    return <EntityDetailSkeleton />;
  }

  if (summaryQuery.isError || !summaryQuery.data) {
    return <EntityDetailNotFound title="Project not found" backTo={backTo} />;
  }

  return (
    <ProjectDetailPanel
      project={summaryQuery.data}
      backTo={backTo}
      tasks={
        <TaskTable
          rows={rows}
          loading={tasksQuery.isPending}
          total={total}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={goToPage}
          fixedFilters={{ ...filters, project: uid ?? "", status: filters.status }}
          filters={filters}
          onFiltersChange={setFilters}
          status={status}
          onStatusChange={setStatus}
          sort={effectiveSort}
          onSortChange={setSort}
          defaultSort={TASK_TABLE_DEFAULT_SORT}
          hiddenFilters={["project", "hasProject", "hasSeries"]}
          hiddenColumns={["project"]}
          selectable
          openHref={(task) => {
            // The way back to this page carries its query string, so
            // the task's own page comes back to the project with the
            // table's filters intact. The way the tasks list does it.
            const back = `${location.pathname}${location.search}`;
            return `/tasks/${encodeURIComponent(task.uid)}?returnTo=${encodeURIComponent(back)}`;
          }}
          emptyState="No tasks in this project."
        />
      }
    />
  );
}
