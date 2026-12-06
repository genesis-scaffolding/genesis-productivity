import { useState } from "react";
import { FolderX, Trash2, X } from "lucide-react";

import { ApiError } from "@/api/client";
import { useBatchDeleteTasks, useBatchUpdateTasks } from "@/api/mutations";
import type { ProjectOut, TaskOut, TaskStatus } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/providers/toast-provider";
import { TASK_STATUSES, statusLabel } from "@/lib/status";
import {
  buildAssignProjectItems,
  buildStatusItems,
  buildUnassignProjectItems,
  summarizeBatch,
  type TaskBulkActionId,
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
 * A bulk action applies to **every selected task**, including the ones
 * that are not on the current page: the bar says how many of them are
 * off the page, and the destructive actions confirm with that number.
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const batchUpdate = useBatchUpdateTasks();
  const batchDelete = useBatchDeleteTasks();
  const toast = useToast();

  const count = selectedIds.size;
  if (count === 0) return null;

  const offered = (action: TaskBulkActionId) => actions === undefined || actions.includes(action);
  const uids = [...selectedIds];
  const offPage = uids.filter((uid) => !visibleIds.has(uid)).length;

  function reportErrors(errors: Array<{ uid: string; detail: string }>) {
    if (errors.length === 0) return;
    const first = errors[0];
    if (!first) return;
    toast.push(
      `${first.uid}: ${first.detail}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ""}`,
      "danger",
    );
  }

  async function setStatus(status: TaskStatus) {
    try {
      const result = await batchUpdate.mutateAsync({ items: buildStatusItems(uids, status) });
      const applied = result.items.length;
      toast.push(summarizeBatch(applied, result.errors.length), result.errors.length ? "danger" : "success");
      reportErrors(result.errors);
      if (result.errors.length === 0) onClear();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk update failed.", "danger");
    }
  }

  async function assignProject(projectId: string) {
    try {
      const result = await batchUpdate.mutateAsync({ items: buildAssignProjectItems(uids, projectId) });
      toast.push(
        summarizeBatch(result.items.length, result.errors.length),
        result.errors.length ? "danger" : "success",
      );
      reportErrors(result.errors);
      if (result.errors.length === 0) onClear();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk update failed.", "danger");
    }
  }

  async function unassignProject() {
    try {
      const result = await batchUpdate.mutateAsync({ items: buildUnassignProjectItems(uids) });
      toast.push(
        summarizeBatch(result.items.length, result.errors.length),
        result.errors.length ? "danger" : "success",
      );
      reportErrors(result.errors);
      if (result.errors.length === 0) onClear();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk update failed.", "danger");
    }
  }

  async function deleteSelected() {
    try {
      const result = await batchDelete.mutateAsync(uids);
      const errors = result?.errors ?? [];
      const deleted = result?.items.length ?? uids.length;
      toast.push(summarizeBatch(deleted, errors.length), errors.length ? "danger" : "success");
      reportErrors(errors);
      setConfirmOpen(false);
      onClear();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk delete failed.", "danger");
      setConfirmOpen(false);
    }
  }

  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 px-3 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-ink">{count} selected</span>
          {offPage > 0 ? <span className="text-sm text-ink-muted">{offPage} not on this page</span> : null}

          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="sm">
                Show
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72" align="start">
              <ScrollArea className="max-h-64">
                <ul className="space-y-1 pr-2 text-sm">
                  {selectedTasks.map((task) => (
                    <li key={task.uid} className="truncate text-ink">
                      {task.title}
                    </li>
                  ))}
                </ul>
              </ScrollArea>
            </PopoverContent>
          </Popover>

          <div className="flex flex-1 items-center gap-2 overflow-x-auto">
            {offered("status") ? (
              <select
                aria-label="Set the status of the selected tasks"
                className="h-8 rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
                value=""
                disabled={batchUpdate.isPending}
                onChange={(event) => {
                  if (event.target.value) void setStatus(event.target.value as TaskStatus);
                }}
              >
                <option value="">Set status...</option>
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {statusLabel(status)}
                  </option>
                ))}
              </select>
            ) : null}

            {offered("assign-project") ? (
              <select
                aria-label="Assign the selected tasks to a project"
                className="h-8 rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
                value=""
                disabled={batchUpdate.isPending}
                onChange={(event) => {
                  if (event.target.value) void assignProject(event.target.value);
                }}
              >
                <option value="">Assign project...</option>
                {projects.map((project) => (
                  <option key={project.uid} value={project.uid}>
                    {project.name}
                  </option>
                ))}
              </select>
            ) : null}

            {offered("unassign-project") ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={batchUpdate.isPending}
                onClick={() => void unassignProject()}
              >
                <FolderX aria-hidden="true" className="size-4" />
                Unassign project
              </Button>
            ) : null}

            {offered("delete") ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-danger"
                disabled={batchDelete.isPending}
                onClick={() => setConfirmOpen(true)}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Delete
              </Button>
            ) : null}
          </div>

          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            <X aria-hidden="true" className="size-4" />
            Clear
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={`Delete ${count} task${count === 1 ? "" : "s"}?`}
        description={
          offPage > 0
            ? `This cannot be undone. ${offPage} of the selected tasks are not on this page.`
            : "This cannot be undone."
        }
        confirmLabel="Delete"
        busy={batchDelete.isPending}
        onConfirm={() => void deleteSelected()}
        onOpenChange={setConfirmOpen}
      />
    </>
  );
}
