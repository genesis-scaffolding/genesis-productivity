import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronsUpDown } from "lucide-react";
import { Link } from "react-router-dom";

import { nextSort, type SortSpec } from "@/lib/query-params";
import { groupRows, type Grouping } from "@/lib/grouping";
import type { ViewMode } from "@/lib/view-mode";
import { cn } from "@/lib/utils";
import { Pill } from "@/components/Pill";
import { CardSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TablePagination } from "./TablePagination";

/**
 * The props of a cell editor.
 *
 * The generic table owns the draft and the commit; the editor owns the
 * input. The default editor is a text input.
 */
export interface EditorProps {
  /** The draft. */
  value: string;
  /** Change the draft. */
  onChange: (value: string) => void;
  /**
   * Commit the draft.
   *
   * The editor may pass the new value: an editor that commits
   * without a blur (a select) knows the value it chose, and the
   * table's draft may not be updated yet.
   */
  onCommit: (value?: string) => void;
  /** Abandon the draft. */
  onCancel: () => void;
}

/**
 * What a column's render knows about the row it is drawing.
 *
 * `selected` is whether this row is in the selection.
 *
 * `selecting` is whether a selection is in progress at all. A
 * selection that is not empty turns the row's widgets off: the
 * title stops being a link, the row's menu stops opening and the
 * editable cells stop being buttons. A tap that was meant for a
 * task then lands on the selection instead, and a mistap cannot
 * open a task or start an edit.
 */
export interface RowContext {
  /** The row is in the selection. */
  selected: boolean;
  /** A selection is in progress. */
  selecting: boolean;
  /**
   * The row is done.
   *
   * A list whose rows have a done state (the tasks that are
   * completed) marks it: the row's renders derive their appearance
   * from it. Absent means the list has no done rows.
   */
  done?: boolean;
}

/**
 * The complete control of a row.
 *
 * The row's checkbox is a status control, not a selection control:
 * checked is the done state, and the tick handler is the list's. The
 * task table supplies one; a list that only selects has none, and its
 * checkbox stays the selection.
 */
export interface RowComplete<T> {
  /** The row is done: the checkbox is checked. */
  checked: (row: T) => boolean;
  /**
   * The control is inert.
   *
   * A row that cannot be done or undone (a canceled task) keeps the
   * checkbox, and the checkbox cannot be toggled.
   */
  disabled?: (row: T) => boolean;
  /**
   * The tick.
   *
   * `complete` is the state the checkbox moves to, so the caller
   * completes and restores from one call.
   */
  onToggle: (row: T, complete: boolean) => void;
}

/**
 * The editing contract of one column.
 *
 * The generic table owns the mechanics of an edit: the draft lives in
 * the cell, the commit happens on blur, and a refused value reverts.
 * The column owns the meaning: how the text is read and what is
 * written.
 */
export interface ColumnEdit<T> {
  /**
   * The raw value of the cell. It seeds the draft when the cell is
   * edited.
   *
   * It is the raw value: a date cell seeds
   * the draft with the input's own format (`2026-12-08`), and the
   * empty string means "no value". The table compares the draft with
   * this value to decide whether anything changed, so the two must be
   * the same kind of value.
   */
  value: (row: T) => string;
  /** Read the raw text. Throws when the text is not a valid value. */
  parse: (raw: string) => unknown;
  /** Write the parsed value. The caller surfaces a refusal. */
  commit: (row: T, value: unknown) => void;
  /** The editor of the cell. The default is a text input. */
  editor?: (props: EditorProps) => ReactNode;
}

