import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFocusNotifications } from "./use-focus-notifications";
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
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    showNotification.mockClear();
    Reflect.deleteProperty(window, "Notification");
    Reflect.deleteProperty(navigator, "serviceWorker");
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

  it("fires the milestone once per crossing of the leading session", async () => {
    stubNotification("granted");
    stubServiceWorker();

    renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session()] },
    });
    await Promise.resolve();

    // The session started an hour ago: the 60-minute crossing passed.
    expect(showNotification).toHaveBeenCalledWith("Focus milestone", {
      body: "Reading · 60 min",
    });
    // The crossing fired once: the next tick does not fire again.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(showNotification).toHaveBeenCalledTimes(1);
  });

  it("does not re-fire a crossing the server recorded", async () => {
    stubNotification("granted");
    stubServiceWorker();

    renderHook(({ sessions }) => useFocusNotifications(sessions), {
      initialProps: { sessions: [session({ last_milestone_minutes: 60 })] },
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
});
