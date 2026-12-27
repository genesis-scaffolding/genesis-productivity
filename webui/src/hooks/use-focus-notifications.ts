import { useEffect, useMemo, useRef } from "react";

import { useTicker } from "./use-ticker";
import {
  crossedMilestoneMinutes,
  endedSessions,
  sessionFinishedNotification,
  sessionMilestoneNotification,
} from "@/lib/notifications";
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
 * The two triggers:
 *
 * - the end of a session, when a uid leaves the running list while
 *   the app is open (the countdown hitting zero, stopped by the
 *   server's scheduler, or a stop from any device);
 * - the 30-minute milestone, once per uid per crossing, computed
 *   against the session's `last_milestone_minutes` so a reload does
 *   not re-fire a crossing the server already recorded (ADR-028).
 *
 * The display goes through the service worker registration's
 * `showNotification`: the one path that works on iPhone (inside the
 * installed PWA) and desktop alike. The text mirrors the ntfy
 * builders (`src/genesis/notify/messages.py`).
 */
export function useFocusNotifications(sessions: FocusSession[]): void {
  const now = useTicker(1_000);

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
  // The crossings each uid has already been reminded of, keyed on
  // uid. The server's `last_milestone_minutes` is the durable half
  // of the dedup; this ref is the live one, so the same crossing is
  // not fired twice between two polls.
  const firedCrossings = useRef<Map<string, number>>(new Map());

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
      firedCrossings.current.delete(uid);
      if (!session) continue;
      void showNotification(sessionFinishedNotification(session));
    }
  }, [uids, stableSessions]);

  useEffect(() => {
    const lead = stableSessions[0];
    if (!lead) return;
    const crossing = crossedMilestoneMinutes(lead, now);
    if (crossing === null) return;
    const fired = firedCrossings.current.get(lead.uid) ?? 0;
    if (crossing <= fired) return;
    firedCrossings.current.set(lead.uid, crossing);
    void showNotification(sessionMilestoneNotification(lead, crossing));
  }, [now, stableSessions]);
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
