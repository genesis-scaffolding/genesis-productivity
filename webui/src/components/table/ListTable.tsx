import type { ReactNode } from "react";

import { DataTable, tableMinWidth, type Column } from "@/components/table/DataTable";
import { ViewModeButton } from "@/components/ViewModeButton";
import { useViewMode } from "@/hooks/use-view-mode";
import type { ViewChoice } from "@/lib/view-mode";
import type { SortSpec } from "@/lib/query-params";
import { cn } from "@/lib/utils";

/**
 * The shell of a list.
 *
 * It owns what every list owns: the count of the rows, the way the
 * list is drawn, the group the rows are in and the pager. The rows
 * themselves come from the columns the caller supplies.
 *
 * A list is not a task list and not a project list. The task table
 * and the project table are two lists that differ in their columns,
 * their filters and their actions, and both of them are this shell
 * around the same table.
 */
export interface ListTableProps<T> {
  /** The columns of the rows. */
  columns: Array<Column<T>>;
  /** The rows of the current page. */
  rows: Array<T>;
  /** The identity of a row. Never a row index. */
  getRowId: (row: T) => string;
  /**
   * A name for the row, for the selection's label.
   *
   * The identity is a uid, which is meaningless to a screen reader:
   * "Select t-rs8ub6" tells nobody which task. Absent means the
   * identity is the name.
   */
  getRowLabel?: (row: T) => string;
  /** The card's description. */
  cardDescription?: (row: T) => ReactNode;
  /** The count of the rows, in words: "19 tasks". */
  countLabel: string;
  /** The server-driven sort. */
  sort: SortSpec[];
  /** The server-driven sort change. */
  onSortChange: (sort: SortSpec[]) => void;
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /** The number of rows that match the filters. */
  total: number;
  /** The page change. */
  onPageChange: (page: number) => void;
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
  /**
   * The cards per row.
   *
   * A card stretched across a laptop is a card with a field of empty
   * space beside it, and the eye reads the space as part of the card.
   */
  cardsPerRow?: 1 | 2 | 3;
  /** The list offers the selection checkboxes. */
  selectable?: boolean;
  /** The selected row ids. */
  selectedIds?: ReadonlySet<string>;
  /** The selection change. */
  onSelectionChange?: (ids: Set<string>) => void;
  /** The rows are loading. */
  loading?: boolean;
  /** The state of a list with no rows. */
  emptyState?: ReactNode;
  /** The list's caption, for the screen reader. */
  caption?: string;
  /** The row density. */
  density?: "comfortable" | "compact";
  /** A refused edit. The caller shows it. */
  onEditError?: (message: string) => void;
  /** The controls in the header, beside the view button. */
  headerControls?: ReactNode;
  /** The room the list needs under it, for a bar fixed to the bottom. */
  bottomRoom?: string;
  /** The controls above the list: the filters. */
  children?: ReactNode;
}

/**
 * The shell of a list.
 *
 * The way the list is drawn is settled here: the reader's choice, and
 * the room the list has. The room is measured on the list's own
 * container, so a sidebar that collapses gives the list the room it
 * was waiting for.
 */
export function ListTable<T>({
  columns,
  rows,
  getRowId,
  getRowLabel,
  cardDescription,
  countLabel,
  sort,
  onSortChange,
  page,
  pageSize,
  total,
  onPageChange,
  view = "auto",
  onViewChange,
  groupBy,
  onGroupByChange,
  cardsPerRow = 2,
  selectable = false,
  selectedIds,
  onSelectionChange,
  loading = false,
  emptyState,
  caption,
  density = "comfortable",
  onEditError,
  headerControls,
  bottomRoom = "",
  children,
}: ListTableProps<T>) {
  const { mode, containerRef } = useViewMode({
    choice: view,
    minWidth: tableMinWidth(columns, selectable) ?? 0,
  });

  // A selection is in progress while the selection is not empty:
  // the rows' widgets go quiet, so a tap lands on the selection and
  // not on the row.
  const selecting = (selectedIds?.size ?? 0) > 0;

  return (
    <div ref={containerRef} className={cn("space-y-3", bottomRoom)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body text-ink-muted">{loading ? "Loading..." : countLabel}</p>
        <div className="flex items-center gap-2">
          {onViewChange ? <ViewModeButton mode={mode} onChange={onViewChange} /> : null}
          {headerControls}
        </div>
      </div>

      {children}

      <DataTable<T>
        columns={columns}
        rows={rows}
        view={mode}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        getRowId={getRowId}
        getRowLabel={getRowLabel}
        cardDescription={cardDescription}
        cardsPerRow={cardsPerRow}
        sort={sort}
        onSortChange={onSortChange}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        selectable={selectable}
        selectedIds={selectedIds}
        onSelectionChange={onSelectionChange}
        selecting={selecting}
        loading={loading}
        density={density}
        caption={caption}
        emptyState={emptyState}
        onEditError={onEditError}
      />
    </div>
  );
}
