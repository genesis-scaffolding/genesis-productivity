import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { ApiError, apiFetch } from "@/api/client";
import { useCreateTask, useUpdateTask } from "@/api/mutations";
import { useProjects } from "@/api/queries";
import type {
  ProjectOut,
  RecurrenceAnchor,
  RecurrenceFrequency,
  RecurrencePreviewOut,
  TaskOut,
  TaskStatus,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/providers/toast-provider";
import { TASK_STATUSES, statusLabel } from "@/lib/status";

const FREQUENCIES: RecurrenceFrequency[] = ["daily", "weekly", "monthly", "yearly"];
const ANCHORS: RecurrenceAnchor[] = ["assigned_date", "hard_deadline", "scheduled_start"];

export interface TaskFormDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The task to edit. Null creates a task. */
  task?: TaskOut | null;
  /** Every project, for the project field. The table passes them; a
      standalone caller lets the component read them. */
  projects?: ProjectOut[];
  /** The project a new task is attached to. */
  defaultProjectId?: string | null;
  /** The task was saved. */
  onSaved?: (task: TaskOut) => void;
}

/** The local `datetime-local` value of a timestamp. */
function toLocalInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

/** The calendar day of a timestamp, in the browser's timezone. */
function toDayInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

interface TaskFormBodyProps {
  task: TaskOut | null;
  projects: ProjectOut[];
  defaultProjectId: string | null;
  onSaved?: (task: TaskOut) => void;
  onDone: () => void;
}

/**
 * The body of the task form.
 *
 * It is a component of its own, mounted only while the dialog is
 * open, so its draft is seeded from the task when it opens and is
 * never the draft of an earlier open.
 */
