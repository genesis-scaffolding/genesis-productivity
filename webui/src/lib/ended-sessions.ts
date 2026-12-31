/**
 * The ledger of the sessions the client ended on its own (ADR-061).
 *
 * A leaf module: no React, no application imports. The ender records
 * a session here when the local clock passes its due, before the
 * browser notification and before the stop request. The running
 * list the UI shows is the server's list minus the ledger's
 * `pending` entries, so the session leaves the running list at
 * once; the next poll reconciles, and a server that still lists
 * the session keeps the entry alive.
 *
 * The store is a module-level `Map` plus a listener set, the shape
 * the outbox store already uses. It is mirrored in `localStorage`
 * so a reload in the middle of an eager end does not resurrect the
 * session at `0:00` and does not fire the notification twice. The
 * mirror is a memory across reloads, not a source of truth: the
 * in-memory map is the truth for the page's lifetime, and the
 * server's poll is the truth beyond it.
 */

import type { FocusSession } from "./focus";

/** The state of a session the client ended. */
export type EndedState = "pending" | "failed";

/** One session the client ended on its own. */
export interface EndedSession {
  /** The session's uid. The key of the record. */
  uid: string;
  /** When the client ended it, in epoch milliseconds (the browser's clock). */
  endedAt: number;
  /** "pending": the stop is in flight or queued. "failed": the server refused it. */
  state: EndedState;
}

/**
 * Whether a countdown has reached its due time.
 *
 * A countup has no due time and never ends on its own; a countdown
 * whose `due` has passed is over, whatever the server has said yet.
 */
export function countdownHasEnded(session: FocusSession, now: number): boolean {
  if (session.mode !== "countdown" || !session.due) return false;
  const due = Date.parse(session.due);
  if (Number.isNaN(due)) return false;
  return now >= due;
}

/**
 * The running list the UI shows: the server's list minus the
 * ledger's `pending` entries.
 *
 * A `failed` entry is visible again: the server refused the stop,
 * so the session comes back (at `0:00`, saying "Time's up") and
 * the user can stop it by hand.
 */
export function visibleSessions<T extends { uid: string }>(
  sessions: readonly T[],
  entries: ReadonlyMap<string, EndedSession>,
): T[] {
  const hidden = new Set<string>();
  for (const entry of entries.values()) {
    if (entry.state === "pending") hidden.add(entry.uid);
  }
  if (hidden.size === 0) return [...sessions];
  return sessions.filter((session) => !hidden.has(session.uid));
}

/** The localStorage key of the ledger mirror. */
export const ENDED_SESSIONS_STORAGE_KEY = "genesis-productivity.focus.ended";

/** The version of the mirror's envelope. A future shape change is detected, not misread. */
const MIRROR_VERSION = 1;

/**
 * How long a ledger entry lives without the server's answer.
 *
 * The same horizon as the persisted query cache's `maxAge`: long
 * enough to cover a reload, an outage and a device that was
 * asleep; short enough that the mirror cannot grow without bound.
 * Session uids are unique and never reused (ADR-016), so a stale
 * entry can never hide a future session.
 */
export const ENDED_SESSIONS_TTL_MS = 24 * 60 * 60 * 1000;

/** The minimal localStorage surface, so the store tests without a DOM. */
export interface EndedSessionsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface MirrorEnvelope {
  v: number;
  entries: EndedSession[];
}

const listeners = new Set<() => void>();
let entries = new Map<string, EndedSession>();
/** The cached snapshot `useSyncExternalStore` reads: rebuilt on every change. */
let snapshot = new Map<string, EndedSession>();
let storageOverride: EndedSessionsStorage | null = null;
let loaded = false;

function notify(): void {
  for (const listener of listeners) listener();
}

function storage(): EndedSessionsStorage | null {
  if (storageOverride) return storageOverride;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Point the store at a storage surface, for tests.
 *
 * The store reloads from the new surface, so a test can drive the
 * mirror with an in-memory map.
 */
export function setEndedSessionsStorage(next: EndedSessionsStorage | null): void {
  storageOverride = next;
  entries = new Map();
  snapshot = new Map();
  loaded = false;
  ensureLoaded();
}

/** Whether one entry has the shape the store writes. */
function isEndedSession(value: unknown): value is EndedSession {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.uid === "string" &&
    typeof entry.endedAt === "number" &&
    (entry.state === "pending" || entry.state === "failed")
  );
}

