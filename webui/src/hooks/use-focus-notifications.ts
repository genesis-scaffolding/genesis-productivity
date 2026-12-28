import { useEffect, useMemo, useRef } from "react";

import { endedSessions, sessionFinishedNotification } from "@/lib/notifications";
import type { FocusSession } from "@/lib/focus";

/**
 * The browser notifications of the focus sessions (ADR-054).
 *
 * Mounted in the shell, where the running-session poll runs. The
 * poll is passed in as the running sessions, not read here: the
 * hooks layer reads no provider and imports nothing but the leaf
 * layer, so the query stays in the api layer and the composition
 * layer (the shell) hands the data over.
 *
 * The trigger:
 *
 * - the end of a session, when a uid leaves the running list while
 *   the app is open (the countdown hitting zero, stopped by the
 *   server's scheduler, or a stop from any device).
 *
 * The 30-minute milestone notification was removed on 2026-12-28
 * (t-d4gd9i): its dedup was only half-durable (the client's crossing
 * bookkeeping resets on reload, and the client never writes the
 * crossing back), so it could re-fire on every reload. The server's
 * ntfy milestone notifications are unaffected.
 *
 * The display goes through the service worker registration's
 * `showNotification`: the one path that works on iPhone (inside the
 * installed PWA) and desktop alike. The text mirrors the ntfy
 * builders (`src/genesis/notify/messages.py`).
 */
export function useFocusNotifications(sessions: FocusSession[]): void {
  const stableSessions = useMemo(() => sessions, [sessions]);
  const uids = useMemo(
    () => stableSessions.map((session) => session.uid).join("|"),
    [stableSessions],
  );

  // The uids of the previous poll, as a set. A ref, not state: the
  // transition is read once per poll and never re-rendered for.
  const seenUids = useRef<Set<string> | null>(null);
  // The labels of the sessions that were running, so an ended
  // session's notification carries its own label and not the empty
  // one of the poll that no longer has it.
  const seenLabels = useRef<Map<string, FocusSession>>(new Map());

  useEffect(() => {
    const current = new Set(uids.split("|").filter((uid) => uid !== ""));
    const before = seenUids.current;
    seenUids.current = current;
    for (const session of stableSessions) {
      seenLabels.current.set(session.uid, session);
    }
    // The first poll has no "before": the page just loaded and
    // nothing ended.
    if (!before) return;

    const ended = endedSessions(before, current);
    for (const uid of ended) {
      const session = seenLabels.current.get(uid);
      seenLabels.current.delete(uid);
      if (!session) continue;
      void showNotification(sessionFinishedNotification(session));
    }
  }, [uids, stableSessions]);
}

/**
 * Show one notification through the service worker.
 *
 * Best-effort: no registration, no permission, no support, no
 * worker: the app works as it did before, it just shows nothing.
 */
async function showNotification(body: { title: string; body: string }): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.showNotification(body.title, { body: body.body });
  } catch {
    // A notification that fails to display is not an error worth
    // surfacing: the session state is on the server, unaffected.
  }
}
