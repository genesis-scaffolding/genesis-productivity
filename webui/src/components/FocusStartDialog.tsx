import { useEffect, useMemo, useState } from "react";

import { ApiError } from "@/api/client";
import { useInferCategory, useStartFocusSession } from "@/api/mutations";
import { useTask, useTaskList, useUserConfig } from "@/api/queries";
import type { TimeLogCategory, TimeLogMode } from "@/api/types";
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
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TIME_LOG_CATEGORIES, categoryLabel } from "@/lib/focus";
import { focusDurations } from "@/lib/focus-quick-starts";
import {
  defaultPromptStorage,
  markPrompted,
  notificationSupport,
  shouldPromptNow,
} from "@/lib/notifications";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

/** The marker of "no task is aligned to this session". */
const NO_TASK = "none";

/** The marker of "the inferred category, unless the user picks one". */
const AUTO_CATEGORY = "auto";

/** The fallback the domain uses when the inference has no signal. */
const FALLBACK_CATEGORY: TimeLogCategory = "personal";

/**
 * Ask for the notification permission, once (ADR-054).
 *
 * The moment is the start of a focus session: it is a user gesture,
 * which the prompt needs, and it is the moment the notifications are
 * about. The bookkeeping keeps the app from asking twice; the
 * browser's own answer governs what happens after the ask.
 *
 * The return says what happened, so the caller can answer it:
 * `"prompted"` the browser's prompt is on its way, `"unsupported"`
 * the feature test failed (an iPhone Safari tab: the instruction to
 * add the app to the Home Screen is the path there), `"skipped"`
 * the app already asked once or the browser already answered.
 */
export function askNotificationPermissionOnce(): "prompted" | "unsupported" | "skipped" {
  const support = notificationSupport({
    hasNotificationApi: "Notification" in window,
    hasServiceWorker: "serviceWorker" in navigator,
  });
  if (support === "unsupported") return "unsupported";
  const storage = defaultPromptStorage();
  if (!shouldPromptNow(support, storage)) return "skipped";
  markPrompted(storage);
  void Notification.requestPermission();
  return "prompted";
}

export interface FocusStartDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The task the session is aligned to, if the caller knows one. */
  taskId?: string | null;
  /** The session was started. */
  onStarted?: () => void;
}

/**
 * The start dialog of a focus session.
 *
 * The label, the mode, the category and the aligned task. The
 * category is inferred by the API (the history of the label, then the
 * keyword rules) and shown before the session starts, so the user can
 * override it. The inference is the API's: the browser asks, the API
 * answers.
 *
 * The draft lives in the dialog, so it is never the draft of an
 * earlier open.
 */