/** One column of the table. */
export interface Column<T> {
  /** The identity of the column. It is also the sort field's key. */
  id: string;
  /** The header text. */
  header: string;
  /** The field the server sorts by. Absent means the column is not sortable. */
  sortKey?: string;
  /** Render the cell. */
  render: (row: T, ctx: RowContext) => ReactNode;
  /** The column is editable in the cell. */
  edit?: ColumnEdit<T>;
  /**
   * The width of the column, in pixels.
   *
   * The width is a pixel width. A status badge, a date and an icon all
   * have a size, and a share of the table squeezes them at a narrow
   * table. A table whose columns have widths has one flexible column
   * (the title), which takes the width the fixed columns leave. A
   * table whose columns have no widths keeps the automatic layout,
   * which sizes the columns by their content.
   */
  width?: number;
  /**
   * The column is the flexible one: it takes the width the fixed
   * columns leave.
   *
   * It is the column that has no width of its own: the title, which
   * is the one thing in a row that can be any length.
   */
  flexible?: boolean;
  /**
   * The column stays at the edge of the table when it scrolls.
   *
   * A table whose columns are as wide as they need to be is wider
   * than the space it has, and it scrolls sideways. The columns that
   * carry the row's identity and the row's actions stay put: a
   * reader who scrolls to see a date still sees which task the date
   * belongs to, and can still reach the row's menu.
   *
   * A sticky column may not come **after** a flexible one. The
   * flexible column's width is what is left of the table, so it is
   * not known until the table is laid out, and the offset of the
   * column after it cannot be computed.
   */
  sticky?: "left" | "right";
  /**
   * The least this column is worth, in pixels.
   *
   * The table is never narrower than its fixed columns plus this, so
   * the flexible column never collapses to nothing.
   */
  minWidth?: number;
  /**
   * The column groups the rows.
   *
   * A group is a set of rows that share a value: the tasks of one
   * status, the tasks of one project. The column says what the value
   * is, what the group is called and, when it has a known set of
   * values, what order the groups come in.
   */
  group?: Grouping<T>;
  /**
   * The alignment of the cell.
   */
  align?: "left" | "right" | "center";
  /**
   * This column is the card's heading, below md.
   *
   * The heading column carries the row's identity, so the card leads
   * with it instead of a label/value row. Which column it is, is the
   * table's decision.
   */
  cardHeading?: boolean;
  /**
   * The card's heading is a link to this URL.
   *
   * The heading is a real anchor, so it can be middle-clicked and
   * copied (ADR-037 section 6.5 A). The table does not know the
   * route: the column supplies the URL.
   */
  cardHref?: (row: T) => string;
  /**
   * The field is always shown on the card.
   *
   * A card shows a few of the row's fields as pills: the ones the
   * reader scans for. The always-shown ones are those fields; they
   * are shown whatever the card's width is.
   */
  cardAlways?: boolean;
  /**
   * The column is placed in the card's corner.
   *
   * A row's menu is an affordance, and the corner is where a finger
   * expects it. A column with no name would otherwise be drawn as a
   * label/value row with an empty label.
   */
  cardCorner?: boolean;
  /**
   * The field is left off the card.
   *
   * A card is a summary: the other fields are on the row's own page.
   * `hideBelow` hides a field below a breakpoint; `cardHidden` hides
   * it on every card.
   */
  cardHidden?: boolean;
  /**
   * The cell wraps.
   *
   * A cell holds one line and clips what does not fit. A cell that
   * holds a paragraph wraps instead: an excerpt of a journal entry is
   * read, not scanned, and a cut-off sentence says nothing.
   */
  wrap?: boolean;
  /**
   * The cell's render in the card layout.
   *
   * Absent means the same render as the table. A column that reads
   * well on one line in the table may need to wrap on a card, and a
   * `truncate`d render cannot wrap at all. The card layout asks for
   * its own render when it needs one.
   */
  cardRender?: (row: T, ctx: RowContext) => ReactNode;
  /**
   * The row's complete control.
   *
   * The checkbox of the row is a status control, not a selection
   * control: checked is the done state. The column that carries it
   * is the row's identity, and the table draws the control in a
   * strip of its own, as wide as the selection's, to the left of
   * every column. A list that only selects carries none, and its
   * checkbox stays the selection.
   */
  complete?: RowComplete<T>;
}

export interface DataTableProps<T> {
  /** The columns. */
  columns: Array<Column<T>>;
  /**
   * The way the list is drawn.
   *
   * A table is drawn when the list is a table, and the rows are
   * drawn as cards when it is not. The owner of the list decides:
   * it measures the room the list has and asks the reader when the
   * reader has a preference.
   */
  view?: ViewMode;
  /**
   * The column the rows are grouped by.
   *
   * The column's id. The groups are of the rows the list has, so the
   * groups and their counts are of this page.
   */
  groupBy?: string | null;
  /**
   * The cards per row.
   *
   * A card stretched across a laptop is a card with a field of empty
   * space beside it, and the eye reads the space as part of the card.
   */
  cardsPerRow?: 1 | 2 | 3;
  /**
   * The card's description.
   *
   * A card carries the row's identity, a line about it and the facts
   * that matter at a glance. A card without it says nothing about the
   * row beyond its title.
   */
  cardDescription?: (row: T) => ReactNode;
  /** The rows of the current page. */
  rows: Array<T>;
  /** The row identity. Never a row index. */
  getRowId: (row: T) => string;
  /**
   * A name for the row, for the selection's label.
   *
   * The identity is a uid, which is meaningless to a screen reader:
   * "Select t-rs8ub6" tells nobody which task. Absent means the
   * identity is the name.
   */
  getRowLabel?: (row: T) => string;
  /** The server-driven sort state. */
  sort?: SortSpec[];
  /** The server-driven sort change. */
  onSortChange?: (sort: SortSpec[]) => void;
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /**
   * The number of rows that match the filters.
   *
   * Undefined means the count is not known yet: the pager draws a
   * placeholder instead of a count (ADR-046).
   */
  total: number | undefined;
  /** The page change. */
  onPageChange: (page: number) => void;
  /** The table offers the selection checkboxes. */
  selectable?: boolean;
  /** The selected row ids. */
  selectedIds?: ReadonlySet<string>;
  /** The selection change. */
  onSelectionChange?: (ids: Set<string>) => void;
  /**
   * A selection is in progress, so the rows' widgets are inert.
   *
   * The caller knows: the selection is its own, or the table's, and
   * the table only sees the set. While a selection is not empty the
   * title is not a link, the row's menu does not open and the
   * editable cells are not buttons, so a tap lands on the selection
   * and not on the task.
   */
  selecting?: boolean;
  /** The rows are loading. */
  loading?: boolean;
  /** The state of a table with no rows. */
  emptyState?: ReactNode;
  /** The row density. */
  density?: "comfortable" | "compact";
  /** The table's caption, for the screen reader. */
  caption?: string;
  /** A refused edit. The caller shows it. */
  onEditError?: (message: string) => void;
  /**
   * The list has a pager.
   *
   * A settings section has one page: "6 of 6 / Page 1 of 1" is noise
   * there, so the section says `pager={false}` and the pager is not
   * drawn. The default is `true`: every list that has a pager keeps
   * it.
   */
  pager?: boolean;
}

const ALIGNMENT: Record<NonNullable<Column<unknown>["align"]>, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

/**
 * The width of the table the widths are designed for.
 *
 * It is the widest table the app renders: the content column is
 * capped at 1280px and the gutters take 32px on each side.
 */
export const TABLE_DESIGN_WIDTH = 1216;

