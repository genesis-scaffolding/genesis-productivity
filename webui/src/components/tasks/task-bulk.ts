import type { ProjectOut, TaskStatus, TaskUpdateBody } from "@/api/types";
import type { BulkActionDescriptor, BulkPayload } from "@/components/bulk/bulk-action";
import { TASK_STATUSES, statusLabel } from "@/lib/status";

/**
 * The summary of a batch outcome.
 *
 * It lives in the shared module, so every bar says the same thing
 * (ADR-050). It is re-exported here for the callers that already
 * know this module.
 */
export { summarizeBatch } from "@/components/bulk/bulk-summary";

/**
 * The bulk actions of the task table.
 *
 * The action set is data: an action is a descriptor, and the shared
 * bar draws the descriptors (ADR-050). The payload builder is a pure
 * function, so the shape of every bulk request is unit tested
 * without a browser.
 *
 * The field ids are the task's own names for its fields: "status",
 * "project", "deadline", "assigned-date" and "appointment". The bar
 * never learns the wire keys; the builder below owns that mapping.
 */
export interface TaskBulkOptions {
  /** Every project, for the project field. */
  projects: ProjectOut[];
  /** The number of the selected tasks: the delete button names it. */
  count: number;
  /** The delete request. */
  onDelete: (ids: string[]) => boolean | Promise<boolean>;
}

/**
 * The action set of the tasks.
 *
 * The status and the assigned date are fast: their control sits on
 * the desktop bar and applies at once. The project is never fast: an
 * unset is one stray tap away. The deadline and the appointment are
 * never fast either: they are a day and a moment, and a day picked by
 * accident is a day nobody meant.
 */
export function taskActions(options: TaskBulkOptions): BulkActionDescriptor[] {
  const { projects, count, onDelete } = options;
  return [
    {
      id: "status",
      type: "status",
      label: "Set the status",
      hint: "Needs action, in progress, completed or canceled.",
      fast: true,
      fields: [
        {
          id: "status",
          kind: "status",
          label: "Status",
          options: TASK_STATUSES.map((status) => ({ value: status, label: statusLabel(status) })),
        },
      ],
    },
    {
      id: "project",
      type: "project",
      label: "Set the project",
      hint: "Put the tasks in a project, or take them out of it.",
      fields: [
        {
          id: "project",
          kind: "project",
          label: "Project",
          options: projects.map((project) => ({ value: project.uid, label: project.name })),
          unsetLabel: "No project",
        },
      ],
    },
    {
      id: "deadline",
      type: "date",
      label: "Set the deadline",
      hint: "The end of the day the task is due.",
      fields: [
        {
          id: "deadline",
          kind: "date",
          label: "Deadline",
          hint: "A day, for example 2026-12-08. The deadline is the end of that day.",
        },
      ],
    },
    {
      id: "assigned-date",
      type: "date",
      label: "Set the assigned date",
      hint: "The day the task is planned for.",
      fast: true,
      fields: [
        {
          id: "assigned-date",
          kind: "date",
          label: "Assigned date",
          hint: "A day, for example 2026-12-08.",
        },
      ],
    },
    {
      id: "appointment",
      type: "datetime-duration",
      label: "Set the appointment",
      hint: "The moment the task starts, and how long it takes.",
      fields: [
        {
          id: "appointment",
          kind: "datetime-duration",
          label: "Appointment",
          hint: "A day and a time, in your own timezone.",
        },
      ],
    },
    {
      id: "delete",
      type: "delete",
      label: `Delete the ${count} task${count === 1 ? "" : "s"}`,
      hint: "This cannot be undone.",
      onDelete,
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
export function taskPatch(payload: BulkPayload): TaskUpdateBody {
  const patch: TaskUpdateBody = {};

  const status = payload.status;
  if (status?.kind === "status") {
    // The descriptor offers the task's statuses and nothing else, so
    // the value is one of them.
    patch.status = status.value as TaskStatus;
  }

  const project = payload.project;
  if (project?.kind === "project") {
    patch.project_id = project.value;
  }

  const deadline = payload.deadline;
  if (deadline?.kind === "date") {
    patch.hard_deadline_date = deadline.value;
  }

  const assigned = payload["assigned-date"];
  if (assigned?.kind === "date") {
    patch.assigned_date = assigned.value;
  }

  const appointment = payload.appointment;
  if (appointment?.kind === "appointment") {
    if (appointment.value === null) {
      patch.scheduled_start = null;
      patch.duration_minutes = null;
    } else {
      patch.scheduled_start = appointment.value.start;
      patch.duration_minutes = appointment.value.durationMinutes;
    }
  }

  return patch;
}

/**
 * The items of a batch update.
 *
 * One request carries every selected task, and every item carries the
 * same patch: the fields the reader touched and nothing else. One
 * request can set one field and clear another, because they are
 * different keys.
 */
export function taskBatchItems(
  uids: string[],
  payload: BulkPayload,
): Array<TaskUpdateBody & { uid: string }> {
  const patch = taskPatch(payload);
  return uids.map((uid) => ({ uid, ...patch }));
}
