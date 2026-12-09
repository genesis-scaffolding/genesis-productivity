import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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
};

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/statistics")) {
      return jsonResponse(ROLLUP);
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
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <Statistics />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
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

  it("draws the daily chart as SVG, without a canvas", async () => {
    stubFetch();

    const { container } = renderStatistics();

    await waitFor(() => {
      expect(container.querySelector("svg")).not.toBeNull();
    });
    expect(container.querySelector("canvas")).toBeNull();
  });
});
