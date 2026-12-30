import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Pencil, Play, SquarePen, Trash2 } from "lucide-react";
import { useLocation } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteTask, useUpdateTask } from "@/api/mutations";
import { useProjects, type TaskOpenStatus } from "@/api/queries";
import type { TaskOut, TaskUpdateBody } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FocusStartDialog } from "@/components/FocusStartDialog";
import { LogSessionDialog } from "@/components/LogSessionDialog";
import { ListTable } from "@/components/table/ListTable";
import { rowActionsColumn } from "@/components/table/row-actions";
import { useToast } from "@/providers/toast-provider";
import type { TaskFilters, StatusFilter } from "@/lib/filters";
import type { ViewChoice } from "@/lib/view-mode";
import type { SortSpec } from "@/lib/query-params";
import {
  DEFAULT_TASK_COLUMNS,
  TASK_COLUMN_IDS,
  type TaskColumnId,
} from "@/lib/task-sort";
import { TaskBulkBar } from "./TaskBulkBar";
import {
  buildTaskConditions,
  clearTaskFilters,
  TaskConditions,
  TaskFilterPanel,
} from "./TaskFilterPanel";
import { buildTaskColumns, TASK_CARD_MIN_WIDTH } from "./task-columns";
import { useOutbox } from "@/hooks/use-outbox";
import { useSelectedTasks } from "./use-selected-tasks";

const COLUMN_STORAGE_KEY = "genesis.tasks.columns";

/**
 * The status a task had before it was completed, by uid.
 *
 * The memory of the untick: a completed task comes back the way it
 * was. It is a module map, not a component state: it is keyed by the
 * task's uid, it is shared by every table on the screen, and it
 * survives a remount, so completing a task, leaving the list and
 * coming back still reopens it the way it was. A full refresh clears
 * it, and the server state rebuilds it.
 */
