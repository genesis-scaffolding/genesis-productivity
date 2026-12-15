import { useCallback, useState, type RefObject } from "react";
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
import { cn } from "@/lib/utils";
import { TaskForm } from "./TaskForm";

export interface TaskNewPanelProps {
  /** The panel is open. */
  open: boolean;
  /** The panel was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The project the new task goes into. Null means the picker. */
  defaultProjectId?: string | null;
  /** The day the new task is assigned to (`YYYY-MM-DD`). */
  defaultAssignedDate?: string | null;
  /** The moment the new task starts (`YYYY-MM-DDTHH:mm`, local). */
  defaultScheduledStart?: string | null;
  /** The task was saved. The panel closes on its own. */
  onSaved?: (task: TaskOut) => void;
  /**
   * The element the focus goes back to when the panel closes.
   *
   * The panel has no trigger of its own: the button that opened it
   * is the trigger, and the button lives in the page.
   */
  restoreFocusRef?: RefObject<HTMLElement | null>;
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
  defaultAssignedDate = null,
  defaultScheduledStart = null,
  onSaved,
  restoreFocusRef,
}: TaskNewPanelProps) {
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The way back goes back to the page the reader was on, with its
  // filters, and the new task goes into the project the button was
  // pressed on. The page is the deep link, and the panel's link is
  // one click away from it.
  const returnTo = `${location.pathname}${location.search}`;
  const pageHref = newTaskHref(returnTo, {
    projectId: defaultProjectId,
    assignedDate: defaultAssignedDate,
    scheduledStart: defaultScheduledStart,
  });

  const handleBusy = useCallback((value: boolean) => setBusy(value), []);

  function handleSaved(task: TaskOut) {
    onSaved?.(task);
    handleOpenChange(false);
  }

  /**
   * The panel was opened or closed.
   *
   * A close throws the error away with the draft: the next task is
   * a new task, and it starts with a clean panel.
   */
  function handleOpenChange(next: boolean) {
    if (!next) setError(null);
    onOpenChange(next);
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      {/* The widths are marked important on purpose. The vendored
          sheet sizes its right panel with `data-[side=right]:`
          variants, and those carry an attribute selector, so they
          outrank a plain utility and the panel would stay at the
          sheet's own 384 pixels. */}
      <SheetContent
        side="right"
        data-task-panel=""
        className="w-full! gap-0 p-0 sm:max-w-md! lg:max-w-lg!"
        onCloseAutoFocus={(event) => {
          // The focus goes back to the button that opened the panel.
          //
          // Radix restores the focus to its own trigger, and the
          // panel has none: the button is the trigger and it lives
          // in the page. Radix also cancels its own restore, so
          // without this the focus landed on the body and the
          // reader was at the top of the page with no idea where
          // the keyboard was.
          //
          // The scroll is not moved: focusing scrolls the element
          // into view, and the button is at the top of the content
          // column. That would take the reader back to the top of
          // the page, which is the one thing the panel promises not
          // to do.
          event.preventDefault();
          restoreFocusRef?.current?.focus({ preventScroll: true });
        }}
      >
        <SheetHeader className="gap-1 border-b border-line p-4">
          <SheetTitle>Add a task</SheetTitle>
          <SheetDescription className="text-label text-ink-muted">
            What needs doing, and when.
          </SheetDescription>
        </SheetHeader>

        {/*
          The error is in the panel, not only in the toast.

          A toast raised while a modal is open is marked
          `aria-hidden` by the dialog, so a screen reader never
          announces it, and it sits at the edge of the panel where
          the reader is not looking. The panel says it itself.
        */}
        {error ? (
          <p role="alert" className="border-b border-line bg-danger/10 px-4 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <TaskForm
            formId={FORM_ID}
            showActions={false}
            defaultProjectId={defaultProjectId}
            defaultAssignedDate={defaultAssignedDate}
            defaultScheduledStart={defaultScheduledStart}
            onBusyChange={handleBusy}
            onCancel={() => handleOpenChange(false)}
            onSaved={handleSaved}
            onError={setError}
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line p-4">
          {/* The footer's controls follow the form's busy state, the
              way the form's own Cancel button does. A reader cannot
              dismiss the panel or walk away while the save is in
              flight: the task is still created, and the toast lands
              on a panel that is no longer there. */}
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          {/* The page is the deep link. The panel is the way to keep
              your place; this is the way to the shareable page, with
              the same parameters the button carried. */}
          <Button
            type="button"
            variant="ghost"
            className={cn("text-label text-ink-muted", busy && "pointer-events-none opacity-50")}
            asChild
          >
            <Link
              to={pageHref}
              aria-disabled={busy || undefined}
              tabIndex={busy ? -1 : undefined}
              onClick={(event) => {
                if (busy) event.preventDefault();
              }}
            >
              Open the full page
            </Link>
          </Button>
          <Button type="submit" form={FORM_ID} disabled={busy}>
            {busy ? "Saving..." : "Add task"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
