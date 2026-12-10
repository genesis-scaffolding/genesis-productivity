import { Check, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ListSwitch } from "@/components/table/list-switch";
import { useMediaQuery, MD_UP } from "@/hooks/use-media-query";
import type { ViewChoice, ViewMode } from "@/lib/view-mode";
import { cn } from "@/lib/utils";

/**
 * One column the reader can show or hide.
 */
export interface ViewableColumn {
  /** The column's identity. */
  id: string;
  /** The column's name. */
  header: string;
  /** The column is shown. */
  visible: boolean;
  /** The column is shown or hidden. */
  onToggle: (visible: boolean) => void;
}

/**
 * One field the rows can be grouped by.
 */
export interface GroupableField {
  /** The field's identity. */
  id: string;
  /** The field's name. */
  header: string;
}

export interface ViewingOptionsProps {
  /** The way the list is drawn now. */
  mode: ViewMode;
  /**
   * The view choice.
   *
   * Absent means the list offers no choice: it is drawn the way the
   * room allows and the reader has no say in it.
   */
  view?: { choice: ViewChoice; onChange?: (choice: ViewChoice) => void };
  /**
   * The group by.
   *
   * Absent means the list is not grouped. The group is a choice of
   * the cards, so it is offered when the list is drawn as cards.
   */
  group?: {
    value: string | null;
    onChange: (id: string | null) => void;
    fields: Array<GroupableField>;
  };
  /**
   * The columns the reader can show or hide.
   *
   * Absent means the list has no columns to choose. The columns are
   * a choice of the table, so they are offered when the list is
   * drawn as a table.
   */
  columns?: Array<ViewableColumn>;
  /** The classes of the button. */
  className?: string;
}

/**
 * The viewing options of a list.
 *
 * How the list is drawn, how its rows are grouped and which columns
 * it has are one question: how the list is presented. They live in one
 * panel, and each of them appears where it applies: the group with
 * the cards, the columns with the table.
 *
 * The phone has no view choice: a table on a phone is a table that
 * scrolls sideways, so the phone's list is the cards whatever the
 * reader chose.
 */
export function ViewingOptions({
  mode,
  view,
  group,
  columns,
  className,
}: ViewingOptionsProps) {
  const isDesktop = useMediaQuery(MD_UP);

  const showsView = Boolean(view?.onChange) && isDesktop;
  const showsGroup = Boolean(group) && mode === "cards";
  const showsColumns = Boolean(columns && columns.length > 0) && mode === "table";

  if (!showsView && !showsGroup && !showsColumns) return null;

  const trigger = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn("shrink-0", className)}
      aria-label="Viewing options"
    >
      <SlidersHorizontal aria-hidden="true" className="size-4" />
      <span className="hidden sm:inline">Viewing options</span>
    </Button>
  );

  const content = (
    <div className="space-y-4">
      {showsView ? (
        <div className="space-y-1.5">
          <span className="text-label font-semibold tracking-wide text-ink-muted uppercase">
            Draw the list as
          </span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            className="w-full"
            value={view?.choice ?? "auto"}
            onValueChange={(value) => {
              if (value) view?.onChange?.(value as ViewChoice);
            }}
          >
            <ToggleGroupItem value="auto" className="flex-1">
              Auto
            </ToggleGroupItem>
            <ToggleGroupItem value="table" className="flex-1">
              Table
            </ToggleGroupItem>
            <ToggleGroupItem value="cards" className="flex-1">
              Cards
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-label text-ink-muted">
            Auto draws the list as a table when the table has the room, and as cards when it does not.
          </p>
        </div>
      ) : null}

      {showsGroup && group ? (
        <div className="space-y-1.5">
          <span className="text-label font-semibold tracking-wide text-ink-muted uppercase">
            Group the rows by
          </span>
          <ul className="space-y-0.5">
            <li>
              <button
                type="button"
                className="flex min-h-9 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left hover:bg-panel-muted"
                onClick={() => group.onChange(null)}
              >
                <Check
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0",
                    group.value === null ? "text-ink" : "text-transparent",
                  )}
                />
                <span className="min-w-0 truncate text-body text-ink">No grouping</span>
              </button>
            </li>
            {group.fields.map((field) => (
              <li key={field.id}>
                <button
                  type="button"
                  className="flex min-h-9 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left hover:bg-panel-muted"
                  onClick={() => group.onChange(field.id)}
                >
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0",
                      group.value === field.id ? "text-ink" : "text-transparent",
                    )}
                  />
                  <span className="min-w-0 truncate text-body text-ink">{field.header}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {showsColumns && columns ? (
        <div className="space-y-1.5">
          <span className="text-label font-semibold tracking-wide text-ink-muted uppercase">
            Columns
          </span>
          <ul className="space-y-0.5">
            {columns.map((column) => (
              <li key={column.id}>
                <div className="flex min-h-9 items-center gap-2 rounded-[var(--radius-sm)] px-2">
                  <span className="min-w-0 flex-1 truncate text-body text-ink">{column.header}</span>
                  <ListSwitch
                    checked={column.visible}
                    onCheckedChange={column.onToggle}
                    label={`The ${column.header} column`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );

  if (isDesktop) {
    return (
      <Popover>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent align="end" className="w-72">
          {content}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent side="bottom" className="max-h-[85vh] gap-0 rounded-t-2xl">
        <SheetHeader className="gap-1 border-b border-line p-4">
          <SheetTitle>Viewing options</SheetTitle>
          <SheetDescription className="text-label text-ink-muted">
            How the list is drawn.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">{content}</div>
      </SheetContent>
    </Sheet>
  );
}