const PREVIOUS_STATUS = new Map<string, TaskOpenStatus>();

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
const COLUMN_STORAGE_VERSION = 3;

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
  /**
   * The number of rows that match the filters.
   *
   * Undefined means the count is not known yet (ADR-046).
   */
  total: number | undefined;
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
  status: StatusFilter;
  /** The status filter change. */
  onStatusChange: (status: StatusFilter) => void;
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
  /**
   * The list shows the sort button.
   *
   * The button is the control for a list whose headers are not in
   * reach. A page that is only displaying information does not want
   * it: the day's work is not a list the reader sorts.
   */
  showSortButton?: boolean;
  /**
   * The list shows the viewing options.
   *
   * They are the choices about how the list is drawn: the view, the
   * group and the columns. A page that is only displaying information
   * does not want them.
   */
  showViewingOptions?: boolean;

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
  showSortButton = true,
  showViewingOptions = true,
  columns,
  onColumnsChange,
  density = "comfortable",
  selectable = false,
  selectedIds,
  onSelectionChange,
  bulkBar = true,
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

  // The pending marker (ADR-060 D3): a row whose uid has a queued
  // patch or create shows "waiting to sync", distinct from the
  // optimistic state the row already reads as. One subscription
  // for the table, not one per row.
  const { items: outboxItems } = useOutbox();
  const pendingTaskUids = useMemo(() => {
    const uids = new Set<string>();
    for (const item of outboxItems) {
      const payload = item.payload as { uid?: unknown } | null;
      if (typeof payload?.uid === "string") uids.add(payload.uid);
    }
    return uids;
  }, [outboxItems]);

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

  /**
   * The complete control of a row: one action, the decision of which
   * status the row moves to.
   *
   * The tick sends the patch `status: completed`; the untick sends
   * the status the row had before the tick, remembered in the map
   * when the tick went out (the server does not store it). The cache
   * is not written here: the mutation writes it optimistically before
   * the request and reverts it when the request is refused, for every
   * field the patch touches. A refused request also names the task in
   * a danger toast.
   */
  const completeTask = useCallback(
    function (task: TaskOut, complete: boolean) {
      // A refused patch reverts on its own (the mutation's `onError`);
      // what is left for the caller is to say so.
      const refusal = {
        onError: (error: unknown) => {
          toast.push(error instanceof ApiError ? error.message : "The change was refused.", "danger");
        },
      };
      const current = task.status;
      if (complete) {
        if (current === "completed" || current === "canceled") return;
        const was: TaskOpenStatus =
          current === "in-progress" ? "in-progress" : "needs-action";
        PREVIOUS_STATUS.set(task.uid, was);
        updateTask.mutate({ uid: task.uid, body: { status: "completed" } }, refusal);
      } else {
        const was = PREVIOUS_STATUS.get(task.uid) ?? "needs-action";
        PREVIOUS_STATUS.delete(task.uid);
        updateTask.mutate({ uid: task.uid, body: { status: was } }, refusal);
      }
    },
    [updateTask, toast],
  );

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
        onComplete: completeTask,
        isPending: (task) => pendingTaskUids.has(task.uid),
      }),
    // The columns are rebuilt when the projects or the visible columns
    // change; the patch function is stable enough for the table.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, activeColumns, editableColumns, openHref, pendingTaskUids],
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

  // The controls the list shows. A page that is only displaying
  // information hides them: the dashboard's sections are the day's
  // work, not a list the reader filters.
  const showsSearch = !hiddenFilters.includes("q");
  const showsFilters =
    !hiddenFilters.includes("status") ||
    !hiddenFilters.includes("tags") ||
    !hiddenFilters.includes("project") ||
    !hiddenFilters.includes("hasProject") ||
    !hiddenFilters.includes("hasSeries") ||
    !hiddenFilters.includes("from") ||
    !hiddenFilters.includes("to");

  // The conditions: the chips of the active filters. They are the
  // reader's evidence that the list is filtered.
  const conditions = useMemo(
    () =>
      buildTaskConditions({
        filters,
        status,
        projects,
        hiddenFilters,
        fixedFilters,
        onFiltersChange,
        onStatusChange,
      }),
    [filters, status, projects, hiddenFilters, fixedFilters, onFiltersChange, onStatusChange],
  );

  // The columns the reader can show or hide. The headers are the
  // column names, not the column keys.
  const columnOptions = useMemo(
    () =>
      taskColumns
        .filter((column) => TASK_COLUMN_IDS.includes(column.id as TaskColumnId))
        .filter((column) => !hiddenColumns.includes(column.id as TaskColumnId))
        .map((column) => ({
          id: column.id,
          header: column.header,
          visible: activeColumns.includes(column.id as TaskColumnId),
          onToggle: (visible: boolean) => toggleColumn(column.id as TaskColumnId, visible),
        })),
    // The options follow the columns and the choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [taskColumns, activeColumns, hiddenColumns],
  );

  const actionsColumn = rowActionsColumn<TaskOut>({
    label: (task) => task.title,
    actions: (task) => [
      {
        label: "Open",
        href: openHref(task),
      },
      // The row's checkbox is the complete control, so the selection
      // has a home of its own in the menu: one tap adds the row. This
      // is how a selection is started; once it is on, the menu goes
      // quiet and the row's tap is how the selection is extended and
      // a row is taken back.
      {
        label: effectiveSelectedIds.has(task.uid) ? "Remove from selection" : "Select",
        icon: <Check aria-hidden="true" className="size-4" />,
        onSelect: () => {
          const next = new Set(effectiveSelectedIds);
          if (next.has(task.uid)) next.delete(task.uid);
          else next.add(task.uid);
          changeSelection(next);
        },
      },
      {
        label: "Focus",
        icon: <Play aria-hidden="true" className="size-4" />,
        onSelect: () => setFocusingTask(task),
      },
      {
        label: "Log session",
        icon: <SquarePen aria-hidden="true" className="size-4" />,
        onSelect: () => setLoggingTask(task),
      },
      {
        label: "Edit",
        icon: <Pencil aria-hidden="true" className="size-4" />,
        href: `/tasks/${encodeURIComponent(task.uid)}/edit?returnTo=${encodeURIComponent(
          `${location.pathname}${location.search}`,
        )}`,
      },
      {
        label: "Delete",
        icon: <Trash2 aria-hidden="true" className="size-4" />,
        danger: true,
        separatorBefore: true,
        onSelect: () => setDeletingTask(task),
      },
    ],
  });

  const allColumns = [...visibleColumns, actionsColumn];

  // The selection survives a page change and a filter change, so the
  // selected tasks are not always the tasks on the page. The ones
  // that are not on the page are read from the API, so the bulk bar
  // can name them before it acts on them.
  const { selectedTasks, visibleIds } = useSelectedTasks(rows, effectiveSelectedIds);

  // The count of the selected rows that are not on the page. The bar
  // prints it as it is given: only the caller knows how many of the
  // selected rows are off the page.
  const offPageCount = useMemo(
    () => [...effectiveSelectedIds].filter((uid) => !visibleIds.has(uid)).length,
    [effectiveSelectedIds, visibleIds],
  );

  // The bulk bar is fixed to the bottom of the screen, so the list
  // needs room under it: without the room the last row of the table
  // hides behind the bar. A table that does not draw the bar itself
  // leaves the room to the page that draws it.
  const bulkBarRoom = selectable && bulkBar && effectiveSelectedIds.size > 0 ? "pb-24 md:pb-14" : "";

  return (
    <>
      <ListTable<TaskOut>
        columns={allColumns}
        cardMinWidth={TASK_CARD_MIN_WIDTH}
        rows={rows}
        getRowId={(task) => task.uid}
        // The selection's label is the task's name: "Select
        // t-rs8ub6" tells nobody which task.
        getRowLabel={(task) => task.title}
        // The card carries the task's description: it is what makes
        // the card a card, and a card without it says nothing about
        // the task beyond its title.
        cardDescription={(task) => task.description ?? ""}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        selectable={selectable}
        selectedIds={effectiveSelectedIds}
        onSelectionChange={changeSelection}
        loading={loading}
        density={density}
        caption={caption}
        emptyState={emptyState ?? "No tasks to show."}
        onEditError={(message) => toast.push(message, "danger")}
        bottomRoom={bulkBarRoom}
        controls={{
          search: showsSearch
            ? {
                id: "task-search",
                value: filters.q,
                onCommit: (q) => onFiltersChange({ ...filters, q }),
                placeholder: "Title or description",
              }
            : undefined,
          filters: showsFilters
            ? {
                count: conditions.filterCount,
                content: (
                  <TaskFilterPanel
                    filters={filters}
                    onFiltersChange={onFiltersChange}
                    status={status}
                    onStatusChange={onStatusChange}
                    hiddenFilters={hiddenFilters}
                  />
                ),
                onClear: () => clearTaskFilters(filters, onFiltersChange, onStatusChange),
              }
            : undefined,
          sort: { levels: effectiveSort, onChange: onSortChange, button: showSortButton },
          viewing: showViewingOptions
            ? {
                view: { choice: view, onChange: onViewChange },
                group: onGroupByChange ? { value: groupBy ?? null, onChange: onGroupByChange } : undefined,
                columns: columnOptions,
              }
            : undefined,
          conditions:
            conditions.chips.length > 0 ? <TaskConditions chips={conditions.chips} /> : undefined,
        }}
      />

      {selectable && bulkBar ? (
        <TaskBulkBar
          selectedIds={effectiveSelectedIds}
          selectedTasks={selectedTasks}
          visibleIds={visibleIds}
          offPageCount={offPageCount}
          projects={projects}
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
    </>
  );
}
