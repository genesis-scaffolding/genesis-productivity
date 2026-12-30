import { Play, Square } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { isQueuedWrite, useStopFocusSession } from "@/api/mutations";
import { useRunningSession } from "@/api/queries";
import type { ActiveSession, TimeLogCategory } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTicker } from "@/hooks/use-ticker";
import { clockUrgency, formatClock, sessionLabel, sessionSeconds, type ClockUrgency } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { useToast } from "@/providers/toast-provider";

/**
 * The live focus clock.
 *
 * The pill in the top bar. It shows what is running right now, on
 * every route of the app.
 *
 * The running session is server state: the poll of
 * `GET /api/v1/productivity/time_log/active` says which session is
 * running and when it started, and the local tick counts the seconds.
 * There is no client-side timer that the CLI and the SPA would each
 * have to keep in step: a session started from the CLI shows up here
 * on the next poll, and a session stopped from the CLI disappears on
 * the next poll.
 *
 * The states:
 *
 * - a session is running: the pill (a label, the time and a stop
 *   control);
 * - no session is running: a small "start focus" button that goes to
 *   the focus page;
 * - more than one session is running: the pill of the most recent
 *   one, with a count badge.
 */
export interface FocusClockProps {
  /**
   * Render nothing when no session is running.
   *
   * The phone's menu shows the clock only when there is something to
   * see: a running session, with its time and its stop control. The
   * "start focus" button is not useful there, because the focus page
   * is one tap away in the bottom bar.
   */
  onlyWhenRunning?: boolean;
  /**
   * The wide pill of the top bar's middle.
   *
   * The compact pill is the corner's thing: a dot, the time, a stop.
   * The wide one is the bar's centrepiece when a session is running:
   * it has the room for the label, and it is the thing the eye finds
   * before the name of the page.
   */
  wide?: boolean;
}

/**
 * The small start button.
 *
 * The way into the focus page from anywhere: the icon is the app's
 * own play, and the link is the focus page. It is the state of the
 * clock when nothing is running, and it is also the button the top
 * bar keeps beside its other actions.
 */
export function StartFocusButton() {
  return (
    <Button variant="ghost" size="icon" asChild className="min-h-11 min-w-11 lg:min-h-9 lg:min-w-9">
      <Link to="/focus" aria-label="Start focus">
        <Play aria-hidden="true" className="size-4" />
      </Link>
    </Button>
  );
}

export function FocusClock({ onlyWhenRunning = false, wide = false }: FocusClockProps = {}) {
  const running = useRunningSession();
  const now = useTicker(1_000);
  const location = useLocation();

  const sessions = running.data?.sessions ?? [];
  // The focus page shows the session card with the full controls, so
  // the pill there is the compact one.
  const onFocusPage = location.pathname === "/focus";

  if (sessions.length === 0) {
    if (onlyWhenRunning) return null;
    // The running session is not known yet. The clock does not draw
    // the button that says "nothing is running": it draws the shape
    // of the button it is about to draw (ADR-046).
    if (running.isPending) return <StartButtonPlaceholder />;
    return <StartFocusButton />;
  }

  // The most recent session leads: it is the one the user is on.
  const session = sessions[0];
  if (!session) return null;

  return (
    <FocusPill
      session={session}
      seconds={sessionSeconds(session, now)}
      tone={clockUrgency(session, now)}
      extra={sessions.length - 1}
      compact={onFocusPage}
      wide={wide}
    />
  );
}

/**
 * The placeholder of the start button.
 *
 * The running session is not known yet, so the clock does not draw
 * the button that says "nothing is running": it draws the shape of
 * the button it is about to draw (ADR-046).
 *
 * The shape is the vendored primitive and not one of the named shapes
 * of `LoadingStates`: the start button is the only place that draws
 * it, and a name for one caller is not a shared vocabulary.
 */
function StartButtonPlaceholder() {
  return (
    <Skeleton
      aria-busy="true"
      aria-label="Loading"
      className="size-11 rounded-full lg:size-9"
    />
  );
}

interface FocusPillProps {
  /** The session the pill shows. */
  session: ActiveSession;
  /** The number the clock shows. */
  seconds: number;
  /** The urgency of the clock. */
  tone: ClockUrgency;
  /** The number of other running sessions. */
  extra: number;
  /** The compact form: no label, no stop control. */
  compact: boolean;
  /** The wide form: the bar's centrepiece, with the room for the label. */
  wide: boolean;
}

/**
 * The pill itself.
 *
 * The pill is a link to the focus page, with the stop control nested
 * in it. The stop control stops the propagation, so the two do not
 * fight: the button stops the session and the link opens the page.
 */
function FocusPill({ session, seconds, tone, extra, compact, wide }: FocusPillProps) {
  const stop = useStopFocusSession();
  const toast = useToast();

  // The same logic as the focus page's stop: the session keeps its
  // own category, the stop is immediate, and the toast says it is
  // done.
  async function handleStop() {
    try {
      const stopped = await stop.mutateAsync({ uid: session.uid, body: { category: session.category as TimeLogCategory } });
      // A queued stop is not recorded yet: the session is still
      // running server-side, so the pill stays and says so.
      if (isQueuedWrite(stopped)) {
        toast.push(`Queued: stopping ${session.label} will sync when you are back online.`, "info");
        return;
      }
      toast.push(`Stopped: ${session.label}`, "success");
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "The session was not stopped.", "danger");
    }
  }

  return (
    <>
      {/* The pill opens the focus page in the fullscreen overlay:
          the striking view of the session, with the clock, the label
          and the stop. The stop control nested in it is unchanged: it
          stops the propagation, so it stops the session and the link
          opens the overlay. */}
      <Link
        to="/focus?fullscreen=1"
        className={cn(
          "flex min-h-11 min-w-11 items-center gap-2 rounded-full border border-line bg-panel px-3",
          "hover:bg-panel-muted focus-visible:outline-2 focus-visible:outline-brand",
          "lg:min-h-9 lg:min-w-9",
          wide && "w-80 justify-center sm:w-96",
        )}
        aria-label={`Focus session ${session.label}, ${formatClock(seconds)}. Open the focus page.`}
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-2 shrink-0 rounded-full",
            tone === "over" || tone === "overrun"
              ? "bg-danger"
              : tone === "ending" || tone === "long"
                ? "bg-amber-500"
                : "bg-brand",
          )}
        />
        {/* The label is dropped in the compact corner; the wide pill
            has the room for it, so the reader sees what is running. */}
        {compact ? null : (
          <span className={cn("max-w-40 truncate text-label leading-none text-ink", wide ? "inline" : "hidden lg:inline")}>
            {sessionLabel(session)}
          </span>
        )}
        <span
          className={cn(
            "font-mono text-label tabular-nums leading-none",
            tone === "over" || tone === "overrun"
              ? "text-danger"
              : tone === "ending" || tone === "long"
                ? "text-amber-600 dark:text-amber-400"
                : "text-ink",
          )}
        >
          {formatClock(seconds)}
        </span>
        {extra > 0 ? (
          <span className="rounded-full bg-panel-muted px-1.5 text-[10px] text-ink-muted">+{extra}</span>
        ) : null}
        {compact ? null : (
          <button
            type="button"
            aria-label="Stop the session"
            className="flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-panel-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
            onClick={(event) => {
              event.stopPropagation();
              event.preventDefault();
              void handleStop();
            }}
          >
            <Square aria-hidden="true" className="size-3.5 fill-current" />
          </button>
        )}
      </Link>
    </>
  );
}
