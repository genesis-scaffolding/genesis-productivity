import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { useRunningSession } from "@/api/queries";
import type { ActiveSession } from "@/api/types";
import { useTicker } from "@/hooks/use-ticker";
import { clockUrgency, formatClock, sessionSeconds, type ClockUrgency } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { useLayout } from "@/providers/layout-provider";

/**
 * How long the pill takes to come and go.
 *
 * It is the length of the transition in the classes below, and the
 * time the pill keeps its clock after the session stops.
 */
const PILL_FADE_MS = 300;

/**
 * The phone's focus clock.
 *
 * A floating pill at the top of the frame, with the running session's
 * clock in it. It is the one thing the phone's top bar would have
 * carried that the phone still needs: the desktop's top bar shows
 * the clock, and the phone has none.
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
  const live = sessions[0] ?? null;

  // The clock the pill shows.
  //
  // The pill fades out when the session stops, so it keeps the clock
  // it was showing while it goes. It drops it when the fade is over:
  // a clock that keeps ticking behind a pill that is no longer there
  // is a clock that is still running.
  const [shown, setShown] = useState<ActiveSession | null>(null);
  if (live && live.uid !== shown?.uid) setShown(live);

  useEffect(() => {
    if (live) return undefined;
    const id = window.setTimeout(() => setShown(null), PILL_FADE_MS);
    return () => window.clearTimeout(id);
  }, [live]);

  // The shell gives the content room under the pill.
  useEffect(() => {
    setFocusPillVisible(live !== null);
    return () => setFocusPillVisible(false);
  }, [live, setFocusPillVisible]);

  const urgency: ClockUrgency = shown ? clockUrgency(shown, now) : "calm";
  const seconds = shown ? sessionSeconds(shown, now) : 0;

  return (
    <>
      {/* The fade under the pill.
          A shadow alone does not separate a floating pill from a page
          that scrolls under it: the content arrives at the pill's
          edge at full contrast. The fade lets the content go quiet
          as it goes under, and it fades as the content moves up into
          the pill. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-30 h-12 bg-gradient-to-b from-canvas via-canvas/70 to-transparent lg:hidden"
      />
      <div
        inert={live === null}
        className={cn(
          "pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center pt-2 lg:hidden",
          // The pill comes down into place and goes back up when it
          // leaves. The colour fades on its own, with the classes'
          // own transition.
          "transition-all duration-300 ease-out motion-reduce:transition-none",
          live ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0",
        )}
      >
        {/* The pill opens the fullscreen overlay, the way the desktop's
            top bar pill does: the striking view of the session, the
            clock, the label and the stop. */}
        {shown ? (
          <Link
            to="/focus?fullscreen=1"
            className={cn(
              "pointer-events-auto relative flex h-9 items-center gap-2 overflow-hidden rounded-full border px-3",
              // The pill is nearly opaque: a wash of colour at ten
              // percent is not a surface, it is a tint over whatever
              // happens to be behind it. The panel under the wash
              // lets a little of the content through.
              "bg-panel/95 shadow-[var(--bar-shadow)] backdrop-blur-sm",
              "transition-colors duration-300 motion-reduce:transition-none",
              borderSkin(urgency),
            )}
            aria-label={`Focus session ${shown.label}, ${formatClock(seconds)}. Open the focus page.`}
          >
            {/* The wash of the state, over the panel. */}
            <span aria-hidden="true" className={cn("absolute inset-0", washSkin(urgency))} />
            <span
              aria-hidden="true"
              className={cn("relative size-2 shrink-0 rounded-full", dotSkin(urgency))}
            />
            <span
              className={cn(
                "relative font-mono text-body tabular-nums",
                clockSkin(urgency),
              )}
            >
              {formatClock(seconds)}
            </span>
          </Link>
        ) : null}
      </div>
    </>
  );
}

/** The pill's border: the state, at the edge of the pill. */
function borderSkin(urgency: ClockUrgency): string {
  switch (urgency) {
    case "over":
    case "ending":
    case "overrun":
      return "border-danger/50";
    case "long":
      return "border-amber-500/50";
    default:
      return "border-success/50";
  }
}

/** The wash of the state over the panel: the pill's background. */
function washSkin(urgency: ClockUrgency): string {
  switch (urgency) {
    case "over":
    case "ending":
    case "overrun":
      return "bg-danger/15";
    case "long":
      return "bg-amber-500/15";
    default:
      return "bg-success/15";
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
