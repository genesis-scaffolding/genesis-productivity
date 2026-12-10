import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SortSpec } from "@/lib/query-params";
import { cn } from "@/lib/utils";

/**
 * One field the list can be sorted by.
 */
export interface SortableField {
  /** The field's key. It is the sort field's name. */
  field: string;
  /** The field's name, for the reader. */
  header: string;
}

export interface SortMenuProps {
  /** The fields the list can be sorted by. */
  fields: SortableField[];
  /** The sort the list has now. */
  levels: SortSpec[];
  /** The sort changes. */
  onChange: (sort: SortSpec[]) => void;
  /** The classes of the button. */
  className?: string;
}

/**
 * The sort of a list.
 *
 * The button carries the sort the list has now, so the order of the
 * rows is visible without opening anything. The menu holds the fields:
 * picking a field makes it the primary sort, and picking the field
 * that is already the primary sort flips its direction. It is the
 * rule a click on a column header follows.
 */
export function SortMenu({ fields, levels, onChange, className }: SortMenuProps) {
  const primary = levels[0];

  function choose(field: string) {
    const current = primary;
    if (current && current.field === field) {
      onChange([{ field, direction: current.direction === "asc" ? "desc" : "asc" }]);
      return;
    }
    onChange([{ field, direction: "asc" }]);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" className={cn("min-w-0", className)}>
          <ArrowUpDown aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 truncate">
            {primary ? fieldLabel(fields, primary.field) : "Sort"}
          </span>
          {primary ? (
            primary.direction === "asc" ? (
              <ArrowUp aria-hidden="true" className="size-3.5 shrink-0" />
            ) : (
              <ArrowDown aria-hidden="true" className="size-3.5 shrink-0" />
            )
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {fields.map((field) => {
          const active = primary?.field === field.field;
          return (
            <DropdownMenuItem key={field.field} onSelect={() => choose(field.field)}>
              <span className="min-w-0 flex-1 truncate">{field.header}</span>
              {active ? (
                primary?.direction === "asc" ? (
                  <ArrowUp aria-hidden="true" className="size-3.5 shrink-0 text-ink-muted" />
                ) : (
                  <ArrowDown aria-hidden="true" className="size-3.5 shrink-0 text-ink-muted" />
                )
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The name of a field.
 *
 * A field that is a column is named by its column. A field that is
 * not a column is named by its own name: a list can be sorted by a
 * field it does not show, and the button still says what it is.
 */
function fieldLabel(fields: SortableField[], field: string): string {
  const column = fields.find((candidate) => candidate.field === field);
  if (column) return column.header;
  const words = field.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
