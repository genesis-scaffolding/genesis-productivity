import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useJournalPeriod, useProjectList, useProjects, useTaskList, type TaskListQuery } from "@/api/queries";
import type { CollectionPage, TaskOut } from "@/api/types";
import { JournalEditor } from "@/components/JournalEditor";
import { CountSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { Markdown } from "@/components/Markdown";
import { PageHeader } from "@/components/PageHeader";
import { StatStrip } from "@/components/StatStrip";
import { TaskBulkBar } from "@/components/tasks/TaskBulkBar";
import { TaskTable } from "@/components/tasks/TaskTable";
import { useSelectedTasks } from "@/components/tasks/use-selected-tasks";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EMPTY_TASK_FILTERS } from "@/lib/filters";
import { DEFAULT_LIMIT, type SortSpec } from "@/lib/query-params";
import { TASK_TABLE_DEFAULT_SORT } from "@/lib/task-sort";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

/**
 * The dashboard.
 *
 * Three views of the open work and one count of the active projects.
 * Each of the four numbers is its own query, with the API's own
 * filters: the API counts what matches, and the browser never counts
 * the rows it happened to receive. The same is true of the three
 * tables: each one is a query with its own window, not a slice of one
 * big list.
 *
 * The tables show the open work only. A task that is ticked off is
 * gone from the table and from the count: the completed work had its
 * own fetch and merge once, and it is gone, because the merge is
 * where duplicated rows came from and the count it fed never moved
 * when a task was ticked off. The open query's `total` is the count,
 * and it settles on what the server holds after every patch.
 */

/** The page size of every table on the page. */
const PAGE_SIZE = DEFAULT_LIMIT;

/** The open statuses: a task that is still work. */
const OPEN_STATUSES = ["needs-action", "in-progress"];

/** The calendar day of a date, in the browser's timezone. */
function toDay(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Today, in the browser's timezone. */
function today(): string {
  return toDay(new Date());
}

/** The day that is `days` days from today. */
function dayFromToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDay(date);
}

/** The end of a calendar day, as the API's datetime windows want it. */
function endOfDay(day: string): string {
  return `${day}T23:59:59Z`;
}

/** The start of a calendar day, as the API's datetime windows want it. */
function startOfDay(day: string): string {
  return `${day}T00:00:00Z`;
}

/** The query builder of one section of the dashboard. */
type BuildQuery = (sort: SortSpec[], offset: number) => TaskListQuery;

/** One section of the dashboard: its queries, its sort and its page. */
interface DashboardSection {
  sort: SortSpec[];
  setSort: (sort: SortSpec[]) => void;
  page: number;
  setPage: (page: number) => void;
  rows: CollectionPage<TaskOut> | undefined;
  /**
   * The number of rows that match the section's window.
   *
   * Undefined means the answer has not arrived. A zero would say
   * "there is nothing", and the browser does not know that yet.
   */
  total: number | undefined;
  loading: boolean;
}

/**
 * The state and the queries of one section of the dashboard.
 *
 * The section is one query of the API's own: the open work of its
 * window, paged the API's way. A task that is ticked off leaves the
 * window, so it leaves the table and the count with it: the count is
 * the query's own `total`, and it settles on what the server holds
 * after every patch.
 */
function useDashboardSection(defaultSort: SortSpec[], buildQuery: BuildQuery): DashboardSection {
  const [sort, setSort] = useState<SortSpec[]>(defaultSort);
  const [page, setPage] = useState(1);

  const open = useTaskList(buildQuery(sort, (page - 1) * PAGE_SIZE));

  return {
    sort,
    setSort,
    page,
    setPage,
    rows: open.data,
    total: open.data?.total,
    loading: open.isPending,
  };
}

interface TaskSectionProps {
  /** The heading of the section. */
  title: string;
  /** The one-line explanation under the heading. */
  description: string;
  /** The state of a section with no rows. */
  emptyState: string;
  /** The section's query, its sort and its page. */
  section: DashboardSection;
  /** Where the "Open" affordance of a row points. */
  openHref: (uid: string) => string;
  /** The page's selection. */
  selectedIds: Set<string>;
  /** The page's selection change. */
  onSelectionChange: (ids: Set<string>) => void;
}

/**
 * One task table of the dashboard.
 *
 * The table is the same component the tasks page and the project page
 * use. The difference is that every filter control is hidden here:
 * the section's window is the filter.
 *
 * The selection is the page's: the sections share it, so a task
 * selected in one section is still selected in the others, and the
 * page draws one bar for all of them.
 */
