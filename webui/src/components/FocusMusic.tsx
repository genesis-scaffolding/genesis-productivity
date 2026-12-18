import { useCallback, useEffect, useRef, useState } from "react";
import { Music, Volume2, VolumeX } from "lucide-react";

/**
 * The music of the fullscreen focus overlay (ADR-048).
 *
 * The component owns the audio element, so the lifecycle is the
 * overlay's own: the element is mounted with the overlay and dropped
 * with it, and the music plays for exactly as long as the overlay is
 * up.
 */

/** What the music is doing. */
type MusicState = "off" | "playing" | "blocked" | "failed";

/** The volume the music plays at: half. */
const VOLUME = 0.5;

/** The wording of each state, the way the button says it. */
const STATE_TEXT: Record<MusicState, string> = {
  off: "Music off",
  playing: "Music on",
  blocked: "Tap for music",
  failed: "Music failed",
};

export interface FocusMusicProps {
  /** The URL of the track. Empty when the account has chosen none. */
  url: string;
  /** The name of the track, for the media session's metadata. */
  label: string;
}

/**
 * True when the browser refused the playback.
 *
 * The refusal is `NotAllowedError`, the autoplay policy's answer
 * (MDN, `HTMLMediaElement.play()`). It is not an error: it is the
 * policy saying that the playback needs a gesture, and the button's
 * tap is that gesture.
 */
function isRefusal(error: unknown): boolean {
  return error instanceof Error && error.name === "NotAllowedError";
}

/**
 * The music of the overlay, and the button that says what it is doing.
 *
 * The overlay asks for playback as soon as it is up. A refusal is a
 * state, not a fault: the button offers to start the music, and that
 * click is the gesture the browser's policy wants.
 *
 * The Media Session API is used where the browser has it: the track's
 * name as the metadata, the play and pause handlers wired to the
 * element, and the playback state kept in step. That is what puts
 * the track on the lock screen and on the platform's media keys. The
 * handlers are removed when the overlay goes, so the lock screen
 * never shows a track the app is not playing.
 */
export function FocusMusic({ url, label }: FocusMusicProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<MusicState>("off");

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      const started = audio.play();
      if (started && typeof started.then === "function") {
        started
          .then(() => setState("playing"))
          .catch((error: unknown) => setState(isRefusal(error) ? "blocked" : "failed"));
        return;
      }
      setState("playing");
    } catch (error) {
      setState(isRefusal(error) ? "blocked" : "failed");
    }
  }, []);

  const pause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setState("off");
  }, []);

  // The element's own lifecycle: the music starts with the overlay
  // and stops with it.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !url) return;

    audio.volume = VOLUME;
    play();

    return () => {
      audio.pause();
    };
  }, [url, play]);

  // The media session, where the browser has one. The playback state
  // follows the element, and the handlers are removed with the
  // overlay.
  useEffect(() => {
    const mediaSession = typeof navigator === "undefined" ? undefined : navigator.mediaSession;
    if (!mediaSession) return;

    try {
      if (typeof MediaMetadata !== "undefined") {
        mediaSession.metadata = new MediaMetadata({
          title: label,
          artist: "Focus music",
        });
      }
    } catch {
      // The browser does not take the metadata: the music still plays.
    }

    try {
      mediaSession.playbackState = state === "playing" ? "playing" : "paused";
    } catch {
      // The browser does not take the playback state either.
    }

    const setHandler = (action: MediaSessionAction, handler: (() => void) | null) => {
      try {
        mediaSession.setActionHandler(action, handler);
      } catch {
        // The browser does not have that action.
      }
    };

    setHandler("play", () => play());
    setHandler("pause", () => pause());

    return () => {
      setHandler("play", null);
      setHandler("pause", null);
      try {
        mediaSession.playbackState = "none";
      } catch {
        // The browser does not take the playback state.
      }
    };
  }, [state, label, play, pause]);

  const text = STATE_TEXT[state];

  return (
    <>
      {url ? (
        <audio
          ref={audioRef}
          src={url}
          loop
          preload="auto"
          className="hidden"
          onError={() => setState("failed")}
        />
      ) : null}
      <button
        type="button"
        aria-label={text}
        title={label ? `${text}: ${label}` : text}
        onClick={() => (state === "playing" ? pause() : play())}
        disabled={!url}
        className="flex h-11 items-center gap-2 rounded-full bg-panel/70 px-3 text-body text-ink transition-colors hover:bg-panel focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-60"
      >
        {state === "playing" ? (
          <Volume2 aria-hidden="true" className="size-4" />
        ) : state === "blocked" ? (
          <Music aria-hidden="true" className="size-4" />
        ) : (
          <VolumeX aria-hidden="true" className="size-4" />
        )}
        <span>{text}</span>
      </button>
    </>
  );
}
