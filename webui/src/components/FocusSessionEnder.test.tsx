import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/api/keys";
import type { ActiveSession, TimeLogEntryOut } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { clearEndedSessions, getEndedSessionsSnapshot, setEndedSessionsStorage } from "@/lib/ended-sessions";
import { FocusSessionEnder } from "./FocusSessionEnder";

// The offline branch queues the stop through the outbox, which
// needs IndexedDB and jsdom has none. The queue is stubbed: the
// assertion is on the ledger, not on the outbox.
vi.mock("@/api/outbox-queue", () => ({
  queueWrite: vi.fn(async () => ({ id: "q-test" })),
  getOutboxEngine: () => null,
}));

/**
 * The eager end (ADR-061).
 *
 * The component reads the raw running-session poll and ticks its
 * own clock, so the tests drive both by hand: the fetch stub is
 * the mocked server, and fake timers move the ticker past the due.
 * The display path (the service worker's `showNotification`) is
 * stubbed, and jsdom has no `Notification`, so the stub decides
 * what the ender may display.
 */

const NOW = Date.parse("2026-12-27T11:00:00.000Z");
const START = new Date(NOW - 25 * 60_000).toISOString();
const DUE = new Date(NOW + 60_000).toISOString();

function session(overrides: Partial<ActiveSession> = {}): ActiveSession {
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
    status: "in-progress",
    description: null,
    ...overrides,
  };
}

const showNotification = vi.fn();

function stubServiceWorker(): void {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: () => Promise.resolve({ showNotification }),
    },
  });
}

function stubNotification(permission: NotificationPermission): void {
  Object.defineProperty(window, "Notification", {
    configurable: true,
    writable: true,
    value: class {
      static permission = permission;
    },
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface ServerState {
  sessions: ActiveSession[];
  stopStatus?: number;
  stopDetail?: string;
  entryStatus?: string;
  stopDelayMs?: number;
  /** The stop request never gets an answer, while the poll works. */
  stopOffline?: boolean;
}

function stubServer(state: ServerState) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (state.stopOffline && url.includes("/stop")) throw new Error("network down");
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      return jsonResponse({ sessions: state.sessions, count: state.sessions.length });
    }
    if (url.includes("/stop") && init?.method === "POST") {
      if (state.stopDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, state.stopDelayMs));
      }
      if (state.stopStatus && state.stopStatus !== 200) {
        return jsonResponse({ detail: state.stopDetail ?? "Session already completed" }, state.stopStatus);
      }
      return jsonResponse({ ...session(), status: "completed", completed_at: DUE });
    }
    if (url.startsWith("/api/v1/productivity/time_log/")) {
      return jsonResponse({
        ...session(),
        status: (state.entryStatus ?? "in-progress") as TimeLogEntryOut["status"],
        completed_at: null,
        created: START,
        modified: START,
      } satisfies TimeLogEntryOut);
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function renderEnder() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <FocusSessionEnder />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

async function advanceToDue(client: QueryClient, ms = 61_000) {
  await vi.advanceTimersByTimeAsync(ms);
  await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });
  await vi.advanceTimersByTimeAsync(1);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  stubNotification("granted");
  stubServiceWorker();
  setEndedSessionsStorage({
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  showNotification.mockClear();
  Reflect.deleteProperty(window, "Notification");
  Reflect.deleteProperty(navigator, "serviceWorker");
  clearEndedSessions();
});