/**
 * The width of the selection column, in pixels.
 *
 * The root's font size is 16px, so 2.5rem is 40px.
 */
const SELECTION_COLUMN_WIDTH_PX = 40;

/**
 * The classes every cell carries.
 *
 * A fixed-layout table confines a cell's content to the column's
 * width, but the content is still painted beyond it, so it lands on
 * the neighbouring column. The cells clip: `overflow-hidden` keeps
 * the paint inside the cell and the ellipsis says that the content
 * is longer than the cell.
 *
 * The vendored table layer is not ours to change (ADR-037 section 5),
 * so the classes come in through the `className` prop.
 */
const CELL_CLIP = "overflow-hidden text-ellipsis";

/**
 * The classes of a cell that holds a paragraph.
 *
 * The cell wraps and breaks a long word, so an excerpt reads as a
 * paragraph inside the column's width.
 */
const CELL_WRAP = "whitespace-normal break-words";

/**
 * The classes of a cell that stays at the edge of the table.
 *
 * The background is opaque, so the columns scrolling under it do not
 * show through, and it follows the row: a pinned cell that kept its
 * own colour while the row was hovered or selected would look like a
 * hole in the row.
 *
 * The hover colour is the tint composited over the canvas: the row
 * is painted with a half-transparent tint, and a pinned cell with the
 * same half-transparent tint lets the column under it show through.
 *
 * transition-colors makes the pinned cell ease over the same 150ms
 * as the row: without it the row's background fades in while the
 * pinned cells snap, and the two halves of one row land at
 * different times.
 */
const CELL_STICKY =
  "bg-canvas transition-colors group-hover/row:bg-[var(--row-hover)] group-data-[state=selected]/row:bg-muted";

/**
 * The classes of the table's selection checkbox.
 *
 * The box keeps its own size: the touch target rule of the base
 * layer makes every button 44 by 44 on a touch device, and the
 * table's selection column is 40px wide, so the cell clipped the
 * overflow and the box was drawn as a tall rectangle with its right
 * edge cut off. It showed on every touch device at the table's
 * breakpoint, and on a tablet in landscape.
 *
 * The touch target is the **cell**: the cell is 40px
 * wide and the row is 65px tall, and a tap anywhere in the cell
 * toggles the row. The box is 16px and the cell clips the hit area
 * the vendored checkbox brings, so the cell is the only way in.
 *
 * The auto margins centre the box in the cell. The cell cannot be
 * made a flex container to centre it: a table cell with a flex
 * display is no longer a cell, and the row's columns fall apart.
 */
const TABLE_CHECKBOX = "mx-auto";

/**
 * The CSS width of every column.
 *
 * The widths are pixel widths: a badge, a date and an icon have a
 * size, and a share squeezes them at a narrow table. The flexible
 * column has no width of its own, so the browser gives it what the
 * fixed columns leave, and the table's minimum width keeps it from
 * collapsing to nothing.
 *
 * A table whose columns have no widths at all keeps the automatic
 * layout, which sizes the columns by their content.
 *
 * **The table is as wide as its columns need to be, and it scrolls
 * sideways in its own area when the column has not the room.** The
 * page never scrolls sideways: the frame never scrolls in either
 * direction and the content column scrolls vertically only. A wide
 * element keeps its width and scrolls in its own area rather than
 * being squeezed. ADR-039 decides this.
 */
function columnWidths<T>(columns: Array<Column<T>>): Array<string | undefined> {
  if (!columns.some((column) => column.width !== undefined)) {
    return columns.map(() => undefined);
  }
  return columns.map((column) => (column.width === undefined ? undefined : `${column.width}px`));
}

/**
 * The classes of the card grid, by the number of cards per row.
 *
 * The classes are written out in full because the build only sees the
 * class names themselves: a name built from a number is not a class
 * the build can find.
 */
const CARD_GRID: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 md:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
};

/**
 * The number of card placeholders the card view draws while it waits.
 *
 * Six fills two rows of three, three rows of two or six rows of one,
 * so the grid has no hole in it whatever the cards per row is.
 */
const CARD_PLACEHOLDERS = 6;

/**
 * The narrowest the table may be, in pixels.
 *
 * The fixed columns and the selection strip, plus the least the
 * flexible column is worth. Below this the table's own strip scrolls
 * sideways, which is the table's business and not the page's: the
 * strip is the only thing that ever scrolls sideways, and the page
 * never does. ADR-039.
 *
 * The owner of a list asks for this number to decide whether the
 * table has the room it needs: a list is drawn as a table when its
 * container is at least this wide, and as cards when it is not.
 */
/**
 * A tap that lands on any of these is the element's own, not a tap on
 * the row or the card that carries it. One rule, shared by the card's
 * touch surface and the row's, so the two cannot drift apart: a tap on
 * a link, a button, a field, a checkbox, a menu item, or anything that
 * announces itself as one of those belongs to that thing.
 *
 * A disabled control is never the target of a tap: the browser does
 * not fire a click on it, and while a selection is in progress the
 * controls of a row are in any case pointer-transparent, so a tap on
 * their place falls through to the row. That is what makes the row
 * (or the card) one uniform select surface in the bulk-select mode.
 */
const TAP_OWNED_BY =
  "a, button, input, select, textarea, label, [role='button'], [role='checkbox'], [role='menuitem']";

/**
 * Does this tap belong to the row or the card, and not to a control in
 * it? The tap is the surface's when it lands on plain text or padding,
 * or on a disabled control. A tap that ends a text drag is not one:
 * copying a range across rows would otherwise flip a row, so a tap with
 * a live selection is dropped.
 */
