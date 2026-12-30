import type { QueryClient } from "@tanstack/react-query";

import { ApiError, apiFetch, apiSend, NetworkError } from "./client";
import { queryKeys } from "./keys";
import type { TaskOut, TimeLogEntryOut } from "./types";
import { outboxStore, type OutboxItem, type OutboxKind } from "@/lib/outbox-store";

/**
 * The replay engine (ADR-060 D3, D5).
 *
 * It drains the outbox from the page, one item at a time, through
 * `apiSend`, so a replay carries the session cookie and passes
 * the CSRF check exactly like an online write. The worker and
 * the engine never talk to each other.
 *
 * The pass is re-entrancy guarded: the engine never runs two
 * passes at once. An item is ready when every `depends_on` id
 * has left the store (landed, dropped, or permanently failed);
 * a dependency that was dropped or permanently failed fails its
 * dependents, because their premise is gone. A retryable failure
 * blocks the item and its dependents but not unrelated items.
 */

export interface OutboxEngine {
  /** One drain pass. Never runs concurrently with itself. */
  drain(): Promise<void>;
  /** Schedule a pass shortly, coalescing a burst of enqueues. */
  scheduleDrain(): void;
  /** Stop the tick and the listeners. */
  stop(): void;
}

/** The outcome of one send, classified from the fetch result. */
type Outcome =
  | { type: "landed"; data: unknown }
  | { type: "retry"; message: string }
  | { type: "park"; message: string }
  | { type: "drop"; message: string }
  | { type: "park-all"; message: string };

const ALREADY_COMPLETED = "Session already completed";
const MODIFIED_CONCURRENTLY = "Session was modified concurrently";

/**
 * The backoff after `attempts` failures: `min(2s * 2^(n-1),
 * 5min)`, with jitter in [-0.2, +0.2] so a fleet of tabs does
 * not retry in lockstep.
 */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const base = Math.min(2_000 * 2 ** Math.max(0, attempts - 1), 5 * 60 * 1000);
  return base * (1 + (random() * 2 - 1) * 0.2);
}

function isAlreadyCompleted(error: ApiError): boolean {
  return error.status === 409 && error.message === ALREADY_COMPLETED;
}

function isModifiedConcurrently(error: ApiError): boolean {
  return error.status === 409 && error.message === MODIFIED_CONCURRENTLY;
}

/**
 * Send one item. The request is built from the kind and the
 * payload: the payload is the exact body the mutation would
 * have sent, plus the routing fields (`uid` for the patches
 * and stops).
 */
async function sendItem(item: OutboxItem): Promise<unknown> {
  switch (item.kind) {
    case "patch_task": {
      const { uid, ...body } = item.payload as { uid: string } & Record<string, unknown>;
      return apiSend<TaskOut>(`/productivity/tasks/${encodeURIComponent(uid)}`, "PATCH", body);
    }
    case "stop_session": {
      const { uid, ...body } = item.payload as { uid: string } & Record<string, unknown>;
      return apiSend<TimeLogEntryOut>(`/productivity/time_log/${encodeURIComponent(uid)}/stop`, "POST", body);
    }
    case "create_task":
      return apiSend<TaskOut>("/productivity/tasks", "POST", item.payload);
    case "start_session":
      return apiSend<TimeLogEntryOut>("/productivity/time_log", "POST", item.payload);
  }
}

/** The query keys a landed write invalidates, per kind (plan 4.5). */
function invalidateFor(item: OutboxItem, queryClient: QueryClient): void {
  const invalidate = (key: readonly unknown[]) => {
    void queryClient.invalidateQueries({ queryKey: key });
  };
  switch (item.kind) {
    case "patch_task": {
      const { uid, ...body } = item.payload as { uid: string } & Record<string, unknown>;
      invalidate(queryKeys.tasks.listPrefix);
      invalidate(queryKeys.tasks.detail(uid));
      if (body.tags !== undefined) invalidate(queryKeys.tasks.tags);
      if (body.status !== undefined) invalidate(queryKeys.activity.task(uid));
      if (body.scheduled_start !== undefined) invalidate(queryKeys.events.all);
      break;
    }
    case "create_task": {
      const body = item.payload as Record<string, unknown>;
      invalidate(queryKeys.tasks.listPrefix);
      if (item.client_uid) invalidate(queryKeys.tasks.detail(item.client_uid));
      if (body.tags !== undefined) invalidate(queryKeys.tasks.tags);
      if (body.scheduled_start !== undefined && body.scheduled_start !== null) {
        invalidate(queryKeys.events.all);
      }
      break;
    }
    case "start_session": {
      const body = item.payload as Record<string, unknown>;
      invalidate(queryKeys.timeLog.all);
      invalidate(queryKeys.timeLog.active);
      if (typeof body.task_id === "string") invalidate(queryKeys.activity.task(body.task_id));
      break;
    }
    case "stop_session": {
      invalidate(queryKeys.timeLog.all);
      invalidate(queryKeys.timeLog.active);
      invalidate(queryKeys.statistics.all);
      break;
    }
  }
}

