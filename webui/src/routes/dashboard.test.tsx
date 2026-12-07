import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dashboard } from "./dashboard";

/**
 * The dashboard.
 *
 * The page's numbers and its tables are separate queries against the
 * API, with the API's own filters. The test stubs the API and checks
 * that every window is asked for on its own, and that the numbers
 * come from the envelope's `total` rather than from the rows the
 * browser received.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const TASK = {
  uid: "t-1",
  title: "Pay the rent",
  description: null,
  status: "needs-action",
  assigned_date: "2026-09-01",
  hard_deadline: "2026-09-10T13:29:59.000Z",
  scheduled_start: "2026-09-02T09:00:00.000Z",
  duration_minutes: null,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: "2026-09-01T00:00:00.000Z",
  modified: "2026-09-01T00:00:00.000Z",
  recurrence: null,
};

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/tasks")) {
      // Every window is a query of its own, and each one answers
      // with its own total.
      const total = url.includes("assigned_date_end")
        ? 3
        : url.includes("hard_deadline_end")
          ? 5
          : url.includes("scheduled_start_start")
            ? 7
            : 1;
      return jsonResponse({ items: [TASK], total, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [], total: 2, offset: 0, limit: 1 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The value of the KPI card with this label. */
function cardValue(label: string): string | undefined {
  const card = screen.getByText(label).closest("[data-slot='card']");
  return card?.querySelector("[data-slot='card-content'] p")?.textContent ?? undefined;
}

function renderDashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <ToastProvider>
          <Dashboard />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the dashboard's tables", () => {
  it("offers the selection, so a task can be bulk edited where it is seen", async () => {
    stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0);
    });
  });

  it("draws no filter panel: the section's window is the filter", async () => {
    stubFetch();
    const view = renderDashboard();

    await waitFor(() => {
      expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
    });
    // The panel was drawn empty, and an empty bordered box on the
    // dashboard looked broken.
    expect(view.container.querySelector("[data-filter-layout]")).toBeNull();
  });
});

describe("the dashboard", () => {
  it("asks the API for every window on its own", async () => {
    const calls = stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(calls.some((url) => url.includes("assigned_date_end"))).toBe(true);
    });

    const taskCalls = calls.filter((url) => url.startsWith("/api/v1/productivity/tasks"));
    // One query per window: the assignments, the deadlines and the
    // appointments. Not one query sliced in the browser.
    expect(taskCalls.some((url) => url.includes("assigned_date_end"))).toBe(true);
    expect(taskCalls.some((url) => url.includes("hard_deadline_end"))).toBe(true);
    expect(taskCalls.some((url) => url.includes("scheduled_start_start"))).toBe(true);
    expect(taskCalls.some((url) => url.includes("scheduled_start_end"))).toBe(true);

    // Every one of them carries the API's own filters: the open
    // statuses and the page.
    for (const call of taskCalls) {
      expect(call).toContain("status=needs-action");
      expect(call).toContain("status=in-progress");
      expect(call).toContain("limit=50");
    }
  });

  it("reads the numbers from the envelope's total", async () => {
    stubFetch();
    renderDashboard();

    // The four cards: the assignments, the deadlines, the
    // appointments and the active projects. Every number is the
    // envelope's `total`, not the number of rows that arrived.
    await waitFor(() => {
      expect(cardValue("Active assignments")).toBe("3");
    });
    expect(cardValue("Deadlines this week")).toBe("5");
    expect(cardValue("Appointments this week")).toBe("7");
    expect(cardValue("Active projects")).toBe("2");
  });

  it("asks the API for the active projects with the status filter", async () => {
    const calls = stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/projects"))).toBe(true);
    });
    const projectCall =
      calls.find((url) => url.startsWith("/api/v1/productivity/projects") && url.includes("status=in-progress")) ?? "";
    expect(projectCall).not.toBe("");
  });
});
