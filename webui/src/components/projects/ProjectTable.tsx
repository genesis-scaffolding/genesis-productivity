import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Check, Pencil, Trash2 } from "lucide-react";

import { ApiError } from "@/api/client";
import { useDeleteProject } from "@/api/mutations";
import type { ProjectOut } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { ConditionRow, type ConditionChip } from "@/components/filters/FilterChip";
import { StatusFilterList } from "@/components/filters/StatusFilter";
import { ListTable } from "@/components/table/ListTable";
import { rowActionsColumn } from "@/components/table/row-actions";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";
import type { StatusFilter } from "@/lib/filters";
import type { SortSpec } from "@/lib/query-params";
import type { ViewChoice } from "@/lib/view-mode";
import { useToast } from "@/providers/toast-provider";
import { ProjectBulkBar } from "./ProjectBulkBar";
import { buildProjectColumns, projectHref } from "./project-columns";
import { useSelectedProjects } from "./use-selected-projects";

/** The statuses the projects can be filtered by. */
const PROJECT_STATUS_OPTIONS = PROJECT_STATUSES.map((value) => ({
  value,
  label: statusLabel(value),
}));

export interface ProjectTableProps {
  /** The rows of the current page. */
  rows: ProjectOut[];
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
  /** The server-driven sort. */
  sort: SortSpec[];
  /** The sort change. */
  onSortChange: (sort: SortSpec[]) => void;
  /**
   * The way the list is drawn.
   *
   * `auto` lets the room decide: a table when the table has the room
   * for its columns, cards when it does not.
   */
  view?: ViewChoice;
  /** The reader chooses the way the list is drawn. */
  onViewChange?: (choice: ViewChoice) => void;
  /** The column the rows are grouped by. */
  groupBy?: string | null;
  /** The group-by changes. */
  onGroupByChange?: (columnId: string | null) => void;
  /** The state of a list with no rows. */
  emptyState?: ReactNode;
  /** The list's caption, for the screen reader. */
  caption?: string;
  /** The search. */
  search?: { value: string; onCommit: (value: string) => void; placeholder?: string };
  /** The status filter. */
  statusFilter?: { value: StatusFilter; onChange: (value: StatusFilter) => void };
  /**
   * Every filter goes.
   *
   * Absent means the status filter goes on its own.
   */
  onClearFilters?: () => void;

  // --- the selection and the actions -------------------------------------
  /** The list offers the selection. */
  selectable?: boolean;
  /**
   * The selection, when the caller owns it.
   *
   * The table keeps its own selection when the caller does not pass
   * this and the change below.
   */
  selectedIds?: Set<string>;
  /** The selection change, when the caller owns the selection. */
  onSelectionChange?: (ids: Set<string>) => void;
  /**
   * The table draws its own bulk bar.
   *
   * The bar is fixed to the bottom of the screen, so two of them
   * cover each other.
   */
  bulkBar?: boolean;
}

/**
 * The project table.
 *
 * It knows the project columns and the project's own page. It knows
 * nothing about the page it is on: it takes rows, the sort and the
 * page as props.
 *
 * The projects are cards by default: a project is a name and a
 * story, and the card carries them. The table is there for the
 * reader who wants to scan the columns.
 */
