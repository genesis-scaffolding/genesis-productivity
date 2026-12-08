import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { Calendar } from "./calendar";

/**
 * The calendar page.
 *
 * The week is the URL's `week` parameter, and the week is what the
 * page asks the API for: the events of the week, and the tasks that
 * are scheduled in it.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The Monday of the week the tests use, at local noon. */
const MONDAY = new Date(2026, 8, 7, 12, 0, 0);
const MONDAY_ISO = "2026-09-07";

const EVENTS = [
  {
    uid: "e-1",
    summary: "Standup",
    start: MONDAY.toISOString(),
    end: new Date(2026, 8, 7, 12, 30, 0).toISOString(),
    location: "The room",
    description: null,
    status: "confirmed",
    task_id: "t-1",
    created: null,
    modified: null,
  },
];

const TASKS = [
  {
    uid: "t-1",
    title: "Write the report",
    description: null,
    status: "needs-action",
    assigned_date: MONDAY_ISO,
    hard_deadline: null,
    scheduled_start: MONDAY.toISOString(),
    duration_minutes: 30,
    priority: null,
    project_id: null,
    completed_at: null,
    created: null,
    modified: null,
    recurrence: null,
  },
];

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/events")) {
      return jsonResponse({ items: EVENTS, total: EVENTS.length, offset: 0, limit: 500 });
    }
    if (url.startsWith("/api/v1/productivity/tasks")) {
      return jsonResponse({ items: TASKS, total: TASKS.length, offset: 0, limit: 200 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

/** Stub the viewport: `matches` decides between the grid and the agenda. */
function stubMatchMedia(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The window's start of a week, as the URL carries it. */
function weekStart(year: number, month: number, day: number): string {
  return encodeURIComponent(new Date(year, month, day, 0, 0, 0).toISOString());
}

function renderCalendar(entry = `/calendar?week=${MONDAY_ISO}`) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <Calendar />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the calendar page", () => {
  it("asks the API for the events of the week", async () => {
    const calls = stubFetch();
    renderCalendar();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/events"))).toBe(true);
    });

    const call = calls.find((url) => url.startsWith("/api/v1/productivity/events")) ?? "";
    expect(call).toContain("start=");
    expect(call).toContain("end=");
    expect(call).toContain("sort=start%3Aasc");
  });

  it("asks the API for the tasks planned in the week", async () => {
    const calls = stubFetch();
    renderCalendar();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });

    // The planned tasks are the ones assigned to a day of the week.
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(call).toContain("assigned_date_start=");
    expect(call).toContain("assigned_date_end=");
  });

  it("shows the seven days of the week", async () => {
    stubFetch();
    stubMatchMedia(true);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    expect(document.querySelectorAll("[data-day]")).toHaveLength(7);
  });

  it("shows the week as a grid from md up", async () => {
    stubFetch();
    stubMatchMedia(true);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    expect(document.querySelector('[data-layout="grid"]')).not.toBeNull();
  });

  it("shows the strip of days and the day's plan below md", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    // The phone gets the strip and one day, not the grid.
    expect(document.querySelector('[data-layout="grid"]')).toBeNull();
    expect(screen.getAllByRole("button", { name: /Monday/ }).length).toBeGreaterThan(0);
  });

  it("shows the day's events and the day's planned tasks", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    // The event is scheduled, the task is planned: two kinds of
    // thing, shown apart.
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("Planned")).toBeInTheDocument();
    expect(screen.getByText("Write the report")).toBeInTheDocument();
  });

  it("walks the weeks with the navigation", async () => {
    const calls = stubFetch();
    renderCalendar();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/events"))).toBe(true);
    });

    await userEvent.click(screen.getByRole("button", { name: "The next week" }));
    await waitFor(() => {
      expect(calls.some((url) => url.includes(weekStart(2026, 8, 14)))).toBe(true);
    });

    await userEvent.click(screen.getByRole("button", { name: "The next week" }));
    await waitFor(() => {
      expect(calls.some((url) => url.includes(weekStart(2026, 8, 21)))).toBe(true);
    });

    // Three consecutive weeks, one request each.
    expect(calls.some((url) => url.includes(weekStart(2026, 8, 7)))).toBe(true);
    expect(calls.some((url) => url.includes(weekStart(2026, 8, 14)))).toBe(true);
    expect(calls.some((url) => url.includes(weekStart(2026, 8, 21)))).toBe(true);
  });

  it("walks back a week with the navigation", async () => {
    const calls = stubFetch();
    renderCalendar();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/events"))).toBe(true);
    });

    await userEvent.click(screen.getByRole("button", { name: "The previous week" }));

    await waitFor(() => {
      expect(calls.some((url) => url.includes(weekStart(2026, 7, 31)))).toBe(true);
    });
  });
});
