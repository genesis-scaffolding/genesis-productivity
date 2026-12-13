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
 * always had. From `lg` up the click is caught and the panel opens
 * over the page; below `lg` the click is not caught and the browser
 * follows the link, exactly as it does today. The href stays either
 * way, so "open in a new tab" and the middle click still open the
 * page (ADR-042).
 */
export function AddTaskButton({ defaultProjectId = null, className }: AddTaskButtonProps) {
  const [open, setOpen] = useState(false);
  const isDesktop = useMediaQuery(LG_UP);
  const location = useLocation();
  // The panel gives the focus back to this link when it closes.
  const triggerRef = useRef<HTMLAnchorElement>(null);

  const returnTo = `${location.pathname}${location.search}`;
  const href = newTaskHref(returnTo, defaultProjectId);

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
      <Button type="button" className={cn("hidden sm:inline-flex", className)} asChild>
        <Link to={href} onClick={handleClick} ref={triggerRef}>
          <Plus aria-hidden="true" className="size-4" />
          Add task
        </Link>
      </Button>
      <TaskNewPanel
        open={open}
        onOpenChange={setOpen}
        defaultProjectId={defaultProjectId}
        restoreFocusRef={triggerRef}
      />
    </>
  );
}