function isSurfaceTap(event: { target: EventTarget | null }): boolean {
  const target = event.target;
  if (target instanceof HTMLElement && target.closest(TAP_OWNED_BY)) return false;
  const selection = window.getSelection();
  if (selection && selection.toString().length > 0) return false;
  return true;
}

export function tableMinWidth<T>(columns: Array<Column<T>>, selectable: boolean): number | undefined {
  // One strip at the left of the table, never two. The complete
  // checkbox owns it when the list has one: the selection moves to
  // the row's menu, and a second strip of checkboxes is a column the
  // row does not need. A list that only selects keeps its strip.
  const complete = columns.some((column) => column.complete !== undefined);
  const strips = complete || selectable ? 1 : 0;
  const fixed = columns.reduce<number>(
    (sum, column) => sum + (column.width ?? 0),
    strips * SELECTION_COLUMN_WIDTH_PX,
  );
  const flexible = columns.find((column) => column.flexible)?.minWidth ?? 0;
  const total = fixed + flexible;
  return total > 0 ? total : undefined;
}

/**
 * The generic, server-driven table.
 *
 * It knows about rows, columns, sorting, pagination, selection and
 * rendering. It knows nothing about tasks: the task table supplies the
 * columns and the actions.
 *
 * It does not sort, filter or paginate in the browser: the list is
 * paginated on the server, and a client-side sort of one page is a
 * lie. Every interaction is a call back to the owner.
 */
