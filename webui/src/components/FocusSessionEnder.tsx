import { useEffect, useRef } from "react";

import { ApiError, apiFetch } from "@/api/client";
import { useStopFocusSession } from "@/api/mutations";
import { useRunningSession } from "@/api/queries";
import type { ActiveSession, FocusSessionStopBody, TimeLogEntryOut } from "@/api/types";
import { useTicker } from "@/hooks/use-ticker";
import {
  confirmEnded,
  countdownHasEnded,
  hasEndedSession,
  markEnded,
  markFailed,
} from "@/lib/ended-sessions";
import { sessionFinishedNotification, showFocusNotification } from "@/lib/notifications";
import { useToast } from "@/providers/toast-provider";

/** The stop answers that mean the session is over, not that it failed. */
const ALREADY_COMPLETED = "Session already completed";
const MODIFIED_CONCURRENTLY = "Session was modified concurrently";

/** The bounded retry of a stop that lost the If-Match race. */
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 250;

/** The mutation's call shape, as the retry uses it. */
type StopMutate = (variables: { uid: string; body?: FocusSessionStopBody }) => Promise<unknown>;

/**
 * The eager end (ADR-061).
 *
 * A component that renders nothing, mounted in the shell next to
 * `FocusNotifications`. On every tick it walks the raw running
 * list and ends each countdown whose due has passed and that the
 * client has not ended yet:
 *
 * 1. `markEnded` puts the session in the ledger: it leaves the
 *    running list at once, before the notification and before the
 *    stop request, so the poll-transition hook skips it.
 * 2. The browser notification fires at the local expiry, without
 *    a poll and without a network round trip.
 * 3. The stop goes out with `completed_at` set to the session's
 *    own `due` (the target, not the browser's now), so the
 *    server's domain rule records the target whatever the
 *    client's clock says.
 *
 * The reconcile runs on every poll: a ledger entry whose session
 * the raw list no longer shows is dropped. The raw list is the
 * only thing that can retire an entry.
 */
export function FocusSessionEnder() {
  const running = useRunningSession();
  const now = useTicker(1_000);
  const stop = useStopFocusSession();
  const toast = useToast();

  const sessions = running.data?.sessions ?? [];

  // The sessions the ender is already stopping. The ledger holds
  // a uid from the moment it is marked, so the next tick skips it
  // there; this set covers the window between the tick that ends
  // the session and the render that carries the effective list.
  const ending = useRef<Set<string>>(new Set());

  // The reconcile: the raw poll is the server's word, and a
  // session it no longer lists is over. Entries for sessions it
  // still lists stay, so the effective list keeps them hidden.
  useEffect(() => {
    if (!running.data) return;
    confirmEnded(running.data.sessions.map((session) => session.uid));
  }, [running.data]);

  async function endSession(session: ActiveSession): Promise<void> {
    try {
      // The ledger first: the session leaves the running list at
      // once, and the poll-transition hook sees the uid in the
      // ledger and skips it.
      markEnded(session.uid);
      void showFocusNotification(sessionFinishedNotification(session));
      await stopWithRetry(session, stop.mutateAsync);
    } catch (error) {
      // A network failure is queued by the mutation and resolves,
      // so it never lands here. Any other refusal means the
      // server answered and the stop did not happen: the session
      // becomes visible again and the detector leaves it alone.
      markFailed(session.uid);
      toast.push(error instanceof Error ? error.message : "The session was not stopped.", "danger");
    } finally {
      ending.current.delete(session.uid);
    }
  }

  useEffect(() => {
    for (const session of sessions) {
      if (ending.current.has(session.uid)) continue;
      if (!countdownHasEnded(session, now)) continue;
      if (hasEndedSession(session.uid)) continue;
      ending.current.add(session.uid);
      void endSession(session);
    }
    // The ender fires once per session, guarded by the ledger and
    // the in-flight set, not by the tick itself. `endSession`
    // closes over the current mutation and toast; the guards make
    // a stale closure harmless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, now]);

  return null;
}

/**
 * The stop, with the If-Match race handled.
 *
 * 200 and 409 "Session already completed" are outcomes: the
 * session is over and its ntfy fired. A 409 "Session was
 * modified concurrently" means another write won the race, and
 * the session may still be running (a milestone write bumps the
 * ETag too), so the session is re-read and the stop retried,
 * bounded: three attempts, 250 ms apart. Any other error
 * propagates: the caller marks the entry failed.
 */
async function stopWithRetry(session: ActiveSession, stop: StopMutate): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      await stop({ uid: session.uid, body: { completed_at: session.due } });
      return;
    } catch (error) {
      if (isAlreadyCompleted(error)) return;
      if (!isModifiedConcurrently(error)) throw error;
      if (attempt === MAX_ATTEMPTS) throw error;
      const current = await readSession(session.uid);
      if (current?.status === "completed") return;
      await delay(RETRY_DELAY_MS);
    }
  }
}

function isAlreadyCompleted(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.message === ALREADY_COMPLETED;
}

function isModifiedConcurrently(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.message === MODIFIED_CONCURRENTLY;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/** Re-read one session after losing the If-Match race. */
async function readSession(uid: string): Promise<TimeLogEntryOut | null> {
  try {
    return await apiFetch<TimeLogEntryOut>(`/productivity/time_log/${encodeURIComponent(uid)}`);
  } catch {
    // The re-read failed too: the retry still carries a fresh
    // ETag when the server answers, and the next poll reconciles.
    return null;
  }
}