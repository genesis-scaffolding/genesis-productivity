import { useState } from "react";

import { ApiError } from "@/api/client";
import { useBatchDeleteTasks, useBatchUpdateTasks } from "@/api/mutations";
import type { ProjectOut, TaskOut, TaskStatus } from "@/api/types";
import { BulkBar } from "@/components/bulk/BulkBar";
import { summarizeBatch } from "@/components/bulk/bulk-summary";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TASK_STATUSES, statusLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { TaskBulkSheet } from "./TaskBulkSheet";
import {
  buildAssignProjectItems,
  buildDateItems,
  buildStatusItems,
  buildUnassignProjectItems,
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
 * The bulk action bar of the tasks.
 *
 * The bar itself is the shared one (ADR-050): the two layouts, the
 * count, the "not on this page" count, the clear button and the
 * surface's session. What is the task's own is the mutations, the
 * payloads, the toast and the surface's steps.
 *
 * A bulk action applies to **every selected task**, including the
 * ones that are not on the current page.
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
  // The pickers show a placeholder, so their value is reset after
  // every choice.
  const [statusChoice, setStatusChoice] = useState("");
  const [projectChoice, setProjectChoice] = useState("");
  const batchUpdate = useBatchUpdateTasks();
  const batchDelete = useBatchDeleteTasks();
  const toast = useToast();

  const offered = (action: TaskBulkActionId) => actions === undefined || actions.includes(action);

  const uids = [...selectedIds];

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
      onClear();
      return true;
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk action failed.", "danger");
      return false;
    }
  }

  /**
   * The task's fast path: the two inline selects of the desktop.
   *
   * They are the one-click way to do the two actions the reader does
   * most: the status and the project.
   */
  const fastPath = (
    <>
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
    </>
  );

  return (
    <BulkBar
      selectedIds={selectedIds}
      items={selectedTasks.map((task) => ({ id: task.uid, label: task.title }))}
      visibleIds={visibleIds}
      noun="task"
      fastPath={fastPath}
      onClear={onClear}
      renderSurface={(context) => (
        <TaskBulkSheet
          key={context.session}
          open={context.open}
          onOpenChange={context.onOpenChange}
          count={context.count}
          offPage={context.offPage}
          projects={projects}
          actions={actions}
          onChoose={applyChoice}
        />
      )}
    />
  );
}
