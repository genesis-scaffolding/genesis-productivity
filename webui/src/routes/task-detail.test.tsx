import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { TaskDetail } from "./task-detail";

/**
 * The task detail.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * the page reads the task from the API by the uid of the path.
 */

const TASK = {
  uid: "t-1",
  title: "Pay the rent",
  description: "The rent is due",
  status: "needs-action",
  assigned_date: null,
  hard_deadline: "2026-12-24T13:29:59.000Z",
  scheduled_start: null,
  duration_minutes: null,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: "2026-09-01T00:00:00.000Z",
  modified: "2026-09-01T00:00:00.000Z",
  recurrence: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDetail(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/tasks/:uid" element={<TaskDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the task detail", () => {
  it("shows the task of the path", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url === "/api/v1/productivity/tasks/t-1") return jsonResponse(TASK);
        if (url.startsWith("/api/v1/productivity/journals")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
        }
        if (url.startsWith("/api/v1/productivity/projects")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
        }
        return jsonResponse({ detail: "Not Found" }, 404);
      }),
    );

    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });
    expect(calls).toContain("/api/v1/productivity/tasks/t-1");
  });

  it("says so when the task does not exist", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "Task not found" }, 404)),
    );

    renderDetail("/tasks/t-nope");

    await waitFor(() => {
      expect(screen.getByText("Task not found")).toBeInTheDocument();
    });
  });
});
