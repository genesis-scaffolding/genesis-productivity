import type { ProjectStatus, ProjectUpdateBody } from "@/api/types";
import type { BulkActionDescriptor, BulkPayload } from "@/components/bulk/bulk-action";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";

/**
 * The bulk actions of the project table.
 *
 * The action set is data: an action is a descriptor, and the shared
 * bar draws the descriptors (ADR-050). The payload builder is a pure
 * function, so the shape of every bulk request is unit tested
 * without a browser.
 *
 * The projects page has no delete: there is no
 * `DELETE /api/v1/productivity/projects/batch` route, and adding one
 * is API work of its own.
 *
 * Every field carries its own hint: the form is a flat list of
 * fields, and the hint is what the field is about.
 */
export function projectActions(): BulkActionDescriptor[] {
  return [
    {
      id: "status",
      type: "status",
      label: "Set the status",
      fast: true,
      fields: [
        {
          id: "status",
          kind: "status",
          label: "Status",
          hint: "Where the project stands. Completed and canceled take its open tasks with them.",
          options: PROJECT_STATUSES.map((status) => ({ value: status, label: statusLabel(status) })),
        },
      ],
    },
    {
      id: "deadline",
      type: "date",
      label: "Set the deadline",
      fields: [
        {
          id: "deadline",
          kind: "date",
          label: "Deadline",
          hint: "The end of the day the project is due.",
        },
      ],
    },
  ];
}

/**
 * The patch of the touched fields.
 *
 * Only the touched fields are in the patch: a field the reader did
 * not touch is absent, so the server does not patch it. A cleared
 * field carries an explicit `null`, never a `clear_*` flag: the flags
 * are retired (ADR-038, convention P).
 */
export function projectPatch(payload: BulkPayload): ProjectUpdateBody {
  const patch: ProjectUpdateBody = {};

  const status = payload.status;
  if (status?.kind === "status") {
    // The descriptor offers the project's statuses and nothing else,
    // so the value is one of them.
    patch.status = status.value as ProjectStatus;
  }

  const deadline = payload.deadline;
  if (deadline?.kind === "date") {
    patch.deadline = deadline.value;
  }

  return patch;
}

/**
 * The items of a batch update.
 *
 * One request carries every selected project, and every item carries
 * the same patch: the fields the reader touched and nothing else.
 */
export function projectBatchItems(
  uids: string[],
  payload: BulkPayload,
): Array<ProjectUpdateBody & { uid: string }> {
  const patch = projectPatch(payload);
  return uids.map((uid) => ({ uid, ...patch }));
}