export function DataTable<T>({
  columns,
  rows,
  cardDescription,
  getRowId,
  getRowLabel,
  sort,
  onSortChange,
  page,
  pageSize,
  total,
  onPageChange,
  selectable = false,
  selectedIds,
  onSelectionChange,
  selecting = false,
  loading = false,
  emptyState,
  density = "comfortable",
  caption,
  onEditError,
  view = "table",
  cardsPerRow = 2,
  groupBy,
  pager = true,
}: DataTableProps<T>) {
  const [editing, setEditing] = useState<{ rowId: string; columnId: string } | null>(null);
  const [draft, setDraft] = useState("");

  // The rows of the "load more" control accumulate: the list is
  // paginated on the server, so the mobile control keeps the rows it
  // already showed and appends the next page.
  const [displayRows, setDisplayRows] = useState<T[]>(rows);
  const appending = useRef(false);

  useEffect(() => {
    if (appending.current) {
      appending.current = false;
      setDisplayRows((current) => [...current, ...rows]);
      return;
    }
    setDisplayRows(rows);
  }, [rows]);

  // A selection that starts while a cell is being edited abandons the
  // edit.
  //
  // The cell is inert while the selection is in progress, so the
  // editor cannot be finished and the draft would be stranded: the
  // cell would show its value and the draft would wait behind it.
  //
  // The edit is adjusted while the component renders, not in an
  // effect: an effect would be a second render with the stale edit
  // still in place, and this is the render that must not show it.
  const [wasSelecting, setWasSelecting] = useState(selecting);
  if (selecting !== wasSelecting) {
    setWasSelecting(selecting);
    if (selecting) {
      setEditing(null);
      setDraft("");
    }
  }

  const selected = selectedIds ?? new Set<string>();
  const pageIds = displayRows.map((row) => getRowId(row));

  // The complete control of a row. The table draws it in a strip of
  // its own, at the left of the table: the completion is what the
  // reader does most, and it sits where the eye looks first. A list
  // that only selects draws the selection's strip instead: one
  // strip, never two.
  const complete = columns.find((column) => column.complete !== undefined)?.complete;
  const completeStrip = complete !== undefined;
  const rowDone = (row: T): boolean => complete?.checked(row) ?? false;

  /**
   * The name of a row, for the selection's label.
   *
   * The identity is a uid, which tells nobody which task: "Select
   * t-rs8ub6" is not a label. The table's caller knows what its rows
   * are, so it names them.
   */
  const rowLabel = (row: T): string => (getRowLabel ? getRowLabel(row) : getRowId(row));
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  // The sortable columns, for the mobile sort control. The table's
  // header carries the sort buttons from the table breakpoint up;
  // below it the sort moves into a sub-header of its own.

  // The width of every column, and the layout they ask for. The
  // fixed layout is the point of the widths: the content of a cell
  // cannot move a column, so the columns are the same on every page.
  const widths = columnWidths(columns);
  const minWidth = tableMinWidth(columns, selectable);
  const fixed = widths.some((width) => width !== undefined);

  // Where the sticky columns sit when the table scrolls sideways.
  // The selection strip is the first one, and a sticky column sits
  // after every sticky column before it.
  //
  // A flexible column has no width of its own: it takes what is
  // left of the table, so it is not known until the table is laid
  // out. A sticky column may not come after one (the `sticky`
  // property says so), and the check is here because the rule is
  // easy to break by accident.
  const stickyLayout = columns
    .map((column) => `${column.id}:${column.sticky ?? "-"}:${column.width ?? "-"}`)
    .join("|");
  const stickyEdges = useMemo(() => {
    const left = new Map<string, number>();
    const right = new Map<string, number>();
    let leftEdge = (completeStrip || selectable) ? SELECTION_COLUMN_WIDTH_PX : 0;
    let rightEdge = 0;
    let flexibleSeen = false;
    for (const column of columns) {
      if (column.sticky === "left") {
        if (flexibleSeen) {
          console.error(
            `The table has a sticky column after a flexible one: ${column.id}. Its offset cannot be computed.`,
          );
          continue;
        }
        left.set(column.id, leftEdge);
        leftEdge += column.width ?? 0;
      }
      if (column.flexible) flexibleSeen = true;
    }
    flexibleSeen = false;
    for (const column of [...columns].reverse()) {
      if (column.sticky === "right") {
        if (flexibleSeen) {
          console.error(
            `The table has a sticky column after a flexible one: ${column.id}. Its offset cannot be computed.`,
          );
          continue;
        }
        right.set(column.id, rightEdge);
        rightEdge += column.width ?? 0;
      }
      if (column.flexible) flexibleSeen = true;
    }
    return { left, right };
    // The columns' identity changes on every render, so the layout
    // is the dependency, not the array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stickyLayout, selectable, completeStrip]);
  /**
   * The style of a sticky cell.
   *
   * The cell keeps its place when the table scrolls. Its background
   * is opaque, so the columns scrolling under it do not show
   * through, and it follows the row's hover and selection.
   */
  function stickyStyle(column: Column<T>): CSSProperties | undefined {
    const left = stickyEdges.left.get(column.id);
    if (left !== undefined) return { position: "sticky", left, zIndex: 10 };
    const right = stickyEdges.right.get(column.id);
    if (right !== undefined) return { position: "sticky", right, zIndex: 10 };
    return undefined;
  }

  /**
   * The shadow of a sticky cell.
   *
   * The column under a pinned one is hidden, and the shadow is what
   * says so: it reads as the table continuing under the cell, and it
   * says that the table scrolls sideways. The shadow is on the edge
   * the table scrolls under: the right edge of a pinned-left column,
   * the left edge of a pinned-right one.
   */
  function stickyShadow(column: Column<T>): string {
    if (stickyEdges.left.has(column.id)) return "shadow-[6px_0_6px_-6px_rgb(0_0_0/0.15)]";
    if (stickyEdges.right.has(column.id)) return "shadow-[-6px_0_6px_-6px_rgb(0_0_0/0.15)]";
    return "";
  }

  // The card layout (below the table breakpoint) splits the columns
  // in three: the heading, the fields that are always shown and the
  // rest. The split is opt-in: a table with no heading column keeps
  // the plain label/value cards.
  const headingColumn = columns.find((column) => column.cardHeading);
  const alwaysColumns = columns.filter(
    (column) => column.cardAlways && !column.cardHeading && !column.cardHidden,
  );
  const fieldColumns = columns.filter(
    (column) =>
      !column.cardHeading && !column.cardAlways && !column.cardHidden && !column.cardCorner,
  );
  const cornerColumn = columns.find((column) => column.cardCorner && !column.cardHidden);

  // The columns that can group the rows, and the column that does.
  //
  // The grouping is of the rows the list has, so the groups and their
  // counts are of this page. A column that is not there, or that does
  // not group, means no grouping.
  const groupColumns = columns.filter((column) => column.group);
  const groupColumn = groupColumns.find((column) => column.id === groupBy);
  const groups = groupColumn?.group ? groupRows(displayRows, groupColumn.group) : [];

  function toggleRow(rowId: string, checked: boolean) {
    if (!onSelectionChange) return;
    const next = new Set(selected);
    if (checked) next.add(rowId);
    else next.delete(rowId);
    onSelectionChange(next);
  }

  function togglePage(checked: boolean) {
    if (!onSelectionChange) return;
    const next = new Set(selected);
    for (const id of pageIds) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    onSelectionChange(next);
  }

  function startEdit(row: T, column: Column<T>) {
    if (!column.edit) return;
    setEditing({ rowId: getRowId(row), columnId: column.id });
    setDraft(column.edit.value(row));
  }

  function commitEdit(row: T, column: Column<T>, override?: string) {
    setEditing(null);
    if (!column.edit) return;
    const original = column.edit.value(row);
    const value = override ?? draft;
    if (value === original) return;
    let parsed: unknown;
    try {
      parsed = column.edit.parse(value);
    } catch (error) {
      onEditError?.(error instanceof Error ? error.message : String(error));
      return;
    }
    column.edit.commit(row, parsed);
  }

  function handleLoadMore() {
    appending.current = true;
    onPageChange(page + 1);
  }

  const cellPadding = density === "compact" ? "py-1.5" : "py-2.5";
  if (!loading && displayRows.length === 0) {
    return <div className="rounded-[var(--radius)] border border-line bg-panel p-6 text-body text-ink-muted">{emptyState ?? "Nothing to show."}</div>;
  }

  /**
   * One row, as a card.
   *
   * The card is the touch surface: a tap on anything that does
   * nothing selects the row, and a tap on a link or a button does
   * what it says.
   */
  function renderCard(row: T) {
    const rowId = getRowId(row);
    const isSelected = selected.has(rowId);
    // The row's context, for the renders: the done state sits
    // beside the selection state, in one object.
    const ctx = { selected: isSelected, selecting, done: rowDone(row) };
    return (
        <div
          key={rowId}
          role="listitem"
          data-selected={isSelected ? "true" : undefined}
          className={cn(
            "relative rounded-[var(--radius)] border border-line bg-panel p-3",
            // The card is the container of its own fields: the
            // grid of fields answers to the card's width and not
            // to the screen's.
            "@container/card",
            // The card is the touch surface of a list that
            // selects: a tap on anything that does nothing
            // selects the row. A card whose checkbox is the
            // complete control is still one: the checkbox is the
            // checkbox, the menu is the menu, and the rest of the
            // card is the selection.
            selectable && "cursor-pointer",
            isSelected && "border-brand bg-brand/5",
          )}
          onClick={
            selectable
              ? (event) => {
                  // A tap on something that does something is
                  // not a tap on the card.
                  if (!isSurfaceTap(event)) return;
                  toggleRow(rowId, !isSelected);
                }
              : undefined
          }
        >
          <div className="flex gap-2">
            {completeStrip && complete ? (
              <div
                className="card-complete flex shrink-0 items-center"
              >
                {/* The checkbox of the card is the complete
                    control: visible, in its own column that runs
                    the height of the card, and centered in it.
                    The column is what the stretch gives it, and
                    the center is what a checkbox in a card is.

                    The card's tap does not reach it: a tap on the
                    checkbox completes the row, and the rest of
                    the card selects it. While the selection is on,
                    the box is pointer-transparent, so a tap on its
                    place reaches the card and selects it. */}
                <Checkbox
                  className={cn(selecting && "pointer-events-none")}
                  checked={rowDone(row)}
                  disabled={selecting || (complete.disabled?.(row) ?? false)}
                  onCheckedChange={(checked) => complete.onToggle(row, checked === true)}
                  aria-label={
                    rowDone(row)
                      ? `Reopen ${rowLabel(row)}`
                      : `Complete ${rowLabel(row)}`
                  }
                />
              </div>
            ) : selectable ? (
              <Checkbox
                className="pointer-events-none absolute bottom-2 left-2 opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100"
                checked={isSelected}
                onCheckedChange={(checked) => toggleRow(rowId, checked === true)}
                aria-label={`Select ${rowLabel(row)}`}
              />
            ) : null}
            {/* The mark of a selected row. The card tints and the
                mark says so, so the selection is visible at a
                glance and not only in the bulk bar. It is in the
                bottom corner, opposite the keyboard's checkbox:
                the top corner is the row's menu. */}
            {isSelected ? (
              <span
                aria-hidden="true"
                className="absolute right-3 bottom-2 flex size-5 items-center justify-center rounded-full bg-brand text-brand-ink shadow-[var(--mark-shadow)]"
              >
                <Check aria-hidden="true" className="size-3" />
              </span>
            ) : null}
            <div className="min-w-0 flex-1 space-y-2">
              {/* The heading row: the row's identity, and the
                  row's menu in the corner. */}
              <div className="flex items-start gap-2">
                {/* The heading: the row's identity. It is a link to
                    the row itself, so the card is openable with a
                    middle click (ADR-037 section 6.5 A). It is not
                    an editable cell here: the table branch owns
                    the editing, the card branch owns the reading.

                    While a selection is in progress the heading
                    is not a link: a tap on it selects the row
                    instead of opening the task. The link's own
                    box is kept, so the card does not move. */}
                {headingColumn ? (
                  <h3 className="min-w-0 flex-1 text-lead leading-snug font-semibold text-ink">
                    {headingColumn.cardHref && !selecting ? (
                      <Link
                        to={headingColumn.cardHref(row)}
                        className="inline-flex min-h-11 min-w-0 max-w-full items-center hover:text-brand"
                      >
                        {/* The span is the flex item, and it is the
                            item that may shrink. An anonymous flex
                            item keeps its min-content width, and a
                            title with a long word in it ran past
                            the card's edge. */}
                        <span className="min-w-0 break-words">
                          {(headingColumn.cardRender ?? headingColumn.render)(row, ctx)}
                        </span>
                      </Link>
                    ) : (
                      <span className="inline-flex min-h-11 min-w-0 max-w-full items-center">
                        <span className="min-w-0 break-words">
                          {(headingColumn.cardRender ?? headingColumn.render)(row, ctx)}
                        </span>
                      </span>
                    )}
                  </h3>
                ) : null}

                {/* The corner: the row's menu. A row's menu is
                    not a fact about the row, so it is not one of
                    the facts below. */}
                {cornerColumn ? (
                  <div className="-mt-1 shrink-0">
                    {(cornerColumn.cardRender ?? cornerColumn.render)(row, ctx)}
                  </div>
                ) : null}
              </div>

              {/* The always-shown fields: the facts the reader
                  needs at a glance. They are pills, not label and
                  value pairs: a card that says "STATUS Needs
                  action" is a form, and a form is what the card
                  was replaced by. */}
              {alwaysColumns.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {alwaysColumns.map((column) => {
                    // A fact that has nothing to say is not a
                    // fact: a card that says "(none)" in a pill
                    // is a card with a hole in it.
                    const content = (column.cardRender ?? column.render)(row, ctx);
                    if (content === null || content === undefined || content === "") return null;
                    return <Pill key={column.id}>{content}</Pill>;
                  })}
                </div>
              ) : null}

              {/* The description: one line about the row. It is
                  what makes a card a card and a table a table.
                  It comes after the facts: the facts are what the
                  eye scans for, and the description is what the
                  reader reads once the card has caught them. */}
              {cardDescription ? (
                <p className="line-clamp-2 text-body text-ink-muted">
                  {cardDescription(row)}
                </p>
              ) : null}

              {/* The other fields: a label and a value.

                  They are laid out in a grid, and the number of
                  columns follows the card's own width: one on a
                  phone, two when the card is wide enough for
                  them. The card is the container, so the grid
                  answers to the card and not to the screen: a
                  card in a row of three is narrow wherever it
                  is, and a card alone on a laptop is wide. */}
              {fieldColumns.length > 0 ? (
                <div className="@container/card grid grid-cols-1 gap-x-4 gap-y-1 @md/card:grid-cols-2">
                  {fieldColumns.map((column) => {
                    // A field that has nothing to say is not a
                    // field: a card that says "PROJECT" and then
                    // nothing is a card with a hole in it.
                    const content = (column.cardRender ?? column.render)(row, ctx);
                    if (content === null || content === undefined || content === "") return null;
                    return (
                      <div key={column.id} className="flex min-w-0 items-baseline justify-between gap-3">
                        <span className="shrink-0 text-label font-semibold tracking-wide text-ink-muted uppercase">
                          {column.header}
                        </span>
                        <span className="min-w-0 text-right text-body">{content}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* The table. */}
      {view === "table" ? (
      <div>
        <Table className={fixed ? "table-fixed" : undefined} style={minWidth ? { minWidth } : undefined}>
          {caption ? <TableCaption>{caption}</TableCaption> : null}
          <TableHeader>
            <TableRow>
              {completeStrip ? (
                <TableHead
                  className={cn(CELL_CLIP, CELL_STICKY, "z-20")}
                  style={{ width: `${SELECTION_COLUMN_WIDTH_PX}px`, position: "sticky", left: 0, zIndex: 20 }}
                  aria-hidden="true"
                />
              ) : null}
              {!completeStrip && selectable ? (
                <TableHead
                  className={cn(CELL_CLIP, CELL_STICKY, "z-20")}
                  style={{ width: `${SELECTION_COLUMN_WIDTH_PX}px`, position: "sticky", left: 0, zIndex: 20 }}
                >
                  <Checkbox
                    className={TABLE_CHECKBOX}
                    checked={allOnPageSelected}
                    onCheckedChange={(checked) => togglePage(checked === true)}
                    aria-label="Select every row on this page"
                  />
                </TableHead>
              ) : null}
              {columns.map((column, index) => (
                <TableHead
                  key={column.id}
                  className={cn(
                    CELL_CLIP,
                    stickyStyle(column) && CELL_STICKY,
                    stickyStyle(column) && stickyShadow(column),
                    stickyStyle(column) && "z-20",
                  )}
                  style={{
                    ...(widths[index] ? { width: widths[index] } : {}),
                    ...(stickyStyle(column) ? { ...stickyStyle(column), zIndex: 20 } : {}),
                  }}
                >
                  {column.sortKey && onSortChange ? (
                    <button
                      type="button"
                      className="flex w-full min-w-0 items-center gap-1 text-label font-semibold tracking-wide uppercase hover:text-ink"
                      onClick={() => onSortChange?.(nextSort(sort ?? [], column.sortKey as string))}
                    >
                      {/* The button fills the cell, so it can never
                          overflow it: a header that overflowed its
                          cell was painted as a stray "..." at the
                          cell's edge. The label truncates inside the
                          button, and the chevron never shrinks. */}
                      <span className="min-w-0 flex-1 truncate">{column.header}</span>
                      {sort?.[0]?.field === column.sortKey ? (
                        sort[0].direction === "asc" ? (
                          <ArrowUp aria-hidden="true" className="size-2.5 shrink-0" />
                        ) : (
                          <ArrowDown aria-hidden="true" className="size-2.5 shrink-0" />
                        )
                      ) : (
                        <ChevronsUpDown aria-hidden="true" className="size-2.5 shrink-0 opacity-40" />
                      )}
                    </button>
                  ) : (
                    <span className="block truncate text-label font-semibold tracking-wide uppercase">
                      {column.header}
                    </span>
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading
              ? Array.from({ length: 5 }, (_, index) => (
                  <TableRow key={`skeleton-${index}`}>
                    <TableCell
                      className={CELL_CLIP}
                      colSpan={columns.length + (completeStrip || selectable ? 1 : 0)}
                    >
                      <TextSkeleton lines={1} className="h-5" />
                    </TableCell>
                  </TableRow>
                ))
              : displayRows.map((row) => {
                  const rowId = getRowId(row);
                  const isSelected = selected.has(rowId);
                  return (
                    <TableRow
                      key={rowId}
                      className="group/row"
                      data-state={isSelected ? "selected" : undefined}
                      data-done={rowDone(row) ? "true" : undefined}
                      // The row is the touch surface of a list that
                      // selects, but only while the selection is on.
                      // That is the whole of the bulk-select mode for
                      // the table: a tap anywhere on a row selects it,
                      // and everything else in the row is already quiet
                      // (the title is a span, the tick boxes are
                      // disabled, the menu is closed). The first pick
                      // that starts the selection goes through the
                      // menu or the page's select-all, and after that
                      // it is tap tap tap. The card is armed from the
                      // first tap; the table waits for the mode.
                      onClick={
                        selectable && selecting
                          ? (event) => {
                              if (!isSurfaceTap(event)) return;
                              toggleRow(rowId, !isSelected);
                            }
                          : undefined
                      }
                    >
                      {completeStrip && complete ? (
                        <TableCell
                          className={cn(
                            CELL_CLIP,
                            CELL_STICKY,
                            "shadow-[6px_0_6px_-6px_rgb(0_0_0/0.15)]",
                            "cursor-pointer",
                            rowDone(row) && "text-ink-muted",
                          )}
                          style={{ position: "sticky", left: 0, zIndex: 10 }}
                          // The cell is the touch surface, the way
                          // the selection's cell is: the box keeps
                          // its own size and the cell is the tap.
                          // The completion is this cell's own
                          // gesture: it stops here and does not
                          // bubble to the row, so a tap on the cell
                          // can never complete the task and select
                          // the row at once.
                          //
                          // While the selection is on this is a
                          // dead gesture, and the cell is just part
                          // of the row. A tap on the cell's place
                          // (on or off the box) reaches the row and
                          // selects it: the checkbox itself is
                          // pointer-transparent, and the cell is a
                          // child of the row, so the tap bubbles to
                          // the row's handler.
                          onClick={(event) => {
                            const target = event.target as HTMLElement;
                            if (target.closest('[role="checkbox"]')) return;
                            if (selecting) return;
                            if (complete.disabled?.(row)) return;
                            event.stopPropagation();
                            complete.onToggle(row, !complete.checked(row));
                          }}
                        >
                          <Checkbox
                            className={cn(TABLE_CHECKBOX, selecting && "pointer-events-none")}
                            checked={rowDone(row)}
                            disabled={selecting || (complete.disabled?.(row) ?? false)}
                            onCheckedChange={(checked) => complete.onToggle(row, checked === true)}
                            aria-label={
                              rowDone(row)
                                ? `Reopen ${rowLabel(row)}`
                                : `Complete ${rowLabel(row)}`
                            }
                          />
                        </TableCell>
                      ) : selectable ? (
                        <TableCell
                          className={cn(
                            CELL_CLIP,
                            CELL_STICKY,
                            "shadow-[6px_0_6px_-6px_rgb(0_0_0/0.15)]",
                            "cursor-pointer",
                          )}
                          style={{ position: "sticky", left: 0, zIndex: 10 }}
                          // The cell is the touch surface. The box
                          // keeps its own size, so on a touch device
                          // it would be a 16px target; the cell is
                          // 40px wide and the row is 65px tall. A tap
                          // on the box is the box's own. This is the
                          // canonical selection gesture for the row:
                          // it stops here, so a list that also arms
                          // the row cannot toggle twice.
                          onClick={(event) => {
                            const target = event.target as HTMLElement;
                            if (target.closest('[role="checkbox"]')) return;
                            event.stopPropagation();
                            toggleRow(rowId, !isSelected);
                          }}
                        >
                          <Checkbox
                            className={TABLE_CHECKBOX}
                            checked={isSelected}
                            onCheckedChange={(checked) => toggleRow(rowId, checked === true)}
                            aria-label={`Select ${rowLabel(row)}`}
                          />
                        </TableCell>
                      ) : null}
                      {columns.map((column) => (
                        <TableCell
                          key={column.id}
                          className={cn(
                            cellPadding,
                            ALIGNMENT[column.align ?? "left"],
                            column.wrap ? CELL_WRAP : CELL_CLIP,
                            stickyStyle(column) && CELL_STICKY,
                            stickyStyle(column) && stickyShadow(column),
                            rowDone(row) && "text-ink-muted",
                          )}
                          style={stickyStyle(column)}
                        >
                          {!selecting && editing?.rowId === rowId && editing.columnId === column.id && column.edit ? (
                            column.edit.editor ? (
                              column.edit.editor({
                                value: draft,
                                onChange: setDraft,
                                onCommit: (value) => commitEdit(row, column, value),
                                onCancel: () => setEditing(null),
                              })
                            ) : (
                              <input
                                autoFocus
                                className="w-full rounded-[var(--radius-sm)] border border-line bg-canvas px-2 py-1 text-body outline-none focus:border-brand"
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                onBlur={() => commitEdit(row, column)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    commitEdit(row, column);
                                  }
                                  if (event.key === "Escape") {
                                    event.preventDefault();
                                    setEditing(null);
                                  }
                                }}
                              />
                            )
                          ) : column.edit && !selecting ? (
                            <button
                              type="button"
                              className="w-full rounded-[var(--radius-sm)] py-0.5 text-left hover:bg-panel-muted"
                              onClick={() => startEdit(row, column)}
                            >
                              {column.render(row, { selected: isSelected, selecting, done: rowDone(row) })}
                            </button>
                          ) : (
                            column.render(row, { selected: isSelected, selecting, done: rowDone(row) })
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
          </TableBody>
        </Table>
      </div>
      ) : null}

      {/* The rows as cards. One column on a phone, two from the
          tablet up: a card stretched across a laptop is a card with
          a field of empty space beside it, and the eye reads the
          space as part of the card. Two columns fill the width. */}
      {/* `grid-cols-1` and not the default: the default column is
          sized by its content, and a title with a long word in it
          would grow the column and the page with it. The columns
          are `minmax(0, 1fr)`, so the content cannot make them
          wider. */}
      {view === "cards" ? (
        groups.length > 0 ? (
          <div className="space-y-4">
            {groups.map((group) => (
              <section key={group.key} className="space-y-2">
                <h3 className="text-lead font-semibold text-ink">
                  {group.label} ({group.rows.length})
                </h3>
                <div className={cn("grid gap-2", CARD_GRID[cardsPerRow])} role="list">
                  {group.rows.map((row) => renderCard(row))}
                </div>
              </section>
            ))}
          </div>
        ) : loading ? (
          /* A list that has not arrived is not an empty list: the
             card view draws the cards that are on their way. */
          <div className={cn("grid gap-2", CARD_GRID[cardsPerRow])} role="list">
            {Array.from({ length: CARD_PLACEHOLDERS }, (_, index) => (
              <CardSkeleton key={`card-skeleton-${index}`} />
            ))}
          </div>
        ) : (
          <div className={cn("grid gap-2", CARD_GRID[cardsPerRow])} role="list">
            {displayRows.map((row) => renderCard(row))}
          </div>
        )
      ) : null}

      {/* The pager. A list that has none (a settings section) draws
          no pager: there is one page, and a pager that says "Page 1
          of 1" is noise. */}
      {pager ? (
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={total}
          shown={displayRows.length}
          loading={loading}
          onPageChange={onPageChange}
          onLoadMore={handleLoadMore}
        />
      ) : null}
    </div>
  );
}
