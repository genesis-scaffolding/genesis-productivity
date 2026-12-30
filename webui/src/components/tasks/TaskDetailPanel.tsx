import { useState } from "react";
import { Plus } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteTask, useDeleteJournal, useUpdateTask } from "@/api/mutations";
import { useJournalsForTask, useProjects, useRecurrenceSeries } from "@/api/queries";
import type { TaskOut } from "@/api/types";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntityDetail } from "@/components/detail/EntityDetail";
import type { DetailProperty } from "@/components/detail/DetailProperties";
import type { DetailSection } from "@/components/detail/DetailSection";
import { JournalEditor } from "@/components/JournalEditor";
import { TextSkeleton } from "@/components/LoadingStates";
import { Markdown } from "@/components/Markdown";
import { PriorityMark } from "@/components/PriorityMark";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import {
  assignedLabel,
  dueLabel,
  formatDateTime,
  formatDayLabel,
  formatDayTime,
  formatMinutes,
} from "@/lib/format";
import { statusLabel, statusTone } from "@/lib/status";
import { cn } from "@/lib/utils";
import {
  backlogStateTag,
  currentBacklogState,
  stateFromBacklogTag,
  tagsAfterStateChoice,
} from "@/lib/backlogState";
import { recurrenceLabel } from "./task-columns";

export interface TaskDetailPanelProps {
  /** The task. */
  task: TaskOut;
  /** Where the way back goes: the list the reader came from. */
  backTo: string;
  /** The task was deleted. */
  onDeleted?: () => void;
}

/**
 * The value of the backlog-state select when the task has no state.
 *
 * A select cannot carry an empty value, so the "No state" choice has
 * a value of its own and the empty value is what the choice writes.
 * It is the app's unset sentinel, the one the bulk field uses.
 */
const NO_STATE = "__unset__";

/**
 * The body of the task detail.
 *
 * The panel owns the task's own meaning: which facts it has, which
 * sections it carries and what its own controls do (the edit link,
 * the delete confirmation, the journal editor). The frame is the
 * shared one, and the route owns the URL.
 *
 * The facts speak the app's own voice: the dates are the ones the
 * tables use, so the detail and the list say the same thing about the
 * same day. The status and the priority are facts too, so they are
 * rows of the properties and not a row of chips above them.
 */