/** Read the mirror, or nothing when it is missing, corrupt, or unusable. */
function readMirror(): EndedSession[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(ENDED_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return [];
    const envelope = parsed as Partial<MirrorEnvelope>;
    if (envelope.v !== MIRROR_VERSION || !Array.isArray(envelope.entries)) return [];
    return envelope.entries.filter(isEndedSession);
  } catch {
    // A private-mode `SecurityError` or a truncated write: the
    // mirror is treated as empty, the safe direction. The client
    // shows what the server says, and the eager path re-derives
    // the end.
    return [];
  }
}

/** Restore the mirror into the map, once per page load. */
function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  for (const entry of readMirror()) {
    entries.set(entry.uid, entry);
  }
  snapshot = new Map(entries);
}

/** Write the map to the mirror. Storage failures never escape. */
function persist(): void {
  const store = storage();
  if (!store) return;
  try {
    const envelope: MirrorEnvelope = {
      v: MIRROR_VERSION,
      entries: [...entries.values()],
    };
    store.setItem(ENDED_SESSIONS_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // A quota error, or a `SecurityError`: the store keeps working
    // in memory; only the reload case degrades.
  }
}

/** Drop the entries older than the TTL. Returns whether anything changed. */
function pruneExpired(now: number): boolean {
  let changed = false;
  for (const [uid, entry] of entries) {
    if (now - entry.endedAt > ENDED_SESSIONS_TTL_MS) {
      entries.delete(uid);
      changed = true;
    }
  }
  return changed;
}

/** Rebuild the snapshot, persist, and notify. The one way a mutation lands. */
function commit(): void {
  snapshot = new Map(entries);
  persist();
  notify();
}

/**
 * The ledger's snapshot for `useSyncExternalStore`.
 *
 * The pruning pass runs on a read too, so an entry that has outlived
 * its TTL is dropped even when no mutation happens. The prune is
 * idempotent: a second call finds nothing to drop and returns the
 * same snapshot, which is what `useSyncExternalStore` requires.
 */
export function getEndedSessionsSnapshot(now: () => number = Date.now): Map<string, EndedSession> {
  ensureLoaded();
  if (pruneExpired(now())) {
    snapshot = new Map(entries);
    persist();
  }
  return snapshot;
}

/** Subscribe to ledger changes. Returns the unsubscribe. */
export function subscribeEndedSessions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Record that the client ended a session at the local expiry.
 *
 * The entry is `pending`: the stop is in flight or queued, and the
 * session leaves the running list at once. Called synchronously,
 * before the notification and before the stop request, so the
 * poll-transition hook sees the uid in the ledger and skips it.
 */
export function markEnded(uid: string, endedAt: number = Date.now()): void {
  ensureLoaded();
  pruneExpired(endedAt);
  entries.set(uid, { uid, endedAt, state: "pending" });
  commit();
}

/**
 * Mark a session's stop as refused.
 *
 * The session becomes visible again and the detector leaves it
 * alone: the ledger holds the uid in any state, so a refusal
 * cannot become a request loop.
 */
export function markFailed(uid: string): void {
  ensureLoaded();
  const entry = entries.get(uid);
  if (!entry || entry.state === "failed") return;
  entries.set(uid, { ...entry, state: "failed" });
  commit();
}

/**
 * Confirm the server's answer for the ledger.
 *
 * Drops every entry whose session the server no longer lists: the
 * server is the only thing that can retire an entry, and the
 * reconcile runs against the raw poll, never the effective list.
 */
export function confirmEnded(presentUids: Iterable<string>): void {
  ensureLoaded();
  const present = new Set(presentUids);
  let changed = false;
  for (const uid of [...entries.keys()]) {
    if (!present.has(uid)) {
      entries.delete(uid);
      changed = true;
    }
  }
  if (changed) commit();
}

/** Empty the ledger and its mirror. Called on sign-out. */
export function clearEndedSessions(): void {
  entries = new Map();
  snapshot = new Map();
  loaded = true;
  const store = storage();
  if (store) {
    try {
      store.removeItem(ENDED_SESSIONS_STORAGE_KEY);
    } catch {
      // Storage can be unavailable; the in-memory map is empty
      // either way.
    }
  }
  notify();
}

/** Whether the client has ended this uid itself, in any state. */
export function hasEndedSession(uid: string): boolean {
  ensureLoaded();
  return entries.has(uid);
}