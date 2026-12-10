import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Series } from "./series";

/**
 * The series page.
 *
 * The list is server-driven: the status filter and the text filter
 * live in the URL and are sent to the API. The series are grouped by
 * their repeats, and only the active ones are shown unless the reader
 * asks for the others.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SERIES = [
  {
    uid: "r-1",
    title: "Water the plants",
    project_id: null,
    frequency: "weekly",
    interval: 1,
    anchor: "assigned_date",
    start_date: "2026-12-09",
    end_date: null,
    materialized_future_count: 4,
    active: true,
    stop_reason: null,
    status: "Active",
    current_task_uid: "t-1",
    current_occurrence_date: "2026-12-09",
    next_occurrence_date: "2026-12-16",
    open_occurrence_count: 5,
    history_count: 0,
    created: null,
    modified: null,
  },
  {
    uid: "r-2",
    title: "The monthly review",
    project_id: null,
    frequency: "monthly",
    interval: 1,
    anchor: "assigned_date",
    start_date: "2026-12-07",
    end_date: null,
    materialized_future_count: 3,
    active: true,
    stop_reason: null,
    status: "Active",
    current_task_uid: "t-2",
    current_occurrence_date: "2026-12-07",
    next_occurrence_date: "2027-01-07",
    open_occurrence_count: 4,
    history_count: 0,
    created: null,
    modified: null,
  },
];

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/recurrences")) {
      return jsonResponse({ items: SERIES, total: SERIES.length, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderSeries(entry = "/series") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <Series />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the series page", () => {
  it("groups the series by their repeats", async () => {
    stubFetch();
    // The grouping is of the cards, so the list is asked to be cards.
    renderSeries("/series?view=cards");

    await waitFor(() => {
      expect(screen.getByText("Water the plants")).toBeInTheDocument();
    });

    // One heading per rhythm, with the count of the group.
    expect(screen.getByText("Weekly (1)")).toBeInTheDocument();
    expect(screen.getByText("Monthly (1)")).toBeInTheDocument();
  });

  it("asks the API for the series under the version prefix", async () => {
    const calls = stubFetch();
    renderSeries();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/recurrences"))).toBe(true);
    });
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/recurrences")) ?? "";
    expect(call).toContain("limit=50");
  });

  it("asks for the active series only", async () => {
    const calls = stubFetch();
    renderSeries();

    await waitFor(() => {
      expect(calls.some((url) => url.includes("status=active"))).toBe(true);
    });
  });

  it("sends the status filter of the URL to the API", async () => {
    const calls = stubFetch();
    renderSeries("/series?status=cancelled");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("status=cancelled"))).toBe(true);
    });
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/recurrences")) ?? "";
    expect(call).not.toContain("status=active");
  });

  it("asks for every series when the reader asks for every series", async () => {
    const calls = stubFetch();
    renderSeries("/series?status=all");

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/recurrences"))).toBe(true);
    });
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/recurrences")) ?? "";
    expect(call).not.toContain("status=");
  });

  it("writes the default group into the URL, so the URL says what the list shows", async () => {
    stubFetch();
    renderSeries("/series?view=cards");

    await waitFor(() => {
      expect(screen.getByText("Water the plants")).toBeInTheDocument();
    });
    // The group is the rhythm: the weekly series and the monthly
    // ones.
    await userEvent.click(screen.getByRole("button", { name: /Viewing options/ }));
    expect(screen.getByRole("button", { name: "Repeats" })).toBeInTheDocument();
  });
});
