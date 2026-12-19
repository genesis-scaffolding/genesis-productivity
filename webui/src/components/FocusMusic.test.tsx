import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FocusMusic } from "./FocusMusic";

/**
 * The music of the fullscreen focus overlay (ADR-049).
 *
 * The component owns the audio element, so the music plays for
 * exactly as long as the overlay is up: the mount starts it, the
 * unmount stops it.
 *
 * jsdom does not implement `HTMLMediaElement.play()`, so the tests
 * stub it: a resolved promise for the playing path, a rejected one
 * for the refused path. The refusal is the browser's autoplay policy
 * saying that the playback needs a gesture.
 */

/** The promise the stubbed `play()` hands back. */
let playResult: Promise<void> | undefined;

/** Whether the element was paused. */
let paused: boolean;

/** The `play()` calls the component made. */
let plays: number;

function installAudio() {
  paused = false;
  plays = 0;
  playResult = undefined;
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    writable: true,
    value: vi.fn(() => {
      plays += 1;
      return playResult ?? Promise.resolve();
    }),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    writable: true,
    value: vi.fn(() => {
      paused = true;
    }),
  });
}

beforeEach(() => {
  installAudio();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the focus music", () => {
  it("renders the element with the track and the loop", () => {
    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    const audio = document.querySelector("audio");
    expect(audio).not.toBeNull();
    expect(audio?.getAttribute("src")).toBe("/music/night-hum.mp3");
    expect(audio?.loop).toBe(true);
  });

  it("plays on mount, at half volume", async () => {
    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    await waitFor(() => expect(plays).toBe(1));
    const audio = document.querySelector("audio") as HTMLAudioElement;
    expect(audio.volume).toBe(0.5);
    expect(await screen.findByLabelText("Music on")).toBeInTheDocument();
  });

  it("stops on unmount", async () => {
    const { unmount } = render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    await waitFor(() => expect(plays).toBe(1));
    unmount();

    expect(paused).toBe(true);
  });

  /**
   * The autoplay switch.
   *
   * With it off, the overlay asks for nothing: the element is there,
   * the button is there, and the music waits for the tap (ADR-049).
   */
  it("does not play on mount when the autoplay is off", async () => {
    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" autoplay={false} />);

    await waitFor(() => expect(screen.getByLabelText("Music off")).toBeInTheDocument());
    expect(plays).toBe(0);
    expect(document.querySelector("audio")).not.toBeNull();
  });

  it("plays on the tap when the autoplay is off", async () => {
    const user = userEvent.setup();
    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" autoplay={false} />);

    await user.click(screen.getByLabelText("Music off"));

    await waitFor(() => expect(plays).toBe(1));
    expect(await screen.findByLabelText("Music on")).toBeInTheDocument();
  });

  it("offers a tap when the browser refuses the playback", async () => {
    const refusal = new Error("refused");
    refusal.name = "NotAllowedError";
    playResult = Promise.reject(refusal);

    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    expect(await screen.findByLabelText("Tap for music")).toBeInTheDocument();
  });

  it("plays on the tap after a refusal", async () => {
    const user = userEvent.setup();
    const refusal = new Error("refused");
    refusal.name = "NotAllowedError";
    playResult = Promise.reject(refusal);

    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    const button = await screen.findByLabelText("Tap for music");
    playResult = Promise.resolve();
    await user.click(button);

    await waitFor(() => expect(plays).toBe(2));
    expect(await screen.findByLabelText("Music on")).toBeInTheDocument();
  });

  it("is off and quiet when the account has chosen no track", () => {
    render(<FocusMusic url="" label="" />);

    const button = screen.getByLabelText("Music off");
    expect(button).toBeDisabled();
    expect(plays).toBe(0);
  });

  it("leaves the media session alone when there is no track", async () => {
    const session = {
      metadata: null as MediaMetadata | null,
      playbackState: "none" as MediaSessionPlaybackState,
      setActionHandler: vi.fn(),
    };
    vi.stubGlobal("navigator", { mediaSession: session });

    render(<FocusMusic url="" label="" />);

    await waitFor(() => expect(screen.getByLabelText("Music off")).toBeInTheDocument());

    // No track, no track on the lock screen: the media session is
    // exactly as the browser left it.
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
    expect(session.setActionHandler).not.toHaveBeenCalled();
  });

  it("does not show a failure when a deliberate pause aborts the playback", async () => {
    const aborted = new Error("aborted");
    aborted.name = "AbortError";
    playResult = Promise.reject(aborted);

    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    // The browser's answer when a pause interrupts a pending play is
    // not a failure: the button says the music is off.
    expect(await screen.findByLabelText("Music off")).toBeInTheDocument();
    expect(screen.queryByLabelText("Music failed")).toBeNull();
  });

  it("keeps the media session's playback state in step with the element", async () => {
    const handlers = new Map<string, (() => void) | null>();
    const session = {
      metadata: null as MediaMetadata | null,
      playbackState: "none" as MediaSessionPlaybackState,
      setActionHandler: vi.fn((action: string, handler: (() => void) | null) => {
        handlers.set(action, handler);
      }),
    };
    vi.stubGlobal("navigator", { mediaSession: session });

    render(<FocusMusic url="/music/night-hum.mp3" label="Night Hum" />);

    await waitFor(() => expect(session.playbackState).toBe("playing"));

    // The media keys are wired to the element.
    handlers.get("pause")?.();
    await waitFor(() => expect(session.playbackState).toBe("paused"));
  });
});
