/**
 * The browser notification helpers (ADR-054, phase 1).
 *
 * Pure functions where the environment can be passed in, so the
 * trigger arithmetic is unit tested with a fixed clock, the way
 * `lib/focus.ts` is. The two triggers:
 *
 * - the end of a focus session, read as the transition of the
 *   running-session poll: a uid that was running and is not any more;
 * - the 30-minute milestone of a running session, deduped per uid
 *   against the session's `last_milestone_minutes`, the value the
 *   scheduler persists (ADR-028), so a reload does not re-fire a
 *   crossing that already passed.
 *
 * The display itself (the service worker's `showNotification`) lives
 * in the hook; the text mirrors the ntfy builders
 * (`src/genesis/notify/messages.py`).
 */

import { elapsedSeconds, sessionLabel, type FocusSession } from "./focus";

/** The interval between two milestones, in minutes. */
const MILESTONE_MINUTES = 30;

/**
 * The localStorage key of the prompt-once bookkeeping.
 *
 * The browser remembers the permission itself; the flag only stops
 * the app from asking again.
 */
export const PROMPT_FLAG_KEY = "genesis-productivity.notifications.prompted";

/** The permission state the app reads, in the app's own words. */
export type NotificationPermissionState = "unsupported" | "default" | "granted" | "denied";

/**
 * The feature detection of the in-page Notification API.
 *
 * The `Notification` interface exists only where the browser
 * supports it, and on iPhone only inside a Home Screen web app: a
 * Safari tab does not expose it at all (ADR-054). The display path
 * is the service worker's `showNotification`, so the registration's
 * support is part of the detection too.
 *
 * The environment is passed in, so the branches are testable with a
 * stubbed `Notification`.
 */
export function notificationSupport(env: {
  hasNotificationApi: boolean;
  hasServiceWorker: boolean;
}): NotificationPermissionState {
  if (!env.hasNotificationApi || !env.hasServiceWorker) return "unsupported";
  return "default";
}

/**
 * Read the live permission state of the page.
 *
 * `"unsupported"` when the API is not there; otherwise the browser's
 * own answer.
 */
export function readPermissionState(env: {
  hasNotificationApi: boolean;
  hasServiceWorker: boolean;
}): NotificationPermissionState {
  if (!env.hasNotificationApi || !env.hasServiceWorker) return "unsupported";
  return readLivePermission();
}

/** The browser's live permission. Throws nowhere: it reads a property. */
function readLivePermission(): NotificationPermissionState {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission as NotificationPermissionState;
}

/**
 * The permission the app acts on, from the live state and the
 * bookkeeping.
 *
 * - `unsupported`: the API is not there; nothing can be asked.
 * - `granted` / `denied`: the browser already answered; the app
 *   never asks again and the flag is only a record.
 * - `default` with the flag set: the app asked once already (and the
 *   prompt was closed or answered elsewhere); it does not ask twice.
 * - `default` without the flag: the one moment the app may ask.
 */
export function shouldPromptNow(
  state: NotificationPermissionState,
  storage: PromptStorage | null,
): boolean {
  if (state !== "default") return false;
  return !hasPrompted(storage);
}

/** A minimal localStorage surface, so the helpers test without a DOM. */
export interface PromptStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The browser's localStorage, when it is usable. */
export function defaultPromptStorage(): PromptStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** True when the app has asked for permission at least once. */
export function hasPrompted(storage: PromptStorage | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(PROMPT_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

/** Record that the app has asked for permission. */
export function markPrompted(storage: PromptStorage | null): void {
  if (!storage) return;
  try {
    storage.setItem(PROMPT_FLAG_KEY, "1");
  } catch {
    // Storage can be unavailable; the browser's own permission
    // state still governs, the flag only stops the app asking twice.
  }
}

/**
 * The sessions that ended between two polls.
 *
 * A session that was in the running list and is not in it any more
 * has ended: the countdown hit its due and the scheduler stopped it
 * server-side (ADR-029), or it was stopped from another device or
 * the CLI. The first poll has no "before": the page just loaded and
 * nothing ended.
 */
export function endedSessions(
  previousUids: ReadonlySet<string>,
  currentUids: ReadonlySet<string>,
): string[] {
  const ended: string[] = [];
  for (const uid of previousUids) {
    if (!currentUids.has(uid)) ended.push(uid);
  }
  return ended;
}

/**
 * The milestone crossing of a running session, if one just happened.
 *
 * The elapsed time is compared against the crossings the server has
 * already recorded (`last_milestone_minutes`, ADR-028). A crossing
 * fires when the elapsed minutes reach the next multiple of thirty
 * that the server has not recorded yet. The highest crossing is
 * returned, so the caller's dedup state moves to it in one step: a
 * session that ran past several crossings while the page was closed
 * fires one reminder for the newest one, not a burst of them.
 *
 * Returns null when there is no new crossing.
 */
export function crossedMilestoneMinutes(
  session: FocusSession,
  now: number,
): number | null {
  const elapsedMinutes = Math.floor(elapsedSeconds(session, now) / 60);
  const fired = session.last_milestone_minutes ?? 0;
  const highestCrossing = Math.floor(elapsedMinutes / MILESTONE_MINUTES) * MILESTONE_MINUTES;
  if (highestCrossing <= fired) return null;
  return highestCrossing;
}

/** The notification text of the end of a session. Mirrors `session_finished`. */
export function sessionFinishedNotification(session: FocusSession): {
  title: string;
  body: string;
} {
  return { title: "Focus session finished", body: sessionLabel(session) };
}

/** The notification text of a milestone. Mirrors `session_milestone`. */
export function sessionMilestoneNotification(
  session: FocusSession,
  minutes: number,
): { title: string; body: string } {
  return { title: "Focus milestone", body: `${sessionLabel(session)} · ${minutes} min` };
}
