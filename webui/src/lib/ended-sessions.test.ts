import { afterEach, describe, expect, it } from "vitest";

import type { FocusSession } from "./focus";

import {
  clearEndedSessions,
  confirmEnded,
  countdownHasEnded,
  ENDED_SESSIONS_STORAGE_KEY,
  ENDED_SESSIONS_TTL_MS,
  getEndedSessionsSnapshot,
  hasEndedSession,
  markEnded,
  markFailed,
  setEndedSessionsStorage,
  visibleSessions,
  type EndedSessionsStorage,
  type EndedSession,
} from "./ended-sessions";

/**
 * The ledger of the sessions the client ended (ADR-061).
 *
 * The store tests drive it through an in-memory storage surface,
 * so the mirror, the restore and the TTL are pinned without a DOM
 * `localStorage` of their own. The pure helpers take a fixed
 * clock, the way `lib/focus.ts` is tested.
 */

const START = "2026-12-27T11:00:00.000Z";
const DUE = "2026-12-27T11:25:00.000Z";
const BEFORE_DUE = Date.parse("2026-12-27T11:24:59.000Z");
const AT_DUE = Date.parse(DUE);
const AFTER_DUE = Date.parse("2026-12-27T11:25:01.000Z");

function session(overrides: Partial<FocusSession> = {}): FocusSession {
  return {
    uid: "l-1",
    label: "Reading",
    start: START,
    due: DUE,
    mode: "countdown",
    category: "personal",
    task_id: null,
    task_title: null,
    last_milestone_minutes: 0,
    ...overrides,
  };
}

/** An in-memory storage surface, the localStorage shape. */
function memoryStorage(initial: Record<string, string> = {}): EndedSessionsStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function snapshot(): Map<string, EndedSession> {
  return getEndedSessionsSnapshot(() => AT_DUE);
}

afterEach(() => {
  setEndedSessionsStorage(null);
  clearEndedSessions();
});

describe("the detection", () => {
  it("ends a countdown at its due", () => {
    expect(countdownHasEnded(session(), BEFORE_DUE)).toBe(false);
    expect(countdownHasEnded(session(), AT_DUE)).toBe(true);
    expect(countdownHasEnded(session(), AFTER_DUE)).toBe(true);
  });

  it("never ends a countup", () => {
    const countup = session({ mode: "countup", due: null });
    expect(countdownHasEnded(countup, AFTER_DUE)).toBe(false);
  });

  it("never ends a countdown without a due", () => {
    expect(countdownHasEnded(session({ due: null }), AFTER_DUE)).toBe(false);
  });

  it("never ends a countdown with an unparseable due", () => {
    expect(countdownHasEnded(session({ due: "not a time" }), AFTER_DUE)).toBe(false);
  });
});

describe("the effective list", () => {
  const sessions = [session(), session({ uid: "l-2", label: "Writing" })];

  it("hides a pending entry", () => {
    const entries = new Map<string, EndedSession>([
      ["l-1", { uid: "l-1", endedAt: AT_DUE, state: "pending" }],
    ]);
    expect(visibleSessions(sessions, entries).map((entry) => entry.uid)).toEqual(["l-2"]);
  });

  it("shows a failed entry again", () => {
    const entries = new Map<string, EndedSession>([
      ["l-1", { uid: "l-1", endedAt: AT_DUE, state: "failed" }],
    ]);
    expect(visibleSessions(sessions, entries)).toEqual(sessions);
  });

  it("leaves the list alone when the ledger is empty", () => {
    expect(visibleSessions(sessions, new Map())).toEqual(sessions);
  });
});

