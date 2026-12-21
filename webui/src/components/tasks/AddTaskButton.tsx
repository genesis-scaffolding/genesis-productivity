import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { LG_UP, useMediaQuery } from "@/hooks/use-media-query";
import { newTaskHref } from "@/lib/task-new-link";
import { cn } from "@/lib/utils";
import { TaskNewPanel } from "./TaskNewPanel";

export interface AddTaskButtonProps {
  /** The project the new task goes into. */
  defaultProjectId?: string | null;
  /** The day the new task is assigned to (`YYYY-MM-DD`). */
  defaultAssignedDate?: string | null;
  /** The moment the new task starts (`YYYY-MM-DDTHH:mm`, local). */
  defaultScheduledStart?: string | null;
  /** The label of the button. */
  label?: string;
  /** The look of the button. */
  variant?: "default" | "outline" | "ghost";
  /** The size of the button. */
  size?: "default" | "sm";
  /**
   * The button is on the screen at every width.
   *
   * The page level buttons hide on the phone, because the capture
   * button in the bottom bar does the adding there. A button that
   * carries a context (the day it was pressed on, the project it
   * goes into) stays: that context is the whole point of it.
   */
  alwaysVisible?: boolean;
  /** The classes of the button. */
  className?: string;
}

/**
 * The add task button, and the panel it opens.
 *
 * One component, so a page cannot have the button without the
 * panel: the bug the panel exists to prevent is a page that keeps a
 * link to `/tasks/new` while the rest of the app opens a panel.
 *
 * The button is a link to `/tasks/new`, with the parameters it has
 * always had and the defaults it is given. From `lg` up the click is
 * caught and the panel opens over the page; below `lg` the click is
 * not caught and the browser follows the link, exactly as it does
 * today. The href stays either way, so "open in a new tab" and the
 * middle click still open the page (ADR-042).
 *
 * The defaults are defaults and not a lock: the form shows them in
 * its own fields, and the reader changes them.
 */
export function AddTaskButton({
  defaultProjectId = null,
  defaultAssignedDate = null,
  defaultScheduledStart = null,
  label = "Add task",
  variant = "default",
  size = "default",
  alwaysVisible = false,
  className,
}: AddTaskButtonProps) {
  const [open, setOpen] = useState(false);
  const isDesktop = useMediaQuery(LG_UP);
  const location = useLocation();
  // The panel gives the focus back to this link when it closes.
  const triggerRef = useRef<HTMLAnchorElement>(null);

  const returnTo = `${location.pathname}${location.search}`;
  const href = newTaskHref(returnTo, {
    projectId: defaultProjectId,
    assignedDate: defaultAssignedDate,
    scheduledStart: defaultScheduledStart,
  });

  function handleClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!isDesktop) return;
    // A modified click is the reader asking for a new tab, and a new
    // tab is a page, not a panel. The click is left alone, so the
    // browser follows the link.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(true);
  }

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={cn(alwaysVisible ? "inline-flex" : "hidden sm:inline-flex", className)}
        asChild
      >
        <Link to={href} onClick={handleClick} ref={triggerRef}>
          <Plus aria-hidden="true" className="size-4" />
          {label}
        </Link>
      </Button>
      <TaskNewPanel
        open={open}
        onOpenChange={setOpen}
        defaultProjectId={defaultProjectId}
        defaultAssignedDate={defaultAssignedDate}
        defaultScheduledStart={defaultScheduledStart}
        restoreFocusRef={triggerRef}
      />
    </>
  );
}
