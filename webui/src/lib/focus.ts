/**
 * The focus clock's arithmetic and the focus page's vocabulary.
 *
 * Pure functions: no React, no provider, no fetch. The clock's
 * numbers are computed here from the server's `start` and `due` and
 * the browser's `now`, so they can be unit tested with a fixed clock.
 */

/** The session categories. The values are the API's wire values. */
export type TimeLogCategory =
  | "work"
  | "learning"
  | "workout"
  | "family"
  | "personal"
  | "housework"
  | "break"
  | "sleep"
  | "play"
  | "other";

/** The session modes. The values are the API's wire values. */
export type TimeLogMode = "countdown" | "countup";

/**
 * The session the clock needs.
 *
 * It is the shape of the API's `ActiveSession`, narrowed to the
 * fields the clock reads. The type lives here, in the leaf layer, so
 * the pure helpers do not depend on the API layer.
 */
export interface FocusSession {
  uid: string;
  label: string;
  start: string;
  due: string | null;
  mode: TimeLogMode;
  category: TimeLogCategory;
  task_id: string | null;
  task_title: string | null;
  last_milestone_minutes: number;
}

/** The countdown turns amber under this many seconds. */
export const WARN_THRESHOLD_SECONDS = 300;

/** A countup that has run this long is a long one. */
export const COUNTUP_LONG_SECONDS = 30 * 60;

/** A countup that has run this long has been forgotten. */
export const COUNTUP_OVERRUN_SECONDS = 60 * 60;

/** The milestone interval of the focus scheduler (30 minutes). */
export const MILESTONE_MINUTES = 30;

/** The category labels. The values are the API's wire values. */
const CATEGORY_LABELS: Record<TimeLogCategory, string> = {
  work: "Work",
  learning: "Learning",
  workout: "Workout",
  family: "Family",
  personal: "Personal",
  housework: "Housework",
  break: "Break",
  sleep: "Sleep",
  play: "Play",
  other: "Other",
};

/** The label of a category. An unknown category is shown as it is. */
export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category as TimeLogCategory] ?? category;
}

/** The categories, in the order the API's enum declares them. */
export const TIME_LOG_CATEGORIES: ReadonlyArray<TimeLogCategory> = [
  "work",
  "learning",
  "workout",
  "family",
  "personal",
  "housework",
  "break",
  "sleep",
  "play",
  "other",
];

/**
 * Render a number of seconds as a clock: `MM:SS`, or `H:MM:SS` when
 * there is an hour in it.
 *
 * The clock never counts up past zero: a countdown that reached its
 * due time reads `0:00`.
 */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/** The seconds between an ISO timestamp and a local timestamp. */
function secondsBetween(iso: string, now: number): number {
  const start = Date.parse(iso);
  if (Number.isNaN(start)) return 0;
  return Math.floor((now - start) / 1000);
}

/** The seconds a session has been running. */
export function elapsedSeconds(session: FocusSession, now: number): number {
  return Math.max(0, secondsBetween(session.start, now));
}

/**
 * The seconds a countdown session has left.
 *
 * Zero when the session has no due time (a countup session) or when
 * the due time has passed.
 */
export function remainingSeconds(session: FocusSession, now: number): number {
  if (!session.due) return 0;
  const due = Date.parse(session.due);
  if (Number.isNaN(due)) return 0;
  return Math.max(0, Math.floor((due - now) / 1000));
}

/**
 * The number the clock shows.
 *
 * The mode decides the direction: a countdown shows the time that is
 * left, a countup the time that has passed.
 */
export function sessionSeconds(session: FocusSession, now: number): number {
  if (session.mode === "countdown") return remainingSeconds(session, now);
  return elapsedSeconds(session, now);
}

/**
 * How much of the reader's attention a session deserves.
 *
 * - `calm`: a session is running and there is nothing to say about it;
 * - `ending`: a countdown is nearly out;
 * - `over`: a countdown has run out;
 * - `long`: a countup has run over half an hour;
 * - `overrun`: a countup has run over an hour.
 *
 * A countup is the reason the last two exist. A countdown announces
 * itself: it has an end and the clock says how near it is. A countup
 * has no end, so nothing says it is still running, and a long one is
 * a thing that was started and forgotten.
 */
export type ClockUrgency = "calm" | "ending" | "over" | "long" | "overrun";

/**
 * The urgency of a session's clock.
 *
 * The countdown is nearly out or over; the countup is long or has
 * been forgotten.
 */
export function clockUrgency(session: FocusSession, now: number): ClockUrgency {
  if (session.mode === "countdown") {
    const remaining = remainingSeconds(session, now);
    if (remaining <= 0) return "over";
    if (remaining <= WARN_THRESHOLD_SECONDS) return "ending";
    return "calm";
  }
  const elapsed = elapsedSeconds(session, now);
  if (elapsed >= COUNTUP_OVERRUN_SECONDS) return "overrun";
  if (elapsed >= COUNTUP_LONG_SECONDS) return "long";
  return "calm";
}

