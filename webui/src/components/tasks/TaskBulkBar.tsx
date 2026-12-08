import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { ApiError } from "@/api/client";
import { useBatchDeleteTasks, useBatchUpdateTasks } from "@/api/mutations";
import type { ProjectOut, TaskOut, TaskStatus } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";
import { useToast } from "@/providers/toast-provider";
import { useLayout } from "@/providers/layout-provider";
import { TASK_STATUSES, statusLabel } from "@/lib/status";
import { cn } from "@/lib/utils";
import { TaskBulkSheet } from "./TaskBulkSheet";
import {
  buildAssignProjectItems,
  buildDateItems,
  buildStatusItems,
  buildUnassignProjectItems,
  summarizeBatch,
  type TaskBulkActionId,
  type TaskBulkChoice,
  type TaskBulkUpdateChoice,
} from "./task-bulk";

export interface TaskBulkBarProps {
  /** The selected task uids. */
  selectedIds: Set<string>;
  /** The selected tasks, for the list in the popover. */
  selectedTasks: TaskOut[];
  /** The uids of the rows on the current page. */
  visibleIds: Set<string>;
  /** Every project, for the project action. */
  projects: ProjectOut[];
  /** The actions the bar offers. Absent means every action. */
  actions?: TaskBulkActionId[];
  /** The selection is cleared. */
  onClear: () => void;
}

/**
 * The bulk action bar.
 *
 * The bar appears when the selection is not empty. It is fixed to the
 * bottom of the screen, so it is reachable with a thumb.
 *
 * The bar is **two layouts**, not one layout that is squeezed:
 *
 * - on the phone it is two rows - the count, the list of the
 *   selected tasks and the clear button on the first row, and one
 *   full-width "Actions" button on the second. The button opens the
 *   action surface, a bottom sheet, where every action is a
 *   full-width row of 48 pixels. Nothing is hidden behind a
 *   horizontal scroller;
 * - on the desktop it is one row: the count, the list, the status
 *   select and the project select - the one-click fast path - and an
 *   "Actions" button that opens the same surface as a centred
 *   dialog for the dates, the unassign and the delete.
 *
 * A bulk action applies to **every selected task**, including the ones
 * that are not on the current page: the bar says how many of them are
 * off the page, and the surface says how many the action reaches.
 *
 * The actions send one request for the whole selection. A refusal is
 * reported per item: the server applies the items in order and returns
 * the refused one, and the bar says how many were applied and which
 * one was refused.
 */
