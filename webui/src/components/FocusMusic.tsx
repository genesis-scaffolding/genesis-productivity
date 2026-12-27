import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Music, Volume2, VolumeX } from "lucide-react";

import { useYouTubePlayerApi } from "@/hooks/use-youtube-player-api";
import { parseYouTubeUrl } from "@/lib/focus";
import { YTPlayerError, YTPlayerState, type YTPlayer } from "@/lib/youtube";

/**
 * The music of the fullscreen focus overlay (ADR-049, ADR-053).
 *
 * The component owns the playback, so the lifecycle is the overlay's
 * own: the mount starts the music and the unmount stops it, and the
 * music plays for exactly as long as the overlay is up.
 *
 * Two backends, one button. A YouTube reference (ADR-053) rides the
 * IFrame Player API driving a hidden 1x1 player; everything else
 * rides the `<audio>` element, byte-identical to what ADR-049
 * shipped. The branch is invisible to the overlay: this component is
 * the facade, and its props, its button and its wording never change.
 */

/** What the music is doing. */
type MusicState = "off" | "playing" | "blocked" | "failed";

/** The volume the music plays at: half. The YouTube player takes 0-100. */
const VOLUME = 0.5;
const YOUTUBE_VOLUME = 50;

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
  /**
   * Whether the music starts by itself when the overlay opens.
   *
   * It does, unless the account has turned the autoplay off
   * (ADR-049). With it off, the button starts the music and the
   * overlay asks for nothing.
   */
  autoplay?: boolean;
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
 * The state a failed playback leaves the button in.
 *
 * Three answers:
 *
 * - `NotAllowedError` is the autoplay policy's refusal: the button
 *   offers to start the music, and that tap is the gesture;
 * - `AbortError` is the browser's answer when a `pause()` interrupts
 *   a playback that has not started yet: a deliberate pause is not a
 *   failure, so the button says the music is off;
 * - anything else is a failure, and the button says so.
 */
function stateForError(error: unknown): MusicState {
  if (isRefusal(error)) return "blocked";
  if (error instanceof Error && error.name === "AbortError") return "off";
  return "failed";
}

/** The button, and nothing else: the shell both backends share. */
interface MusicButtonProps {
  state: MusicState;
  label: string;
  disabled: boolean;
  onToggle: () => void;
}

function MusicButton({ state, label, disabled, onToggle }: MusicButtonProps) {
  const text = STATE_TEXT[state];
  return (
    <button
      type="button"
      aria-label={text}
      title={label ? `${text}: ${label}` : text}
      onClick={onToggle}
      disabled={disabled}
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
  );
}

/**
 * The `<audio>` backend: the element ADR-049 shipped, untouched.
 *
 * The element is mounted with the overlay and dropped with it, the
 * volume is set before the first note, and the autoplay effect asks
 * for playback unless the account has turned it off.
 */
function FocusMusicAudio({ url, label, autoplay }: { url: string; label: string; autoplay: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<MusicState>("off");

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      const started = audio.play();
      if (started && typeof started.then === "function") {
        started.then(() => setState("playing")).catch((error: unknown) => setState(stateForError(error)));
        return;
      }
      setState("playing");
    } catch (error) {
      setState(stateForError(error));
    }
  }, []);

  const pause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setState("off");
  }, []);

  // The element's own lifecycle: the music stops with the overlay.
  //
  // The element is mounted either way, so the button always has
  // something to play, and the volume is set before the first note.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !url) return;

    audio.volume = VOLUME;

    return () => {
      audio.pause();
    };
  }, [url]);

  // The autoplay: the overlay asks for playback as soon as it is up,
  // unless the account has turned the autoplay off (ADR-049). With it
  // off, the music waits for the button.
  //
  // The start is an effect of its own, not a branch of the lifecycle
  // above: the element is prepared and stopped by one effect, and
  // the decision to start is made by the other. The two do not
  // disagree, and the button still starts the music either way.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !url || !autoplay) return;
    play();
  }, [autoplay, url, play]);

  useMediaSession(url, state, label, play, pause);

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
      <MusicButton state={state} label={label} disabled={false} onToggle={() => (state === "playing" ? pause() : play())} />
    </>
  );
}

/**
 * The YouTube backend (ADR-053): the IFrame Player API driving a
 * hidden player.
 *
 * There is no audio-only YouTube API: background music via YouTube
 * is a hidden *video* player, 1x1 and off-screen, never
 * `display:none` (some browsers suspend fully hidden media). The
 * player is created once the API script has loaded, driven by the
 * same button, and destroyed on unmount, so the music stops with the
 * overlay exactly like the audio element does.
 *
 * The state machine is ADR-049's, mapped onto the API's events:
 * `onAutoplayBlocked` is the browser's refusal and becomes `blocked`,
 * `PLAYING` becomes `playing`, `PAUSED` becomes `off`, `ENDED`
 * re-plays a single video (a playlist loops natively), and an
 * `ERROR` or a script failure becomes `failed`.
 */
