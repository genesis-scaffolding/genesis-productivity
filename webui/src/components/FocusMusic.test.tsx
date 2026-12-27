import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetLoaderForTests } from "@/hooks/use-youtube-player-api";
import type { YTNamespace, YTPlayer, YTPlayerEvent } from "@/lib/youtube";

import { FocusMusic } from "./FocusMusic";

/**
 * The music of the fullscreen focus overlay (ADR-049, ADR-053).
 *
 * Two backends, one button: an `<audio>` element for the app's own
 * tracks, and a hidden YouTube player for a YouTube reference. The
 * tests stub the IFrame Player API (`window.YT`), the same way the
 * browser would hand it over: a player that records its options,
 * fires the events the tests choose, and is destroyed on unmount.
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

/** The players the stubbed API created, newest last. */
let createdPlayers: StubPlayer[];

/** A player the stubbed API hands to the component. */
class StubPlayer implements YTPlayer {
  readonly options: { videoId?: string; playlist?: string; playerVars?: Record<string, string | number> };
  readonly mount: HTMLElement | string;
  destroyed = false;
  played = 0;
  pausedCalls = 0;
  volume: number | undefined;
  private readonly handlers = new Map<string, (event: YTPlayerEvent) => void>();
  private autoplayBlockedHandler: (() => void) | undefined;

  constructor(
    mount: HTMLElement | string,
    options: { videoId?: string; playlist?: string; playerVars?: Record<string, string | number>; events?: Record<string, unknown> },
  ) {
    this.mount = mount;
    this.options = { videoId: options.videoId, playlist: options.playlist, playerVars: options.playerVars };
    const events = options.events ?? {};
    for (const [name, handler] of Object.entries(events)) {
      if (name === "onAutoplayBlocked") {
        this.autoplayBlockedHandler = handler as () => void;
      } else {
        this.handlers.set(name, handler as (event: YTPlayerEvent) => void);
      }
    }
    // The real API fires `ready` asynchronously; the stub fires it on
    // the next tick so the component's onReady wiring is exercised.
    queueMicrotask(() => this.handlers.get("onReady")?.({ data: -1, target: this }));
  }

  playVideo() {
    this.played += 1;
  }

  pauseVideo() {
    this.pausedCalls += 1;
  }

  setVolume(volume: number) {
    this.volume = volume;
  }

  destroy() {
    this.destroyed = true;
  }

  on(event: string, handler: (event: YTPlayerEvent) => void) {
    this.handlers.set(event, handler);
  }

  /** The test fires the state change. */
  fireStateChange(data: number) {
    // The real API's event name is `stateChange`, but the events are
    // handed over through the constructor's `events` map under their
    // `on*` names; the stub registers them as given.
    this.handlers.get("onStateChange")?.({ data, target: this });
  }

  /** The test fires the error. */
  fireError(data: number) {
    this.handlers.get("onError")?.({ data, target: this });
  }

  /** The test fires the autoplay refusal. */
  fireAutoplayBlocked() {
    this.autoplayBlockedHandler?.();
  }
}

function installYouTubeApi() {
  createdPlayers = [];
  const yt: YTNamespace = {
    Player: class extends StubPlayer {
      constructor(mount: HTMLElement | string, options: ConstructorParameters<YTNamespace["Player"]>[1]) {
        super(mount, options);
        createdPlayers.push(this);
      }
    } as unknown as YTNamespace["Player"],
  };
  vi.stubGlobal("YT", yt);
  // The hook reads `window.YT` directly.
  Object.defineProperty(window, "YT", { configurable: true, writable: true, value: yt });
  resetLoaderForTests();
}

function uninstallYouTubeApi() {
  delete (window as { YT?: YTNamespace }).YT;
  resetLoaderForTests();
}

beforeEach(() => {
  installAudio();
});

