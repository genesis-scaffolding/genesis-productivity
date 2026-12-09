import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { useRunningSession } from "@/api/queries";
import type { ActiveSession } from "@/api/types";
import { useTicker } from "@/hooks/use-ticker";
import { clockUrgency, formatClock, sessionSeconds, type ClockUrgency } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { useLayout } from "@/providers/layout-provider";

/**
 * The phone's focus clock.
 *
 * A floating pill at the top of the frame, with the running session's
 * clock in it. It is the one thing the phone's top bar would have
 * carried that the phone still needs: the desktop's top bar shows
 * the clock, and the phone has no top bar.
 *
 * The pill is there only while a session is running. Without one
 * there is nothing to say, and the phone's bottom bar already has a
 * way to the focus page.
 *
 * **The colour says how the session is doing.** A calm session is
 * green. A countdown that is nearly out is red, gently: the border
 * and the wash, not a shout. A countup that has run over half an
 * hour is yellow, and one that has run over an hour is red: a
 * countup announces nothing, and a long one is a thing that was
 * started and forgotten.
 *
 * **The pill floats.** It is over the content, so the content has
 * room under it: the shell knows whether the pill is up and gives
 * the content column a top inset.
 */
export function MobileFocusPill() {
  const running = useRunningSession();
  const now = useTicker(1_000);
  const { setFocusPillVisible } = useLayout();

  const sessions = running.data?.sessions ?? [];
  const session = sessions[0] ?? null;

  // The clock the pill shows.
  //
  // The pill fades out when the session stops, so it keeps the clock
  // it was showing while it goes. Without this the pill would empty
  // itself before it had faded.
  const [shown, setShown] = useState<ActiveSession | null>(null);
  if (session && session.uid !== shown?.uid) setShown(session);

  // The shell gives the content room under the pill.
  useEffect(() => {
    setFocusPillVisible(session !== null);
    return () => setFocusPillVisible(false);
  }, [session, setFocusPillVisible]);

  const urgency: ClockUrgency = shown ? clockUrgency(shown, now) : "calm";
  const seconds = shown ? sessionSeconds(shown, now) : 0;

  return (
    <div
      aria-hidden={shown ? undefined : "true"}
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center pt-2 lg:hidden",
        // The pill comes down into place and goes back up when it
        // leaves. The colour fades on its own, with the classes'
        // own transition.
        "transition-all duration-300 ease-out motion-reduce:transition-none",
        shown ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0",
      )}
    >
      {shown ? (
        <Link
          to="/focus"
          className={cn(
            "pointer-events-auto flex h-9 items-center gap-2 rounded-full border px-3",
            "shadow-[var(--bar-shadow)] transition-colors duration-300 motion-reduce:transition-none",
            pillSkin(urgency),
          )}
          aria-label={`Focus session ${shown.label}, ${formatClock(seconds)}. Open the focus page.`}
        >
          <span
            aria-hidden="true"
            className={cn("size-2 shrink-0 rounded-full", dotSkin(urgency))}
          />
          <span
            className={cn(
              "font-mono text-body tabular-nums",
              clockSkin(urgency),
            )}
          >
            {formatClock(seconds)}
          </span>
        </Link>
      ) : null}
    </div>
  );
}

/**
 * The pill's own skin: the border and the wash behind the clock.
 *
 * The wash is light in every state: the pill says how the session is
 * doing, it does not shout.
 */
function pillSkin(urgency: ClockUrgency): string {
  switch (urgency) {
    case "over":
    case "ending":
    case "overrun":
      return "border-danger/40 bg-danger/10";
    case "long":
      return "border-amber-500/40 bg-amber-500/10";
    default:
      return "border-success/40 bg-success/10";
  }
}

/** The dot's colour: the state at its strongest. */
function dotSkin(urgency: ClockUrgency): string {
  switch (urgency) {
    case "over":
    case "ending":
    case "overrun":
      return "bg-danger";
    case "long":
      return "bg-amber-500";
    default:
      return "bg-success";
  }
}

/** The clock's own colour. */
function clockSkin(urgency: ClockUrgency): string {
  switch (urgency) {
    case "over":
    case "ending":
    case "overrun":
      return "text-danger";
    case "long":
      return "text-amber-600 dark:text-amber-400";
    default:
      return "text-ink";
  }
}
