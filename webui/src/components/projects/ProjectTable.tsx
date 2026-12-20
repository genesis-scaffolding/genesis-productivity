import { useMemo, useState, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";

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
import { buildProjectColumns, projectHref } from "./project-columns";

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
}: ProjectTableProps) {
  const deleteProject = useDeleteProject();
  const toast = useToast();

  const [editing, setEditing] = useState<ProjectOut | null>(null);
  const [deleting, setDeleting] = useState<ProjectOut | null>(null);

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
  }, []);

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
