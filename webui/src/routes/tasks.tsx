import { useEffect, useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { useTaskList } from "@/api/queries";
import { PageHeader } from "@/components/PageHeader";
import { AddTaskButton } from "@/components/tasks/AddTaskButton";
import { TaskTable } from "@/components/tasks/TaskTable";
import {
  pageFromSearchParams,
  pageToOffset,
  taskFiltersFromSearchParams,
  taskPresenceToSearchParam,
  taskTagsToSearchParams,
  statusFilterFromSearchParams,
  statusFilterToSearchParams,
  type TaskFilters as TaskFilterSet,
  type StatusFilter,
} from "@/lib/filters";
import { DEFAULT_LIMIT, sortToSearchParams, type SortSpec } from "@/lib/query-params";
import { TASK_TABLE_DEFAULT_SORT, taskSortFromSearchParams } from "@/lib/task-sort";
import { viewChoiceFromSearchParams, viewChoiceToSearchParams, type ViewChoice } from "@/lib/view-mode";
import { GROUP_NONE, groupFromSearchParams, groupToSearchParams } from "@/lib/grouping";

/** The statuses the list starts with: the two open ones. */
const DEFAULT_STATUSES = ["needs-action", "in-progress"];

/**
 * The column the rows are grouped by when the reader has not chosen.
 *
 * The status is the column the list is read by: the work that needs
 * action and the work being done.
 */
const DEFAULT_GROUP = "status";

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
  const location = useLocation();
  const params = searchParams;

  const filters = taskFiltersFromSearchParams(params);
  const status = statusFilterFromSearchParams(params);
  const sort = taskSortFromSearchParams(params);
  const page = pageFromSearchParams(params);
  const pageSize = DEFAULT_LIMIT;
  const view = viewChoiceFromSearchParams(params) ?? "auto";
  const groupBy = groupFromSearchParams(params) ?? DEFAULT_GROUP;

  const hasSort = params.getAll("sort").length > 0;
  const hasStatus = params.has("status");
  const hasGroup = params.has("group");

  // The URL always says what the table is showing: the default sort
  // and the default status selection are written into it on the first
  // render, with a replace, so the history keeps one entry.
  //
  // The way the list is drawn is not written: the URL carries what
  // the reader chose, and the absence of a choice is the list's own
  // mind.
  const needsDefaults = !hasSort || !hasStatus || !hasGroup;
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
    if (!hasGroup) next.set("group", DEFAULT_GROUP);
    setSearchParams(next, { replace: true });
  }, [needsDefaults, hasSort, hasStatus, hasGroup, params, setSearchParams]);

  const effectiveSort = hasSort ? sort : TASK_TABLE_DEFAULT_SORT;
  const effectiveStatus = hasStatus ? (status.all ? undefined : status.statuses) : DEFAULT_STATUSES;

  const query = useTaskList({
    limit: pageSize,
    offset: pageToOffset(page, pageSize),
    sort: effectiveSort,
    status: effectiveStatus,
    project_id: filters.project || undefined,
    has_project: filters.hasProject === "any" ? undefined : filters.hasProject === "yes",
    has_series: filters.hasSeries === "any" ? undefined : filters.hasSeries === "yes",
    tag: filters.tags.length > 0 ? filters.tags : undefined,
    q: filters.q || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
  });

  const rows = useMemo(() => query.data?.items ?? [], [query.data]);
  // The count is undefined until the query answers: a zero would
  // say "there is nothing", and the browser does not know that yet.
  const total = query.data?.total;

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
      params.delete("has_project");
      params.delete("has_series");
      params.delete("from");
      params.delete("to");
      if (next.q) params.set("q", next.q);
      if (next.project) params.set("project", next.project);
      const hasProject = taskPresenceToSearchParam(next.hasProject);
      if (hasProject !== null) params.set("has_project", hasProject);
      const hasSeries = taskPresenceToSearchParam(next.hasSeries);
      if (hasSeries !== null) params.set("has_series", hasSeries);
      if (next.from) params.set("from", next.from);
      if (next.to) params.set("to", next.to);
      // The tag filter is a repeated parameter, and the codec owns
      // its spelling (ADR-050).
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
    // The sort changes which rows the list shows, so the page goes
    // back to the first one.
    const updated = sortToSearchParams(next, params);
    updated.delete("page");
    setSearchParams(updated);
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

  /**
   * The way the list is drawn.
   *
   * The choice lives in the URL, beside the sort and the filters, so
   * a link to the list carries the way it was drawn. The page keeps
   * the page number: the way the list is drawn does not change which
   * rows it shows.
   */
  function setView(next: ViewChoice) {
    const updated = viewChoiceToSearchParams(next, params);
    setSearchParams(updated);
  }

  /**
   * The way the rows are grouped.
   *
   * The grouping lives in the URL, beside the sort and the filters,
   * so a link to the list carries the way it was grouped.
   */
  function setGroupBy(next: string | null) {
    // The choice of no grouping is a value of its own: the absence of
    // a group is the list's own default.
    setSearchParams(groupToSearchParams(next ?? GROUP_NONE, params));
  }

  function taskHref(uid: string) {
    const returnTo = `${location.pathname}${location.search}`;
    return `/tasks/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  return (
    <div className="space-y-6">
      {/* On the phone the capture button in the bottom bar does the
          adding, so the page does not carry a second one. On the
          desktop the button opens the panel over this page. */}
      <PageHeader
        title="Tasks"
        caption="Your global backlog and scheduled work."
        actions={<AddTaskButton />}
      />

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
        view={view}
        onViewChange={setView}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        openHref={(task) => taskHref(task.uid)}
        emptyState="No tasks to show."
      />

    </div>
  );
}
