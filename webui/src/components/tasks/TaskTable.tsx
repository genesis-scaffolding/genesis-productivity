import { useEffect, useMemo, useState } from "react";
import { MoreVertical, Pencil, Play, SquarePen, Trash2 } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteTask, useUpdateTask } from "@/api/mutations";
import { useProjects } from "@/api/queries";
import type { TaskOut, TaskUpdateBody } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FocusStartDialog } from "@/components/FocusStartDialog";
import { LogSessionDialog } from "@/components/LogSessionDialog";
import { DataTable, tableMinWidth, type Column } from "@/components/table/DataTable";
import { ViewModeButton } from "@/components/ViewModeButton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/providers/toast-provider";
import type { TaskFilters, TaskStatusFilter } from "@/lib/filters";
import { useViewMode } from "@/hooks/use-view-mode";
import type { ViewChoice, ViewMode } from "@/lib/view-mode";
import type { SortSpec } from "@/lib/query-params";
import {
  DEFAULT_TASK_COLUMNS,
  TASK_COLUMN_IDS,
  type TaskColumnId,
} from "@/lib/task-sort";
import { TaskBulkBar } from "./TaskBulkBar";
import { TaskFilters as TaskFilterControls } from "./TaskFilters";
import { buildTaskColumns, ACTIONS_WIDTH } from "./task-columns";
import type { TaskBulkActionId } from "./task-bulk";
import { useSelectedTasks } from "./use-selected-tasks";

const COLUMN_STORAGE_KEY = "genesis.tasks.columns";

/**
 * The columns the table showed before every column was on by default.
 *
 * The old default was written on every mount, so a browser that had
 * never been asked anything held exactly this set. It is
 * indistinguishable from a choice, so it is migrated to the new
 * default.
 */
const PREVIOUS_DEFAULT_TASK_COLUMNS: TaskColumnId[] = [
  "title",
  "status",
  "priority",
  "project",
  "deadline",
];

/** The version of the stored format. The old one was a bare array. */
const COLUMN_STORAGE_VERSION = 2;