describe("the store", () => {
  it("marks a session ended as pending", () => {
    markEnded("l-1", AT_DUE);
    expect(snapshot().get("l-1")).toEqual({ uid: "l-1", endedAt: AT_DUE, state: "pending" });
    expect(hasEndedSession("l-1")).toBe(true);
  });

  it("marks a refused stop failed and keeps the entry", () => {
    markEnded("l-1", AT_DUE);
    markFailed("l-1");
    expect(snapshot().get("l-1")?.state).toBe("failed");
    expect(hasEndedSession("l-1")).toBe(true);
  });

  it("does not mark an unknown uid failed", () => {
    markFailed("l-1");
    expect(hasEndedSession("l-1")).toBe(false);
  });

  it("drops the entries the server no longer lists", () => {
    markEnded("l-1", AT_DUE);
    markEnded("l-2", AT_DUE);
    confirmEnded(["l-1"]);
    expect([...snapshot().keys()]).toEqual(["l-1"]);
  });

  it("keeps an entry the server still lists", () => {
    markEnded("l-1", AT_DUE);
    confirmEnded(["l-1"]);
    expect(snapshot().has("l-1")).toBe(true);
  });

  it("clears the store and the mirror", () => {
    const store = memoryStorage();
    setEndedSessionsStorage(store);
    markEnded("l-1", AT_DUE);
    expect(store.getItem(ENDED_SESSIONS_STORAGE_KEY)).not.toBeNull();
    clearEndedSessions();
    expect(snapshot().size).toBe(0);
    expect(store.getItem(ENDED_SESSIONS_STORAGE_KEY)).toBeNull();
  });
});

describe("the mirror", () => {
  it("writes the versioned envelope on change", () => {
    const store = memoryStorage();
    setEndedSessionsStorage(store);
    markEnded("l-1", AT_DUE);
    const parsed = JSON.parse(store.getItem(ENDED_SESSIONS_STORAGE_KEY) ?? "null") as {
      v: number;
      entries: EndedSession[];
    };
    expect(parsed.v).toBe(1);
    expect(parsed.entries).toEqual([{ uid: "l-1", endedAt: AT_DUE, state: "pending" }]);
  });

  it("restores the entries on the next load", () => {
    const store = memoryStorage();
    setEndedSessionsStorage(store);
    markEnded("l-1", AT_DUE);
    markEnded("l-2", AT_DUE);
    markFailed("l-2");
    // A new page load: the same storage surface, a fresh store.
    setEndedSessionsStorage(store);
    expect(snapshot().get("l-1")?.state).toBe("pending");
    expect(snapshot().get("l-2")?.state).toBe("failed");
  });

  it("treats a corrupt mirror as empty", () => {
    setEndedSessionsStorage(memoryStorage({ [ENDED_SESSIONS_STORAGE_KEY]: "{not json" }));
    expect(snapshot().size).toBe(0);
  });

  it("treats a wrong-version mirror as empty", () => {
    setEndedSessionsStorage(
      memoryStorage({
        [ENDED_SESSIONS_STORAGE_KEY]: JSON.stringify({ v: 99, entries: [{ uid: "l-1", endedAt: AT_DUE, state: "pending" }] }),
      }),
    );
    expect(snapshot().size).toBe(0);
  });

  it("drops entries that are not the right shape", () => {
    setEndedSessionsStorage(
      memoryStorage({
        [ENDED_SESSIONS_STORAGE_KEY]: JSON.stringify({
          v: 1,
          entries: [
            { uid: "l-1", endedAt: AT_DUE, state: "pending" },
            { uid: "l-2", endedAt: "soon", state: "pending" },
            { uid: "l-3", endedAt: AT_DUE, state: "mystery" },
          ],
        }),
      }),
    );
    expect([...snapshot().keys()]).toEqual(["l-1"]);
  });

  it("keeps working when storage throws", () => {
    setEndedSessionsStorage({
      getItem: () => {
        throw new Error("private mode");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("private mode");
      },
    });
    expect(() => markEnded("l-1", AT_DUE)).not.toThrow();
    expect(snapshot().has("l-1")).toBe(true);
    expect(() => clearEndedSessions()).not.toThrow();
  });
});

describe("the TTL", () => {
  it("prunes an entry older than the TTL on a read", () => {
    markEnded("l-1", AT_DUE);
    expect(getEndedSessionsSnapshot(() => AT_DUE + ENDED_SESSIONS_TTL_MS).has("l-1")).toBe(true);
    expect(getEndedSessionsSnapshot(() => AT_DUE + ENDED_SESSIONS_TTL_MS + 1).has("l-1")).toBe(false);
  });

  it("keeps an entry inside the TTL", () => {
    markEnded("l-1", AT_DUE);
    expect(getEndedSessionsSnapshot(() => AT_DUE + 60_000).has("l-1")).toBe(true);
  });
});