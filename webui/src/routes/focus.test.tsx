import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/api/keys";
import type { ActiveSession } from "@/api/types";
import {
  clearEndedSessions,
  markEnded,
  markFailed,
  setEndedSessionsStorage,
} from "@/lib/ended-sessions";
import { ToastProvider } from "@/providers/toast-provider";

import { Focus } from "./focus";

/** Shows the current query string, so a test can assert on the URL. */
function UrlProbe() {
  const location = useLocation();
  return <span data-testid="url-probe">{location.search}</span>;
}

/**
 * The focus page.
 *
 * The page is a view of the running sessions the server reports: the
 * same poll the shell's clock uses. The page starts a session through
 * the API and never keeps a timer of its own.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const RUNNING_SESSION: ActiveSession = {
  uid: "l-1",
  label: "Reading",
  start: new Date(Date.now() - 90_000).toISOString(),
  due: null,
  mode: "countup",
  status: "in-progress",
  category: "play",
  task_id: null,
  task_title: null,
  description: null,
  last_milestone_minutes: 0,
};

/** A countdown session that is aligned to a task. */
const TASK_SESSION: ActiveSession = {
  ...RUNNING_SESSION,
  mode: "countdown",
  due: new Date(Date.now() + 600_000).toISOString(),
  task_id: "t-1",
  task_title: "Write the report",
};

function stubFetch(sessions: ActiveSession[] = [], fields: unknown[] = []) {
  const calls: Array<{ url: string; body: unknown }> = [];
  // The session is gone from the active list once it is stopped: the
  // card of the session is unmounted with it. A session started during
  // the test joins the list with the label the request named, the way
  // the server's active route reports it, newest first.
  let stopped = false;
  const started: ActiveSession[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      const running = stopped ? [] : [...started, ...sessions];
      return jsonResponse({ sessions: running, count: running.length });
    }
    if (url.startsWith("/api/v1/productivity/statistics")) {
      return jsonResponse({
        period: "today",
        kpis: {
          total_minutes: 25,
          session_count: 1,
          avg_minutes: 25,
          tasks_touched: 0,
          minutes_by_category: {},
        },
        tasks_completed: 0,
        daily: [],
        by_task: [],
        by_category: [],
        recent: [],
      });
    }
    if (url.startsWith("/api/v1/productivity/tasks")) {
      if (init?.method === "PATCH") {
        return jsonResponse({ uid: "t-1", status: "completed" });
      }
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/time_log") && init?.method === "POST") {
      if (url.includes("/stop")) {
        stopped = true;
        return jsonResponse({ ...RUNNING_SESSION, uid: "l-new" }, 201);
      }
      const body = calls.at(-1)?.body as { label?: string } | undefined;
      const created: ActiveSession = {
        ...RUNNING_SESSION,
        uid: `l-start-${started.length}`,
        label: body?.label ?? "Reading",
      };
      started.push(created);
      return jsonResponse(created, 201);
    }
    if (url.includes("/categories/infer")) {
      return jsonResponse({ category: "play" });
    }
    if (url.startsWith("/api/v1/user-config")) {
      return jsonResponse({ fields });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

/**
 * A stub whose running list and rollup the test can change.
 *
 * The server stops a session on its own (the scheduler stops a
 * countdown at its due time), so the browser hears about the end of a
 * session through the running-session poll. The stub answers that poll
 * with a list the test controls, and answers the rollup with the
 * number of completed sessions the test sets.
 */
function stubStatsFetch(state: { sessions: ActiveSession[]; completed: number }) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      return jsonResponse({ sessions: state.sessions, count: state.sessions.length });
    }
    if (url.startsWith("/api/v1/productivity/statistics")) {
      return jsonResponse({
        period: "today",
        kpis: {
          total_minutes: 25,
          session_count: state.completed,
          avg_minutes: 25,
          tasks_touched: 0,
          minutes_by_category: {},
        },
        tasks_completed: 0,
        daily: [],
        by_task: [],
        by_category: [{ category: "work", total_seconds: 1500, count: state.completed }],
        recent: [],
      });
    }
    if (url.startsWith("/api/v1/user-config")) {
      return jsonResponse({ fields: [] });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

/** The value of the figure with this label in the strip. */
function stripValue(label: string): string | undefined {
  const labelNode = screen
    .getAllByText(label)
    .find((node) => node.closest("[data-slot='stat-figure']"));
  const figure = labelNode?.closest("[data-slot='stat-figure']");
  return figure?.querySelector("[data-slot='stat-value']")?.textContent ?? undefined;
}

/**
 * The strip and the end of a session.
 *
 * The strip counts the completed sessions of the day, so it has to
 * follow a session that ends on the server. The browser learns about
 * that end through the poll that already runs.
 */
describe("the strip follows a session that ends", () => {
  it("updates the strip when the session leaves the running list", async () => {
    const state = { sessions: [RUNNING_SESSION], completed: 1 };
    const calls = stubStatsFetch(state);
    const { client } = renderFocus();

    await waitFor(() => {
      expect(stripValue("Sessions today")).toBe("1");
    });

    // The server stopped the session: it is not running any more, and
    // the rollup counts one more completed session.
    state.sessions = [];
    state.completed = 2;
    // The poll the 5s interval makes, driven by hand.
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });

    await waitFor(() => {
      expect(stripValue("Sessions today")).toBe("2");
    });
    // The rollup was fetched once on mount and once after the end.
    expect(calls.filter((url) => url.includes("/productivity/statistics")).length).toBe(2);
  });

  it("does not refetch the statistics while the session runs", async () => {
    vi.useFakeTimers();
    try {
      const state = { sessions: [RUNNING_SESSION], completed: 1 };
      const calls = stubStatsFetch(state);
      renderFocus();

      // The first answer lands.
      await vi.advanceTimersByTimeAsync(1);
      expect(stripValue("Sessions today")).toBe("1");

      // The clock passes the poll interval twice, so the 5s poll runs
      // twice on its own. Nothing ends, so nothing is refetched.
      await vi.advanceTimersByTimeAsync(11_000);

      expect(
        calls.filter((url) => url.includes("/productivity/time_log/active")).length,
      ).toBeGreaterThanOrEqual(3);
      expect(calls.filter((url) => url.includes("/productivity/statistics")).length).toBe(1);
      expect(stripValue("Sessions today")).toBe("1");
    } finally {
      vi.useRealTimers();
    }
  });
});

