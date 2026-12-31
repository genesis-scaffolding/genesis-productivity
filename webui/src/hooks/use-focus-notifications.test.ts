import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFocusNotifications } from "./use-focus-notifications";
import { clearEndedSessions, markEnded, setEndedSessionsStorage } from "@/lib/ended-sessions";
import type { ActiveSession } from "@/api/types";

/**
 * The two triggers of the focus notifications (ADR-054, phase 1).
 *
 * The hook takes the running sessions as its input (the shell joins
 * the poll and hands them over) and ticks its own clock, so the
 * tests drive both by hand: the sessions array is the mocked poll,
 * and the fake timers are the mocked tick. The display path (the
 * service worker's `showNotification`) is stubbed, and jsdom has no
 * `Notification`, so the stub decides what the hook may display.
 */

const START = "2026-12-27T11:00:00.000Z";
const NOW = Date.parse("2026-12-27T12:00:00.000Z");

function session(overrides: Partial<ActiveSession> = {}): ActiveSession {
  return {
    uid: "l-1",
    label: "Reading",
    start: START,
    due: null,
    mode: "countup",
    category: "personal",
    task_id: null,
    task_title: null,
    last_milestone_minutes: 0,
    status: "in-progress",
    description: null,
    ...overrides,
  };
}

const showNotification = vi.fn();

/** The stubbed service worker registration the display path reads. */
function stubServiceWorker(): void {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: () => Promise.resolve({ showNotification }),
    },
  });
}

/** The stubbed `Notification` with a permission. */
function stubNotification(permission: NotificationPermission): void {
  Object.defineProperty(window, "Notification", {
    configurable: true,
    writable: true,
    value: class {
      static permission = permission;
    },
  });
}

describe("useFocusNotifications", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setEndedSessionsStorage({
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    showNotification.mockClear();
    Reflect.deleteProperty(window, "Notification");
    Reflect.deleteProperty(navigator, "serviceWorker");
    clearEndedSessions();
  });

  it("fires the end-of-session notification when a uid leaves the poll", async () => {
    stubNotification("granted");
    stubServiceWorker();

    const { rerender } = renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session({ start: new Date(NOW).toISOString() })] },
    });
    // The first poll has no "before": nothing ends.
    await Promise.resolve();
    expect(showNotification).not.toHaveBeenCalled();

    // The session leaves the running list: it ended.
    rerender({ sessions: [] });
    await Promise.resolve();

    expect(showNotification).toHaveBeenCalledWith("Focus session finished", {
      body: "Reading",
    });
  });

  it("does not fire the end-of-session notification on the first poll", async () => {
    stubNotification("granted");
    stubServiceWorker();

    renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session({ start: new Date(NOW).toISOString() })] },
    });
    await Promise.resolve();

    expect(showNotification).not.toHaveBeenCalled();
  });

  it("displays nothing when the permission is denied", async () => {
    stubNotification("denied");
    stubServiceWorker();

    renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session()] },
    });
    await Promise.resolve();

    expect(showNotification).not.toHaveBeenCalled();
  });

  it("displays nothing when the Notification API is missing (the iPhone tab case)", async () => {
    stubServiceWorker();

    renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session()] },
    });
    await Promise.resolve();

    expect(showNotification).not.toHaveBeenCalled();
  });

  it("does not fire for a uid the client ended itself", async () => {
    stubNotification("granted");
    stubServiceWorker();

    const { rerender } = renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session({ start: new Date(NOW).toISOString() })] },
    });
    await Promise.resolve();

    // The eager ender marked the session first: the transition is
    // the client's own end, not a server-side one, and the ender
    // already notified.
    markEnded("l-1", NOW);
    rerender({ sessions: [] });
    await Promise.resolve();

    expect(showNotification).not.toHaveBeenCalled();
  });

  it("still fires for a uid the server ended", async () => {
    stubNotification("granted");
    stubServiceWorker();

    const { rerender } = renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session({ start: new Date(NOW).toISOString() })] },
    });
    await Promise.resolve();

    // No ledger entry: the server ended it, and the poll
    // transition is the only notification.
    rerender({ sessions: [] });
    await Promise.resolve();

    expect(showNotification).toHaveBeenCalledWith("Focus session finished", {
      body: "Reading",
    });
  });
});