/**
 * The share of a countdown that has passed, from 0 to 1.
 *
 * It is the progress of the bar under the countdown. A countup
 * session has no share: it has no end.
 */
export function countdownProgress(session: FocusSession, now: number): number {
  if (session.mode !== "countdown" || !session.due) return 0;
  const start = Date.parse(session.start);
  const due = Date.parse(session.due);
  if (Number.isNaN(start) || Number.isNaN(due) || due <= start) return 0;
  const elapsed = Math.max(0, now - start);
  return Math.min(1, elapsed / (due - start));
}

/**
 * The minutes until the next milestone notification.
 *
 * The focus scheduler fires one every 30 minutes of a running
 * session. The number is what the session card shows.
 */
export function minutesToNextMilestone(session: FocusSession, now: number): number {
  const elapsedMinutes = elapsedSeconds(session, now) / 60;
  const fired = session.last_milestone_minutes ?? 0;
  const next = Math.max((Math.floor(elapsedMinutes / MILESTONE_MINUTES) + 1) * MILESTONE_MINUTES, fired + MILESTONE_MINUTES);
  return Math.max(0, Math.ceil(next - elapsedMinutes));
}

/** The label of a session: its own, and the task's title when there is one. */
export function sessionLabel(session: FocusSession): string {
  if (session.task_title) return `${session.label} · ${session.task_title}`;
  return session.label;
}

/** The mode of a session, in words. */
export function modeLabel(mode: TimeLogMode): string {
  return mode === "countdown" ? "Countdown" : "Count up";
}

/**
 * The background image of a focus session.
 *
 * The chain is the category's own background, else the default
 * background, else the gradient (ADR-045). The values are the
 * effective values of the configuration document, keyed by their
 * path.
 *
 * The document already resolves the chain, so the category's own
 * value is the whole answer for a known category. The fallback to
 * the default is the safety net for a category the document does not
 * know, and the empty string is the gradient: the last step of the
 * chain.
 */
export function focusBackgroundUrl(values: Record<string, unknown>, category: string): string {
  const own = values[`focus.background_${category}`];
  if (typeof own === "string" && own !== "") return own;
  const fallback = values["focus.background_url"];
  if (typeof fallback === "string" && fallback !== "") return fallback;
  return "";
}

/**
 * One choice of the music catalogue.
 *
 * The shape of the API's `ConfigOption`, declared here because
 * `lib/` is a leaf and may not import the API layer.
 */
export interface MusicChoice {
  value: string;
  label: string;
}

/**
 * The music track of a focus session.
 *
 * The track is a reference, the app's own path or a remote URL, and
 * the label is the name the catalogue gives it.
 */
export interface FocusMusic {
  /** The URL of the track. Empty when the account has chosen none. */
  url: string;
  /** The name of the track. Empty when the account has chosen none. */
  label: string;
}

/**
 * The path of a category's own music field.
 *
 * The document carries one music field per session category, the
 * way it carries one background field per category (ADR-045,
 * ADR-049). The path is spelled here, so the settings page and the
 * focus page name a category's field the same way.
 */
export function focusMusicFieldPath(category: string): string {
  return `focus.music_${category}`;
}

/**
 * The track a focus session plays.
 *
 * The chain is the category's own track, else the default track, else
 * silence (ADR-049). There is no built-in track: an account that has
 * chosen nothing has silence.
 *
 * The document already resolves the chain, so the category's own
 * value is the whole answer for a known category. The fallback to
 * the default is the safety net for a category the document does not
 * know, and the empty string is the silence: the last step of the
 * chain.
 */
export function focusMusicUrl(values: Record<string, unknown>, category: string): string {
  const own = values[focusMusicFieldPath(category)];
  if (typeof own === "string" && own !== "") return own;
  const fallback = values["focus.music_track"];
  if (typeof fallback === "string" && fallback !== "") return fallback;
  return "";
}

/**
 * The music track the fullscreen overlay plays.
 *
 * The account's choice, read from the configuration document the way
 * the background is (ADR-049).
 *
 * A stored value that is not one of the catalogue's tracks keeps its
 * own value as its label: a remote track has no name in the
 * catalogue, and the reference says which one it is.
 */
export function focusMusicTrack(
  values: Record<string, unknown>,
  options: ReadonlyArray<MusicChoice>,
  category: string,
): FocusMusic {
  const url = focusMusicUrl(values, category);
  if (url === "") return { url: "", label: "" };
  const choice = options.find((option) => option.value === url);
  return { url, label: choice ? choice.label : url };
}

