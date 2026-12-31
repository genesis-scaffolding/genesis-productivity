/**
 * The browser notification helpers (ADR-054, phase 1).
 *
 * Pure functions where the environment can be passed in, so the
 * trigger arithmetic is unit tested with a fixed clock, the way
 * `lib/focus.ts` is. The trigger:
 *
 * - the end of a focus session, read as the transition of the
 *   running-session poll: a uid that was running and is not any more.
 *
 * The 30-minute milestone trigger was removed on 2026-12-28
 * (t-d4gd9i). Its dedup was only half-durable, so it could re-fire on
 * every reload; the server's ntfy milestones are unaffected.
 *
 * The display itself (the service worker's `showNotification`) is
 * the shared helper below, used by the poll-transition hook and by
 * the eager ender (ADR-061): one display path, two callers. The
 * text mirrors the ntfy builders
 * (`src/genesis/notify/messages.py`).
 */

import { sessionLabel, type FocusSession } from "./focus";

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

/** The notification text of the end of a session. Mirrors `session_finished`. */
export function sessionFinishedNotification(session: FocusSession): {
  title: string;
  body: string;
} {
  return { title: "Focus session finished", body: sessionLabel(session) };
}

/**
 * Show one notification through the service worker.
 *
 * Best-effort: no registration, no permission, no support, no
 * worker: the app works as it did before, it just shows nothing.
 *
 * The eager ender (ADR-061) calls it at the local expiry, the
 * poll-transition hook calls it when a session the client did not
 * end leaves the running list. The failures are swallowed here:
 * the session state is on the server, unaffected.
 */
export async function showFocusNotification(body: { title: string; body: string }): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.showNotification(body.title, { body: body.body });
  } catch {
    // A notification that fails to display is not an error worth
    // surfacing.
  }
}
