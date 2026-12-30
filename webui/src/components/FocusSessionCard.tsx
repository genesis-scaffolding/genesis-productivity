import { useState } from "react";
import { Maximize2 } from "lucide-react";

import { ApiError } from "@/api/client";
import { isQueuedWrite, useDiscardFocusSession, useStopFocusSession } from "@/api/mutations";
import type { ActiveSession, TimeLogCategory } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTicker } from "@/hooks/use-ticker";
import {
  TIME_LOG_CATEGORIES,
  categoryLabel,
  countdownProgress,
  elapsedSeconds,
  formatClock,
  minutesToNextMilestone,
  remainingSeconds,
} from "@/lib/focus";
import { useToast } from "@/providers/toast-provider";

export interface FocusSessionCardProps {
  /** The running session. */
  session: ActiveSession;
  /**
   * The session was stopped and it was aligned to a task.
   *
   * The card asks the question; the owner of the card asks it. The
   * card is unmounted when the session is stopped, so a prompt the
   * card owned would disappear with it, before the user could answer.
   */
  onStopped?: (session: ActiveSession) => void;
  /**
   * The card was maximised into the fullscreen overlay.
   *
   * The overlay is the page's own URL state, so the card only asks
   * for it: the page opens the `?fullscreen` parameter and renders
   * the overlay itself.
   */
  onOpenFullscreen?: () => void;
}

/**
 * One running focus session.
 *
 * The label, the elapsed and the remaining time, the aligned task, the
 * category and the controls. The times are computed from the server's
 * `start` and `due` and the local clock, so the card ticks once a
 * second without asking the API.
 */
export function FocusSessionCard({ session, onStopped, onOpenFullscreen }: FocusSessionCardProps) {
  const now = useTicker(1_000);
  const stop = useStopFocusSession();
  const discard = useDiscardFocusSession();
  const toast = useToast();

  const [category, setCategory] = useState<string>(session.category);
  const [discarding, setDiscarding] = useState(false);

  const elapsed = elapsedSeconds(session, now);
  const remaining = remainingSeconds(session, now);
  const isCountdown = session.mode === "countdown";

  async function handleStop() {
    try {
      const stopped = await stop.mutateAsync({ uid: session.uid, body: { category: category as TimeLogCategory } });
      // A queued stop is not recorded yet: the session is still
      // running server-side, so the card stays and says so.
      if (isQueuedWrite(stopped)) {
        toast.push(`Queued: stopping ${session.label} will sync when you are back online.`, "info");
        return;
      }
      toast.push(`Stopped: ${session.label}`, "success");
      // A session that was aligned to a task may have finished it.
      // The question is asked once, and it is asked by the owner of
      // the card: stopping the session unmounts the card, so a prompt
      // the card owned would vanish before the user could answer.
      if (session.task_id) onStopped?.(session);
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The session was not stopped.", "danger");
    }
  }

  async function handleDiscard() {
    try {
      await discard.mutateAsync(session.uid);
      toast.push(`Discarded: ${session.label}`, "success");
      setDiscarding(false);
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The session was not discarded.", "danger");
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="truncate text-lead">{session.label}</CardTitle>
            <p className="text-label text-ink-muted">
              {session.task_title ? `Aligned to a task · ${session.task_title}` : "Unaligned"} ·{" "}
              {isCountdown ? "Countdown" : "Count up"}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <p className="font-mono text-body tabular-nums text-ink">{formatClock(elapsed)}</p>
            {onOpenFullscreen ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open the fullscreen session"
                onClick={onOpenFullscreen}
                className="size-8 shrink-0 text-ink-muted hover:text-ink"
              >
                <Maximize2 aria-hidden="true" className="size-4" />
              </Button>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isCountdown ? (
          <div className="space-y-1.5">
            <Progress value={countdownProgress(session, now) * 100} aria-label="Countdown" />
            <p className="text-label text-ink-muted">
              {remaining > 0
                ? `${formatClock(remaining)} remaining of ${formatClock(session.due ? (Date.parse(session.due) - Date.parse(session.start)) / 1000 : 0)}`
                : "Time's up"}
            </p>
          </div>
        ) : (
          <p className="text-label text-ink-muted">Running for {formatClock(elapsed)}</p>
        )}

        <p className="text-label text-ink-muted">
          Next milestone notification in {minutesToNextMilestone(session, now)} minutes.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor={`focus-category-${session.uid}`} className="text-label font-medium text-ink">
              Category
            </label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id={`focus-category-${session.uid}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIME_LOG_CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {categoryLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end gap-2">
            <Button onClick={() => void handleStop()} disabled={stop.isPending}>
              {stop.isPending ? "Stopping..." : "Stop"}
            </Button>
            <Button variant="outline" onClick={() => setDiscarding(true)} disabled={discard.isPending}>
              Discard
            </Button>
          </div>
        </div>

        <ConfirmDialog
          open={discarding}
          title="Discard the session?"
          description="The session is deleted and its time is not counted anywhere."
          confirmLabel="Discard"
          busy={discard.isPending}
          onConfirm={() => void handleDiscard()}
          onOpenChange={setDiscarding}
        />
      </CardContent>
    </Card>
  );
}