export function FocusStartDialog({ open, onOpenChange, taskId = null, onStarted }: FocusStartDialogProps) {
  const start = useStartFocusSession();
  const toast = useToast();

  const [labelText, setLabelText] = useState("");
  const [labelTouched, setLabelTouched] = useState(false);
  const [mode, setMode] = useState<TimeLogMode>("countdown");
  // The length of the countdown the dialog opens on: the account's
  // configured pomodoro, read from the configuration document. The
  // draft is the user's own once they type one, and it is the
  // document's until then: the document arrives after the dialog is
  // mounted, and the draft follows it.
  const config = useUserConfig();
  const durations = focusDurations(config.data?.fields ?? []);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const duration = durationDraft ?? String(durations.pomodoroMinutes);
  const [task, setTask] = useState<string>(taskId ?? NO_TASK);
  const [category, setCategory] = useState<string>(AUTO_CATEGORY);

  // The open tasks are the alignment targets: a closed task is not
  // useful to align a new session to.
  const tasks = useTaskList({
    limit: 50,
    offset: 0,
    sort: [{ field: "assigned_date", direction: "asc" }],
    status: ["needs-action", "in-progress"],
  });

  const openTasks = useMemo(() => tasks.data?.items ?? [], [tasks.data]);

  // The task the caller aligned the session to. It is fetched on its
  // own, because it may be a closed task: the alignment targets of
  // the dropdown are the open ones, but the caller's task is always
  // a valid target.
  const preset = useTask(taskId ?? undefined);
  const presetTask = preset.data ?? null;

  const taskOptions = useMemo(() => {
    if (!presetTask) return openTasks;
    if (openTasks.some((candidate) => candidate.uid === presetTask.uid)) return openTasks;
    return [...openTasks, presetTask];
  }, [openTasks, presetTask]);

  // The label follows the selected task until the user types one of
  // their own: a label the user typed is never overwritten by a task
  // change. The task the caller aligned the session to names the
  // session, so the label starts as the task's title.
  const selectedTitle = taskOptions.find((candidate) => candidate.uid === task)?.title ?? "";
  const label = labelTouched ? labelText : selectedTitle;

  const [debouncedLabel] = useDebouncedValue(label, 300);
  const infer = useInferCategory();
  const mutate = infer.mutate;

  // The inferred category follows the label and the aligned task. It
  // is a suggestion: the user can always pick another one.
  const trimmedLabel = (debouncedLabel ?? "").trim();
  useEffect(() => {
    if (trimmedLabel === "") return;
    mutate({ label: trimmedLabel, task_id: task === NO_TASK ? null : task });
    // `mutate` is stable, so the inference runs when the label or the
    // task changes and not on every render.
  }, [trimmedLabel, task, mutate]);

  // The answer is only used when it is the answer of the current
  // label: a slow request must not show a stale category.
  const inferred: TimeLogCategory | null =
    infer.data && infer.variables?.label === trimmedLabel ? infer.data.category : null;

  const resolved: TimeLogCategory =
    category === AUTO_CATEGORY ? (inferred ?? FALLBACK_CATEGORY) : (category as TimeLogCategory);

  async function handleStart(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      toast.push("The session label is required.", "danger");
      return;
    }
    const minutes = Number.parseInt(duration, 10);
    if (mode === "countdown" && (!Number.isFinite(minutes) || minutes < 1)) {
      toast.push("The duration must be at least one minute.", "danger");
      return;
    }

    try {
      await start.mutateAsync({
        label: trimmed,
        mode,
        duration_minutes: mode === "countdown" ? minutes : null,
        category: resolved,
        task_id: task === NO_TASK ? null : task,
      });
      toast.push(`Started: ${trimmed}`, "success");
      // The notification permission is asked once, from this gesture
      // (ADR-054): the moment the notifications are about. In an
      // iPhone Safari tab the feature test fails, and the instruction
      // to add the app to the Home Screen is shown instead.
      const ask = askNotificationPermissionOnce();
      if (ask === "unsupported") {
        toast.push(
          "To get focus notifications on this device, add the app to your Home Screen and open it from its icon.",
          "info",
        );
      }
      onStarted?.();
      onOpenChange(false);
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The session was not started.", "danger");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* One column, pinned to the dialog's width: a child can never
          widen the dialog. */}
      <DialogContent className={cn(DIALOG_BOUND, "grid-cols-1 sm:max-w-xl")}>
        <DialogHeader>
          <DialogTitle>Start a focus session</DialogTitle>
          <DialogDescription>
            The session is recorded on the server, so it shows up in the clock of every device.
          </DialogDescription>
        </DialogHeader>

        <form className="min-w-0 space-y-4" onSubmit={handleStart}>
          <Field>
            <FieldLabel htmlFor="focus-task">Task</FieldLabel>
            <Select
              value={task}
              onValueChange={(value) => {
                setTask(value);
              }}
            >
              {/* The trigger fills the column, and the value truncates:
                  a long task title is ellipsised, not a wider dialog.
                  The value is wrapped because Radix drops the class of
                  the value itself: the box that holds the text is the
                  one that shrinks. */}
              <SelectTrigger id="focus-task" className="w-full">
                <span className="min-w-0 truncate">
                  <SelectValue placeholder="No task" />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_TASK}>Not aligned to a task</SelectItem>
                {taskOptions.map((candidate) => (
                  <SelectItem key={candidate.uid} value={candidate.uid}>
                    {candidate.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel htmlFor="focus-label">Session label</FieldLabel>
            <Input
              id="focus-label"
              value={label}
              autoFocus
              onChange={(event) => {
                setLabelText(event.target.value);
                setLabelTouched(true);
              }}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field className="min-w-0">
              <FieldLabel htmlFor="focus-mode">Mode</FieldLabel>
              <Select value={mode} onValueChange={(value) => setMode(value as TimeLogMode)}>
                <SelectTrigger id="focus-mode" className="w-full">
                  <span className="min-w-0 truncate">
                    <SelectValue />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="countdown">Countdown</SelectItem>
                  <SelectItem value="countup">Count up</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field className="min-w-0">
              <FieldLabel htmlFor="focus-duration">Duration (minutes)</FieldLabel>
              <Input
                id="focus-duration"
                type="number"
                min={1}
                max={240}
                value={duration}
                disabled={mode !== "countdown"}
                onChange={(event) => setDurationDraft(event.target.value)}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="focus-category">Category</FieldLabel>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="focus-category" className="w-full">
                <span className="min-w-0 truncate">
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO_CATEGORY}>Auto (inferred)</SelectItem>
                {TIME_LOG_CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {categoryLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription className="text-label text-ink-muted">
              Will save as: {categoryLabel(resolved)}
              {category === AUTO_CATEGORY && inferred === null ? " (no signal, the default)" : ""}
            </FieldDescription>
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={start.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={start.isPending}>
              {start.isPending ? "Starting..." : "Start"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