afterEach(() => {
  vi.unstubAllGlobals();
  uninstallYouTubeApi();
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

/**
 * The YouTube backend (ADR-053).
 *
 * The `window.YT` global is stubbed: the player is created with the
 * embed's id and the player variables, driven by the events the
 * tests fire, and destroyed on unmount.
 */
describe("the focus music on YouTube", () => {
  const VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const PLAYLIST = "https://www.youtube.com/playlist?list=PLtestplaylist01";

  it("creates the player with the video id and the player variables", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    const player = createdPlayers[0]!;
    expect(player.options.videoId).toBe("dQw4w9WgXcQ");
    expect(player.options.playlist).toBeUndefined();
    expect(player.options.playerVars).toMatchObject({ autoplay: 1, controls: 0, playsinline: 1 });
  });

  it("creates the player with the playlist for a playlist link", async () => {
    installYouTubeApi();
    render(<FocusMusic url={PLAYLIST} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    const player = createdPlayers[0]!;
    expect(player.options.videoId).toBeUndefined();
    expect(player.options.playlist).toBe("PLtestplaylist01");
    expect(player.options.playerVars).toMatchObject({ loop: 1 });
  });

  it("plays at half volume on ready", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers[0]?.volume).toBe(50));
  });

  it("asks for autoplay when the switch is on, and not when it is off", async () => {
    installYouTubeApi();
    const { rerender } = render(<FocusMusic url={VIDEO} label="Lofi" autoplay={false} />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    expect(createdPlayers[0]?.played).toBe(0);

    rerender(<FocusMusic url={VIDEO} label="Lofi" autoplay />);
    // The player is not recreated for the prop: the autoplay decision
    // was made at creation. A second mount of the same url is a new
    // player, which is what the key on the facade guarantees.
    expect(createdPlayers).toHaveLength(1);
  });

  it("shows the tap when the player reports the autoplay blocked", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    createdPlayers[0]!.fireAutoplayBlocked();

    expect(await screen.findByLabelText("Tap for music")).toBeInTheDocument();
  });

  it("shows the music on when the player plays", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    createdPlayers[0]!.fireStateChange(1);

    expect(await screen.findByLabelText("Music on")).toBeInTheDocument();
  });

  it("shows the music off when the player pauses", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    createdPlayers[0]!.fireStateChange(1);
    createdPlayers[0]!.fireStateChange(2);

    expect(await screen.findByLabelText("Music off")).toBeInTheDocument();
  });

  it("re-plays a single video when it ends", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    const played = createdPlayers[0]!.played;
    createdPlayers[0]!.fireStateChange(0);

    await waitFor(() => expect(createdPlayers[0]!.played).toBe(played + 1));
  });

  it("shows the failure when the player errors", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    createdPlayers[0]!.fireError(101);

    expect(await screen.findByLabelText("Music failed")).toBeInTheDocument();
  });

  it("destroys the player on unmount", async () => {
    installYouTubeApi();
    const { unmount } = render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    unmount();

    expect(createdPlayers[0]!.destroyed).toBe(true);
  });

  it("mounts the player off-screen, never display:none", async () => {
    installYouTubeApi();
    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    const mount = createdPlayers[0]!.mount as HTMLElement;
    expect(mount.style.position).toBe("absolute");
    expect(mount.style.width).toBe("1px");
    expect(mount.style.height).toBe("1px");
    expect(mount.style.left).toBe("-9999px");
    expect(mount.style.display).not.toBe("none");
  });

  it("keeps the media session in step with the player", async () => {
    installYouTubeApi();
    const handlers = new Map<string, (() => void) | null>();
    const session = {
      metadata: null as MediaMetadata | null,
      playbackState: "none" as MediaSessionPlaybackState,
      setActionHandler: vi.fn((action: string, handler: (() => void) | null) => {
        handlers.set(action, handler);
      }),
    };
    vi.stubGlobal("navigator", { mediaSession: session });

    render(<FocusMusic url={VIDEO} label="Lofi" />);

    await waitFor(() => expect(createdPlayers).toHaveLength(1));
    createdPlayers[0]!.fireStateChange(1);
    await waitFor(() => expect(session.playbackState).toBe("playing"));

    // The media keys are wired to the player.
    handlers.get("pause")?.();
    await waitFor(() => expect(createdPlayers[0]!.pausedCalls).toBe(1));
    await waitFor(() => expect(session.playbackState).toBe("paused"));
  });
});
