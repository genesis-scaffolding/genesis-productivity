import { describe, expect, it } from "vitest";

import type { FocusSession } from "./focus";

import {
  crossedMilestoneMinutes,
  endedSessions,
  hasPrompted,
  markPrompted,
  notificationSupport,
  PROMPT_FLAG_KEY,
  sessionFinishedNotification,
  sessionMilestoneNotification,
  shouldPromptNow,
  type PromptStorage,
} from "./notifications";

/**
 * The notification helpers (ADR-054, phase 1).
 *
 * A fixed clock: the times are exact, so the crossings are pinned.
 */

const NOW = Date.parse("2026-12-27T12:00:00.000Z");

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

describe("the 30-minute crossings", () => {
  it("fires at the first crossing", () => {
    // Started an hour ago, nothing recorded: the 30 and 60 crossings
    // both passed; the newest one is 60.
    expect(crossedMilestoneMinutes(session(), NOW)).toBe(60);
  });

  it("does not fire before the first crossing", () => {
    const fresh = session({ start: "2026-12-27T11:45:00.000Z" });
    expect(crossedMilestoneMinutes(fresh, NOW)).toBeNull();
  });

  it("does not re-fire a crossing the server recorded", () => {
    const recorded = session({ last_milestone_minutes: 60 });
    expect(crossedMilestoneMinutes(recorded, NOW)).toBeNull();
  });

  it("fires the newest crossing when several passed", () => {
    // Two and a half hours in, 30 recorded: 150 is the newest.
    const late = session({ start: "2026-12-27T09:30:00.000Z", last_milestone_minutes: 30 });
    expect(crossedMilestoneMinutes(late, NOW)).toBe(150);
  });

  it("follows the clock: the crossing moves with the elapsed time", () => {
    const early = session({ start: "2026-12-27T11:29:00.000Z" });
    expect(crossedMilestoneMinutes(early, Date.parse("2026-12-27T11:58:00.000Z"))).toBeNull();
    expect(crossedMilestoneMinutes(early, Date.parse("2026-12-27T11:59:00.000Z"))).toBe(30);
  });
});

describe("the notification text", () => {
  it("mirrors the ntfy builder for the end of a session", () => {
    expect(sessionFinishedNotification(session())).toEqual({
      title: "Focus session finished",
      body: "Reading",
    });
  });

  it("mirrors the ntfy builder for a milestone", () => {
    expect(sessionMilestoneNotification(session(), 30)).toEqual({
      title: "Focus milestone",
      body: "Reading · 30 min",
    });
  });

  it("carries the task's title in the label", () => {
    const aligned = session({ task_title: "Write the report" });
    expect(sessionFinishedNotification(aligned).body).toBe("Reading · Write the report");
  });
});
