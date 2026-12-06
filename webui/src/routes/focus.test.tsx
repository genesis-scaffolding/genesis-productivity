import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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

const RUNNING_SESSION = {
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

function stubFetch(sessions: Array<typeof RUNNING_SESSION> = []) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      return jsonResponse({ sessions, count: sessions.length });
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
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/time_log") && init?.method === "POST") {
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
    await user.click(screen.getByRole("button", { name: /Short break/ }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log") && call.body);
      expect(started).toBeDefined();
      expect(started?.body).toMatchObject({ label: "Break", mode: "countdown", duration_minutes: 5 });
    });
  });
});