function TaskSection({
  title,
  description,
  emptyState,
  section,
  openHref,
  selectedIds,
  onSelectionChange,
}: TaskSectionProps) {
  const rows = useMemo(() => section.rows?.items ?? [], [section.rows]);

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-lead font-semibold text-ink">
          {title} (
          {section.total === undefined ? (
            <CountSkeleton className="inline-block align-baseline" />
          ) : (
            section.total
          )}
          )
        </h3>
        <p className="text-body text-ink-muted">{description}</p>
      </div>
      <TaskTable
        rows={rows}
        loading={section.loading}
        total={section.total}
        page={section.page}
        pageSize={PAGE_SIZE}
        onPageChange={section.setPage}
        filters={EMPTY_TASK_FILTERS}
        onFiltersChange={() => undefined}
        status={{ statuses: OPEN_STATUSES, all: false }}
        onStatusChange={() => undefined}
        sort={section.sort}
        onSortChange={section.setSort}
        defaultSort={section.sort}
        hiddenFilters={["status", "tags", "project", "q", "from", "to", "hasProject", "hasSeries"]}
        // The dashboard displays the day's work. It is not a list the
        // reader filters, sorts or draws another way, so it shows no
        // controls. The headers still sort, because that belongs to
        // the table and not to the toolbar.
        showSortButton={false}
        showViewingOptions={false}
        openHref={(task) => openHref(task.uid)}
        // The dashboard's tables are selectable: the human asked to be
        // able to bulk edit a task where he sees it, and the dashboard
        // is where the day's work is. The selection is the page's, so
        // the sections share it, and the bar is the page's too: the
        // bar is fixed to the bottom of the screen, so two of them
        // would cover each other.
        selectable
        selectedIds={selectedIds}
        onSelectionChange={onSelectionChange}
        bulkBar={false}
        emptyState={emptyState}
      />
    </section>
  );
}

/**
 * The daily briefing.
 *
 * The briefing is the agent-written morning summary. It is a journal
 * entry of the type `briefing`, and the period rule is the API's: the
 * day itself owns the briefing of that day.
 *
 * The entry is read-only here. The Edit button opens the entry's own
 * page in its edit mode, and the "Write briefing" button creates the
 * entry through the shared editor.
 */
function DailyBriefing() {
  const navigate = useNavigate();
  const period = useJournalPeriod("briefing");
  const [writing, setWriting] = useState(false);

  const entry = period.data?.entry ?? null;

  return (
    <section className="space-y-3">
      <h3 className="text-body font-semibold tracking-wide text-ink-muted uppercase">
        Daily briefing —{" "}
        {period.isPending ? (
          <CountSkeleton className="inline-block w-24 align-baseline" />
        ) : (
          (period.data?.date ?? "")
        )}
      </h3>
      {period.isPending ? (
        <TextSkeleton lines={2} />
      ) : entry ? (
        <div className="space-y-2 rounded-[var(--radius)] border border-line bg-panel px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body font-medium text-ink">{entry.title ?? entry.date}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(`/journal/${encodeURIComponent(entry.uid)}?mode=edit`)}
            >
              Edit
            </Button>
          </div>
          <Markdown content={entry.content} />
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-body text-ink-muted">No briefing yet for today.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setWriting(true)}>
            Write briefing
          </Button>
        </div>
      )}

      <Dialog
        open={writing}
        onOpenChange={(open) => {
          if (!open) setWriting(false);
        }}
      >
        <DialogContent className={cn(DIALOG_BOUND, "max-w-3xl")}>
          <DialogHeader>
            <DialogTitle>Write the briefing</DialogTitle>
            <DialogDescription>
              The briefing is a journal entry of the type briefing. The content is markdown.
            </DialogDescription>
          </DialogHeader>
          <JournalEditor
            key="dashboard-briefing"
            defaultType="briefing"
            onSaved={(saved) => {
              setWriting(false);
              void period.refetch();
              navigate(`/journal/${encodeURIComponent(saved.uid)}`);
            }}
            onCancel={() => setWriting(false)}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}

/**
 * The dashboard.
 *
 * The landing page: what is on your plate.
 *
 * The page owns the selection of its three tables: the sections share
 * it, so a task selected in one section is still selected in the
 * others, and the page draws one bulk bar for all of them. The bar is
 * fixed to the bottom of the screen, so a bar per section would cover
 * the bar below it.
 */
