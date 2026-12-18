import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { FocusClock } from "./FocusClock";

/**
 * The live focus clock.
 *
 * The clock is a view of the server's state: the poll says which
 * session is running, and the local tick counts the seconds. The test
 * stubs the poll and checks that the pill shows what the server
 * reported, and that there is no pill when nothing is running.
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

function stubFetch(sessions: Array<typeof RUNNING_SESSION>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/v1/productivity/time_log/active")) {
      return jsonResponse({ sessions, count: sessions.length });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/**
 * A fetch stub that never answers.
 *
 * The poll of the running sessions is pending, so the clock has to
 * say that it does not know yet.
 */
function stubPendingFetch() {
  const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderClock({ onlyWhenRunning = false }: { onlyWhenRunning?: boolean } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/tasks"]}>
        <ToastProvider>
          <FocusClock onlyWhenRunning={onlyWhenRunning} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the focus clock", () => {
  it("shows no pill when the poll returns no session", async () => {
    stubFetch([]);

    renderClock();

    // The idle state is the small "start focus" button, and there is
    // no session pill.
    await waitFor(() => {
      expect(screen.getByLabelText("Start focus")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: /Focus session/ })).toBeNull();
  });

  it("shows the label and the time of the running session", async () => {
    stubFetch([RUNNING_SESSION]);

    renderClock();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
    // The label is dropped below lg, so the time is what is always
    // there.
    expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it("the pill links to the focus page in the fullscreen overlay", async () => {
    stubFetch([RUNNING_SESSION]);

    renderClock();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
    // The pill is a link to the focus page with the `?fullscreen`
    // parameter: the tap opens the overlay, not only the page.
    const pill = screen.getByRole("link", { name: /Focus session/ });
    expect(pill).toHaveAttribute("href", "/focus?fullscreen=1");
  });

  it("asks the API for the running sessions", async () => {
    const fetchMock = stubFetch([RUNNING_SESSION]);

    renderClock();

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => String(call[0]).includes("/productivity/time_log/active")),
      ).toBe(true);
    });
  });

  it("says nothing at all while the poll is pending", () => {
    // The running session is not known yet. The clock draws nothing:
    // a placeholder in the top bar would be a pill that appears on
    // every page load and vanishes a moment later (ADR-046).
    stubPendingFetch();
    const view = renderClock({ onlyWhenRunning: true });

    expect(view.container.querySelector("[data-slot='skeleton']")).toBeNull();
    expect(screen.queryByLabelText("Start focus")).toBeNull();
  });
});
