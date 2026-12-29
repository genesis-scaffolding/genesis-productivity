import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { ApiError, apiFetch } from "@/api/client";
import { useCreateTask, useUpdateTask } from "@/api/mutations";
import { useProjects, useTaskTags } from "@/api/queries";
import type {
  ProjectOut,
  RecurrenceAnchor,
  RecurrenceFrequency,
  RecurrencePreviewOut,
  TaskOut,
  TaskStatus,
} from "@/api/types";
import { ProjectPicker } from "@/components/tasks/ProjectPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TagsInput } from "@/components/TagsInput";
import { toDayInput, toLocalInput } from "@/lib/datetime";
import { priorityBand } from "@/lib/priority";
import { TASK_STATUSES, statusLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";

const FREQUENCIES: RecurrenceFrequency[] = ["daily", "weekly", "monthly", "yearly"];
const ANCHORS: RecurrenceAnchor[] = ["assigned_date", "hard_deadline", "scheduled_start"];

/**
 * The numbers the three priority bands set.
 *
 * The priority is 1 to 9, 9 the most urgent, 5 the default. The form
 * asks for a band and sets the number the band means: the top of the
 * scale, the default, the bottom of it. A task that already has a
 * number keeps it until the control is touched, so editing a task
 * never silently reorders it.
 */
const BAND_NUMBERS: Record<"high" | "medium" | "low", number> = {
  high: 9,
  medium: 5,
  low: 1,
};

/** The bands, in the order they are offered. */
const BANDS: Array<"high" | "medium" | "low"> = ["high", "medium", "low"];

export interface TaskFormProps {
  /** The task to edit. Null creates a task. */
  task?: TaskOut | null;
  /** Every project, for the project field. The table passes them; a
      standalone caller lets the component read them. */
  projects?: ProjectOut[];
  /** The project a new task is attached to. */
  defaultProjectId?: string | null;
  /** The day a new task is assigned to (`YYYY-MM-DD`). */
  defaultAssignedDate?: string | null;
  /** The moment a new task starts (`YYYY-MM-DDTHH:mm`, local). */
  defaultScheduledStart?: string | null;
  /** The task was saved. The caller decides where to go next. */
  onSaved?: (task: TaskOut) => void;
  /** The form was cancelled. */
  onCancel: () => void;
  /** The label of the submit button. */
  submitLabel?: string;
  /** The cancel button is not shown (a page with a back link). */
  showCancel?: boolean;
  /** The id of the form element, so a button outside it can submit it. */
  formId?: string;
  /** The form draws no action row (a panel with a footer of its own). */
  showActions?: boolean;
  /** The form's busy state changed, so a footer outside it can follow. */
  onBusyChange?: (busy: boolean) => void;
  /** The save failed. The message the API gave. */
  onError?: (message: string) => void;
}

/**
 * A group of fields on the form.
 *
 * The form is a page, so the fields are grouped: a person reads a
 * group, not nine inputs. The heading is a sentence in the lead size:
 * uppercase is for the labels that name a field.
 *
 * The group is a div and a heading. A legend sits on the fieldset's
 * border, and the border then runs through the words.
 */
function FieldGroup({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-3 rounded-[var(--radius)] border border-line bg-panel p-4", className)}>
      <h3 className="text-lead font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

/**
 * The task form.
 *
 * One form, four surfaces: the add page, the edit page, the
 * onboarding wizard's dialog, and the desktop's side panel. The
 * fields are the same in all four.
 *
 * The panel's footer sits outside the form, so the form takes three
 * optional properties for it: the id of the form element (the
 * footer's submit button submits it through the HTML `form`
 * attribute), a switch that hides the form's own action row, and the
 * busy state the footer's button follows. Every other surface passes
 * nothing and gets the form as it is.
 */
export function TaskForm({
  task = null,
  projects,
  defaultProjectId = null,
  defaultAssignedDate = null,
  defaultScheduledStart = null,
  onSaved,
  onCancel,
  submitLabel,
  showCancel = true,
  formId,
  showActions = true,
  onBusyChange,
  onError,
}: TaskFormProps) {
  const projectsQuery = useProjects();
  const allProjects = projects ?? projectsQuery.data?.items ?? [];
  // The vocabulary of the tags (ADR-051). The field stays free-form:
  // a tag nobody wrote yet is still written.
  const tagsQuery = useTaskTags();
  const tagVocabulary = useMemo(
    () => (tagsQuery.data?.items ?? []).map((entry) => entry.tag),
    [tagsQuery.data],
  );
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const toast = useToast();

  const isRecurrent = Boolean(task?.recurrence);

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [tags, setTags] = useState<string[]>(task?.tags ?? []);
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "needs-action");
  const [priority, setPriority] = useState(task?.priority ?? 5);
  const [projectId, setProjectId] = useState(task?.project_id ?? defaultProjectId ?? "");
  const [assignedDate, setAssignedDate] = useState(task?.assigned_date ?? defaultAssignedDate ?? "");
  const [deadlineDate, setDeadlineDate] = useState(toDayInput(task?.hard_deadline));
  const [scheduledStart, setScheduledStart] = useState(
    toLocalInput(task?.scheduled_start) || defaultScheduledStart || "",
  );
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
  // drift. The rule settles before it is asked: a drag of the
  // interval or the anchor date asks once, not per step, the way
  // the search box debounces its filter.
  const [debouncedFrequency] = useDebouncedValue(frequency, 300);
  const [debouncedInterval] = useDebouncedValue(interval, 300);
  const [debouncedAnchor] = useDebouncedValue(anchor, 300);
  const [debouncedAnchorDate] = useDebouncedValue(anchorDate, 300);
  const preview = useQuery({
    queryKey: ["recurrences", "preview", debouncedFrequency, debouncedInterval, debouncedAnchor, debouncedAnchorDate],
    queryFn: () =>
      apiFetch<RecurrencePreviewOut>("/productivity/recurrences/preview", {
        method: "POST",
        body: JSON.stringify({
          frequency: debouncedFrequency,
          interval: debouncedInterval,
          anchor: debouncedAnchor,
          anchor_date: debouncedAnchorDate,
          count: 1,
        }),
      }),
    enabled: recurrent && Boolean(debouncedAnchorDate),
    staleTime: 30_000,
  });

  const busy = createTask.isPending || updateTask.isPending;

  // The panel's submit button is outside the form, so it needs to
  // know whether the form is working.
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const body: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim() === "" ? null : description.trim(),
      tags,
      status,
      priority,
      project_id: projectId === "" ? null : (projectId as string),
      assigned_date: assignedDate === "" ? null : (assignedDate as string),
      hard_deadline_date: deadlineDate === "" ? null : (deadlineDate as string),
      scheduled_start: scheduledStart === "" ? null : (scheduledStart as string),
      duration_minutes: duration,
    };
    if (!isRecurrent) {
      if (recurrent) {
        body.recurrence = {
          frequency,
          interval,
          anchor,
          materialized_future_count: horizon,
        };
      }
    }

    try {
      if (task) {
        const updated = await updateTask.mutateAsync({ uid: task.uid, body: body as never });
        toast.push(`Saved: ${updated.title}`, "success");
        onSaved?.(updated);
      } else {
        const created = await createTask.mutateAsync(body as never);
        toast.push(`Created: ${created.title}`, "success");
        onSaved?.(created);
      }
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "The task was not saved.";
      toast.push(message, "danger");
      onError?.(message);
    }
  }

  const band = priorityBand(priority);

  return (
    <form id={formId} className="max-w-2xl space-y-4" onSubmit={handleSubmit}>
      <FieldGroup title="The task">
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
        <div className="space-y-1.5">
          <Label htmlFor="task-form-tags">Tags</Label>
          <TagsInput
            id="task-form-tags"
            tags={tags}
            onChange={setTags}
            suggestions={tagVocabulary}
            placeholder="Add a tag, press Enter…"
            ariaLabel="Add a tag"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-form-status">Status</Label>
          <select
            id="task-form-status"
            className="h-9 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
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

        {/* The priority as three bands, not a number. The number is
            for sorting; the band is for the person. */}
        <div className="space-y-1.5" role="group" aria-label="Priority">
          <p className="text-body text-ink">Priority</p>
          <div className="flex gap-2">
            {BANDS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setPriority(BAND_NUMBERS[value])}
                aria-pressed={band === value}
                className={cn(
                  "min-h-11 flex-1 rounded-full border px-3 text-body transition",
                  band === value
                    ? "border-brand bg-brand/10 font-semibold text-brand"
                    : "border-line bg-panel text-ink-muted hover:bg-panel-muted",
                )}
              >
                {value === "high" ? "High" : value === "low" ? "Low" : "Medium"}
              </button>
            ))}
          </div>
        </div>
      </FieldGroup>

      <FieldGroup title="The dates">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        </div>
      </FieldGroup>

      <FieldGroup title="The project">
        <div className="space-y-1.5">
          <Label htmlFor="task-form-project">Project</Label>
          <ProjectPicker
            id="task-form-project"
            projects={allProjects}
            value={projectId}
            onChange={setProjectId}
            disabled={isRecurrent}
          />
        </div>
      </FieldGroup>

      {!task ? (
        <FieldGroup title="Repetition">
          <label className="flex min-h-11 items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={recurrent}
              onChange={(event) => setRecurrent(event.target.checked)}
            />
            This task repeats
          </label>
          {recurrent ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="task-form-frequency">Repeats</Label>
                  <select
                    id="task-form-frequency"
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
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
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="task-form-anchor">Anchor</Label>
                  <select
                    id="task-form-anchor"
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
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
              <p className="text-body text-ink-muted">
                {preview.data
                  ? `Next occurrence: ${preview.data.next_occurrence_date} (${horizon} ahead)`
                  : "The anchor date is missing: set the anchored date field to make this task recurrent."}
              </p>
            </>
          ) : null}
        </FieldGroup>
      ) : null}

      {showActions ? (
        <div className="flex items-center justify-end gap-2">
          {showCancel ? (
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving..." : (submitLabel ?? (task ? "Save" : "Add task"))}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