export function TaskDetailPanel({ task, backTo, onDeleted }: TaskDetailPanelProps) {
  const projectsQuery = useProjects();
  const journalsQuery = useJournalsForTask(task.uid);
  const deleteTask = useDeleteTask();
  const deleteJournal = useDeleteJournal();
  const toast = useToast();
  const location = useLocation();

  const [deleting, setDeleting] = useState(false);
  const [deletingEntry, setDeletingEntry] = useState<string | null>(null);
  const [writingEntry, setWritingEntry] = useState(false);
  const [freeState, setFreeState] = useState("");

  const projects = projectsQuery.data?.items ?? [];
  const entries = journalsQuery.data?.items ?? [];

  // The series of the task, for the current occurrence of the
  // series. The task's own block carries the rule; the series
  // carries the occurrence that is current now.
  const seriesUid = task.recurrence?.series_uid;
  const seriesQuery = useRecurrenceSeries(seriesUid);

  const project = task.project_id
    ? projects.find((candidate) => candidate.uid === task.project_id)
    : undefined;
  const assigned = assignedLabel(task.assigned_date);
  const due = dueLabel(task.hard_deadline);

  // The backlog-state select (ADR-048). The designation lives on
  // the project; the task's state is one of its tags. The section is
  // shown only when the containing project carries a designation.
  const backlog = project?.backlog ?? null;
  const updateTask = useUpdateTask();
  const currentState = currentBacklogState(task.tags);
  const freeEntryValue =
    backlog && backlog.states.length > 0 && currentState && !backlog.states.includes(currentState)
      ? currentState
      : "";

  function chooseBacklogState(state: string | null) {
    if (!backlog) return;
    updateTask.mutate(
      { uid: task.uid, body: { tags: tagsAfterStateChoice(task.tags, state) } },
      {
        onError: (error) => {
          toast.push(error instanceof ApiError ? error.message : "The state could not be saved.", "danger");
        },
      },
    );
  }

  // The facts of the task. A fact the task does not have is not a
  // fact, so it is left out of the list.
  const properties: DetailProperty[] = [
    {
      id: "status",
      label: "Status",
      value: <StatusBadge tone={statusTone(task.status)}>{statusLabel(task.status)}</StatusBadge>,
    },
    {
      id: "tags",
      label: "Tags",
      value:
        task.tags.length === 0 ? null : (
          <span className="flex flex-wrap gap-1">
            {task.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-[var(--radius-sm)] bg-panel-muted px-1.5 py-0.5 text-label text-ink-muted"
              >
                {tag}
              </span>
            ))}
          </span>
        ),
    },
    { id: "project", label: "Project", value: project?.name ?? null },
    { id: "priority", label: "Priority", value: <PriorityMark priority={task.priority} /> },
    { id: "assigned", label: "Assigned", value: assigned },
    {
      id: "deadline",
      label: "Deadline",
      value: task.hard_deadline ? (
        <span className={due?.overdue ? "text-danger" : undefined}>
          {formatDayLabel(task.hard_deadline)}
        </span>
      ) : null,
    },
    {
      id: "scheduled",
      label: "Scheduled",
      value: task.scheduled_start ? formatDayTime(task.scheduled_start) : null,
    },
    {
      id: "duration",
      label: "Duration",
      value: task.duration_minutes != null ? formatMinutes(task.duration_minutes) : null,
    },
    {
      id: "completed",
      label: "Completed",
      value: task.completed_at ? formatDateTime(task.completed_at) : null,
    },
  ];

  const sections: DetailSection[] = [];

  // The backlog-state select, shown only when the containing project
  // carries a designation (ADR-048). The choice writes one of the
  // task's tags; the system owns no vocabulary and no rules. The
  // section is built here and pushed after the journal entries, so
  // the bottom of the page reads: journal, backlog state, activity.
  let backlogSection: DetailSection | null = null;
  if (backlog) {
    const stateOptions = [...backlog.states];
    if (freeEntryValue && !stateOptions.includes(freeEntryValue)) {
      stateOptions.unshift(freeEntryValue);
    }
    backlogSection = {
      id: "backlog-state",
      title: "Backlog state",
      content: (
        <div className="flex flex-wrap items-center gap-3">
          <Select
            value={currentState === null ? NO_STATE : backlogStateTag(currentState)}
            disabled={updateTask.isPending}
            onValueChange={(value) => {
              chooseBacklogState(value === NO_STATE ? null : stateFromBacklogTag(value));
            }}
          >
            <SelectTrigger aria-label="Backlog state" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_STATE}>No state</SelectItem>
              {stateOptions.map((state) => (
                <SelectItem key={state} value={backlogStateTag(state)}>
                  {state}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* The free entry: a state the project does not name. */}
          <Input
            aria-label="A state of your own"
            placeholder="or type a state"
            className="max-w-[12rem]"
            value={freeState}
            disabled={updateTask.isPending}
            onChange={(event) => setFreeState(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              const state = freeState.trim();
              if (!state) return;
              chooseBacklogState(state);
              setFreeState("");
            }}
          />
          <p className="text-body text-ink-muted">
            The state is written as a tag of this task. The vocabulary belongs to the project, and a
            state of your own is written the same way.
          </p>
        </div>
      ),
    };
  }

  if (task.recurrence) {
    sections.push({
      id: "recurrence",
      title: "Recurrence",
      content: (
        <div className="space-y-1">
          <p className="text-body text-ink">{recurrenceLabel(task)}</p>
          <p className="text-body text-ink-muted">
            This occurrence: {formatDayLabel(task.recurrence.occurrence_date)} (index{" "}
            {task.recurrence.recurrence_index ?? "—"})
          </p>
          <p className="text-body text-ink-muted">
            Current occurrence: {seriesQuery.data?.current_task_uid ?? "—"}
          </p>
          <p className="text-body text-ink-muted">Series: {task.recurrence.series_uid}</p>
        </div>
      ),
    });
  }

  // The journal entries come first of the three bottom sections, the
  // way the reader reads a task: what was written about it, then the
  // state it carries, then the activity log.
  sections.push({
    id: "journal",
    title: "Journal entries",
    action: (
      <Button type="button" variant="outline" size="sm" onClick={() => setWritingEntry(true)}>
        <Plus aria-hidden="true" className="size-4" />
        Add journal entry
      </Button>
    ),
    content: journalsQuery.isPending ? (
      <TextSkeleton lines={2} />
    ) : entries.length === 0 ? (
      <p className="text-body text-ink-muted">No journal entry is linked to this task.</p>
    ) : (
      <ul className="divide-y divide-line">
        {entries.map((entry) => (
          <li
            key={entry.uid}
            className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <Link
                to={`/journal/${encodeURIComponent(entry.uid)}?returnTo=${encodeURIComponent(
                  `${location.pathname}${location.search}`,
                )}`}
                className="block truncate text-body text-ink hover:underline"
              >
                {entry.title || entry.date}
              </Link>
              <p className="text-label text-ink-muted">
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
    ),
  });

  // The backlog-state section, after the journal entries (ADR-048).
  if (backlogSection) {
    sections.push(backlogSection);
  }

  // The activity log (ADR-048): the automatic lifecycle records and
  // the manual progress notes, newest first, with an append box.
  sections.push({
    id: "activity",
    title: "Activity",
    content: <ActivityTimeline taskId={task.uid} />,
  });

  return (
    <>
      <EntityDetail
        title={task.title}
        backTo={backTo}
        breadcrumbs={
          <Breadcrumbs
            items={[{ label: "Productivity" }, { label: "Tasks", to: "/tasks" }, { label: task.title }]}
          />
        }
        actions={
          <>
            <Button type="button" variant="outline" size="sm" asChild>
              <Link
                to={`/tasks/${encodeURIComponent(task.uid)}/edit?returnTo=${encodeURIComponent(
                  `/tasks/${task.uid}`,
                )}`}
              >
                Edit
              </Link>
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
          </>
        }
        properties={properties}
        description={task.description ? <Markdown content={task.description} /> : null}
        sections={sections}
      />

      <Dialog
        open={writingEntry}
        onOpenChange={(open) => {
          if (!open) setWritingEntry(false);
        }}
      >
        <DialogContent className={cn(DIALOG_BOUND, "max-w-3xl")}>
          <DialogHeader>
            <DialogTitle>New journal entry</DialogTitle>
            <DialogDescription>
              The entry is linked to this task. The content is markdown.
            </DialogDescription>
          </DialogHeader>
          <JournalEditor
            key={`task-journal-${task.uid}`}
            defaultType="task"
            defaultTaskId={task.uid}
            onSaved={() => {
              setWritingEntry(false);
              void journalsQuery.refetch();
            }}
            onCancel={() => setWritingEntry(false)}
          />
        </DialogContent>
      </Dialog>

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
    </>
  );
}
