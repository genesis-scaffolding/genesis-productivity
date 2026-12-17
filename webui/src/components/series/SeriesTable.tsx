import { useMemo, useState, type ReactNode } from "react";
import { Pencil, XCircle } from "lucide-react";

import { ApiError } from "@/api/client";
import { useCancelSeries } from "@/api/mutations";
import type { ProjectOut, RecurrenceSeriesSummaryOut } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SeriesFormDialog } from "@/components/SeriesFormDialog";
import { ListTable } from "@/components/table/ListTable";
import { rowActionsColumn } from "@/components/table/row-actions";
import type { SortSpec } from "@/lib/query-params";
import type { ViewChoice } from "@/lib/view-mode";
import { useToast } from "@/providers/toast-provider";
import { StatusFilterPanel } from "@/components/filters/StatusFilter";
import { SERIES_STATUSES, seriesStatusLabel } from "@/lib/series";
import { buildSeriesColumns } from "./series-columns";

/** The statuses the series can be filtered by. */
const SERIES_STATUS_OPTIONS = SERIES_STATUSES.map((value) => ({
  value,
  label: seriesStatusLabel(value),
}));

export interface SeriesTableProps {
  /** The rows of the current page. */
  rows: RecurrenceSeriesSummaryOut[];
  /** The projects, for the name of the project a series belongs to. */
  projects: ProjectOut[];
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
  /** Where the current occurrence's task is. */
  taskHref?: (taskUid: string) => string;
  /** The search. */
  search?: { value: string; onCommit: (value: string) => void; placeholder?: string };
  /** The status filter. */
  statusFilter?: { value: string; onChange: (value: string) => void };
}

/**
 * The series table.
 *
 * It knows the series columns and the series' own actions. It knows
 * nothing about the page it is on: it takes rows, the sort and the
 * page as props.
 *
 * The two row actions open the series form and the series
 * cancellation, so the reader never has to find the original task to
 * stop a recurrence (ADR-033).
 */
export function SeriesTable({
  rows,
  projects,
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
  taskHref,
  search,
  statusFilter,
}: SeriesTableProps) {
  const cancelSeries = useCancelSeries();
  const toast = useToast();

  const [editing, setEditing] = useState<RecurrenceSeriesSummaryOut | null>(null);
  const [cancelling, setCancelling] = useState<RecurrenceSeriesSummaryOut | null>(null);

  const columns = useMemo(() => {
    const seriesColumns = buildSeriesColumns({ projects, taskHref });
    return [
      ...seriesColumns,
      rowActionsColumn<RecurrenceSeriesSummaryOut>({
        label: (series) => series.title,
        actions: (series) => [
          {
            label: "Edit",
            icon: <Pencil aria-hidden="true" className="size-4" />,
            onSelect: () => setEditing(series),
          },
          {
            label: "Cancel series",
            icon: <XCircle aria-hidden="true" className="size-4" />,
            danger: true,
            separatorBefore: true,
            onSelect: () => setCancelling(series),
          },
        ],
      }),
    ];
  }, [projects, taskHref]);

  return (
    <>
      <ListTable<RecurrenceSeriesSummaryOut>
        columns={columns}
        rows={rows}
        getRowId={(series) => series.uid}
        // The selection's label is the series' title: "Select
        // r-3fbhal" tells nobody which series.
        getRowLabel={(series) => series.title}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        loading={loading}
        caption={caption}
        emptyState={emptyState ?? "No recurrence series to show."}
        controls={{
          search: search
            ? { id: "series-search", value: search.value, onCommit: search.onCommit, placeholder: search.placeholder }
            : undefined,
          filters: statusFilter
            ? {
                count: statusFilter.value === "" ? 0 : 1,
                content: (
                  <StatusFilterPanel
                    options={SERIES_STATUS_OPTIONS}
                    value={statusFilter.value}
                    onChange={statusFilter.onChange}
                    everyLabel="Every status"
                  />
                ),
                onClear: () => statusFilter.onChange(""),
              }
            : undefined,
          sort: { levels: sort, onChange: onSortChange },
          viewing: {
            view: { choice: view, onChange: onViewChange },
            group: onGroupByChange ? { value: groupBy ?? null, onChange: onGroupByChange } : undefined,
          },
        }}
      />

      <SeriesFormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        series={editing}
      />

      <ConfirmDialog
        open={cancelling !== null}
        title={`Cancel the series "${cancelling?.title ?? ""}"?`}
        description="Every open occurrence after the current one is cancelled. The current occurrence and the completed history stay."
        confirmLabel="Cancel series"
        busy={cancelSeries.isPending}
        onConfirm={() => {
          const series = cancelling;
          if (!series) return;
          cancelSeries.mutate(series.uid, {
            onSuccess: () => {
              toast.push(`Cancelled the series: ${series.title}`, "success");
              setCancelling(null);
            },
            onError: (error) => {
              toast.push(
                error instanceof ApiError ? error.message : "The series was not cancelled.",
                "danger",
              );
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
      />
    </>
  );
}