function FocusMusicYouTube({ url, label, autoplay }: { url: string; label: string; autoplay: boolean }) {
  const api = useYouTubePlayerApi();

  const mountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  // The player reads the autoplay prop at creation time; the ref
  // keeps the latest prop for the closures without recreating the
  // player, whose creation is the expensive part. The ref is written
  // in an effect, never during render.
  const autoplayRef = useRef(autoplay);
  useEffect(() => {
    autoplayRef.current = autoplay;
  }, [autoplay]);

  const [state, setState] = useState<MusicState>("off");

  const updateState = useCallback((next: MusicState) => {
    setState(next);
  }, []);

  // The embed the reference parses to, memoised on the url: the
  // parser is a pure function, but a fresh object on every render
  // would re-run the player's lifecycle effect forever.
  const embed = useMemo(() => parseYouTubeUrl(url), [url]);

  const play = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.playVideo();
    } catch {
      // The player is gone or not ready: the state stays as it is.
    }
  }, []);

  const pause = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.pauseVideo();
    } catch {
      // The player is gone or not ready.
    }
    updateState("off");
  }, [updateState]);

  // The player's lifecycle: created when the API is ready and the
  // embed is known, destroyed on unmount or when the reference
  // changes. The music stops with the overlay, the ADR-049 rule.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || api.status !== "ready" || !embed) return;

    const yt = api.yt;
    let player: YTPlayer | undefined;
    // The API rejects a reference it cannot build a player for (an
    // invalid id, a playlist it refuses) by throwing from the
    // constructor. The rejection is recorded and the failure state
    // is set after the effect body, so no state changes inside it.
    let rejected = false;
    try {
      player = new yt.Player(mount, {
        videoId: embed.videoId || undefined,
        playlist: embed.listId || undefined,
        playerVars: {
          autoplay: autoplayRef.current ? 1 : 0,
          controls: 0,
          playsinline: 1,
          // A playlist loops natively; a single video is re-played on
          // ENDED, so the loop parameter is only set for the playlist.
          ...(embed.listId ? { loop: 1 } : {}),
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            if (!player) return;
            try {
              player.setVolume(YOUTUBE_VOLUME);
            } catch {
              // The volume is a nicety, not a contract.
            }
            if (autoplayRef.current) {
              try {
                player.playVideo();
              } catch {
                // The autoplay is the player's to refuse; the refusal
                // arrives as onAutoplayBlocked.
              }
            }
          },
          onStateChange: (event) => {
            if (!player) return;
            switch (event.data) {
              case YTPlayerState.PLAYING:
                updateState("playing");
                break;
              case YTPlayerState.PAUSED:
                updateState("off");
                break;
              case YTPlayerState.ENDED:
                // A single video loops by re-playing it; a playlist
                // loops natively and never reports ENDED on its own.
                if (!embed.listId) {
                  try {
                    player.playVideo();
                  } catch {
                    updateState("failed");
                  }
                }
                break;
              default:
                break;
            }
          },
          onError: (event) => {
            const code = event.data;
            if (code === YTPlayerError.HTML_ERROR || code === YTPlayerError.NOT_EMBEDDABLE || code === YTPlayerError.VIDEO_NOT_FOUND) {
              updateState("failed");
            }
          },
          onAutoplayBlocked: () => {
            updateState("blocked");
          },
        },
      });
    } catch {
      rejected = true;
    }

    if (rejected || !player) {
      // The API rejected the reference: an invalid id, a playlist the
      // player refuses. The failure state, not a crashed overlay.
      updateState("failed");
      return;
    }

    playerRef.current = player;

    return () => {
      playerRef.current = null;
      try {
        player.destroy();
      } catch {
        // The player is already gone.
      }
    };
  }, [api, embed, updateState]);

  // The API script failed to load: the failure state, not a silence.
  // The state is derived, not set in an effect: an error before the
  // player exists is the whole story.
  const effectiveState: MusicState = api.status === "error" && state === "off" ? "failed" : state;

  useMediaSession(url, effectiveState, label, play, pause);

  return (
    <>
      {/* The hidden player: 1x1, off-screen, never display:none. */}
      <div
        ref={mountRef}
        aria-hidden="true"
        style={{
          position: "absolute",
          width: "1px",
          height: "1px",
          left: "-9999px",
          opacity: 0,
          pointerEvents: "none",
        }}
      />
      <MusicButton
        state={effectiveState}
        label={label}
        disabled={false}
        onToggle={() => {
          // The tap is the gesture the policy wants: it asks for
          // playback whatever state the button is in, a refusal
          // included (ADR-049).
          if (effectiveState === "playing") {
            pause();
          } else {
            play();
          }
        }}
      />
    </>
  );
}

/**
 * The media session, where the browser has one.
 *
 * The playback state follows the music, and the handlers are removed
 * with the overlay. There is no track, there is no media session: an
 * account that has chosen nothing must not put a track on the lock
 * screen. The session is left exactly as it was found.
 *
 * The handlers call the backend's play and pause closures, so the
 * lock screen and the media keys work for both backends (ADR-053).
 */
function useMediaSession(url: string, state: MusicState, label: string, play: () => void, pause: () => void) {
  useEffect(() => {
    if (!url) return;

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
  }, [url, state, label, play, pause]);
}

/**
 * The music of the overlay, and the button that says what it is doing.
 *
 * The overlay asks for playback as soon as it is up, unless the
 * account has turned the autoplay off (ADR-049): with it off, the
 * music waits for the button. A refusal is a state, not a fault: the
 * button offers to start the music, and that click is the gesture
 * the browser's policy wants.
 *
 * The backend is the reference's own doing: a YouTube video or
 * playlist (ADR-053) rides the hidden IFrame player, everything else
 * the `<audio>` element. The facade keeps the props, the button and
 * the wording identical, so the overlay never knows which one is
 * playing.
 */
export function FocusMusic({ url, label, autoplay = true }: FocusMusicProps) {
  if (!url) {
    return <MusicButton state="off" label={label} disabled onToggle={() => {}} />;
  }
  if (parseYouTubeUrl(url)) {
    return <FocusMusicYouTube key={url} url={url} label={label} autoplay={autoplay} />;
  }
  return <FocusMusicAudio key={url} url={url} label={label} autoplay={autoplay} />;
}
