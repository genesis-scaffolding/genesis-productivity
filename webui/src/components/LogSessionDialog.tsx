import { useMemo, useState } from "react";

import { ApiError } from "@/api/client";
import { useLodgeFocusSession } from "@/api/mutations";
import { useTask, useTaskList } from "@/api/queries";
import type { TimeLogCategory } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldContent, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toLocalInput } from "@/lib/datetime";
import { TIME_LOG_CATEGORIES, categoryLabel } from "@/lib/focus";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

/** The marker of "the session is not aligned to a task". */
const NO_TASK = "none";

/** The default length of a logged session, in minutes. */
const DEFAULT_DURATION = 25;

/** The category the dialog starts with. */
const DEFAULT_CATEGORY: TimeLogCategory = "work";

export interface LogSessionDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The task the session is aligned to, if the caller knows one. */
  taskId?: string | null;
  /** The session was logged. */
  onLogged?: () => void;
}

/**
 * The retrospective log dialog.
 *
 * It records a session that already happened: the user forgot to
 * start the timer, or the system was not there. The session is
 * written as finished, so it shows up in the statistics rollups
 * without a stop action.
 *
 * It is the counterpart of the focus start dialog: one records a
 * session that is running, the other one that is over. Both write
 * through the API's own time-log routes.
 *
 * The candidate tasks are every task: a
 * retrospective session can be against a task that has since been
 * completed or canceled.
 *
 * The draft is the dialog's own: the caller mounts the dialog when
 * it opens, so a draft is never the draft of an earlier open.
 */
export function LogSessionDialog({ open, onOpenChange, taskId = null, onLogged }: LogSessionDialogProps) {
  const lodge = useLodgeFocusSession();
  const toast = useToast();

  const [labelText, setLabelText] = useState("");
  const [labelTouched, setLabelTouched] = useState(false);
  const [task, setTask] = useState<string>(taskId ?? NO_TASK);
  const [start, setStart] = useState(() => toLocalInput(new Date()));
  const [duration, setDuration] = useState(String(DEFAULT_DURATION));
  const [category, setCategory] = useState<string>(DEFAULT_CATEGORY);
  const [completeTask, setCompleteTask] = useState(false);

  const tasks = useTaskList({
    limit: 500,
    offset: 0,
    sort: [{ field: "title", direction: "asc" }],
  });

  // The caller's task is fetched on its own, so it is a candidate
  // even when it is not on the first page of the list.
  const preset = useTask(taskId ?? undefined);
  const presetTask = preset.data ?? null;

  const allTasks = useMemo(() => {
    const items = tasks.data?.items ?? [];
    if (!presetTask) return items;
    if (items.some((candidate) => candidate.uid === presetTask.uid)) return items;
    return [...items, presetTask];
  }, [tasks.data, presetTask]);

  // The label follows the selected task until the user types one of
  // their own: a label the user typed is never overwritten by a task
  // change.
  const selectedTitle = allTasks.find((candidate) => candidate.uid === task)?.title ?? "";
  const label = labelTouched ? labelText : selectedTitle;

  async function handleLog(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      toast.push("The session label is required.", "danger");
      return;
    }
    const minutes = Number.parseInt(duration, 10);
    if (!Number.isFinite(minutes) || minutes < 1) {
      toast.push("The duration must be at least one minute.", "danger");
      return;
    }
    const started = new Date(start);
    if (Number.isNaN(started.getTime())) {
      toast.push("The starting time is not a date.", "danger");
      return;
    }

    try {
      await lodge.mutateAsync({
        label: trimmed,
        start: started.toISOString(),
        duration_minutes: minutes,
        category: category as TimeLogCategory,
        task_id: task === NO_TASK ? null : task,
        complete_task: completeTask && task !== NO_TASK,
      });
      toast.push(`Logged: ${trimmed}`, "success");
      onLogged?.();
      onOpenChange(false);
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The session was not logged.", "danger");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* One column, pinned to the dialog's width: a child can never
          widen the dialog. */}
      <DialogContent className={cn(DIALOG_BOUND, "grid-cols-1 sm:max-w-xl")}>
        <DialogHeader>
          <DialogTitle>Log a past session</DialogTitle>
          <DialogDescription>
            For the session you forgot to start the timer for. The session is recorded as finished.
          </DialogDescription>
        </DialogHeader>

        <form className="min-w-0 space-y-4" onSubmit={handleLog}>
          <Field>
            <FieldLabel htmlFor="log-session-task">Linked task</FieldLabel>
            <Select value={task} onValueChange={setTask}>
              {/* The trigger fills the column, and the value truncates:
                  a long task title is ellipsised, not a wider dialog.
                  The value is wrapped because Radix drops the class of
                  the value itself: the box that holds the text is the
                  one that shrinks. */}
              <SelectTrigger id="log-session-task" className="w-full">
                <span className="min-w-0 truncate">
                  <SelectValue placeholder="Not aligned to a task" />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_TASK}>Not aligned to a task</SelectItem>
                {allTasks.map((candidate) => (
                  <SelectItem key={candidate.uid} value={candidate.uid}>
                    {candidate.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {task !== NO_TASK ? (
            <Field orientation="horizontal">
              <Checkbox
                id="log-session-complete-task"
                checked={completeTask}
                onCheckedChange={(checked) => setCompleteTask(checked === true)}
              />
              <FieldContent>
                <FieldLabel htmlFor="log-session-complete-task" className="text-body">
                  Also mark the task as completed
                </FieldLabel>
              </FieldContent>
            </Field>
          ) : null}

          <Field>
            <FieldLabel htmlFor="log-session-label">Session label</FieldLabel>
            <Input
              id="log-session-label"
              value={label}
              placeholder="What did you do?"
              onChange={(event) => {
                setLabelText(event.target.value);
                setLabelTouched(true);
              }}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field className="min-w-0">
              <FieldLabel htmlFor="log-session-start">Starting time</FieldLabel>
              <Input
                id="log-session-start"
                type="datetime-local"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </Field>
            <Field className="min-w-0">
              <FieldLabel htmlFor="log-session-duration">Duration (minutes)</FieldLabel>
              <Input
                id="log-session-duration"
                type="number"
                min={1}
                max={1440}
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="log-session-category">Category</FieldLabel>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="log-session-category" className="w-full">
                <span className="min-w-0 truncate">
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent>
                {TIME_LOG_CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {categoryLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={lodge.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={lodge.isPending}>
              {lodge.isPending ? "Logging..." : "Log"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
