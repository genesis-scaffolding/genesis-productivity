import type { ReactNode } from "react";

import { DataTable, tableMinWidth, type Column } from "@/components/table/DataTable";
import { ListToolbar, type ListControls } from "@/components/table/ListToolbar";
import { useViewMode } from "@/hooks/use-view-mode";
import type { ViewChoice } from "@/lib/view-mode";
import type { SortSpec } from "@/lib/query-params";
import { cn } from "@/lib/utils";

/**
 * The controls of a list.
 *
 * What a list shows above itself is the list's decision: a page that
 * is only displaying information passes no controls, and the list
 * shows the rows and nothing else.
 */
export type { ListControls };

/**
 * The shell of a list.
 *
 * It owns what every list owns: the controls, the way the list is
 * drawn, the group the rows are in and the pager. The rows themselves
 * come from the columns the caller supplies.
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
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /**
   * The number of rows that match the filters.
   *
   * Undefined means the count is not known yet (ADR-046).
   */
  total: number | undefined;
  /** The page change. */
  onPageChange: (page: number) => void;
  /** The controls the list shows above itself. */
  controls?: ListControls;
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
  /**
   * The least container width that keeps the list a table in auto
   * mode. Absent, the table's own minimum width decides, so the
   * cards appear as soon as the table would scroll. A list whose
   * columns are deliberately generous passes a lower threshold so
   * the table scrolls inside its frame instead of swapping to
   * cards.
   */
  cardMinWidth?: number;
  /** The row density. */
  density?: "comfortable" | "compact";
  /** A refused edit. The caller shows it. */
  onEditError?: (message: string) => void;
  /** The room the list needs under it, for a bar fixed to the bottom. */
  bottomRoom?: string;
  /**
   * The list has a pager.
   *
   * A settings section has one page, so it says `pager={false}` and
   * the pager is not drawn. The default is `true`.
   */
  pager?: boolean;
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
  page,
  pageSize,
  total,
  onPageChange,
  controls,
  cardsPerRow = 2,
  selectable = false,
  selectedIds,
  onSelectionChange,
  loading = false,
  emptyState,
  caption,
  density = "comfortable",
  onEditError,
  bottomRoom = "",
  pager = true,
  cardMinWidth,
}: ListTableProps<T>) {
  // The sort and the group are the list's state: the controls report
  // a change, and the table draws the rows the state says.
  const sort = controls?.sort;
  const group = controls?.viewing?.group;

  // The fields the reader can sort by and group by are the list's
  // own columns: a column that says what it is can be sorted by, and
  // a column that groups says what a group is.
  const sortableFields = columns
    .filter((column) => column.sortKey)
    .map((column) => ({ field: column.sortKey as string, header: column.header }));
  const groupableFields = columns
    .filter((column) => column.group)
    .map((column) => ({ id: column.id, header: column.header }));

  const viewChoice: ViewChoice = controls?.viewing?.view?.choice ?? "auto";

  const { mode, containerRef } = useViewMode({
    choice: viewChoice,
    cardMinWidth,
    minWidth: tableMinWidth(columns, selectable) ?? 0,
  });

  // A selection is in progress while the selection is not empty:
  // the rows' widgets go quiet, so a tap lands on the selection and
  // not on the row.
  const selecting = (selectedIds?.size ?? 0) > 0;

  return (
    <div ref={containerRef} className={cn("space-y-3", bottomRoom)}>
      {controls ? (
        <ListToolbar
          {...controls}
          sort={
            sort
              ? { ...sort, button: sort.button !== false, fields: sortableFields }
              : undefined
          }
          viewing={
            controls.viewing
              ? {
                  ...controls.viewing,
                  mode,
                  group: group
                    ? { ...group, fields: groupableFields }
                    : undefined,
                }
              : undefined
          }
        />
      ) : null}

      <DataTable<T>
        columns={columns}
        rows={rows}
        view={mode}
        groupBy={group?.value ?? null}
        getRowId={getRowId}
        getRowLabel={getRowLabel}
        cardDescription={cardDescription}
        cardsPerRow={cardsPerRow}
        sort={sort?.levels ?? []}
        onSortChange={sort?.onChange}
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
        pager={pager}
      />
    </div>
  );
}

/** The sort of a list, for the pages that own the URL. */
export type ListSort = SortSpec[];
