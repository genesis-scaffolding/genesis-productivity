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

/** The Wednesday of that week: the day the tests select. */
const WEDNESDAY_ISO = "2026-09-09";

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
    // A task with a scheduled start is an appointment, not a task for
    // the day: it is not in the day's tasks.
    scheduled_start: null,
    duration_minutes: 30,
    priority: null,
    project_id: null,
    completed_at: null,
    created: null,
    modified: null,
    recurrence: null,
  tags: [],
  },
  {
    // A task of another day: the way back of a task names the day it
    // is on, not the day that happens to be selected.
    uid: "t-2",
    title: "Book the room",
    description: null,
    status: "needs-action",
    assigned_date: WEDNESDAY_ISO,
    hard_deadline: null,
    scheduled_start: null,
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

  it("asks the API for the open tasks only, so a cancelled task stays out", async () => {
    const calls = stubFetch();
    renderCalendar();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });

    // The day shows the open work only: a cancelled task is a final
    // state and does not belong to a day. The filter is the API's
    // job, so it travels in the request.
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(call).toContain("status=needs-action");
    expect(call).toContain("status=in-progress");
    expect(call).not.toContain("status=canceled");
    expect(call).not.toContain("status=completed");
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

  it("shows the week as a stack of day cards from md up", async () => {
    stubFetch();
    stubMatchMedia(true);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    // Seven columns at this width leave 160px a column, and a task
    // title does not fit in 160px. The desktop gets the week as a
    // stack of days.
    expect(document.querySelectorAll("[data-day]")).toHaveLength(7);
  });

  it("shows the strip of days and one day below md", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    // The phone gets the strip and the day it picks.
    expect(document.querySelectorAll("[data-day]")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Monday/ }).length).toBeGreaterThan(0);
  });

  it("shows the day's tasks and the day's appointments", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar();

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    // The two kinds of thing are named apart: the tasks you assigned
    // to the day, and the appointments you booked for it.
    expect(screen.getByText("Today's tasks")).toBeInTheDocument();
    expect(screen.getByText("Appointments")).toBeInTheDocument();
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

  it("gives the day's task button the day and the way back", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar(`/calendar?week=${MONDAY_ISO}&day=${WEDNESDAY_ISO}`);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Wednesday/ })).toBeInTheDocument();
    });

    const link = screen.getByRole("link", { name: "Add task" });
    const href = link.getAttribute("href") ?? "";
    // The day the button was pressed on is the day the new task is
    // assigned to.
    expect(href).toContain(`assigned=${WEDNESDAY_ISO}`);
    // The way back lands on the same week and the same day.
    const back = decodeURIComponent(href.split("returnTo=")[1] ?? "");
    expect(back).toContain(`week=${MONDAY_ISO}`);
    expect(back).toContain(`day=${WEDNESDAY_ISO}`);
  });

  it("gives the day's appointment button the day at the default hour", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar(`/calendar?week=${MONDAY_ISO}&day=${WEDNESDAY_ISO}`);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Wednesday/ })).toBeInTheDocument();
    });

    const link = screen.getByRole("link", { name: "Add appointment" });
    const href = link.getAttribute("href") ?? "";
    // The new appointment starts at the default hour of that day.
    expect(href).toContain(`scheduled=${WEDNESDAY_ISO}T09%3A00`);
  });

  it("gives the day's task the way back to that day", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar(`/calendar?week=${MONDAY_ISO}&day=${MONDAY_ISO}`);

    await waitFor(() => {
      expect(screen.getByText("Write the report")).toBeInTheDocument();
    });

    const link = screen.getByRole("link", { name: "Write the report" });
    const href = link.getAttribute("href") ?? "";
    // The way back lands on the calendar, on the day the task is on.
    expect(href).toContain("/tasks/t-1?returnTo=");
    const back = decodeURIComponent(href.split("returnTo=")[1] ?? "");
    expect(back).toBe(`/calendar?week=${MONDAY_ISO}&day=${MONDAY_ISO}`);
  });

  it("gives the day's appointment the way back to that day", async () => {
    stubFetch();
    stubMatchMedia(false);
    renderCalendar(`/calendar?week=${MONDAY_ISO}&day=${MONDAY_ISO}`);

    await waitFor(() => {
      expect(screen.getByText("Standup")).toBeInTheDocument();
    });

    const link = screen.getByRole("link", { name: "Standup" });
    const href = link.getAttribute("href") ?? "";
    // An appointment that belongs to a task opens the task, and the way
    // back is the same calendar day.
    expect(href).toContain("/tasks/t-1?returnTo=");
    const back = decodeURIComponent(href.split("returnTo=")[1] ?? "");
    expect(back).toBe(`/calendar?week=${MONDAY_ISO}&day=${MONDAY_ISO}`);
  });

  it("gives the task of another day the way back to that day", async () => {
    stubFetch();
    stubMatchMedia(true);
    renderCalendar(`/calendar?week=${MONDAY_ISO}&day=${MONDAY_ISO}`);

    await waitFor(() => {
      expect(screen.getByText("Book the room")).toBeInTheDocument();
    });

    // The wide layout shows all seven days, so the card of the day
    // says which day it is.
    const card = document.querySelector(`[data-day="${WEDNESDAY_ISO}"]`);
    expect(card).not.toBeNull();
    const link = Array.from(card?.querySelectorAll("a") ?? []).find(
      (anchor) => anchor.textContent === "Book the room",
    );
    expect(link).toBeDefined();
    const href = link?.getAttribute("href") ?? "";
    const back = decodeURIComponent(href.split("returnTo=")[1] ?? "");
    expect(back).toBe(`/calendar?week=${MONDAY_ISO}&day=${WEDNESDAY_ISO}`);
  });
});
