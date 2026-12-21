import { ApiError } from "@/api/client";
import { useBatchUpdateProjects } from "@/api/mutations";
import type { ProjectOut } from "@/api/types";
import { BulkBar } from "@/components/bulk/BulkBar";
import type { BulkPayload } from "@/components/bulk/bulk-action";
import { summarizeBatch } from "@/components/bulk/bulk-summary";
import { useToast } from "@/providers/toast-provider";
import { projectActions, projectBatchItems } from "./project-bulk";

export interface ProjectBulkBarProps {
  /** The selected project uids. */
  selectedIds: Set<string>;
  /** The selected projects, for the list in the popover. */
  selectedProjects: ProjectOut[];
  /** The uids of the rows on the current page. */
  visibleIds: Set<string>;
  /** The number of the selected projects that are not on the current page. */
  offPageCount: number;
  /** The selection is cleared. */
  onClear: () => void;
}

/**
 * The bulk action bar of the projects.
 *
 * The bar itself is the shared one (ADR-050). What is the project's
 * own is the action set, the mutation, the payload and the toast.
 *
 * The status is the one-click fast path on the desktop, and it is the
 * first field of the form everywhere else.
 *
 * A bulk action applies to **every selected project**, including the
 * ones that are not on the current page, and it is one request for
 * the whole selection.
 */
export function ProjectBulkBar({
  selectedIds,
  selectedProjects,
  visibleIds,
  offPageCount,
  onClear,
}: ProjectBulkBarProps) {
  const batchUpdate = useBatchUpdateProjects();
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
      const result = await batchUpdate.mutateAsync({ items: projectBatchItems(ids, payload) });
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

  return (
    <BulkBar
      selectedIds={selectedIds}
      items={selectedProjects.map((project) => ({ id: project.uid, label: project.name }))}
      visibleIds={visibleIds}
      offPageCount={offPageCount}
      entityName="project"
      actions={projectActions()}
      onApply={apply}
      onClear={onClear}
    />
  );
}