/** True when two column sets hold the same ids. */
function sameColumns(left: TaskColumnId[], right: TaskColumnId[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

/**
 * The columns the browser holds.
 *
 * The stored value is `{ v, columns }`. A value in the old format (a
 * bare array) is a browser that predates the version: it is read as
 * the old default, so it moves to the new one, and any other choice
 * the human made in it is kept.
 */
function readStoredColumns(): TaskColumnId[] {
  try {
    const raw = window.localStorage.getItem(COLUMN_STORAGE_KEY);
    if (!raw) return DEFAULT_TASK_COLUMNS;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const stored = (parsed as { v?: unknown; columns?: unknown });
      if (stored.v !== COLUMN_STORAGE_VERSION || !Array.isArray(stored.columns)) {
        return DEFAULT_TASK_COLUMNS;
      }
      const columns = stored.columns.filter((value): value is TaskColumnId =>
        (TASK_COLUMN_IDS as readonly string[]).includes(value as string),
      );
      return columns.length > 0 ? columns : DEFAULT_TASK_COLUMNS;
    }
    if (!Array.isArray(parsed)) return DEFAULT_TASK_COLUMNS;
    const columns = parsed.filter((value): value is TaskColumnId =>
      (TASK_COLUMN_IDS as readonly string[]).includes(value as string),
    );
    // The old format: the set the table showed by default is the one
    // a browser that was never asked anything holds. It moves to the
    // new default; anything else was a choice and is kept.
    if (sameColumns(columns, PREVIOUS_DEFAULT_TASK_COLUMNS)) return DEFAULT_TASK_COLUMNS;
    return columns.length > 0 ? columns : DEFAULT_TASK_COLUMNS;
  } catch {
    return DEFAULT_TASK_COLUMNS;
  }
}

export interface TaskTableProps {
  // --- the data -----------------------------------------------------------
  /** The rows of the current page. */
  rows: TaskOut[];
  /** The rows are loading. */
  loading?: boolean;
  /** The number of rows that match the filters. */
  total: number;
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /** The page change. */
  onPageChange: (page: number) => void;

  // --- the filters -------------------------------------------------------
  /** Filters the caller imposes. Applied on top of the user's own filters. */
  fixedFilters?: TaskFilters;
  /** The user's own filters. The caller reads them from the URL. */
  filters: TaskFilters;
  /** The filter change. The caller writes it back to the URL. */
  onFiltersChange: (filters: TaskFilters) => void;
  /** The status filter. */
  status: TaskStatusFilter;
  /** The status filter change. */
  onStatusChange: (status: TaskStatusFilter) => void;
  /** The filter controls to hide, because the caller fixed them. */
  hiddenFilters?: Array<keyof TaskFilters>;
  /**
   * The columns this table does not have.
   *
   * A project's own page lists that project's tasks, so the project
   * column says the same thing in every row. The column is not there
   * and the chooser does not offer it.
   */
  hiddenColumns?: TaskColumnId[];

  // --- the sort ----------------------------------------------------------
  /** The server-driven sort. */
  sort: SortSpec[];
  /** The sort change. */
  onSortChange: (sort: SortSpec[]) => void;
  /** The sort the table falls back to. */
  defaultSort?: SortSpec[];

  // --- the columns -------------------------------------------------------
  /** The visible columns. The caller owns them when it passes them. */
  columns?: TaskColumnId[];
  /** The column change. */
  onColumnsChange?: (columns: TaskColumnId[]) => void;
  /** The row density. */
  density?: "comfortable" | "compact";

  // --- the selection and the actions -------------------------------------
  /** The table offers the selection. */
  selectable?: boolean;
  /**
   * The selection, when the caller owns it.
   *
   * The table keeps its own selection when the caller does not pass
   * this and the change below: a table on a page of its own owns the
   * selection, and it must not survive a navigation.
   *
   * A page that draws more than one table owns the selection itself:
   * the sections share it, so the selection of one section is the
   * selection of the page.
   */
  selectedIds?: Set<string>;
  /** The selection change, when the caller owns the selection. */
  onSelectionChange?: (ids: Set<string>) => void;
  /**
   * The table draws its own bulk bar.
   *
   * The bar is fixed to the bottom of the screen, so two of them
   * cover each other. A page that draws more than one table draws
   * one bar for the page and passes `false` here.
   */
  bulkBar?: boolean;
  /**
   * The bulk actions the bar offers.
   *
   * The list covers the surface's actions too: the date action
   * carries the assigned date, the deadline and the scheduled start.
   */
  bulkActions?: TaskBulkActionId[];
  /**
   * Where the "Open" affordance of a row points.
   *
   * The affordance is a real anchor, so it can be middle-clicked and
   * copied (ADR-037 section 6.5 A).
   */
  openHref: (task: TaskOut) => string;
  /** The columns whose cells are editable. */
  editableColumns?: TaskColumnId[];

  // --- the view -----------------------------------------------------------
  /**
   * The way the list is drawn.
   *
   * `auto` lets the room decide: a table when the table has the room
   * for its columns, cards when it does not.
   */
  view?: ViewChoice;
  /** The reader chooses the way the list is drawn. */
  onViewChange?: (choice: ViewChoice) => void;

  /**
   * The column the rows are grouped by.
   *
   * The column's id. The groups are of the rows the list has, so the
   * groups and their counts are of this page.
   */
  groupBy?: string | null;
  /** The group-by changes. */
  onGroupByChange?: (columnId: string | null) => void;

  // --- the presentation --------------------------------------------------
  /** The state of a table with no rows. */
  emptyState?: React.ReactNode;
  /** The table's caption. */
  caption?: string;
}

/**
 * The task table.
 *
 * It knows the task columns, the task cell renderers, the task row
 * actions, which cells are editable and the bulk actions. It knows
 * nothing about the page it is on: it takes rows, the filters, the
 * sort and the page as props. It navigates nowhere itself: the "Open"
 * affordance is an anchor built from the `openHref` the caller gives
 * it, so the URL of the row is the browser's, not the router's.
 *
 * The selection lives here, in one `useState`, unless the caller owns
 * it: a page with more than one table holds the selection itself and
 * hands it to every table, so the sections share one selection and one
 * bar. The selection is keyed by the task uid, never by the row index
 * (ADR-034).
 */
export function TaskTable({
  rows,
  loading = false,
  total,
  page,
  pageSize,
  onPageChange,
  fixedFilters,
  filters,
  onFiltersChange,
  status,
  onStatusChange,
  hiddenFilters = [],
  hiddenColumns = [],
  sort,
  onSortChange,
  defaultSort,
  columns,
  onColumnsChange,
  density = "comfortable",
  selectable = false,
  selectedIds,
  onSelectionChange,
  bulkBar = true,
  bulkActions,
  openHref,
  // The title links to the task, so it is not an editable cell.
  editableColumns = ["status", "priority", "project", "deadline", "assigned", "scheduled"],
  emptyState,
  caption,
  view = "auto",
  onViewChange,
  groupBy,
  onGroupByChange,
}: TaskTableProps) {
  const projectsQuery = useProjects();
  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data]);
  // Where the table is, so the edit page can send the person back
  // to this list and not to somewhere else.
  const location = useLocation();

  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const toast = useToast();

  const [ownSelectedIds, setOwnSelectedIds] = useState<Set<string>>(new Set());
  const [internalColumns, setInternalColumns] = useState<TaskColumnId[]>(readStoredColumns);
  const [deletingTask, setDeletingTask] = useState<TaskOut | null>(null);
  const [focusingTask, setFocusingTask] = useState<TaskOut | null>(null);
  const [loggingTask, setLoggingTask] = useState<TaskOut | null>(null);

  // The caller may own the selection: a page that draws more than one
  // table holds the selection itself and hands it to every table, so
  // the sections share one selection and one bar. Without the caller
  // the table keeps its own, exactly as before.
  const callerSelectedIds = selectedIds;
  const callerSelectionChange = onSelectionChange;
  const callerOwnsSelection = callerSelectedIds !== undefined && callerSelectionChange !== undefined;
  const effectiveSelectedIds = callerOwnsSelection ? callerSelectedIds : ownSelectedIds;

  // A selection is in progress.
  //
  // While the selection is not empty, the rows' widgets are off: the
  // title is not a link, the row's menu does not open and the
  // editable cells are not buttons. A tap that was meant for a task
  // then lands on the selection, and a mistap cannot open a task or
  // start an edit.
  //
  // The flag is derived from the selection, so it cannot go stale: it
  // is true on the same render the selection is.
  const isSelecting = effectiveSelectedIds.size > 0;

  function changeSelection(ids: Set<string>) {
    if (callerOwnsSelection && callerSelectionChange) {
      callerSelectionChange(ids);
      return;
    }
    setOwnSelectedIds(ids);
  }

  const activeColumns = columns ?? internalColumns;

  useEffect(() => {
    try {
      window.localStorage.setItem(
        COLUMN_STORAGE_KEY,
        JSON.stringify({ v: COLUMN_STORAGE_VERSION, columns: internalColumns }),
      );
    } catch {
      // The column choice is a convenience; a browser that refuses to
      // store it still works.
    }
  }, [internalColumns]);

  function changeColumns(next: TaskColumnId[]) {
    setInternalColumns(next);
    onColumnsChange?.(next);
  }

  function patch(uid: string, body: TaskUpdateBody) {
    updateTask.mutate(
      { uid, body },
      {
        onError: (error) => {
          toast.push(error instanceof ApiError ? error.message : "The change was refused.", "danger");
        },
      },
    );
  }

  function toggleColumn(columnId: TaskColumnId, checked: boolean) {
    const next = checked
      ? [...activeColumns, columnId].filter(
          (value, index, all) => all.indexOf(value) === index && TASK_COLUMN_IDS.includes(value),
        )
      : activeColumns.filter((value) => value !== columnId);
    changeColumns(next);
  }

  const taskColumns = useMemo(
    () =>
      buildTaskColumns({
        projects,
        editableColumns,
        showProject: activeColumns.includes("project") && !hiddenColumns.includes("project"),
        onPatch: patch,
        openHref,
      }),
    // The columns are rebuilt when the projects or the visible columns
    // change; the patch function is stable enough for the table.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, activeColumns, editableColumns, openHref],
  );

  const visibleColumns = useMemo(
    () =>
      taskColumns.filter(
        (column) =>
          activeColumns.includes(column.id as TaskColumnId) &&
          !hiddenColumns.includes(column.id as TaskColumnId),
      ),
    [taskColumns, activeColumns, hiddenColumns],
  );

  const effectiveSort = sort.length > 0 ? sort : (defaultSort ?? []);

  const actionsColumn: Column<TaskOut> = {
    id: "actions",
    header: "",
    width: ACTIONS_WIDTH,
    // The row's menu is the card's corner.
    cardCorner: true,
    // The row's menu stays at the right edge: it is the row's most
    // used affordance and it must not scroll out of reach.
    sticky: "right",
    // While a selection is in progress the menu does not open: a tap
    // on the dots would land on the row's menu instead of on the
    // selection. The button stays where it is and goes quiet.
    render: (task, ctx) =>
      ctx.selecting ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled
          aria-label={`The actions of ${task.title}`}
        >
          <MoreVertical aria-hidden="true" className="size-4" />
        </Button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`The actions of ${task.title}`}>
              <MoreVertical aria-hidden="true" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link to={openHref(task)}>Open</Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setFocusingTask(task)}>
              <Play aria-hidden="true" className="size-4" />
              Focus
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setLoggingTask(task)}>
              <SquarePen aria-hidden="true" className="size-4" />
              Log session
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                to={`/tasks/${encodeURIComponent(task.uid)}/edit?returnTo=${encodeURIComponent(
                  `${location.pathname}${location.search}`,
                )}`}
              >
                <Pencil aria-hidden="true" className="size-4" />
                Edit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-danger"
              onSelect={() => setDeletingTask(task)}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
  };

  const allColumns = [...visibleColumns, actionsColumn];

  // The way the list is drawn.
  //
  // The room decides when the reader has not chosen: the list is a
  // table when the column it sits in is at least as wide as the
  // table's own minimum width, and cards when it is not. The list's
  // owner measures the column it is in, so a sidebar that collapses
  // gives the list the room it was waiting for.
  const { mode, containerRef } = useViewMode({
    choice: view,
    minWidth: tableMinWidth(allColumns, selectable) ?? 0,
  });

  /**
   * The button offers the other view.
   *
   * It writes the view it offers, not the view that happens to look
   * the same. The reader asked for the table, so the URL says the
   * table: the automatic behaviour is a different view, and it is
   * written when it is asked for.
   */
  function chooseOtherView() {
    const other: ViewMode = mode === "table" ? "cards" : "table";
    onViewChange?.(other);
  }

  // The selection survives a page change and a filter change, so the
  // selected tasks are not always the tasks on the page. The ones
  // that are not on the page are read from the API, so the bulk bar
  // can name them before it acts on them.
  const { selectedTasks, visibleIds } = useSelectedTasks(rows, effectiveSelectedIds);

  // The bulk bar is fixed to the bottom of the screen, so the list
  // needs room under it: without the room the last row of the table
  // hides behind the bar. A table that does not draw the bar itself
  // leaves the room to the page that draws it.
  const bulkBarRoom = selectable && bulkBar && effectiveSelectedIds.size > 0 ? "pb-24 md:pb-14" : "";

  return (
    <div ref={containerRef} className={`space-y-3 ${bulkBarRoom}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body text-ink-muted">
          {loading ? "Loading..." : `${total} task${total === 1 ? "" : "s"}`}
        </p>
        <div className="flex items-center gap-2">
          {onViewChange ? <ViewModeButton mode={mode} onChange={chooseOtherView} /> : null}
          <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm">
              Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Columns</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {TASK_COLUMN_IDS.filter((columnId) => !hiddenColumns.includes(columnId)).map((columnId) => (
              <DropdownMenuCheckboxItem
                key={columnId}
                checked={activeColumns.includes(columnId)}
                onCheckedChange={(checked) => toggleColumn(columnId, checked === true)}
                onSelect={(event) => event.preventDefault()}
              >
                {columnId}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
      </div>

      <TaskFilterControls
        filters={filters}
        onFiltersChange={onFiltersChange}
        status={status}
        onStatusChange={onStatusChange}
        hiddenFilters={hiddenFilters}
        fixedFilters={fixedFilters}
      />

      <DataTable<TaskOut>
        columns={allColumns}
        rows={rows}
        view={mode}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        getRowId={(task) => task.uid}
        // The card carries the task's description: it is what makes
        // the card a card, and a card without it says nothing about
        // the task beyond its title.
        cardDescription={(task) => task.description ?? ""}
        // The selection's label is the task's name: "Select
        // t-rs8ub6" tells nobody which task.
        getRowLabel={(task) => task.title}
        sort={effectiveSort}
        onSortChange={onSortChange}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        selectable={selectable}
        selectedIds={effectiveSelectedIds}
        onSelectionChange={changeSelection}
        selecting={isSelecting}
        loading={loading}
        density={density}
        caption={caption}
        emptyState={emptyState ?? "No tasks to show."}
        onEditError={(message) => toast.push(message, "danger")}
      />

      {selectable && bulkBar ? (
        <TaskBulkBar
          selectedIds={effectiveSelectedIds}
          selectedTasks={selectedTasks}
          visibleIds={visibleIds}
          projects={projects}
          actions={bulkActions}
          onClear={() => changeSelection(new Set())}
        />
      ) : null}

      {focusingTask ? (
        <FocusStartDialog
          key={`focus-${focusingTask.uid}`}
          open
          onOpenChange={(open) => {
            if (!open) setFocusingTask(null);
          }}
          taskId={focusingTask.uid}
        />
      ) : null}

      {loggingTask ? (
        <LogSessionDialog
          key={`log-${loggingTask.uid}`}
          open
          onOpenChange={(open) => {
            if (!open) setLoggingTask(null);
          }}
          taskId={loggingTask.uid}
        />
      ) : null}

      <ConfirmDialog
        open={deletingTask !== null}
        title={`Delete "${deletingTask?.title ?? ""}"?`}
        description="This cannot be undone."
        busy={deleteTask.isPending}
        onConfirm={() => {
          const task = deletingTask;
          if (!task) return;
          deleteTask.mutate(task.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${task.title}`, "success");
              setDeletingTask(null);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDeletingTask(null);
        }}
      />
    </div>
  );
}
