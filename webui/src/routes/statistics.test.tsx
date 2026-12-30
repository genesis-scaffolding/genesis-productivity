import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/api/keys";
import { ToastProvider } from "@/providers/toast-provider";

import { Statistics } from "./statistics";

/**
 * The statistics page.
 *
 * The tab is the period (ADR-058): the page asks for the tab's period
 * and, for the week and the month tabs, the anchor in the URL. The
 * rollup is the API's: the page shows what the API reported.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const DAY = {
  work_minutes: 120,
  work_level: "floor",
  sleep_minutes: 480,
  sleep_level: "good",
  break_ratio: 0.2,
  break_ratio_level: "good",
  window_utilisation: 0.6,
  window_utilisation_level: "floor",
  off_window_minutes: 20,
  off_window_level: "minor",
  tasks_completed: 2,
  tasks_completed_level: "floor",
};

const CURRENT_WEEK = {
  work_minutes: 420,
  work_level: "missed",
  work_minutes_per_work_day: 84,
  active_days: 3,
  active_days_level: "partial",
  floor_days: 2,
  floor_days_level: "partial",
  gym_days: 1,
  gym_days_level: "partial",
  learning_days: 2,
  learning_days_level: "partial",
  late_start_days: 1,
  avg_start_lag_minutes: 45,
  tasks_completed: 3,
  week_over_week_delta: 20,
};

const WINDOW_DAYS = [
  { day: "2026-08-31", work_minutes: 90, work_level: "missed", sleep_minutes: 480, sleep_level: "good", workout_minutes: 0, workout_level: "none", learning_minutes: 0, learning_level: "none", family_minutes: 0, tasks_completed: 1, tasks_level: "floor" },
  { day: "2026-09-01", work_minutes: 60, work_level: "missed", sleep_minutes: 420, sleep_level: "good", workout_minutes: 30, workout_level: "met", learning_minutes: 0, learning_level: "none", family_minutes: 0, tasks_completed: 0, tasks_level: "none" },
  { day: "2026-09-02", work_minutes: 100, work_level: "floor", sleep_minutes: 360, sleep_level: "short", workout_minutes: 0, workout_level: "none", learning_minutes: 20, learning_level: "met", family_minutes: 10, tasks_completed: 2, tasks_level: "floor" },
  { day: "2026-09-03", work_minutes: 0, work_level: "missed", sleep_minutes: 480, sleep_level: "good", workout_minutes: 0, workout_level: "none", learning_minutes: 0, learning_level: "none", family_minutes: 0, tasks_completed: 0, tasks_level: "none" },
  { day: "2026-09-04", work_minutes: 120, work_level: "floor", sleep_minutes: 480, sleep_level: "good", workout_minutes: 0, workout_level: "none", learning_minutes: 0, learning_level: "none", family_minutes: 0, tasks_completed: 1, tasks_level: "floor" },
  { day: "2026-09-05", work_minutes: 200, work_level: "floor", sleep_minutes: 480, sleep_level: "good", workout_minutes: 0, workout_level: "none", learning_minutes: 0, learning_level: "none", family_minutes: 0, tasks_completed: 0, tasks_level: "none" },
  { day: "2026-09-06", work_minutes: 0, work_level: "missed", sleep_minutes: 480, sleep_level: "good", workout_minutes: 0, workout_level: "none", learning_minutes: 0, learning_level: "none", family_minutes: 0, tasks_completed: 0, tasks_level: "none" },
];

const WINDOW = {
  kind: "week",
  start: "2026-08-31",
  end: "2026-09-06",
  work_minutes: 420,
  work_level: "missed",
  work_minutes_per_work_day: 84,
  active_days: 3,
  active_days_level: "partial",
  floor_days: 2,
  floor_days_level: "partial",
  gym_days: 1,
  gym_days_level: "partial",
  learning_days: 2,
  learning_days_level: "partial",
  late_start_days: 1,
  median_start_lag_minutes: 45,
  tasks_completed: 3,
  tasks_completed_level: "good",
  family_minutes: 10,
  family_level: "missed",
  delta_minutes: 20,
  minutes_by_category: { work: 570, play: 25, workout: 30, personal: 0, other: 0, learning: 20 },
  work_minutes_total: 570,
  non_work_minutes_total: 75,
  work_to_life_ratio: 7.6,
  cycle_time: { completed: 3, median_minutes: 120, p85_minutes: 480, level: "fast" },
  days: WINDOW_DAYS,
  nights: WINDOW_DAYS.map((day) => ({ night: day.day, minutes: day.sleep_minutes })),
  buckets: WINDOW_DAYS.map((day) => ({
    day: day.day,
    hour: null,
    minutes_by_category: { work: day.work_minutes, play: 0, workout: day.workout_minutes, personal: 0, other: 0, learning: day.learning_minutes },
  })),
};

const ROLLUP = {
  period: "this-week",
  kpis: {
    total_minutes: 125,
    session_count: 5,
    avg_minutes: 25,
    tasks_touched: 2,
    minutes_by_category: { work: 100, play: 25, workout: 0, personal: 0, other: 0 },
  },
  tasks_completed: 3,
  daily: [
    { day: "2026-09-01", minutes: 60, minutes_by_category: { work: 60, play: 0, workout: 0, personal: 0, other: 0 } },
    { day: "2026-09-02", minutes: 65, minutes_by_category: { work: 40, play: 25, workout: 0, personal: 0, other: 0 } },
  ],
  by_task: [{ title: "Write the report", count: 3, total_seconds: 4500, avg_seconds: 1500 }],
  by_category: [
    { category: "work", total_seconds: 6000, count: 4 },
    { category: "play", total_seconds: 1500, count: 1 },
    { category: "workout", total_seconds: 0, count: 0 },
    { category: "personal", total_seconds: 0, count: 0 },
    { category: "other", total_seconds: 0, count: 0 },
  ],
  recent: [
    {
      uid: "l-1",
      start: "2026-09-02T09:00:00.000Z",
      label: "Writing",
      task_title: "Write the report",
      mode: "countdown",
      duration_seconds: 1500,
      category: "work",
    },
  ],
  scorecard: {
    as_of: "2026-09-04",
    day: DAY,
    current_week: CURRENT_WEEK,
    rolling: { streak: 3, rolling_7_mean: 95, rolling_30_mean: 88, volatility_30d: 12 },
    sleep_nights: [
      { night: "2026-08-29", minutes: 480 },
      { night: "2026-08-30", minutes: 420 },
      { night: "2026-08-31", minutes: 360 },
      { night: "2026-09-01", minutes: 480 },
      { night: "2026-09-02", minutes: 480 },
      { night: "2026-09-03", minutes: 480 },
      { night: "2026-09-04", minutes: 480 },
    ],
    window: WINDOW,
  },
};

/** A Today answer: the day window with hourly buckets. */
const TODAY_ROLLUP = {
  ...ROLLUP,
  period: "today",
  scorecard: {
    ...ROLLUP.scorecard,
    window: {
      ...WINDOW,
      kind: "day",
      start: "2026-09-04",
      end: "2026-09-04",
      buckets: [
        { day: "2026-09-04", hour: 9, minutes_by_category: { work: 30, play: 0, workout: 0, personal: 0, other: 0, learning: 0 } },
        { day: "2026-09-04", hour: 10, minutes_by_category: { work: 60, play: 0, workout: 0, personal: 0, other: 0, learning: 0 } },
        { day: "2026-09-04", hour: 11, minutes_by_category: { work: 30, play: 0, workout: 0, personal: 0, other: 0, learning: 0 } },
      ],
      minutes_by_category: { work: 120, play: 0, workout: 0, personal: 0, other: 0, learning: 0 },
    },
  },
};

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/statistics")) {
      return jsonResponse(url.includes("period=today") ? TODAY_ROLLUP : ROLLUP);
    }
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      return jsonResponse({ sessions: [], count: 0 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

/**
 * A stub whose running list the test can change.
 *
 * The page follows a session that ends on the server, and the
 * running-session poll is the signal. The stub answers that poll with
 * a list the test controls.
 */
function stubRunningFetch(state: { sessions: Array<{ uid: string }> }) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/statistics")) {
      return jsonResponse(TODAY_ROLLUP);
    }
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      return jsonResponse({ sessions: state.sessions, count: state.sessions.length });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderStatistics(entry = "/statistics") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <Statistics />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

/** The value of the KPI card with this label. */
function cardValue(label: string): string | undefined {
  const labelNode = screen
    .getAllByText(label)
    .find((node) => node.closest("[data-slot='stat-figure']"));
  const figure = labelNode?.closest("[data-slot='stat-figure']");
  return figure?.querySelector("[data-slot='stat-value']")?.textContent ?? undefined;
}

describe("the statistics page", () => {
  it("opens on Today with the glance and no period dropdown", async () => {
    stubFetch();

    renderStatistics();

    await waitFor(() => {
      expect(screen.getByText("Streak")).toBeInTheDocument();
    });
    expect(screen.getByText("3 days")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "This week" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "This month" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Period" })).not.toBeInTheDocument();
    // The Today tab shows the rhythm and today's life balance.
    expect(screen.getByText("Rhythm, today")).toBeInTheDocument();
    expect(screen.getByText("Life balance, today")).toBeInTheDocument();
    // The sleep trend lives on the week and month tabs, not here.
    expect(screen.queryByText("Sleep, last 7 nights")).not.toBeInTheDocument();
  });

  it("asks the API for the tab's period and anchor", async () => {
    const calls = stubFetch();

    renderStatistics("/statistics?tab=week&week=2026-09-07");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("period=this-week") && url.includes("week=2026-09-07"))).toBe(true);
    });
  });

  it("shows the week tab's glance, chart and details for the anchored week", async () => {
    stubFetch();

    renderStatistics("/statistics?tab=week&week=2026-08-31");

    await waitFor(() => {
      expect(screen.getByText("Week at a glance")).toBeInTheDocument();
    });
    expect(screen.getByText("Details, this week")).toBeInTheDocument();
    expect(screen.getByText("Life balance, this week")).toBeInTheDocument();
    expect(screen.getByText("Sleep, this week")).toBeInTheDocument();
    expect(cardValue("Total time")).toBe("125 min");
    expect(cardValue("Sessions completed")).toBe("5");
    expect(screen.getByText("By category")).toBeInTheDocument();
    expect(screen.getAllByText("Write the report").length).toBeGreaterThan(0);
    expect(screen.getByText("Writing")).toBeInTheDocument();
  });

  it("walks the week with the arrows", async () => {
    const user = userEvent.setup();
    stubFetch();

    renderStatistics("/statistics?tab=week&week=2026-08-31");

    await waitFor(() => {
      expect(screen.getByText("Week at a glance")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "The next week" }));
    // The caption moves to the next Monday's week.
    await waitFor(() => {
      expect(screen.queryByText("31 Aug – 6 Sep")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "The previous week" })).toBeInTheDocument();
  });

  it("shows the month tab's heatmap, effectiveness and sessions, not the sleep chart", async () => {
    stubFetch();

    renderStatistics("/statistics?tab=month&month=2026-09");

    await waitFor(() => {
      expect(screen.getByText("Month at a glance")).toBeInTheDocument();
    });
    expect(screen.getByText("Achievements")).toBeInTheDocument();
    expect(screen.getByText("Work floor")).toBeInTheDocument();
    expect(screen.getByText("Effectiveness, this month")).toBeInTheDocument();
    // The month tab no longer carries the sleep chart; the Week tab
    // keeps it.
    expect(screen.queryByText("Sleep, last 7 nights")).not.toBeInTheDocument();
    // The month's sessions are tabled, paged.
    expect(screen.getByText("Sessions, this month")).toBeInTheDocument();
    expect(screen.getByText("Writing")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
  });

  it("asks the API for the whole month's sessions", async () => {
    const calls = stubFetch();

    renderStatistics("/statistics?tab=month&month=2026-09");

    await waitFor(() => {
      expect(
        calls.some(
          (url) =>
            url.includes("period=this-month") &&
            url.includes("month=2026-09") &&
            url.includes("recent_limit=200"),
        ),
      ).toBe(true);
    });
  });

  it("keeps the default recent list on the other tabs", async () => {
    const calls = stubFetch();

    renderStatistics("/statistics?tab=week&week=2026-08-31");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("period=this-week"))).toBe(true);
    });
    expect(calls.some((url) => url.includes("recent_limit="))).toBe(false);
  });

  it("walks the month with the arrows", async () => {
    const user = userEvent.setup();
    stubFetch();

    renderStatistics("/statistics?tab=month&month=2026-09");

    await waitFor(() => {
      expect(screen.getByText("Month at a glance")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "The next month" }));
    await waitFor(() => {
      expect(screen.queryByText("September 2026")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "The previous month" })).toBeInTheDocument();
  });

  it("lands an old ?period= bookmark on Today", async () => {
    const calls = stubFetch();

    renderStatistics("/statistics?period=last-30-days");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("period=today"))).toBe(true);
    });
    expect(screen.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
  });

  it("refetches the rollup when a session leaves the running list", async () => {
    const state = { sessions: [{ uid: "l-1" }] };
    const calls = stubRunningFetch(state);
    const { client } = renderStatistics();

    await waitFor(() => {
      expect(calls.filter((url) => url.includes("/productivity/statistics")).length).toBe(1);
    });
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.timeLog.active)).toEqual({
        sessions: [{ uid: "l-1" }],
        count: 1,
      });
    });

    state.sessions = [];
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });

    await waitFor(() => {
      expect(calls.filter((url) => url.includes("/productivity/statistics")).length).toBe(2);
    });
  });

  it("draws the daily chart as SVG, without a canvas", async () => {
    stubFetch();

    const { container } = renderStatistics("/statistics?tab=week&week=2026-08-31");

    await waitFor(() => {
      expect(container.querySelector("svg")).not.toBeNull();
    });
    expect(container.querySelector("canvas")).toBeNull();
  });
});