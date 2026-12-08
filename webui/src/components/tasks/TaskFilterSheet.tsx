import type { ProjectOut } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { TaskFilters, TaskStatusFilter } from "@/lib/filters";
import {
  TaskDeadlineWindow,
  TaskProjectControl,
  TaskStatusControl,
} from "./task-filter-controls";

export interface TaskFilterSheetProps {
  /** The sheet is open. */
  open: boolean;
  /** The sheet was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The status filter. */
  status: TaskStatusFilter;
  /** The status filter change. */
  onStatusChange: (status: TaskStatusFilter) => void;
  /** The filters. */
  filters: TaskFilters;
  /** The filter change. */
  onFiltersChange: (filters: TaskFilters) => void;
  /** Every project. */
  projects: ProjectOut[];
  /** The filters the caller fixed; their controls are hidden. */
  hiddenFilters?: Array<keyof TaskFilters>;
  /** Every filter goes. */
  onClearAll: () => void;
}

/**
 * The phone's filter sheet.
 *
 * It is the phone's filter surface: the status list, the project list
 * and the deadline window, with a "Clear all" and a "Done". The
 * header of the phone is one row - the search field and the button
 * that opens this sheet - so the filters live here, in a place a
 * thumb can reach.
 *
 * The sheet holds the controls as lists, not as popovers: a popover
 * inside a sheet would fight the sheet's focus trap.
 */
export function TaskFilterSheet({
  open,
  onOpenChange,
  status,
  onStatusChange,
  filters,
  onFiltersChange,
  projects,
  hiddenFilters = [],
  onClearAll,
}: TaskFilterSheetProps) {
  const hasStatus = !hiddenFilters.includes("status");
  const hasProject = !hiddenFilters.includes("project");
  const hasWindow = !hiddenFilters.includes("from") || !hiddenFilters.includes("to");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85vh] gap-0 rounded-t-2xl">
        <SheetHeader className="gap-1 border-b border-line p-4">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription className="text-label text-ink-muted">
            What the task list shows.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 max-h-[60vh] flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {hasStatus ? (
            <TaskStatusControl status={status} onChange={onStatusChange} mode="list" />
          ) : null}
          {hasProject ? (
            <TaskProjectControl
              project={filters.project}
              projects={projects}
              onChange={(project) => onFiltersChange({ ...filters, project })}
              mode="list"
            />
          ) : null}
          {hasWindow ? (
            <TaskDeadlineWindow filters={filters} onChange={onFiltersChange} hidden={hiddenFilters} />
          ) : null}
        </div>

        <div className="flex gap-2 border-t border-line p-4">
          <Button type="button" variant="outline" className="h-12 flex-1" onClick={onClearAll}>
            Clear all
          </Button>
          <Button type="button" className="h-12 flex-1" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