export function TaskBulkBar({
  selectedIds,
  selectedTasks,
  visibleIds,
  projects,
  actions,
  onClear,
}: TaskBulkBarProps) {
  const isDesktop = useMediaQuery(MD_UP);
  const { setBulkSelectionActive, sidebarCollapsed } = useLayout();
  const [surfaceOpen, setSurfaceOpen] = useState(false);
  // The surface is a new session every time it opens: the step and
  // the date drafts of the last session are gone. The counter is the
  // session's name, and the key of the surface.
  const [surfaceSession, setSurfaceSession] = useState(0);
  // The pickers show a placeholder, so their value is reset after
  // every choice.
  const [statusChoice, setStatusChoice] = useState("");
  const [projectChoice, setProjectChoice] = useState("");
  const batchUpdate = useBatchUpdateTasks();
  const batchDelete = useBatchDeleteTasks();
  const toast = useToast();

  const count = selectedIds.size;
  const uids = [...selectedIds];
  const offPage = uids.filter((uid) => !visibleIds.has(uid)).length;
  const offered = (action: TaskBulkActionId) => actions === undefined || actions.includes(action);

  function reportErrors(errors: Array<{ uid: string; detail: string }>) {
    if (errors.length === 0) return;
    const first = errors[0];
    if (!first) return;
    toast.push(
      `${first.uid}: ${first.detail}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ""}`,
      "danger",
    );
  }

  /**
   * The items of a choice.
   *
   * The payloads are the pure builders of `task-bulk.ts`, so the two
   * layouts cannot drift: the surface and the inline selects build
   * the same request.
   */
  function itemsFor(choice: TaskBulkUpdateChoice) {
    if (choice.kind === "status") return buildStatusItems(uids, choice.status);
    if (choice.kind === "assign-project") return buildAssignProjectItems(uids, choice.projectId);
    if (choice.kind === "unassign-project") return buildUnassignProjectItems(uids);
    return buildDateItems(uids, choice.fields);
  }

  /**
   * A choice is applied.
   *
   * The promise answers `true` when the change was applied: the
   * surface then goes back to its first step and the selection is
   * cleared. A refusal leaves the surface open, so the user can
   * change the choice and try again.
   */
  async function applyChoice(choice: TaskBulkChoice): Promise<boolean> {
    try {
      if (choice.kind === "delete") {
        const result = await batchDelete.mutateAsync(uids);
        const errors = result?.errors ?? [];
        const deleted = result?.items.length ?? uids.length;
        toast.push(summarizeBatch(deleted, errors.length), errors.length ? "danger" : "success");
        reportErrors(errors);
        setSurfaceOpen(false);
        onClear();
        return true;
      }

      const result = await batchUpdate.mutateAsync({ items: itemsFor(choice) });
      toast.push(
        summarizeBatch(result.items.length, result.errors.length),
        result.errors.length ? "danger" : "success",
      );
      reportErrors(result.errors);
      if (result.errors.length > 0) return false;
      setSurfaceOpen(false);
      onClear();
      return true;
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk action failed.", "danger");
      return false;
    }
  }

  /**
   * The surface opens.
   *
   * The session counter goes up, so the surface is mounted afresh:
   * the steps and the date drafts of the last session are gone.
   */
  function openSurface() {
    setSurfaceSession((session) => session + 1);
    setSurfaceOpen(true);
  }

  /**
   * The bar takes the bottom of the phone.
   *
   * The navigation bar is a fixed element at the bottom of the phone
   * and so is this one. While the bar is up, the navigation goes
   * away: in a selection the job is the selection, and two bars in
   * the same place is one bar on top of the other.
   */
  useEffect(() => {
    if (count === 0) return;
    setBulkSelectionActive(true);
    return () => setBulkSelectionActive(false);
  }, [count, setBulkSelectionActive]);

  if (count === 0) return null;

  const showList = (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="shrink-0">
          Show
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <ScrollArea className="max-h-64">
          <ul className="space-y-1 pr-2 text-body">
            {selectedTasks.map((task) => (
              <li key={task.uid} className="truncate text-ink">
                {task.title}
                {visibleIds.has(task.uid) ? null : (
                  <span className="text-ink-muted"> (not on this page)</span>
                )}
              </li>
            ))}
          </ul>
          {selectedTasks.length < count ? (
            <p className="pt-2 text-label text-ink-muted">
              {count - selectedTasks.length} of the selected tasks could not be read.
            </p>
          ) : null}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );

  return (
    <>
      {isDesktop ? (
        /* The desktop: one row, with the inline fast path. */
        /* The desktop bar sits over the content column, not over the
           rail: the rail is the navigation and the bar is the work,
           and a bar across both puts its first label in the middle
           of the navigation. */
        <div
          data-bulk-layout="desktop"
          className={cn(
            "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 py-2 backdrop-blur",
            sidebarCollapsed ? "lg:left-16" : "lg:left-60",
          )}
        >
          {/* The bar's row lines up with the content column, so the
              count sits where the content starts. */}
          <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 sm:max-w-6xl sm:px-6 lg:px-8 2xl:max-w-7xl">
            <span className="shrink-0 text-body font-medium text-ink">{count} selected</span>
            {offPage > 0 ? (
              <span className="shrink-0 text-body text-ink-muted">{offPage} not on this page</span>
            ) : null}

            {showList}

            {offered("status") ? (
              <Select
                value={statusChoice}
                disabled={batchUpdate.isPending}
                onValueChange={(value) => {
                  setStatusChoice("");
                  void applyChoice({ kind: "status", status: value as TaskStatus });
                }}
              >
                <SelectTrigger size="sm" className="w-36 lg:w-40" aria-label="Set the status of the selected tasks">
                  <SelectValue placeholder="Set status..." />
                </SelectTrigger>
                <SelectContent>
                  {TASK_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {statusLabel(status)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {offered("assign-project") ? (
              <Select
                value={projectChoice}
                disabled={batchUpdate.isPending}
                onValueChange={(value) => {
                  setProjectChoice("");
                  void applyChoice({ kind: "assign-project", projectId: value });
                }}
              >
                <SelectTrigger size="sm" className="w-40 lg:w-44" aria-label="Assign the selected tasks to a project">
                  <SelectValue placeholder="Assign project..." />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.uid} value={project.uid}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={openSurface}
            >
              Actions
            </Button>

            <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={onClear}>
              <X aria-hidden="true" className="size-4" />
              Clear
            </Button>
          </div>
        </div>
      ) : (
        /* The phone: two rows, and the actions live in the sheet. */
        <div
          data-bulk-layout="phone"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                {count} selected
              </span>
              {offPage > 0 ? (
                <span className="min-w-0 truncate text-body text-ink-muted">
                  {offPage} not on this page
                </span>
              ) : null}

              {showList}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={onClear}
              >
                <X aria-hidden="true" className="size-4" />
                Clear
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              onClick={openSurface}
            >
              Actions
            </Button>
          </div>
        </div>
      )}

      {/* The key is the session's name: the surface is mounted afresh
          every time it opens. */}
      <TaskBulkSheet
        key={surfaceSession}
        open={surfaceOpen}
        onOpenChange={setSurfaceOpen}
        count={count}
        offPage={offPage}
        projects={projects}
        actions={actions}
        onChoose={applyChoice}
      />
    </>
  );
}
