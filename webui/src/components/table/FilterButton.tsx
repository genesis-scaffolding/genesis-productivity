import { useState, type ReactNode } from "react";
import { Funnel } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMediaQuery, MD_UP } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

export interface FilterButtonProps {
  /**
   * The number of the active filters.
   *
   * It is the button's badge: the reader knows that filters are on
   * without reading the list.
   */
  count: number;
  /** The panel the button opens. */
  content: ReactNode;
  /** Every filter goes. */
  onClear?: () => void;
  /** The classes of the button. */
  className?: string;
}

/**
 * The filter button of a list.
 *
 * The filters live in the panel the button opens: the desktop reads
 * them in a popover, the phone in a sheet, where a thumb can reach
 * them. The button says how many filters are on.
 */
export function FilterButton({ count, content, onClear, className }: FilterButtonProps) {
  const isDesktop = useMediaQuery(MD_UP);
  const [open, setOpen] = useState(false);

  const label = count > 0 ? `Filters (${count})` : "Filters";

  const trigger = (
    <Button type="button" variant="outline" size="sm" className={cn("shrink-0", className)}>
      <Funnel aria-hidden="true" className="size-4" />
      <span className="truncate">{label}</span>
    </Button>
  );

  const panel = (
    <div className="space-y-3">
      {content}
      {onClear ? (
        <Button type="button" variant="ghost" className="h-11 w-full" onClick={onClear}>
          Clear all the filters
        </Button>
      ) : null}
    </div>
  );

  if (isDesktop) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        {/* The panel is taller than the room the popover has, so it
            gets a budget and a scroll: every filter stays reachable,
            and the button at the end of it can be pressed. */}
        <PopoverContent
          align="start"
          className="w-80 max-h-(--radix-popover-content-available-height) overflow-y-auto"
        >
          {panel}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent side="bottom" className="max-h-[85vh] gap-0 rounded-t-2xl">
        <SheetHeader className="gap-1 border-b border-line p-4">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription className="text-label text-ink-muted">
            What the list shows.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 max-h-[60vh] flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {panel}
        </div>
        <SheetFooter className="gap-2 border-t border-line p-4">
          <Button type="button" variant="outline" className="h-12 flex-1" onClick={() => setOpen(false)}>
            Done
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
