import { useState } from "react";

import { ApiError } from "@/api/client";
import { useDeleteTask, useDeleteJournal } from "@/api/mutations";
import { useJournalsForTask, useProjects } from "@/api/queries";
import type { TaskOut } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/providers/toast-provider";
import { formatDateTime, formatDay, formatMinutes } from "@/lib/format";
import { statusLabel, statusTone } from "@/lib/status";
import { TaskFormDialog } from "./TaskFormDialog";
import { projectLabel, recurrenceLabel } from "./task-columns";

export interface TaskDetailPanelProps {
  /** The task. */
  task: TaskOut;
  /** The task was deleted. */
  onDeleted?: () => void;
}

/**
 * The body of the task detail.
 *
 * The detail shows the task itself, its read-only metadata, the
 * recurrence it belongs to, and the journal entries linked to it.
 */
export function TaskDetailPanel({ task, onDeleted }: TaskDetailPanelProps) {
  const projectsQuery = useProjects();
  const journalsQuery = useJournalsForTask(task.uid);
  const deleteTask = useDeleteTask();
  const deleteJournal = useDeleteJournal();
  const toast = useToast();

  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletingEntry, setDeletingEntry] = useState<string | null>(null);

  const projects = projectsQuery.data?.items ?? [];
  const entries = journalsQuery.data?.items ?? [];

  const metadata: Array<[string, string]> = [
    ["Project", projectLabel(projects, task.project_id)],
    ["Priority", task.priority !== null ? String(task.priority) : "—"],
    ["Assigned", task.assigned_date ?? "—"],
    ["Deadline", formatDay(task.hard_deadline)],
    ["Scheduled", task.scheduled_start ? formatDateTime(task.scheduled_start) : "—"],
    ["Duration", formatMinutes(task.duration_minutes)],
    ["Completed", task.completed_at ? formatDateTime(task.completed_at) : "—"],
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold text-ink">{task.title}</h2>
          <StatusBadge tone={statusTone(task.status)}>{statusLabel(task.status)}</StatusBadge>
        </div>

        {task.description ? (
          <p className="text-sm whitespace-pre-wrap text-ink-muted">{task.description}</p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-danger"
            onClick={() => setDeleting(true)}
          >
            Delete
          </Button>
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Details</h3>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {metadata.map(([label, value]) => (
            <div key={label} className="rounded-[var(--radius)] bg-panel-muted px-3 py-2">
              <dt className="text-xs text-ink-muted">{label}</dt>
              <dd className="text-sm text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {task.recurrence ? (
        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Recurrence</h3>
          <p className="text-sm text-ink">{recurrenceLabel(task)}</p>
          <p className="text-sm text-ink-muted">
            This occurrence: {task.recurrence.occurrence_date ?? "—"} (index {task.recurrence.recurrence_index ?? "—"})
          </p>
          <p className="text-sm text-ink-muted">Series: {task.recurrence.series_uid}</p>
        </section>
      ) : null}

      <section>
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Journal entries</h3>
        {journalsQuery.isPending ? (
          <p className="text-sm text-ink-muted">Loading the entries...</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-ink-muted">No journal entry is linked to this task.</p>
        ) : (
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li
                key={entry.uid}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-line bg-panel px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">{entry.title || entry.date}</p>
                  <p className="text-xs text-ink-muted">
                    {entry.date}
                    {entry.type ? ` · ${entry.type}` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-danger"
                  onClick={() => setDeletingEntry(entry.uid)}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <TaskFormDialog
        open={editing}
        onOpenChange={setEditing}
        task={task}
        projects={projects}
      />

      <ConfirmDialog
        open={deleting}
        title={`Delete "${task.title}"?`}
        description={
          task.recurrence
            ? "This occurrence is removed for good. The series keeps running and its next occurrence stays scheduled."
            : "This cannot be undone."
        }
        busy={deleteTask.isPending}
        onConfirm={() => {
          deleteTask.mutate(task.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${task.title}`, "success");
              setDeleting(false);
              onDeleted?.();
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={setDeleting}
      />

      <ConfirmDialog
        open={deletingEntry !== null}
        title="Delete this journal entry?"
        description="This cannot be undone."
        busy={deleteJournal.isPending}
        onConfirm={() => {
          if (!deletingEntry) return;
          deleteJournal.mutate(deletingEntry, {
            onSuccess: () => {
              toast.push("The journal entry was deleted.", "success");
              setDeletingEntry(null);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDeletingEntry(null);
        }}
      />
    </div>
  );
}