function TaskFormBody({ task, projects, defaultProjectId, onSaved, onDone }: TaskFormBodyProps) {
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const toast = useToast();

  const isRecurrent = Boolean(task?.recurrence);

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "needs-action");
  const [priority, setPriority] = useState(task?.priority ?? 5);
  const [projectId, setProjectId] = useState(task?.project_id ?? defaultProjectId ?? "");
  const [assignedDate, setAssignedDate] = useState(task?.assigned_date ?? "");
  const [deadlineDate, setDeadlineDate] = useState(toDayInput(task?.hard_deadline));
  const [scheduledStart, setScheduledStart] = useState(toLocalInput(task?.scheduled_start));
  const [duration, setDuration] = useState(task?.duration_minutes ?? 30);
  const [recurrent, setRecurrent] = useState(Boolean(task?.recurrence));
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(task?.recurrence?.frequency ?? "monthly");
  const [interval, setInterval] = useState(task?.recurrence?.interval ?? 1);
  const [anchor, setAnchor] = useState<RecurrenceAnchor>(task?.recurrence?.anchor ?? "assigned_date");
  const [horizon, setHorizon] = useState(task?.recurrence?.materialized_future_count ?? 1);

  const anchorDate =
    anchor === "assigned_date"
      ? assignedDate
      : anchor === "hard_deadline"
        ? deadlineDate
        : scheduledStart
          ? toDayInput(scheduledStart)
          : "";

  // The preview of the recurrence: the rule applied to the anchor
  // date, computed by the API, so the preview and the series cannot
  // drift.
  const preview = useQuery({
    queryKey: ["recurrences", "preview", frequency, interval, anchor, anchorDate],
    queryFn: () =>
      apiFetch<RecurrencePreviewOut>("/productivity/recurrences/preview", {
        method: "POST",
        body: JSON.stringify({ frequency, interval, anchor, anchor_date: anchorDate, count: 1 }),
      }),
    enabled: recurrent && Boolean(anchorDate),
    staleTime: 30_000,
  });

  const busy = createTask.isPending || updateTask.isPending;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      toast.push("The title is required.", "danger");
      return;
    }

    const common = {
      title: title.trim(),
      description: description.trim() === "" ? null : description,
      status,
      priority,
      assigned_date: assignedDate === "" ? null : assignedDate,
    };

    try {
      if (task) {
        const body: Record<string, unknown> = { ...common };
        if (!isRecurrent) {
          body.project_id = projectId === "" ? null : projectId;
          body.hard_deadline_date = deadlineDate === "" ? null : deadlineDate;
          body.scheduled_start = scheduledStart === "" ? null : new Date(scheduledStart).toISOString();
          body.duration_minutes = scheduledStart === "" ? null : duration;
        }
        const saved = await updateTask.mutateAsync({ uid: task.uid, body: body as never });
        toast.push(`Updated: ${saved.title}`, "success");
        onSaved?.(saved);
        onDone();
        return;
      }

      const body: Record<string, unknown> = { ...common };
      body.project_id = projectId === "" ? null : projectId;
      body.hard_deadline_date = deadlineDate === "" ? null : deadlineDate;
      body.scheduled_start = scheduledStart === "" ? null : new Date(scheduledStart).toISOString();
      body.duration_minutes = scheduledStart === "" ? null : duration;
      if (recurrent && anchorDate) {
        body.recurrence = {
          frequency,
          interval,
          anchor,
          materialized_future_count: horizon,
        };
      }
      const created = await createTask.mutateAsync(body as never);
      toast.push(`Created: ${created.title}`, "success");
      onSaved?.(created);
      onDone();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The task was not saved.", "danger");
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="space-y-1.5">
        <Label htmlFor="task-form-title">Title</Label>
        <Input
          id="task-form-title"
          value={title}
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="task-form-description">Description</Label>
        <Textarea
          id="task-form-description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="task-form-status">Status</Label>
          <select
            id="task-form-status"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
            value={status}
            onChange={(event) => setStatus(event.target.value as TaskStatus)}
          >
            {TASK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-form-priority">Priority</Label>
          <Input
            id="task-form-priority"
            type="number"
            min={1}
            max={9}
            value={priority}
            onChange={(event) => setPriority(Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-form-project">Project</Label>
          <select
            id="task-form-project"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
            value={projectId}
            disabled={isRecurrent}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">(none)</option>
            {projects.map((project) => (
              <option key={project.uid} value={project.uid}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="task-form-assigned">Assigned</Label>
          <Input
            id="task-form-assigned"
            type="date"
            value={assignedDate}
            disabled={isRecurrent}
            onChange={(event) => setAssignedDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-form-deadline">Deadline</Label>
          <Input
            id="task-form-deadline"
            type="date"
            value={deadlineDate}
            disabled={isRecurrent}
            onChange={(event) => setDeadlineDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-form-scheduled">Scheduled</Label>
          <Input
            id="task-form-scheduled"
            type="datetime-local"
            value={scheduledStart}
            disabled={isRecurrent}
            onChange={(event) => setScheduledStart(event.target.value)}
          />
        </div>
      </div>

      {!isRecurrent ? (
        <div className="space-y-1.5">
          <Label htmlFor="task-form-duration">Duration (minutes)</Label>
          <Input
            id="task-form-duration"
            type="number"
            min={5}
            max={480}
            value={duration}
            disabled={scheduledStart === ""}
            onChange={(event) => setDuration(Number(event.target.value))}
          />
        </div>
      ) : null}

      {!task ? (
        <fieldset className="space-y-3 rounded-[var(--radius)] border border-line p-3">
          <legend className="px-1 text-xs font-semibold tracking-wide text-ink-muted uppercase">
            Recurrence
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={recurrent}
              onChange={(event) => setRecurrent(event.target.checked)}
            />
            This task repeats
          </label>
          {recurrent ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="task-form-frequency">Repeats</Label>
                  <select
                    id="task-form-frequency"
                    className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
                    value={frequency}
                    onChange={(event) => setFrequency(event.target.value as RecurrenceFrequency)}
                  >
                    {FREQUENCIES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="task-form-interval">Every</Label>
                  <Input
                    id="task-form-interval"
                    type="number"
                    min={1}
                    max={52}
                    value={interval}
                    onChange={(event) => setInterval(Number(event.target.value))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="task-form-anchor">Anchor</Label>
                  <select
                    id="task-form-anchor"
                    className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
                    value={anchor}
                    onChange={(event) => setAnchor(event.target.value as RecurrenceAnchor)}
                  >
                    {ANCHORS.map((value) => (
                      <option key={value} value={value}>
                        {value.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="task-form-horizon">Ready ahead</Label>
                  <Input
                    id="task-form-horizon"
                    type="number"
                    min={1}
                    max={100}
                    value={horizon}
                    onChange={(event) => setHorizon(Number(event.target.value))}
                  />
                </div>
              </div>
              <p className="text-sm text-ink-muted">
                {preview.data
                  ? `Next occurrence: ${preview.data.next_occurrence_date} (${horizon} ahead)`
                  : "The anchor date is missing: set the anchored date field to make this task recurrent."}
              </p>
            </>
          ) : null}
        </fieldset>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : task ? "Save" : "Add"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * The create and edit dialog of a task.
 *
 * One form, two callers: the tasks page's "Add task" button creates
 * one, and the task table's row action edits one.
 *
 * An occurrence of a recurrence series owns its schedule: the series
 * fields are disabled for an occurrence, and the series edit is the
 * only way to change them (ADR-033).
 */
export function TaskFormDialog({
  open,
  onOpenChange,
  task = null,
  projects,
  defaultProjectId = null,
  onSaved,
}: TaskFormDialogProps) {
  const projectsQuery = useProjects();
  const allProjects = projects ?? projectsQuery.data?.items ?? [];
  const isRecurrent = Boolean(task?.recurrence);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle>
          <DialogDescription>
            {isRecurrent
              ? "The schedule of an occurrence belongs to its series. Edit the series to change it."
              : "The deadline is a calendar day; it is stored at the end of that day."}
          </DialogDescription>
        </DialogHeader>

        <TaskFormBody
          key={task?.uid ?? "new"}
          task={task}
          projects={allProjects}
          defaultProjectId={defaultProjectId}
          onSaved={onSaved}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