export function Dashboard() {
  const location = useLocation();

  // The page's selection: the three sections share it.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  function taskHref(uid: string) {
    const returnTo = `${location.pathname}${location.search}`;
    return `/tasks/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  // The active projects: their own query, with the API's status
  // filter. Only the count is shown, so the page asks for one row.
  // The count is undefined until the query answers: a zero would say
  // "there is none", and the browser does not know that yet.
  const projectsQuery = useProjectList({
    limit: 1,
    offset: 0,
    sort: [{ field: "name", direction: "asc" }],
    status: ["in-progress"],
  });
  const activeProjects = projectsQuery.data?.total;

  // The assignments: assigned today or earlier, open or completed.
  const assignments = useDashboardSection(TASK_TABLE_DEFAULT_SORT, (sort, offset) => ({
    limit: PAGE_SIZE,
    offset,
    sort,
    status: OPEN_STATUSES,
    assigned_date_end: today(),
  }));

  // The deadlines: due in the next seven days, or already overdue.
  const deadlines = useDashboardSection(TASK_TABLE_DEFAULT_SORT, (sort, offset) => ({
    limit: PAGE_SIZE,
    offset,
    sort,
    status: OPEN_STATUSES,
    to: dayFromToday(7),
  }));

  // The appointments: scheduled in the next seven days.
  const appointments = useDashboardSection(
    [{ field: "scheduled_start", direction: "asc" }],
    (sort, offset) => ({
      limit: PAGE_SIZE,
      offset,
      sort,
      status: OPEN_STATUSES,
      scheduled_start_start: startOfDay(today()),
      scheduled_start_end: endOfDay(dayFromToday(7)),
    }),
  );

  // Every row on the screen: the rows of the three sections together.
  // The bar names the selected tasks, and it marks the ones that are
  // not on the screen as such, so it needs to know all of them.
  const rowsOnScreen = useMemo(
    () => [
      ...(assignments.rows?.items ?? []),
      ...(deadlines.rows?.items ?? []),
      ...(appointments.rows?.items ?? []),
    ],
    [assignments.rows, deadlines.rows, appointments.rows],
  );
  const { selectedTasks, visibleIds } = useSelectedTasks(rowsOnScreen, selectedIds);

  // The count of the selected tasks that are not on the screen. The
  // bar prints it as it is given: only the caller knows how many of
  // the selected tasks are off the screen.
  const offPageCount = useMemo(
    () => [...selectedIds].filter((uid) => !visibleIds.has(uid)).length,
    [selectedIds, visibleIds],
  );

  // Every project, for the bar's project action. The fetch waits
  // for a selection: the bar is only drawn when one exists, and
  // the three tables ask for the same key on their own.
  const allProjectsQuery = useProjects({ enabled: selectedIds.size > 0 });
  const allProjects = useMemo(() => allProjectsQuery.data?.items ?? [], [allProjectsQuery.data]);

  // The bar is fixed to the bottom of the screen, so the page needs
  // room under it: without the room the last row hides behind it.
  const bulkBarRoom = selectedIds.size > 0 ? "pb-24 md:pb-14" : "";

  return (
    <div className={`space-y-6 ${bulkBarRoom}`}>
      <PageHeader title="Today" caption="What's on your plate." />

      {/* The day's shape, in one strip. The windows are short here
          because the sections below say them in full: the strip is a
          glance, not a second description. */}
      <StatStrip
        figures={[
          {
            label: "Assignments",
            value: assignments.total,
            caption: "today or earlier",
            loading: assignments.total === undefined,
            to: "/tasks?status=needs-action&status=in-progress",
          },
          {
            label: "Deadlines",
            value: deadlines.total,
            caption: "next 7 days, or overdue",
            loading: deadlines.total === undefined,
          },
          {
            label: "Appointments",
            value: appointments.total,
            caption: "next 7 days",
            loading: appointments.total === undefined,
          },
          {
            label: "Projects",
            value: activeProjects,
            caption: "in progress",
            loading: activeProjects === undefined,
            to: "/projects?status=in-progress",
          },
        ]}
      />

      <TaskSection
        title="Active assignments"
        description="Assigned today or earlier."
        emptyState="No overdue or today assignments."
        section={assignments}
        openHref={taskHref}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
      />

      <TaskSection
        title="Deadlines"
        description="Due in the next 7 days or already overdue."
        emptyState="Nothing due in the next 7 days."
        section={deadlines}
        openHref={taskHref}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
      />

      <TaskSection
        title="Appointments"
        description="Scheduled in the next 7 days (meetings, inspections, events)."
        emptyState="Nothing scheduled in the next 7 days."
        section={appointments}
        openHref={taskHref}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
      />

      <p className="text-label text-ink-muted">
        Every number and every table above is a separate query against the API, with the API's own filters.
      </p>

      <DailyBriefing />

      {/* The page's one bar: the three sections share the selection
          it acts on, so there is one bar and not one per section. */}
      <TaskBulkBar
        selectedIds={selectedIds}
        selectedTasks={selectedTasks}
        visibleIds={visibleIds}
        offPageCount={offPageCount}
        projects={allProjects}
        onClear={() => setSelectedIds(new Set())}
      />
    </div>
  );
}