export function createOutboxEngine(
  queryClient: QueryClient,
  store: typeof outboxStore = outboxStore,
  now: () => number = Date.now,
  random: () => number = Math.random,
): OutboxEngine {
  let draining = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let offline = false;

  async function classify(item: OutboxItem): Promise<Outcome> {
    try {
      const data = await sendItem(item);
      return { type: "landed", data };
    } catch (error) {
      if (error instanceof NetworkError) {
        return { type: "retry", message: "network failure" };
      }
      if (!(error instanceof ApiError)) {
        return { type: "retry", message: error instanceof Error ? error.message : "unknown failure" };
      }
      if (error.status === 401) {
        // The session cookie expired. Park the whole outbox and
        // ask for a re-login; nothing is discarded.
        return { type: "park-all", message: error.message };
      }
      if (error.status === 404) {
        return { type: "drop", message: error.message };
      }
      if (isAlreadyCompleted(error)) {
        // The desired end state is already reached: success.
        return { type: "landed", data: undefined };
      }
      if (isModifiedConcurrently(error)) {
        // Re-read the resource and decide: drop when the desired
        // state is reached, else re-queue against the fresh state.
        if (item.kind === "stop_session") {
          const { uid } = item.payload as { uid: string };
          try {
            const current = await apiFetch<TimeLogEntryOut>(`/productivity/time_log/${encodeURIComponent(uid)}`);
            if (current.status === "completed") {
              return { type: "landed", data: current };
            }
          } catch {
            // The re-read failed too; retry the stop with backoff.
          }
        }
        return { type: "retry", message: error.message };
      }
      if (error.status === 409 || error.status === 403 || error.status < 500) {
        // A semantic conflict, a CSRF refusal, or a body the
        // server refused: park with the message, do not retry.
        return { type: "park", message: error.message };
      }
      return { type: "retry", message: error.message };
    }
  }

  async function drain(): Promise<void> {
    if (draining) return;
    draining = true;
    try {
      const blocked = new Set<string>();
      // One item per iteration, re-listing each time: a landed
      // dependency frees its dependents within the same pass, and
      // the queue is always read fresh.
      for (;;) {
        const items = await store.list();
        const present = new Set(items.map((item) => item.id));
        const item = items.find(
          (candidate) =>
            !candidate.parked &&
            (candidate.next_attempt === null || candidate.next_attempt <= now()) &&
            !candidate.depends_on.some((dep) => present.has(dep)),
        );
        if (!item) break;
        // A dependency that failed this pass fails its dependents:
        // their premise is gone, and the item is parked with the
        // reason rather than retried forever.
        if (item.depends_on.some((dep) => blocked.has(dep))) {
          await store.update({ ...item, parked: true, last_error: "dependency failed" });
          blocked.add(item.id);
          continue;
        }
        const outcome = await classify(item);
        switch (outcome.type) {
          case "landed":
            await store.remove(item.id);
            invalidateFor(item, queryClient);
            break;
          case "retry": {
            const attempts = item.attempts + 1;
            await store.update({
              ...item,
              attempts,
              last_error: outcome.message,
              next_attempt: now() + backoffMs(attempts, random),
            });
            blocked.add(item.id);
            break;
          }
          case "park":
            await store.update({ ...item, parked: true, last_error: outcome.message });
            blocked.add(item.id);
            break;
          case "drop":
            await store.remove(item.id);
            blocked.add(item.id);
            break;
          case "park-all":
            // A 401 parks the whole outbox: stop the pass, discard
            // nothing, and wait for the re-login.
            return;
        }
      }
    } finally {
      draining = false;
    }
  }

  function scheduleDrain(): void {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      debounce = null;
      void drain();
    }, 1000);
  }

  function onOnline(): void {
    offline = false;
    void drain();
  }

  function onOffline(): void {
    offline = true;
  }

  // The tick runs while the outbox is not empty; the pass itself
  // is a no-op on an empty store, so the tick is unconditional.
  timer = setInterval(() => {
    if (!offline) void drain();
  }, 30_000);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);

  return {
    drain,
    scheduleDrain,
    stop() {
      if (timer) clearInterval(timer);
      if (debounce) clearTimeout(debounce);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    },
  };
}

export type { OutboxKind, OutboxItem };