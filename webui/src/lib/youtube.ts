/**
 * The minimal shape of Google's IFrame Player API (ADR-053).
 *
 * The API is loaded from `https://www.youtube.com/iframe_api` at
 * runtime, so there is no npm package to type it and no `@types`
 * package to pull in. This is the surface the focus music uses and
 * nothing more: create a player, play it, pause it, set its volume,
 * destroy it, and listen for the three events the state machine
 * needs. The types are declared here, in the leaf layer, so the
 * hook and the component share one declaration.
 */

/** The states the player reports through `onStateChange`. */
export enum YTPlayerState {
  UNSTARTED = -1,
  ENDED = 0,
  PLAYING = 1,
  PAUSED = 2,
  BUFFERING = 3,
  CUED = 5,
}

/** The error codes the player reports through `onError`. */
export enum YTPlayerError {
  /** The video cannot be played: it is embed-blocked or gone. */
  HTML_ERROR = 2,
  /** The video cannot be played as an embed. */
  NOT_EMBEDDABLE = 101,
  /** The video cannot be played in this player. */
  VIDEO_NOT_FOUND = 100,
}

/** The events a `YT.Player` can carry. */
export interface YTPlayerEvent {
  /**
   * The state code on `stateChange`, the error code on `error`. The
   * two enums share the wire shape; the handler knows which one it
   * is reading.
   */
  data: number;
  target: YTPlayer;
}

/** The player the IFrame API creates. */
export interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  setVolume(volume: number): void;
  destroy(): void;
  on(event: "ready", handler: (event: YTPlayerEvent) => void): void;
  on(event: "stateChange", handler: (event: YTPlayerEvent) => void): void;
  on(event: "error", handler: (event: YTPlayerEvent) => void): void;
  onAutoplayBlocked?(): void;
}
/** The shape of the `window.YT` global the API script defines. */
export interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId?: string;
      playlist?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: YTPlayerEvent) => void;
        onStateChange?: (event: YTPlayerEvent) => void;
        onError?: (event: YTPlayerEvent) => void;
        onAutoplayBlocked?: () => void;
      };
    },
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}
