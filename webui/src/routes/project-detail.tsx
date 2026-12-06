import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useProjectSummary, useTaskList } from "@/api/queries";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { StatusBadge } from "@/components/StatusBadge";
import { TaskFormDialog } from "@/components/tasks/TaskFormDialog";
import { TaskTable } from "@/components/tasks/TaskTable";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import { formatDate } from "@/lib/format";
import { TASK_TABLE_DEFAULT_SORT, taskSortFromSearchParams } from "@/lib/task-sort";
import { statusLabel, statusTone } from "@/lib/status";

/**
 * The project detail.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * pasting `/projects/<uid>` into a fresh tab opens the project. The
 * back link is a link too, and it points at the project list.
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
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);

  const summaryQuery = useProjectSummary(uid);

  const filters = taskFiltersFromSearchParams(searchParams);
  const status = taskStatusFilterFromSearchParams(searchParams);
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
    q: filters.q || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
  });

  const rows = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data]);
  const total = tasksQuery.data?.total ?? 0;

  const returnTo = searchParams.get("returnTo");
  const backTo = returnTo && returnTo.startsWith("/") ? returnTo : "/projects";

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

  if (summaryQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (summaryQuery.isError || !summaryQuery.data) {
    return (
      <div className="space-y-4">
        <Breadcrumbs items={[{ label: "Productivity" }, { label: "Projects" }, { label: "Not found" }]} />
        <h2 className="text-lg font-semibold text-ink">Project not found</h2>
        <Button variant="outline" size="sm" asChild>
          <Link to="/projects">Back to the projects</Link>
        </Button>
      </div>
    );
  }

  const project = summaryQuery.data;
  const progressPercent = Math.round(project.progress * 100);

  return (
    <div className="space-y-6">
      <PageHeader
        title={project.name}
        breadcrumbs={
          <Breadcrumbs
            items={[
              { label: "Productivity" },
              { label: "Projects", to: "/projects" },
              { label: project.name },
            ]}
          />
        }
        actions={
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            Add task
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge tone={statusTone(project.status)}>{statusLabel(project.status)}</StatusBadge>
        <Button variant="ghost" size="sm" asChild>
          <Link to={backTo}>Back to the projects</Link>
        </Button>
      </div>

      {project.description ? <p className="text-sm text-ink-muted">{project.description}</p> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Progress" value={`${progressPercent}%`} progress={progressPercent} />
        <StatCard label="Tasks" value={project.total_tasks} />
        <StatCard label="Open" value={project.open_tasks} />
        <StatCard
          label="Deadline"
          value={project.deadline ? formatDate(project.deadline) : "None"}
          caption={project.start_date ? `Started: ${formatDate(project.start_date)}` : undefined}
        />
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">Project tasks ({total})</h3>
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
          hiddenFilters={["project"]}
          selectable
          onOpen={(task) => {
            const back = `/projects/${encodeURIComponent(uid ?? "")}`;
            navigate(`/tasks/${encodeURIComponent(task.uid)}?returnTo=${encodeURIComponent(back)}`);
          }}
          emptyState="No tasks in this project."
        />
      </section>

      <TaskFormDialog
        open={creating}
        onOpenChange={setCreating}
        defaultProjectId={uid ?? null}
        onSaved={() => {
          void tasksQuery.refetch();
        }}
      />
    </div>
  );
}
