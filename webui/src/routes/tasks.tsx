import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useTaskList } from "@/api/queries";
import { SeriesTable } from "@/components/SeriesTable";
import { Button } from "@/components/ui/button";
import { TaskFormDialog } from "@/components/tasks/TaskFormDialog";
import { TaskTable } from "@/components/tasks/TaskTable";
import {
  pageFromSearchParams,
  pageToOffset,
  taskFiltersFromSearchParams,
  taskStatusFilterFromSearchParams,
  taskStatusFilterToSearchParams,
  type TaskFilters as TaskFilterSet,
  type TaskStatusFilter,
} from "@/lib/filters";
import { DEFAULT_LIMIT, type SortSpec } from "@/lib/query-params";
import { TASK_TABLE_DEFAULT_SORT, taskSortFromSearchParams } from "@/lib/task-sort";

/** The statuses the list starts with: the two open ones. */
const DEFAULT_STATUSES = ["needs-action", "in-progress"];

/**
 * The tasks page.
 *
 * The list is server-driven: the filters, the sort and the page live
 * in the URL, so a filtered list is shareable and the back button
 * restores it. The page owns the URL and the query; the table owns
 * the rows' meaning and the selection.
 */
export function Tasks() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [creating, setCreating] = useState(false);

  const params = searchParams;
  const filters = taskFiltersFromSearchParams(params);
  const status = taskStatusFilterFromSearchParams(params);
  const sort = taskSortFromSearchParams(params);
  const page = pageFromSearchParams(params);
  const pageSize = DEFAULT_LIMIT;

  const hasSort = params.getAll("sort").length > 0;
  const hasStatus = params.has("status");

  // The URL always says what the table is showing: the default sort
  // and the default status selection are written into it on the first
  // render, with a replace, so the history keeps one entry.
  const needsDefaults = !hasSort || !hasStatus;
  useEffect(() => {
    if (!needsDefaults) return;
    const next = new URLSearchParams(params);
    if (!hasSort) {
      for (const level of TASK_TABLE_DEFAULT_SORT) {
        next.append("sort", `${level.field}:${level.direction}`);
      }
    }
    if (!hasStatus) {
      for (const value of DEFAULT_STATUSES) next.append("status", value);
    }
    setSearchParams(next, { replace: true });
  }, [needsDefaults, hasSort, hasStatus, params, setSearchParams]);

  const effectiveSort = hasSort ? sort : TASK_TABLE_DEFAULT_SORT;
  const effectiveStatus = hasStatus ? (status.all ? undefined : status.statuses) : DEFAULT_STATUSES;

  const query = useTaskList({
    limit: pageSize,
    offset: pageToOffset(page, pageSize),
    sort: effectiveSort,
    status: effectiveStatus,
    project_id: filters.project || undefined,
    q: filters.q || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
  });

  const rows = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;

  function writeParams(update: (next: URLSearchParams) => void, keepPage = false) {
    const next = new URLSearchParams(params);
    update(next);
    if (!keepPage) next.delete("page");
    setSearchParams(next);
  }

  function setFilters(next: TaskFilterSet) {
    writeParams((params) => {
      params.delete("q");
      params.delete("project");
      params.delete("from");
      params.delete("to");
      if (next.q) params.set("q", next.q);
      if (next.project) params.set("project", next.project);
      if (next.from) params.set("from", next.from);
      if (next.to) params.set("to", next.to);
    });
  }

  function setStatus(next: TaskStatusFilter) {
    writeParams((params) => {
      params.delete("status");
      for (const [key, value] of taskStatusFilterToSearchParams(next)) params.append(key, value);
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

  function openTask(uid: string) {
    const returnTo = `${location.pathname}${location.search}`;
    navigate(`/tasks/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-ink">Tasks</h2>
          <p className="text-sm text-ink-muted">Your global backlog and scheduled work.</p>
        </div>
        <Button type="button" onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          Add task
        </Button>
      </header>

      <TaskTable
        rows={rows}
        loading={query.isPending}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={goToPage}
        filters={filters}
        onFiltersChange={setFilters}
        status={status}
        onStatusChange={setStatus}
        sort={effectiveSort}
        onSortChange={setSort}
        defaultSort={TASK_TABLE_DEFAULT_SORT}
        selectable
        onOpen={(task) => openTask(task.uid)}
        emptyState="No tasks to show."
      />

      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-wide text-ink-muted uppercase">Recurrence series</h3>
        <SeriesTable />
      </section>

      <TaskFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