beforeEach(() => {
  // jsdom does not implement `HTMLMediaElement.play()`, and the
  // overlay asks for the music as soon as it is up (ADR-049).
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    writable: true,
    value: vi.fn(() => Promise.resolve()),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderFocus(entry = "/focus") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <UrlProbe />
          <Focus />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

/** The query string the router holds right now. */
function urlSearch() {
  return screen.getByTestId("url-probe").textContent ?? "";
}

describe("the focus page", () => {
  beforeEach(() => {
    setEndedSessionsStorage({
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    });
  });

  afterEach(() => {
    clearEndedSessions();
  });

  it("shows the running sessions the server reports", async () => {
    stubFetch([RUNNING_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
  });

  it("says so when no session is running", async () => {
    stubFetch([]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
  });

  it("hides a session the client ended at its due", async () => {
    stubFetch([RUNNING_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    // The eager end marked the session before the poll confirms
    // it: the card leaves the page, although the server still
    // lists the session as running.
    markEnded("l-1");

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
  });

  it("shows a session again when the eager end was refused", async () => {
    stubFetch([RUNNING_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    markEnded("l-1");
    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });

    // The stop was refused: the session is visible again, at 0:00,
    // and stoppable by hand.
    markFailed("l-1");

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
  });

  it("starts the work session as a pomodoro through the API", async () => {
    const calls = stubFetch([]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start work" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started).toBeDefined();
      expect(started?.body).toMatchObject({
        label: "Work",
        mode: "countdown",
        duration_minutes: 25,
        category: "work",
      });
    });
  });

  it("starts a short break through the API", async () => {
    const calls = stubFetch([]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start short break" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started).toBeDefined();
      expect(started?.body).toMatchObject({
        label: "Short break",
        mode: "countdown",
        duration_minutes: 5,
        category: "break",
      });
    });
  });

  it("starts a count-up session straight from the menu", async () => {
    const calls = stubFetch([]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start sleep" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started).toBeDefined();
      expect(started?.body).toMatchObject({ label: "Sleep", mode: "countup", category: "sleep" });
    });
  });

  /**
   * The account's own session types (ADR-056).
   *
   * The start menu lists the catalogue: the six built-ins plus the
   * account's own. A type starts a session with the request the
   * built-ins send, the label, the mode, the duration and the
   * category of the type.
   */
  it("lists the account's own session types in the start menu", async () => {
    const stored = JSON.stringify([
      {
        id: "custom-reading-books",
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
        icon: "book-open",
      },
    ]);
    stubFetch([], [
      {
        path: "session_types.items",
        section: "session_types",
        key: "items",
        label: "Session types",
        type: "string",
        value: stored,
        stored,
        source: "yaml",
        env_var: null,
        clearable: true,
        readonly: false,
      },
    ]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    // The account's own type is in the menu, after the built-ins.
    expect(await screen.findByRole("menuitem", { name: "Start reading books" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Start work" })).toBeInTheDocument();
  });

  it("starts the account's own type with the type's own body", async () => {
    const stored = JSON.stringify([
      {
        id: "custom-reading-books",
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
        icon: "book-open",
      },
    ]);
    const calls = stubFetch([], [
      {
        path: "session_types.items",
        section: "session_types",
        key: "items",
        label: "Session types",
        type: "string",
        value: stored,
        stored,
        source: "yaml",
        env_var: null,
        clearable: true,
        readonly: false,
      },
    ]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start reading books" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started).toBeDefined();
      expect(started?.body).toMatchObject({
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
      });
    });
  });

  /**
   * The completion prompt.
   *
   * The prompt is asked after a session that was aligned to a task has
   * been stopped. Stopping the session removes its card, so the
   * prompt cannot live in the card: it lives in the page.
   */
  it("keeps the completion prompt open after the session is stopped", async () => {
    const user = userEvent.setup();
    stubFetch([TASK_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Stop" }));

    // The session is stopped: the card is unmounted with it.
    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });

    // The prompt is not in the card: it is still on the screen.
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent('Mark "Write the report" as completed?');
    expect(screen.getByRole("button", { name: "Yes, complete" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not yet" })).toBeInTheDocument();
  });

  it("completes the task when the prompt is confirmed", async () => {
    const calls = stubFetch([TASK_SESSION]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Yes, complete" }));

    await waitFor(() => {
      const patched = calls.find(
        (call) => call.url.includes("/productivity/tasks/t-1") && call.body,
      );
      expect(patched).toBeDefined();
      expect(patched?.body).toEqual({ status: "completed" });
    });

    // The prompt is gone once the answer is given.
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  /**
   * The fullscreen overlay.
   *
   * The overlay is the page's `?fullscreen` parameter: presence-based,
   * open from the card's maximize button, closed by the cross or by
   * the stop. The clock and the session are the ones the pill shows.
   */
  it("renders no overlay while the parameter is absent", async () => {
    stubFetch([RUNNING_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
    expect(screen.queryByRole("region", { name: "Focus session" })).toBeNull();
    expect(urlSearch()).not.toContain("fullscreen");
  });

  it("opens the overlay from the card's maximize button", async () => {
    const user = userEvent.setup();
    stubFetch([RUNNING_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Open the fullscreen session" }));

    // The parameter is in the URL, and the overlay is up: the label,
    // the clock and the stop.
    await waitFor(() => {
      expect(urlSearch()).toContain("fullscreen");
    });
    const overlay = screen.getByRole("region", { name: "Focus session" });
    expect(overlay).toBeInTheDocument();
    expect(overlay).toHaveTextContent("Reading");
    // The clock is the big number, exposed under its own label.
    expect(screen.getByLabelText(/^Session clock: \d{1,2}:\d{2}(:\d{2})?$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop session" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close the fullscreen view" })).toBeInTheDocument();
  });

  it("opens the overlay from the parameter alone", async () => {
    stubFetch([RUNNING_SESSION]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
  });

  it("renders no overlay from the parameter when no session is running", async () => {
    stubFetch([]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    expect(screen.queryByRole("region", { name: "Focus session" })).toBeNull();
  });

  it("keeps the session running when the overlay is dismissed", async () => {
    const user = userEvent.setup();
    stubFetch([RUNNING_SESSION]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Close the fullscreen view" }));

    // The parameter is gone, but the session is still there: the card
    // of it, not the empty state.
    await waitFor(() => {
      expect(urlSearch()).not.toContain("fullscreen");
    });
    expect(screen.queryByRole("region", { name: "Focus session" })).toBeNull();
    expect(screen.getByText(/Running for /)).toBeInTheDocument();
    expect(screen.queryByText("No active sessions")).toBeNull();
  });

  it("stops the session and closes the overlay from the stop button", async () => {
    const user = userEvent.setup();
    stubFetch([RUNNING_SESSION]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Stop session" }));

    // The session is gone, the parameter is gone, and the toast says
    // it is stopped.
    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(urlSearch()).not.toContain("fullscreen");
    });
    expect(screen.queryByRole("region", { name: "Focus session" })).toBeNull();
    expect(screen.getByText(/Stopped: Reading/)).toBeInTheDocument();
    // No task was aligned, so there is no prompt.
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the completion prompt after the session is stopped from the overlay", async () => {
    const user = userEvent.setup();
    stubFetch([TASK_SESSION]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Stop session" }));

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });

    // The prompt is the page's: it is still on the screen, and the
    // overlay is gone with the session.
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent('Mark "Write the report" as completed?');
    expect(screen.queryByRole("region", { name: "Focus session" })).toBeNull();
    // The parameter is cleared too, the way the stop clears it.
    await waitFor(() => {
      expect(urlSearch()).not.toContain("fullscreen");
    });
  });

  /**
   * Starting a session on the page opens the overlay.
   *
   * The invalidation of the start mutation has already refetched the
   * active list by the time the mutation settles, so the overlay opens
   * on the session that was just started, the newest one in the list.
   */
  it("opens the overlay on the session started from the menu", async () => {
    const user = userEvent.setup();
    stubFetch([RUNNING_SESSION]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start sleep" }));

    await waitFor(() => {
      expect(urlSearch()).toContain("fullscreen");
    });
    // The overlay shows the session just started, not the one that
    // was already running.
    const overlay = screen.getByRole("region", { name: "Focus session" });
    expect(overlay).toHaveTextContent("Sleep");
  });

  it("opens the overlay on the session started from the dialog", async () => {
    const user = userEvent.setup();
    stubFetch([]);

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start custom session" }));

    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Session label"), "Deep work");
    await user.click(within(dialog).getByRole("button", { name: "Start" }));

    await waitFor(() => {
      expect(urlSearch()).toContain("fullscreen");
    });
    // The dialog's parameter is gone: the one URL update opened the
    // overlay and closed the dialog.
    expect(urlSearch()).not.toContain("start");
    const overlay = screen.getByRole("region", { name: "Focus session" });
    expect(overlay).toHaveTextContent("Deep work");
  });

  it("closes the prompt without touching the task when it is declined", async () => {
    const calls = stubFetch([TASK_SESSION]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Not yet" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(
      calls.some((call) => call.url.includes("/productivity/tasks/t-1") && call.body),
    ).toBe(false);
  });
});

/**
 * The start dialog is URL state.
 *
 * The `?start` parameter opens it, presence-based, the way
 * `?fullscreen` opens the overlay (ADR-044). The phone's quick add
 * tray points at it, so the dialog has to be linkable (ADR-052).
 */
describe("the start dialog is URL state", () => {
  /** The page in a router of its own, so the history can be read. */
  function renderFocusInRouter(entry: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/focus", element: <Focus /> }], {
      initialEntries: [entry],
    });
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    return router;
  }

  it("opens the dialog from the parameter alone", async () => {
    stubFetch([]);

    renderFocusInRouter("/focus?start=1");

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Start a focus session");
  });

  it("opens the dialog from a hand-edited parameter, and the page still works", async () => {
    stubFetch([]);

    renderFocusInRouter("/focus?start=anything");

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Start a focus session");
    // The page behind the dialog is the page, not a broken one.
    expect(screen.getByRole("heading", { name: "Focus", hidden: true })).toBeInTheDocument();
  });

  it("puts the parameter in the URL when the menu opens the dialog", async () => {
    const user = userEvent.setup();
    stubFetch([]);
    const router = renderFocusInRouter("/focus");

    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start custom session" }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(router.state.location.search).toContain("start=1");
  });

  it("takes the parameter out of the URL when the dialog closes, without a new entry", async () => {
    const user = userEvent.setup();
    stubFetch([]);
    const router = renderFocusInRouter("/focus");

    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start custom session" }));
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(router.state.location.search).not.toContain("start");
    // The entry was replaced, so the page behind the dialog is still
    // this page.
    expect(router.state.historyAction).toBe("REPLACE");
  });
});

/** A duration field of the configuration document. */
function durationField(path: string, value: number) {
  return {
    path,
    section: "focus",
    key: path.replace("focus.", ""),
    label: "Pomodoro",
    type: "integer",
    value,
    stored: value,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

/**
 * The quick starts take their lengths from the configuration.
 *
 * The lengths are the account's own: the document carries them, and
 * the quick start begins a session of that length.
 */
describe("the quick starts take their lengths from the configuration", () => {
  it("starts the work session of the configured length", async () => {
    const calls = stubFetch([], [durationField("focus.pomodoro_minutes", 40)]);
    const user = userEvent.setup();

    const { client } = renderFocus();

    // The document has landed: the lengths are the configured ones.
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start work" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started?.body).toMatchObject({
        label: "Work",
        mode: "countdown",
        duration_minutes: 40,
        category: "work",
      });
    });
  });

  it("starts the breaks of their configured lengths", async () => {
    const calls = stubFetch([], [
      durationField("focus.short_break_minutes", 7),
      durationField("focus.long_break_minutes", 20),
    ]);
    const user = userEvent.setup();

    const { client } = renderFocus();

    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start short break" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started?.body).toMatchObject({
        label: "Short break",
        duration_minutes: 7,
      });
    });

    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start long break" }));

    await waitFor(() => {
      const started = calls.filter((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started.at(-1)?.body).toMatchObject({
        label: "Long break",
        duration_minutes: 20,
      });
    });
  });

  it("starts the built-in length when the document says nothing", async () => {
    const calls = stubFetch([]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Start work" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started?.body).toMatchObject({
        label: "Work",
        mode: "countdown",
        duration_minutes: 25,
      });
    });
  });
});

/** A background field of the configuration document. */
function backgroundField(path: string, value: string) {
  return {
    path,
    section: "focus",
    key: path.replace("focus.", ""),
    label: "Background",
    type: "background",
    value,
    stored: value,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
    options: [],
  };
}

/**
 * The overlay's background.
 *
 * The chain is the category's own background, else the default, else
 * the gradient (ADR-045). The running session of the fixture is a
 * `play` session.
 */
describe("the overlay's background", () => {
  it("draws the background of the session's category", async () => {
    stubFetch([RUNNING_SESSION], [
      backgroundField("focus.background_url", "/backgrounds/default.gif"),
      backgroundField("focus.background_play", "/backgrounds/break.gif"),
    ]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    expect(document.querySelector('img[src="/backgrounds/break.gif"]')).not.toBeNull();
  });

  it("draws the default background when the category has none", async () => {
    stubFetch([RUNNING_SESSION], [
      backgroundField("focus.background_url", "/backgrounds/default.gif"),
    ]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    expect(document.querySelector('img[src="/backgrounds/default.gif"]')).not.toBeNull();
  });

  it("paints the gradient when nothing is set", async () => {
    stubFetch([RUNNING_SESSION]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    expect(document.querySelector("img")).toBeNull();
  });
});

/** A music field of the configuration document (ADR-049). */
function musicField(path: string, value: string) {
  return {
    path,
    section: "focus",
    key: path.replace("focus.", ""),
    label: "Focus music",
    type: "music",
    value,
    stored: value,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
    options: [
      { value: "/music/focus-flow.mp3", label: "Focus Flow" },
      { value: "/music/night-hum.mp3", label: "Night Hum" },
    ],
  };
}

/** The autoplay switch of the configuration document (ADR-049). */
function autoplayField(value: boolean) {
  return {
    path: "focus.music_autoplay",
    section: "focus",
    key: "music_autoplay",
    label: "Music: Autoplay",
    type: "boolean",
    value,
    stored: value,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

/**
 * The overlay's music.
 *
 * The track the session's category plays, else the default track,
 * read from the configuration document, and gone with the overlay
 * (ADR-049).
 */
describe("the overlay's music", () => {
  it("plays the track the document reports", async () => {
    stubFetch([RUNNING_SESSION], [musicField("focus.music_track", "/music/night-hum.mp3")]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    const audio = document.querySelector("audio");
    expect(audio?.getAttribute("src")).toBe("/music/night-hum.mp3");
    expect(audio?.loop).toBe(true);
  });

  it("plays the track of the session's own category", async () => {
    stubFetch([RUNNING_SESSION], [
      musicField("focus.music_track", "/music/night-hum.mp3"),
      musicField("focus.music_play", "/music/focus-flow.mp3"),
    ]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    const audio = document.querySelector("audio");
    expect(audio?.getAttribute("src")).toBe("/music/focus-flow.mp3");
  });

  it("is silent when the document reports no track", async () => {
    stubFetch([RUNNING_SESSION], [musicField("focus.music_track", "")]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    expect(document.querySelector("audio")).toBeNull();
  });

  it("is gone when the overlay is", async () => {
    const user = userEvent.setup();
    stubFetch([RUNNING_SESSION], [musicField("focus.music_track", "/music/night-hum.mp3")]);

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    expect(document.querySelector("audio")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Close the fullscreen view" }));

    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Focus session" })).toBeNull();
    });
    expect(document.querySelector("audio")).toBeNull();
  });

  /**
   * The autoplay switch.
   *
   * With it off, the overlay asks for nothing: the music waits for
   * the button (ADR-049).
   */
  it("does not start the music when the autoplay is off", async () => {
    const user = userEvent.setup();
    stubFetch(
      [RUNNING_SESSION],
      [musicField("focus.music_track", "/music/night-hum.mp3"), autoplayField(false)],
    );

    renderFocus("/focus?fullscreen=1");

    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Focus session" })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Music off" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Music off" }));

    expect(await screen.findByRole("button", { name: "Music on" })).toBeInTheDocument();
  });
});
