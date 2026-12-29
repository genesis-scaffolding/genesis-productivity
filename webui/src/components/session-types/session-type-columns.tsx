import type { Column } from "@/components/table/DataTable";
import { SessionTypeIcon } from "@/components/session-types/SessionTypeIcon";
import type { RowAction } from "@/components/table/row-actions";
import { rowActionsColumn } from "@/components/table/row-actions";
import { categoryLabel, modeLabel } from "@/lib/focus";
import type { SessionType } from "@/lib/session-types";

/**
 * The session type column set.
 *
 * The Focus tab's two tables (the built-ins, read-only, and the
 * account's own, with the row actions) draw through this column set,
 * in the shape of the other column modules: the table owns the
 * mechanics, the columns own the meaning.
 *
 * The columns are the facts a type carries: the icon, the name, the
 * mode, the length and the category. The card's heading is the name,
 * so the phone gets a card per type with its facts and its menu.
 */

/** The width of the icon column, in pixels. */
const ICON_WIDTH = 48;
/** The width of the mode column, in pixels. */
const MODE_WIDTH = 110;
/** The width of the length column, in pixels. */
const LENGTH_WIDTH = 100;
/** The width of the category column, in pixels. */
const CATEGORY_WIDTH = 120;
/** The least the name column is worth, in pixels. */
const NAME_MIN_WIDTH = 140;

export interface SessionTypeColumnOptions {
  /**
   * The row actions of a type, or none.
   *
   * The built-in table passes none: a built-in type is read-only.
   * The account's own table passes Edit and Delete.
   */
  actions?: (type: SessionType) => RowAction[];
}

/**
 * The session type columns.
 *
 * One column set serves both tables: the built-in table draws the
 * same columns without the actions column, and the account's own
 * table draws them with it.
 */
export function buildSessionTypeColumns(options: SessionTypeColumnOptions = {}): Array<Column<SessionType>> {
  const columns: Array<Column<SessionType>> = [
    {
      id: "icon",
      header: "",
      width: ICON_WIDTH,
      // The icon is the row's identity on the card: it sits beside
      // the name, in the heading.
      cardHidden: true,
      render: (type) => <SessionTypeIcon name={type.icon} />,
      cardRender: (type) => <SessionTypeIcon name={type.icon} className="size-5" />,
    },
    {
      id: "name",
      header: "Name",
      flexible: true,
      minWidth: NAME_MIN_WIDTH,
      // The name stays at the left edge: a reader who scrolls to see
      // the category still sees which type the row is.
      sticky: "left",
      // The card's heading: the name names the type.
      cardHeading: true,
      render: (type) => <span className="min-w-0 truncate font-medium text-ink">{type.label}</span>,
      cardRender: (type) => (
        <span className="min-w-0 break-words font-medium whitespace-normal text-ink">{type.label}</span>
      ),
    },
    {
      id: "mode",
      header: "Mode",
      width: MODE_WIDTH,
      cardAlways: true,
      render: (type) => modeLabel(type.mode),
    },
    {
      id: "length",
      header: "Length",
      width: LENGTH_WIDTH,
      cardAlways: true,
      render: (type) => (type.durationMinutes === null ? "—" : `${type.durationMinutes} min`),
      cardRender: (type) =>
        type.durationMinutes === null ? <span>Open ended</span> : <span>{type.durationMinutes} min</span>,
    },
    {
      id: "category",
      header: "Category",
      width: CATEGORY_WIDTH,
      render: (type) => categoryLabel(type.category),
    },
  ];

  if (options.actions) {
    columns.push(
      rowActionsColumn<SessionType>({
        label: (type) => type.label,
        actions: options.actions,
      }),
    );
  }

  return columns;
}