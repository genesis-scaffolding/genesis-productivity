import { Fragment, type ReactNode } from "react";
import { MoreVertical } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Column } from "./DataTable";

/**
 * One action of a row.
 *
 * An action either opens a URL or does something. The menu is the
 * same for every row of every list: only the actions differ.
 */
export interface RowAction {
  /** The label of the action. */
  label: string;
  /** The icon beside the label. */
  icon?: ReactNode;
  /** The action opens this URL. */
  href?: string;
  /** The action runs this. */
  onSelect?: () => void;
  /** The action destroys the row. */
  danger?: boolean;
  /** A rule above the action. */
  separatorBefore?: boolean;
}

/**
 * The width of the actions column.
 *
 * It carries the row's button, so it is as wide as the button and
 * the cell's padding and a little more.
 */
export const ROW_ACTIONS_WIDTH = 46;

/**
 * The column of a row's actions.
 *
 * The menu is in the corner of the row: on the right of the table,
 * where the reader's eye already goes for the row's affordances, and
 * in the corner of the card, where a finger goes.
 *
 * While a selection is in progress the menu does not open: a tap on
 * the dots would land on the row's menu instead of on the selection.
 * The button stays where it is and goes quiet.
 */
export function rowActionsColumn<T>(options: {
  /** The name of the row, for the menu's label. */
  label: (row: T) => string;
  /** The actions of the row. */
  actions: (row: T) => RowAction[];
  /** The width of the column. */
  width?: number;
}): Column<T> {
  return {
    id: "actions",
    header: "",
    width: options.width ?? ROW_ACTIONS_WIDTH,
    // The row's menu is the card's corner.
    cardCorner: true,
    // The row's menu stays at the right edge: it is the row's most
    // used affordance and it must not scroll out of reach.
    sticky: "right",
    render: (row, ctx) => {
      const name = options.label(row);
      const icon = <MoreVertical aria-hidden="true" className="size-4" />;

      if (ctx.selecting) {
        return (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled
            aria-label={`The actions of ${name}`}
          >
            {icon}
          </Button>
        );
      }

      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`The actions of ${name}`}
            >
              {icon}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {options.actions(row).map((action) => (
              <Fragment key={action.label}>
                {action.separatorBefore ? <DropdownMenuSeparator /> : null}
                {action.href ? (
                  <DropdownMenuItem asChild>
                    <Link to={action.href}>
                      {action.icon}
                      {action.label}
                    </Link>
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    className={action.danger ? "text-danger" : undefined}
                    onSelect={action.onSelect}
                  >
                    {action.icon}
                    {action.label}
                  </DropdownMenuItem>
                )}
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    },
  };
}
