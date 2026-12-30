import { useEffect, useMemo, useState } from "react";

import { ApiError } from "@/api/client";
import { isQueuedWrite, useInferCategory, useStartFocusSession } from "@/api/mutations";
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
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { categoryLabel } from "@/lib/focus";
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
import { AUTO_CATEGORY, SessionFields, type SessionCategoryValue } from "@/components/SessionFields";

/** The marker of "no task is aligned to this session". */
const NO_TASK = "none";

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
  const [category, setCategory] = useState<SessionCategoryValue>(AUTO_CATEGORY);

  // The open tasks are the alignment targets: a closed task is not
  // useful to align a new session to. The fetch waits for the
  // dialog to open: mounted on the focus page, this must not ask
  // for the list on every visit.
  const tasks = useTaskList(
    {
      limit: 50,
      offset: 0,
      sort: [{ field: "assigned_date", direction: "asc" }],
      status: ["needs-action", "in-progress"],
    },
    { enabled: open },
  );

  const openTasks = useMemo(() => tasks.data?.items ?? [], [tasks.data]);

  // The task the caller aligned the session to. It is fetched on its
  // own, because it may be a closed task: the alignment targets of
  // the dropdown are the open ones, but the caller's task is always
  // a valid target.
  const preset = useTask(open ? (taskId ?? undefined) : undefined);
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
  // is a suggestion: the user can always pick another one. Each
  // request carries an abort signal, so the next label supersedes
  // the request still in flight instead of waiting for it.
  const trimmedLabel = (debouncedLabel ?? "").trim();
  useEffect(() => {
    if (trimmedLabel === "") return undefined;
    const controller = new AbortController();
    mutate(
      { body: { label: trimmedLabel, task_id: task === NO_TASK ? null : task }, signal: controller.signal },
      {
        onError: (error) => {
          // An aborted request is the previous label's, not a
          // failure the user should see.
          if (error instanceof DOMException && error.name === "AbortError") return;
        },
      },
    );
    return () => controller.abort();
    // `mutate` is stable, so the inference runs when the label or the
    // task changes and not on every render.
  }, [trimmedLabel, task, mutate]);

  // The answer is only used when it is the answer of the current
  // label: a slow request must not show a stale category.
  const inferred: TimeLogCategory | null =
    infer.data && infer.variables?.body.label === trimmedLabel ? infer.data.category : null;

  const resolved: TimeLogCategory =
    category === AUTO_CATEGORY ? (inferred ?? FALLBACK_CATEGORY) : (category as TimeLogCategory);

  // The one line under the category select: what the session saves
  // as. The inference is the API's, and the line says so.
  const categoryNote = (
    <>
      Will save as: {categoryLabel(resolved)}
      {category === AUTO_CATEGORY && inferred === null ? " (no signal, the default)" : ""}
    </>
  );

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
      const started = await start.mutateAsync({
        label: trimmed,
        mode,
        duration_minutes: mode === "countdown" ? minutes : null,
        category: resolved,
        task_id: task === NO_TASK ? null : task,
      });
      // A queued start is not a session yet: the clock has
      // nothing to show, so the dialog closes on the queue
      // message, not on `onStarted`, which opens the overlay.
      if (isQueuedWrite(started)) {
        toast.push(`Queued: ${trimmed} will start when you are back online`, "info");
        onOpenChange(false);
        return;
      }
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

          <SessionFields
            label={label}
            onLabelChange={(value) => {
              setLabelText(value);
              setLabelTouched(true);
            }}
            mode={mode}
            onModeChange={setMode}
            duration={duration}
            onDurationChange={setDurationDraft}
            category={category}
            onCategoryChange={setCategory}
            withAutoCategory
            categoryNote={categoryNote}
            autoFocusLabel
            idPrefix="focus"
          />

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