/**
 * Whether the music starts by itself when the overlay opens.
 *
 * It does, unless the account has said otherwise (ADR-049): the
 * switch is off when the account wants the button to start the
 * music.
 */
export function focusMusicAutoplay(values: Record<string, unknown>): boolean {
  const value = values["focus.music_autoplay"];
  if (typeof value === "boolean") return value;
  return true;
}

/**
 * A YouTube reference parsed into the embed the hidden player needs
 * (ADR-053).
 *
 * There is no audio-only YouTube API: background music via YouTube
 * is a hidden *video* player, and the embed source is what the
 * player is created with. A single video carries its `videoId`; a
 * playlist carries its `listId`. `fromMusic` only marks that the
 * reference came from `music.youtube.com`, which is normalised to
 * the youtube.com embed: that host cannot be framed and has no embed
 * API of its own.
 */
export interface YouTubeEmbed {
  /** The embed source: https://www.youtube.com/embed/<id> or .../embed/videoseries?list=<id>. */
  src: string;
  /** The video id of a single video. Empty for a playlist. */
  videoId: string;
  /** The playlist id when the reference is a playlist. Empty for a single video. */
  listId: string;
  /** True when the URL came from music.youtube.com (label suffix only). */
  fromMusic: boolean;
}

/** The hosts that carry playable YouTube content. Exact matches only. */
const YOUTUBE_HOSTS: ReadonlySet<string> = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);

/** The hosts whose whole path is the video id: `youtu.be/<id>`. */
const SHORTENER_HOSTS: ReadonlySet<string> = new Set(["youtu.be", "www.youtu.be"]);

/** A YouTube video id: eleven characters of the id alphabet. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** A YouTube playlist id: `PL...` or `OLAK5uy_...`, thirteen to sixty-four characters. */
const PLAYLIST_ID = /^[A-Za-z0-9_-]{13,64}$/;

function videoEmbed(videoId: string, fromMusic: boolean): YouTubeEmbed {
  return {
    src: `https://www.youtube.com/embed/${videoId}`,
    videoId,
    listId: "",
    fromMusic,
  };
}

function playlistEmbed(listId: string, fromMusic: boolean): YouTubeEmbed {
  return {
    src: `https://www.youtube.com/embed/videoseries?list=${listId}`,
    videoId: "",
    listId,
    fromMusic,
  };
}

/**
 * Parse a music reference as a YouTube video or playlist (ADR-053).
 *
 * Returns the embed the hidden player needs, or null when the
 * reference is not a YouTube link the app can play. Null sends the
 * reference down the existing `<audio>` path, so an unsupported
 * `music.youtube.com` browse link lands there, fails the CSP and
 * says "Music failed", which is honest.
 *
 * The rules, in order: the URL must parse and be http(s); the host
 * must be an exact match of a known YouTube host (never a substring
 * match, so `evilyoutube.com` does not match); the path and query
 * must carry a recognisable shape with a valid id. `music.youtube.com`
 * links are normalised to the youtube.com embed.
 */
export function parseYouTubeUrl(url: string): YouTubeEmbed | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;
  const fromMusic = host === "music.youtube.com";

  const segments = parsed.pathname.split("/").filter((segment) => segment !== "");

  if (SHORTENER_HOSTS.has(host)) {
    // youtu.be/<id>: the whole path is the id, the query is ignored.
    const [id] = segments;
    if (!id || !VIDEO_ID.test(id)) return null;
    return videoEmbed(id, fromMusic);
  }

  const [kind, id] = segments;
  if (!kind) return null;

  switch (kind) {
    case "watch": {
      // The query order does not matter: a link that carries a
      // playlist id is a playlist, whether `v` comes first or last;
      // a link that carries only a video id is a video. The extra
      // parameters (`t`, `si`, `feature`) are ignored either way.
      const list = parsed.searchParams.get("list");
      if (list && PLAYLIST_ID.test(list)) return playlistEmbed(list, fromMusic);
      const v = parsed.searchParams.get("v");
      if (v && VIDEO_ID.test(v)) return videoEmbed(v, fromMusic);
      return null;
    }
    case "playlist": {
      const list = parsed.searchParams.get("list");
      if (list && PLAYLIST_ID.test(list)) return playlistEmbed(list, fromMusic);
      return null;
    }
    case "embed": {
      if (id === "videoseries") {
        const list = parsed.searchParams.get("list");
        if (list && PLAYLIST_ID.test(list)) return playlistEmbed(list, fromMusic);
        return null;
      }
      if (id && VIDEO_ID.test(id)) return videoEmbed(id, fromMusic);
      return null;
    }
    case "shorts":
    case "live":
    case "v": {
      if (id && VIDEO_ID.test(id)) return videoEmbed(id, fromMusic);
      return null;
    }
    default:
      // Everything else, including the music.youtube.com browse,
      // channel, search and library links: not playable content.
      return null;
  }
}