export function ProjectTable({
  rows,
  loading = false,
  total,
  page,
  pageSize,
  onPageChange,
  sort,
  onSortChange,
  view = "auto",
  onViewChange,
  groupBy,
  onGroupByChange,
  emptyState,
  caption,
  search,
  statusFilter,
  onClearFilters,
  selectable = false,
  selectedIds,
  onSelectionChange,
  bulkBar = true,
}: ProjectTableProps) {
  const deleteProject = useDeleteProject();
  const toast = useToast();

  const [editing, setEditing] = useState<ProjectOut | null>(null);
  const [deleting, setDeleting] = useState<ProjectOut | null>(null);
  const [ownSelectedIds, setOwnSelectedIds] = useState<Set<string>>(new Set());

  // The caller may own the selection: a page that draws more than
  // one table holds the selection itself and hands it to every
  // table. Without the caller the table keeps its own.
  const callerOwnsSelection = selectedIds !== undefined && onSelectionChange !== undefined;
  const effectiveSelectedIds = callerOwnsSelection ? selectedIds : ownSelectedIds;

  const changeSelection = useCallback(
    (ids: Set<string>) => {
      if (callerOwnsSelection && onSelectionChange) {
        onSelectionChange(ids);
        return;
      }
      setOwnSelectedIds(ids);
    },
    [callerOwnsSelection, onSelectionChange],
  );

  // The conditions: the chips of the active filters. They are the
  // reader's evidence that the list is filtered.
  const statusChips = useMemo<Array<ConditionChip>>(() => {
    if (!statusFilter || statusFilter.value.all) return [];
    return statusFilter.value.statuses.map((value) => ({
      id: `status:${value}`,
      label: statusLabel(value),
      remove: () => {
        const selected = statusFilter.value.statuses.filter((candidate) => candidate !== value);
        statusFilter.onChange(
          selected.length === 0 ? { statuses: [], all: true } : { statuses: selected, all: false },
        );
      },
    }));
  }, [statusFilter]);

  const columns = useMemo(() => {
    const projectColumns = buildProjectColumns({ openHref: projectHref });
    return [
      ...projectColumns,
      rowActionsColumn<ProjectOut>({
        label: (project) => project.name,
        actions: (project) => [
          {
            label: "Open",
            href: projectHref(project),
          },
          // The selection has a home of its own in the menu too:
          // one tap adds the row. The list draws the selection's
          // strip as well, so both ways work; the menu is how a
          // selection is started from a table row.
          {
            label: effectiveSelectedIds.has(project.uid) ? "Remove from selection" : "Select",
            icon: <Check aria-hidden="true" className="size-4" />,
            onSelect: () => {
              const next = new Set(effectiveSelectedIds);
              if (next.has(project.uid)) next.delete(project.uid);
              else next.add(project.uid);
              changeSelection(next);
            },
          },
          {
            label: "Edit",
            icon: <Pencil aria-hidden="true" className="size-4" />,
            onSelect: () => setEditing(project),
          },
          {
            label: "Delete",
            icon: <Trash2 aria-hidden="true" className="size-4" />,
            danger: true,
            separatorBefore: true,
            onSelect: () => setDeleting(project),
          },
        ],
      }),
    ];
  }, [effectiveSelectedIds, changeSelection]);

  // The selection survives a page change and a filter change, so the
  // selected projects are not always the projects on the page. The
  // ones that are not on the page are read from the API, so the bulk
  // bar can name them before it acts on them.
  const { selectedProjects, visibleIds } = useSelectedProjects(rows, effectiveSelectedIds);

  // The count of the selected rows that are not on the page. The bar
  // prints it as it is given: only the caller knows how many of the
  // selected rows are off the page.
  const offPageCount = useMemo(
    () => [...effectiveSelectedIds].filter((uid) => !visibleIds.has(uid)).length,
    [effectiveSelectedIds, visibleIds],
  );

  // The bulk bar is fixed to the bottom of the screen, so the list
  // needs room under it: without the room the last row of the table
  // hides behind the bar.
  const bulkBarRoom = selectable && bulkBar && effectiveSelectedIds.size > 0 ? "pb-24 md:pb-14" : "";

  return (
    <>
      <ListTable<ProjectOut>
        columns={columns}
        rows={rows}
        getRowId={(project) => project.uid}
        // The selection's label is the project's name: "Select
        // p-3fbhal" tells nobody which project.
        getRowLabel={(project) => project.name}
        // The card carries the project's description: it is what
        // makes the card a card.
        cardDescription={(project) => project.description ?? ""}
        selectable={selectable}
        selectedIds={effectiveSelectedIds}
        onSelectionChange={changeSelection}
        bottomRoom={bulkBarRoom}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        loading={loading}
        caption={caption}
        emptyState={emptyState ?? "No projects to show."}
        controls={{
          search: search
            ? { id: "projects-search", value: search.value, onCommit: search.onCommit, placeholder: search.placeholder }
            : undefined,
          filters: statusFilter
            ? {
                count: statusChips.length,
                content: (
                  <section className="space-y-1.5">
                    <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">
                      Status
                    </h3>
                    <StatusFilterList
                      options={PROJECT_STATUS_OPTIONS}
                      value={statusFilter.value.all ? [] : statusFilter.value.statuses}
                      onChange={(next) =>
                        statusFilter.onChange(
                          next.length === 0
                            ? { statuses: [], all: true }
                            : { statuses: next, all: false },
                        )
                      }
                    />
                  </section>
                ),
                // Every filter goes: every status is shown again, and
                // the text filter with it. The tasks page does the
                // same, so the two surfaces read alike.
                onClear:
                  onClearFilters ?? (() => statusFilter.onChange({ statuses: [], all: true })),
              }
            : undefined,
          sort: { levels: sort, onChange: onSortChange },
          viewing: {
            view: { choice: view, onChange: onViewChange },
            group: onGroupByChange ? { value: groupBy ?? null, onChange: onGroupByChange } : undefined,
          },
          conditions: statusChips.length > 0 ? <ConditionRow chips={statusChips} /> : undefined,
        }}
      />

      {selectable && bulkBar ? (
        <ProjectBulkBar
          selectedIds={effectiveSelectedIds}
          selectedProjects={selectedProjects}
          visibleIds={visibleIds}
          offPageCount={offPageCount}
          onClear={() => changeSelection(new Set())}
        />
      ) : null}

      <ProjectFormDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        project={editing}
      />

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete "${deleting?.name ?? ""}"?`}
        description="The project is deleted. Its tasks are not."
        busy={deleteProject.isPending}
        onConfirm={() => {
          const project = deleting;
          if (!project) return;
          deleteProject.mutate(project.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${project.name}`, "success");
              setDeleting(null);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </>
  );
}