describe("the eager end", () => {
  it("ends the session at the due with completed_at set to the target", async () => {
    const calls = stubServer({ sessions: [session()] });
    const { client } = renderEnder();

    // The first poll lands, before the due: nothing happens.
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(0);

    await advanceToDue(client);

    const stops = calls.filter((call) => call.url.includes("/stop"));
    expect(stops).toHaveLength(1);
    expect(stops[0]?.url).toBe("/api/v1/productivity/time_log/l-1/stop");
    expect(stops[0]?.body).toEqual({ completed_at: DUE });
    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("pending");
  });

  it("fires the browser notification at the due, without a poll", async () => {
    stubServer({ sessions: [session()] });
    renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    expect(showNotification).not.toHaveBeenCalled();

    // The tick passes the due; no poll is driven in between.
    await vi.advanceTimersByTimeAsync(61_000);
    await Promise.resolve();

    expect(showNotification).toHaveBeenCalledWith("Focus session finished", {
      body: "Reading",
    });
  });

  it("does not end a session before its due", async () => {
    const calls = stubServer({ sessions: [session()] });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client, 59_000);

    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(0);
    expect(getEndedSessionsSnapshot().size).toBe(0);
  });

  it("does not end a countup session", async () => {
    const calls = stubServer({ sessions: [session({ mode: "countup", due: null })] });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client, 120_000);

    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(0);
  });

  it("does not fire twice for the same uid", async () => {
    const calls = stubServer({ sessions: [session()], stopDelayMs: 5_000 });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    // The tick passes the due and the stop is in flight for five
    // more seconds, across several ticks and a poll.
    await vi.advanceTimersByTimeAsync(61_000);
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });
    await vi.advanceTimersByTimeAsync(4_000);
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(1);
    expect(showNotification).toHaveBeenCalledTimes(1);
  });

  it("keeps the session hidden while a poll still lists it", async () => {
    stubServer({ sessions: [session()] });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);

    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("pending");
  });

  it("empties the ledger when a poll no longer lists the session", async () => {
    const state: ServerState = { sessions: [session()] };
    stubServer(state);
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);
    expect(getEndedSessionsSnapshot().has("l-1")).toBe(true);

    // The server has recorded the stop: the next poll drops it.
    state.sessions = [];
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });
    await vi.advanceTimersByTimeAsync(1);

    expect(getEndedSessionsSnapshot().size).toBe(0);
  });
});

describe("the stop outcomes", () => {
  it("treats 409 Session already completed as the outcome", async () => {
    const calls = stubServer({ sessions: [session()], stopStatus: 409, stopDetail: "Session already completed" });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);

    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(1);
    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("pending");
  });

  it("re-reads and retries when the session is still running", async () => {
    const state: ServerState = {
      sessions: [session()],
      stopStatus: 409,
      stopDetail: "Session was modified concurrently",
      entryStatus: "in-progress",
    };
    const calls = stubServer(state);
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);
    // Flush the two 250 ms delays between the three attempts.
    await vi.advanceTimersByTimeAsync(600);

    // First attempt lost the race, the re-read said running, the
    // retry lost it again: bounded to three attempts, no more.
    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(3);
    expect(calls.filter((call) => call.url.endsWith("/time_log/l-1"))).toHaveLength(2);
    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("failed");
  });

  it("stops retrying when the re-read says the session is completed", async () => {
    const calls = stubServer({
      sessions: [session()],
      stopStatus: 409,
      stopDetail: "Session was modified concurrently",
      entryStatus: "completed",
    });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);

    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(1);
    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("pending");
  });

  it("shows the session again after a hard refusal and does not retry in a loop", async () => {
    const calls = stubServer({ sessions: [session()], stopStatus: 500, stopDetail: "Internal Server Error" });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);

    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("failed");

    // Several more ticks and polls: the detector leaves it alone.
    await vi.advanceTimersByTimeAsync(10_000);
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(1);
    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("failed");
  });

  it("keeps the session hidden on a network failure", async () => {
    const calls = stubServer({ sessions: [session()], stopOffline: true });
    const { client } = renderEnder();

    await vi.advanceTimersByTimeAsync(1);
    await advanceToDue(client);

    // The stop request never got an answer, so the mutation queued
    // it and resolved: the entry stays pending and the session
    // stays hidden, and the browser notification already fired.
    expect(calls.filter((call) => call.url.includes("/stop"))).toHaveLength(1);
    expect(getEndedSessionsSnapshot().get("l-1")?.state).toBe("pending");
    expect(showNotification).toHaveBeenCalledTimes(1);
  });
});