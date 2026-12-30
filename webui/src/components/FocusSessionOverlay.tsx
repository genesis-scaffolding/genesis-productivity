import { X } from "lucide-react";

import { ApiError } from "@/api/client";
import { isQueuedWrite, useStopFocusSession } from "@/api/mutations";
import type { ActiveSession, TimeLogCategory } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useTicker } from "@/hooks/use-ticker";
import { formatClock, sessionLabel, sessionSeconds } from "@/lib/focus";
import { useToast } from "@/providers/toast-provider";

import { FocusOverlayBackground } from "./FocusOverlayBackground";
import { FocusMusic } from "./FocusMusic";

export interface FocusSessionOverlayProps {
  /** The session the overlay shows: the most recent one, the pill's rule. */
  session: ActiveSession;
  /** The image URL from the user's configuration, or empty for the gradient. */
  imageUrl: string;
  /** The track URL from the user's configuration, or empty for silence. */
  musicUrl: string;
  /** The name of the track, for the button and the media session. */
  musicLabel: string;
  /** Whether the music starts by itself when the overlay opens (ADR-049). */
  musicAutoplay: boolean;
  /** The overlay is closed. Both exits do this: it clears the page's `?fullscreen` parameter. */
  onClose: () => void;
  /** The session was stopped from the overlay, for the page's completion prompt. */
  onStopped: (session: ActiveSession) => void;
}

/**
 * The fullscreen focus session overlay.
 *
 * The striking view of the running session: only the clock, the task
 * label, the stop button and the music button, on a surface the
 * user can paint. It is the view behind the focus page's
 * `?fullscreen` parameter (ADR-044): the page renders it when the
 * parameter is present and a session is running, and renders nothing
 * otherwise. The music button is ADR-049's fourth thing, and the
 * music it owns plays for exactly as long as the overlay is up.
 *
 * **The clock runs on the same arithmetic as the card and the pill.**
 * The server's poll says what is running; `useTicker(1_000)` counts
 * the seconds, and `sessionSeconds` picks the direction from the
 * mode. There is no timer of its own, so the overlay, the card and
 * the pill never disagree about the number.
 *
 * **Stop and dismiss are different exits.** The stop button stops the
 * session through the same mutation the card uses and hands the
 * session up to the page, which owns the completion prompt. The cross
 * only closes the overlay: the session keeps running, and the page
 * behind still ticks.
 *
 * **The surface follows the theme.** The layers are the background's
 * gradient and image, a scrim of the theme's own tokens over them,
 * and text in the theme's ink: the `dark` class on the root flips
 * every token, so both themes work with no second mechanism.
 *
 * **The surface takes the whole screen.** It is a fixed element at
 * the dynamic viewport height, above everything the shell draws
 * (the dialog's `z-50`, the bars and the pill's `z-40`): the frame
 * stays mounted and keeps polling underneath, which is what keeps
 * the clock live. The overlay itself never scrolls; the frame never
 * does (ADR-039). The stop button and the cross sit off the edges by
 * the safe area insets, the pattern the mobile bars use.
 */
export function FocusSessionOverlay({
  session,
  imageUrl,
  musicUrl,
  musicLabel,
  musicAutoplay,
  onClose,
  onStopped,
}: FocusSessionOverlayProps) {
  const now = useTicker(1_000);
  const stop = useStopFocusSession();
  const toast = useToast();

  const seconds = sessionSeconds(session, now);

  async function handleStop() {
    try {
      const stopped = await stop.mutateAsync({
        uid: session.uid,
        body: { category: session.category as TimeLogCategory },
      });
      // A queued stop is not recorded yet: the session is still
      // running server-side, so the overlay stays and says so.
      if (isQueuedWrite(stopped)) {
        toast.push(`Queued: stopping ${session.label} will sync when you are back online.`, "info");
        return;
      }
      toast.push(`Stopped: ${session.label}`, "success");
      // Both exits clear the parameter: the overlay goes away the way
      // the cross would send it, not only because the session did.
      // The prompt is the page's, not the overlay's: the page asks it
      // the way it asks it for the card, and only for a session that
      // was aligned to a task. The session disappearing unmounts this
      // component with the answer still on screen.
      onClose();
      if (session.task_id) onStopped(session);
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The session was not stopped.", "danger");
    }
  }

  return (
    <div className="fixed inset-0 z-[60] h-dvh overflow-hidden bg-canvas" role="region" aria-label="Focus session">
      <FocusOverlayBackground url={imageUrl} />

      {/* The scrim: the theme's own surface over the background, so
          the image shows through and the ink text keeps its contrast
          on any image. The theme decides which way it goes: the
          light theme lightens the image (the ink is dark, and dark
          text needs a light ground), the dark theme darkens it (the
          ink is light, and light text needs a dark ground). The
          token carries the one rule; it is over the background and
          under the content. */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{ background: "var(--focus-scrim)" }}
      />

      {/* The cross: the top right, off the edge by the safe area. */}
      <button
        type="button"
        aria-label="Close the fullscreen view"
        onClick={onClose}
        className="absolute right-4 z-20 flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-panel/60 focus-visible:outline-2 focus-visible:outline-brand"
        style={{ top: "calc(1rem + env(safe-area-inset-top))" }}
      >
        <X aria-hidden="true" className="size-5" />
      </button>

      {/* The content: centred, the clock is the point. */}
      <div className="relative z-10 flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
        <h2 className="max-w-3xl break-words text-lead font-semibold text-ink sm:text-title">
          {sessionLabel(session)}
        </h2>
        <p
          aria-label={`Session clock: ${formatClock(seconds)}`}
          className="font-mono font-semibold tabular-nums tracking-tight text-ink"
          style={{ fontSize: "clamp(4.5rem, 22vw, 11rem)", lineHeight: 1 }}
        >
          {formatClock(seconds)}
        </p>
      </div>

      {/* The stop button: the bottom centre, off the screen's edge by
          the safe area, the pattern the mobile bars use. */}
      <div
        className="absolute inset-x-0 z-10 flex justify-center px-6"
        style={{ bottom: "calc(2rem + env(safe-area-inset-bottom))" }}
      >
        <Button
          size="lg"
          className="bg-danger text-white hover:bg-danger/90"
          onClick={() => void handleStop()}
          disabled={stop.isPending}
        >
          {stop.isPending ? "Stopping..." : "Stop session"}
        </Button>
      </div>

      {/* The music: the bottom left, above the stop button's row so the
          two controls never collide on a narrow screen, off the
          screen's edge by the safe area. The component owns the audio
          element, so the music plays for exactly as long as the
          overlay is up (ADR-049). */}
      <div
        className="absolute left-4 z-10"
        style={{ bottom: "calc(5.5rem + env(safe-area-inset-bottom))" }}
      >
        <FocusMusic url={musicUrl} label={musicLabel} autoplay={musicAutoplay} />
      </div>
    </div>
  );
}
