import { ApiError } from "@/api/client";
import { useBatchDeleteTasks, useBatchUpdateTasks } from "@/api/mutations";
import type { ProjectOut, TaskOut } from "@/api/types";
import { BulkBar } from "@/components/bulk/BulkBar";
import type { BulkPayload } from "@/components/bulk/bulk-action";
import { summarizeBatch } from "@/components/bulk/bulk-summary";
import { useToast } from "@/providers/toast-provider";
import { taskActions, taskBatchItems } from "./task-bulk";

export interface TaskBulkBarProps {
  /** The selected task uids. */
  selectedIds: Set<string>;
  /** The selected tasks, for the list in the popover. */
  selectedTasks: TaskOut[];
  /** The uids of the rows on the current page. */
  visibleIds: Set<string>;
  /** The number of the selected tasks that are not on the current page. */
  offPageCount: number;
  /** Every project, for the project action. */
  projects: ProjectOut[];
  /** The selection is cleared. */
  onClear: () => void;
}

/**
 * The bulk action bar of the tasks.
 *
 * The bar itself is the shared one (ADR-050): the two layouts, the
 * count, the "not on this page" count, the clear button, the form and
 * the delete. What is the task's own is the action set, the two
 * mutations, the payloads and the toast.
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
  offPageCount,
  projects,
  onClear,
}: TaskBulkBarProps) {
  const batchUpdate = useBatchUpdateTasks();
  const batchDelete = useBatchDeleteTasks();
  const toast = useToast();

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
   * A payload is applied.
   *
   * The promise answers `true` when the change was applied: the bar
   * then closes the surface and clears the selection. A refusal leaves
   * the surface open, so the change can be changed and the apply
   * retried.
   */
  async function apply(payload: BulkPayload, ids: string[]): Promise<boolean> {
    try {
      const result = await batchUpdate.mutateAsync({ items: taskBatchItems(ids, payload) });
      toast.push(
        summarizeBatch(result.items.length, result.errors.length),
        result.errors.length ? "danger" : "success",
      );
      reportErrors(result.errors);
      return result.errors.length === 0;
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk action failed.", "danger");
      return false;
    }
  }

  /**
   * The tasks are deleted.
   *
   * The delete is its own request: it is not a patch, so it does not
   * go through the form's Apply.
   */
  async function remove(ids: string[]): Promise<boolean> {
    try {
      const result = await batchDelete.mutateAsync(ids);
      const errors = result?.errors ?? [];
      const deleted = result?.items.length ?? ids.length;
      toast.push(summarizeBatch(deleted, errors.length), errors.length ? "danger" : "success");
      reportErrors(errors);
      return errors.length === 0;
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The bulk delete failed.", "danger");
      return false;
    }
  }

  return (
    <BulkBar
      selectedIds={selectedIds}
      items={selectedTasks.map((task) => ({ id: task.uid, label: task.title }))}
      visibleIds={visibleIds}
      offPageCount={offPageCount}
      entityName="task"
      actions={taskActions({ projects, count: selectedIds.size, onDelete: remove })}
      onApply={apply}
      onClear={onClear}
    />
  );
}
