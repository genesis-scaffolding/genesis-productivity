import { useCallback, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import type { TaskOut } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { newTaskHref } from "@/lib/task-new-link";
import { TaskForm } from "./TaskForm";

export interface TaskNewPanelProps {
  /** The panel is open. */
  open: boolean;
  /** The panel was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The project the new task goes into. Null means the picker. */
  defaultProjectId?: string | null;
  /** The task was saved. The panel closes on its own. */
  onSaved?: (task: TaskOut) => void;
}

/** The id of the form the footer's button submits. */
const FORM_ID = "task-new-panel-form";

/**
 * The add task panel.
 *
 * From `lg` up, the add task button opens this: a side panel over
 * the page the button was pressed on. The page keeps its filters,
 * its sort and its scroll position behind the panel, and the panel
 * holds the same `TaskForm` the `/tasks/new` page holds (ADR-042).
 *
 * The panel is an application component and its open state is local:
 * open and closed is the state of the component that owns it. It is
 * not a route, so the reader's URL stays shareable and the back
 * button does not close it.
 *
 * The header and the footer do not scroll and the body does, so the
 * panel's scrollbar is inside the panel and the frame never moves
 * (ADR-039).
 */
export function TaskNewPanel({
  open,
  onOpenChange,
  defaultProjectId = null,
  onSaved,
}: TaskNewPanelProps) {
  const location = useLocation();
  const [busy, setBusy] = useState(false);

  // The way back goes back to the page the reader was on, with its
  // filters, and the new task goes into the project the button was
  // pressed on. The page is the deep link, and the panel's link is
  // one click away from it.
  const returnTo = `${location.pathname}${location.search}`;
  const pageHref = newTaskHref(returnTo, defaultProjectId);

  const handleBusy = useCallback((value: boolean) => setBusy(value), []);

  function handleSaved(task: TaskOut) {
    onSaved?.(task);
    onOpenChange(false);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* The widths are marked important on purpose. The vendored
          sheet sizes its right panel with `data-[side=right]:`
          variants, and those carry an attribute selector, so they
          outrank a plain utility and the panel would stay at the
          sheet's own 384 pixels. */}
      <SheetContent
        side="right"
        data-task-panel=""
        className="w-full! gap-0 p-0 sm:max-w-md! lg:max-w-lg!"
      >
        <SheetHeader className="gap-1 border-b border-line p-4">
          <SheetTitle>Add a task</SheetTitle>
          <SheetDescription className="text-label text-ink-muted">
            What needs doing, and when.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <TaskForm
            formId={FORM_ID}
            showActions={false}
            defaultProjectId={defaultProjectId}
            onBusyChange={handleBusy}
            onCancel={() => onOpenChange(false)}
            onSaved={handleSaved}
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line p-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {/* The page is the deep link. The panel is the way to keep
              your place; this is the way to the shareable page, with
              the same parameters the button carried. */}
          <Button type="button" variant="ghost" className="text-label text-ink-muted" asChild>
            <Link to={pageHref}>Open the full page</Link>
          </Button>
          <Button type="submit" form={FORM_ID} disabled={busy}>
            {busy ? "Saving..." : "Add task"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
