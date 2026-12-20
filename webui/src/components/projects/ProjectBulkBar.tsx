import { useState } from "react";

import { ApiError } from "@/api/client";
import { useBatchUpdateProjects } from "@/api/mutations";
import type { ProjectOut, ProjectStatus } from "@/api/types";
import { BulkBar } from "@/components/bulk/BulkBar";
import { summarizeBatch } from "@/components/bulk/bulk-summary";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { ProjectBulkSheet } from "./ProjectBulkSheet";
import { buildProjectStatusItems, type ProjectBulkActionId, type ProjectBulkChoice } from "./project-bulk";

export interface ProjectBulkBarProps {
  /** The selected project uids. */
  selectedIds: Set<string>;
  /** The selected projects, for the list in the popover. */
  selectedProjects: ProjectOut[];
  /** The uids of the rows on the current page. */
  visibleIds: Set<string>;
  /** The actions the bar offers. Absent means every action. */
  actions?: ProjectBulkActionId[];
  /** The selection is cleared. */
  onClear: () => void;
}

/**
 * The bulk action bar of the projects.
 *
 * The bar itself is the shared one (ADR-050). What is the project's
 * own is the mutation, the payload and the toast.
 *
 * The status is the one-click fast path on the desktop, and the first
 * action of the surface on the phone.
 *
 * A bulk action applies to **every selected project**, including the
 * ones that are not on the current page, and it is one request for
 * the whole selection.
 */
export function ProjectBulkBar({
  selectedIds,
  selectedProjects,
  visibleIds,
  actions,
  onClear,
}: ProjectBulkBarProps) {
  // The picker shows a placeholder, so its value is reset after
  // every choice.
  const [statusChoice, setStatusChoice] = useState("");
  const batchUpdate = useBatchUpdateProjects();
  const toast = useToast();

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
   * A choice is applied.
   *
   * The promise answers `true` when the change was applied: the
   * surface then closes and the selection is cleared. A refusal
   * leaves the surface open, so the choice can be changed and the
   * apply retried.
   */
  async function applyChoice(choice: ProjectBulkChoice): Promise<boolean> {
    try {
      const items = buildProjectStatusItems(uids, choice.status);
      const result = await batchUpdate.mutateAsync({ items });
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
   * The project's fast path: the inline status select of the desktop.
   *
   * It is the one-click way to change the status of the whole
   * selection, in one request.
   */
  const fastPath = (
    <Select
      value={statusChoice}
      disabled={batchUpdate.isPending}
      onValueChange={(value) => {
        setStatusChoice("");
        void applyChoice({ kind: "status", status: value as ProjectStatus });
      }}
    >
      <SelectTrigger size="sm" className="w-36 lg:w-40" aria-label="Set the status of the selected projects">
        <SelectValue placeholder="Set status..." />
      </SelectTrigger>
      <SelectContent>
        {PROJECT_STATUSES.map((status) => (
          <SelectItem key={status} value={status}>
            {statusLabel(status)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <BulkBar
      selectedIds={selectedIds}
      items={selectedProjects.map((project) => ({ id: project.uid, label: project.name }))}
      visibleIds={visibleIds}
      noun="project"
      fastPath={fastPath}
      onClear={onClear}
      renderSurface={(context) => (
        <ProjectBulkSheet
          key={context.session}
          open={context.open}
          onOpenChange={context.onOpenChange}
          count={context.count}
          offPage={context.offPage}
          actions={actions}
          onChoose={applyChoice}
        />
      )}
    />
  );
}
