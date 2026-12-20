import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/api/keys";
import { ToastProvider } from "@/providers/toast-provider";

import { Statistics } from "./statistics";

/**
 * The statistics page.
 *
 * The period selector lives in the URL, and the rollup is the API's:
 * the page asks for the period and shows what the API reported.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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
    day: {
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
    },
    week: {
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
    },
    month: {
      work_minutes: 1800,
      work_level: "floor",
      work_minutes_per_work_day: 150,
      active_days: 10,
      floor_days: 8,
      gym_days: 4,
      learning_days: 6,
      late_start_days: 2,
      median_start_lag_minutes: 30,
      tasks_completed: 14,
      month_over_month_delta: -10,
      family_minutes: 150,
      family_level: "met",
    },
    rolling: {
      streak: 3,
      rolling_7_mean: 95,
      rolling_30_mean: 88,
      volatility_30d: 12,
    },
    cycle_time: {
      completed: 14,
      median_minutes: 120,
      p85_minutes: 480,
      level: "fast",
    },
    life_balance: {
      work_minutes: 2400,
      non_work_minutes: 600,
      work_to_life_ratio: 4,
    },
    minutes_by_category: { work: 2400, play: 300, workout: 200, personal: 100, other: 0 },
    week_days: [
      { day: "2026-08-31", work_minutes: 90 },
      { day: "2026-09-01", work_minutes: 60 },
      { day: "2026-09-02", work_minutes: 100 },
      { day: "2026-09-03", work_minutes: 0 },
      { day: "2026-09-04", work_minutes: 120 },
    ],
    sleep_nights: [
      { night: "2026-08-29", minutes: 480 },
      { night: "2026-08-30", minutes: 420 },
      { night: "2026-08-31", minutes: 360 },
      { night: "2026-09-01", minutes: 480 },
      { night: "2026-09-02", minutes: 480 },
      { night: "2026-09-03", minutes: 480 },
      { night: "2026-09-04", minutes: 480 },
    ],
  },
};

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/statistics")) {
      return jsonResponse(ROLLUP);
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
      return jsonResponse(ROLLUP);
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
  // The label also appears in the category table below, so the
  // figure is the one inside the strip.
  const labelNode = screen
    .getAllByText(label)
    .find((node) => node.closest("[data-slot='stat-figure']"));
  const figure = labelNode?.closest("[data-slot='stat-figure']");
  return figure?.querySelector("[data-slot='stat-value']")?.textContent ?? undefined;
}

describe("the statistics page", () => {
  it("shows the glance above the details", async () => {
    stubFetch();

    renderStatistics();

    await waitFor(() => {
      expect(screen.getByText("Streak")).toBeInTheDocument();
    });
    // The streak reading: three days at the floor.
    expect(screen.getByText("3 days")).toBeInTheDocument();
    // The level badge of today's work (and of the month): at the floor.
    expect(screen.getAllByText("At floor").length).toBeGreaterThan(0);
    // The details section is period-labelled and below the glance.
    expect(screen.getByText("Details, this week")).toBeInTheDocument();
  });

  it("asks the API for the period in the URL", async () => {
    const calls = stubFetch();

    renderStatistics("/statistics?period=today");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("period=today"))).toBe(true);
    });
  });

  it("shows the KPI row of the rollup", async () => {
    stubFetch();

    renderStatistics();

    await waitFor(() => {
      expect(cardValue("Total time")).toBe("125 min");
    });
    expect(cardValue("Sessions completed")).toBe("5");
    expect(cardValue("Avg session")).toBe("25 min");
    expect(cardValue("Tasks completed")).toBe("3");
  });

  it("shows the category table, the by-task table and the recent sessions", async () => {
    stubFetch();

    renderStatistics();

    await waitFor(() => {
      expect(cardValue("Sessions completed")).toBe("5");
    });
    expect(screen.getByText("By category")).toBeInTheDocument();
    // The category table (and the chart's legend).
    expect(screen.getAllByText("Workout").length).toBeGreaterThan(0);
    // The by-task table and the recent sessions.
    expect(screen.getAllByText("Write the report").length).toBeGreaterThan(0);
    expect(screen.getByText("Writing")).toBeInTheDocument();
  });

  /**
   * The rollup follows a session that ends.
   *
   * The page reads the same statistics query as the focus page, so it
   * follows the end of a session the same way: the running-session
   * poll is the signal, and the rollup is refetched once.
   */
  it("refetches the rollup when a session leaves the running list", async () => {
    const state = { sessions: [{ uid: "l-1" }] };
    const calls = stubRunningFetch(state);
    const { client } = renderStatistics();

    await waitFor(() => {
      expect(calls.filter((url) => url.includes("/productivity/statistics")).length).toBe(1);
    });
    // The poll has answered: the session is running.
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.timeLog.active)).toEqual({
        sessions: [{ uid: "l-1" }],
        count: 1,
      });
    });

    // The server stopped the session: it is not running any more.
    state.sessions = [];
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });

    await waitFor(() => {
      expect(calls.filter((url) => url.includes("/productivity/statistics")).length).toBe(2);
    });
  });

  it("draws the daily chart as SVG, without a canvas", async () => {
    stubFetch();

    const { container } = renderStatistics();

    await waitFor(() => {
      expect(container.querySelector("svg")).not.toBeNull();
    });
    expect(container.querySelector("canvas")).toBeNull();
  });
});
