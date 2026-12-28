import { describe, expect, it } from "vitest";

import type { FocusSession } from "./focus";

import {
  endedSessions,
  hasPrompted,
  markPrompted,
  notificationSupport,
  PROMPT_FLAG_KEY,
  sessionFinishedNotification,
  shouldPromptNow,
  type PromptStorage,
} from "./notifications";

/**
 * The notification helpers (ADR-054, phase 1).
 *
 * A fixed clock: the times are exact, so the crossings are pinned.
 */

function session(overrides: Partial<FocusSession> = {}): FocusSession {
  return {
    uid: "l-1",
    label: "Reading",
    start: "2026-12-27T11:00:00.000Z",
    due: null,
    mode: "countup",
    category: "personal",
    task_id: null,
    task_title: null,
    last_milestone_minutes: 0,
    ...overrides,
  };
}

/** A minimal in-memory storage, the localStorage surface. */
function memoryStorage(initial: Record<string, string> = {}): PromptStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("the feature detection", () => {
  it("is unsupported without the Notification API", () => {
    expect(notificationSupport({ hasNotificationApi: false, hasServiceWorker: true })).toBe("unsupported");
  });

  it("is unsupported without the service worker", () => {
    expect(notificationSupport({ hasNotificationApi: true, hasServiceWorker: false })).toBe("unsupported");
  });

  it("is supported with both", () => {
    expect(notificationSupport({ hasNotificationApi: true, hasServiceWorker: true })).toBe("default");
  });
});

describe("the prompt-once bookkeeping", () => {
  it("prompts once and never again", () => {
    const storage = memoryStorage();
    expect(shouldPromptNow("default", storage)).toBe(true);
    markPrompted(storage);
    expect(hasPrompted(storage)).toBe(true);
    expect(shouldPromptNow("default", storage)).toBe(false);
    expect(storage.getItem(PROMPT_FLAG_KEY)).toBe("1");
  });

  it("never prompts when the browser already answered", () => {
    const storage = memoryStorage();
    expect(shouldPromptNow("granted", storage)).toBe(false);
    expect(shouldPromptNow("denied", storage)).toBe(false);
    expect(shouldPromptNow("unsupported", storage)).toBe(false);
  });

  it("reads a missing storage as not prompted", () => {
    expect(hasPrompted(null)).toBe(false);
    // No storage means no bookkeeping: the app may ask, the browser's
    // own state still governs what happens after the ask.
    expect(shouldPromptNow("default", null)).toBe(true);
  });

  it("marks the flag even when the storage throws", () => {
    const storage: PromptStorage = {
      getItem: () => {
        throw new Error("no storage");
      },
      setItem: () => {
        throw new Error("no storage");
      },
    };
    expect(() => markPrompted(storage)).not.toThrow();
    expect(hasPrompted(storage)).toBe(false);
  });
});

describe("the end-of-session transition", () => {
  it("finds the uid that left the running list", () => {
    const before = new Set(["a", "b"]);
    const current = new Set(["b"]);
    expect(endedSessions(before, current)).toEqual(["a"]);
  });

  it("finds nothing when nothing ended", () => {
    const set = new Set(["a", "b"]);
    expect(endedSessions(set, new Set(set))).toEqual([]);
  });

  it("finds everything when the list emptied", () => {
    expect(endedSessions(new Set(["a", "b"]), new Set())).toEqual(["a", "b"]);
  });
});

describe("the notification text", () => {
  it("mirrors the ntfy builder for the end of a session", () => {
    expect(sessionFinishedNotification(session())).toEqual({
      title: "Focus session finished",
      body: "Reading",
    });
  });

  it("carries the task's title in the label", () => {
    const aligned = session({ task_title: "Write the report" });
    expect(sessionFinishedNotification(aligned).body).toBe("Reading · Write the report");
  });
});
