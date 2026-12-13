import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ActiveSession } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { Focus } from "./focus";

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

function stubFetch(sessions: ActiveSession[] = []) {
  const calls: Array<{ url: string; body: unknown }> = [];
  // The session is gone from the active list once it is stopped: the
  // card of the session is unmounted with it.
  let stopped = false;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      const running = stopped ? [] : sessions;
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
      if (url.includes("/stop")) stopped = true;
      return jsonResponse({ ...RUNNING_SESSION, uid: "l-new" }, 201);
    }
    if (url.includes("/categories/infer")) {
      return jsonResponse({ category: "play" });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderFocus() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/focus"]}>
        <ToastProvider>
          <Focus />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the focus page", () => {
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

  it("starts a short break through the API", async () => {
    const calls = stubFetch([]);
    const user = userEvent.setup();

    renderFocus();

    await waitFor(() => {
      expect(screen.getByText("No active sessions")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Start session/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Short break" }));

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
    await user.click(await screen.findByRole("menuitem", { name: "Sleep" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started).toBeDefined();
      expect(started?.body).toMatchObject({ label: "Sleep", mode: "countup", category: "sleep" });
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
