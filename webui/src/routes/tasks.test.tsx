import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Tasks } from "./tasks";

/**
 * The tasks page.
 *
 * The page is server-driven: it reads the list from the API and writes
 * the filters, the sort and the page back into the URL. The test stubs
 * the API and checks that the rows arrive and that the URL carries the
 * default sort and the default status selection.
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
  tags: [],
};

/** The viewport is the desktop one: the media query matches. */
function stubDesktop() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("48rem"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/tasks")) {
      return jsonResponse({ items: [TASK], total: 1, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
    }
    if (url.startsWith("/api/v1/productivity/recurrences")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
    }
    if (url.startsWith("/api/v1/productivity/tags")) {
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

/** The query string of the page, so the test can read the URL. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.search}</span>;
}

function renderTasks(entry = "/tasks") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <MemoryRouter initialEntries={[entry]}>
          <ToastProvider>
            <Tasks />
            <LocationProbe />
          </ToastProvider>
        </MemoryRouter>
      </LayoutProvider>
    </QueryClientProvider>,
  );
}

/** The row actions button of the first task row. */
function rowActions(): HTMLElement {
  const [button] = screen.getAllByLabelText("The actions of Pay the rent");
  if (!button) throw new Error("The row actions button is missing.");
  return button;
}

describe("the tasks page", () => {
  it("lists the tasks the API returns", async () => {
    stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });
  });

  it("offers the five row actions of the task table", async () => {
    stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    await userEvent.click(rowActions());

    for (const label of ["Open", "Focus", "Log session", "Edit", "Delete"]) {
      expect(screen.getByRole("menuitem", { name: label })).toBeInTheDocument();
    }
  });

  it("aligns a focus session to the task of the row", async () => {
    stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    await userEvent.click(rowActions());
    await userEvent.click(screen.getByRole("menuitem", { name: "Focus" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByLabelText("Session label")).toHaveValue("Pay the rent");
    });
  });

  it("logs a past session from the row", async () => {
    stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    await userEvent.click(rowActions());
    await userEvent.click(screen.getByRole("menuitem", { name: "Log session" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Log a past session")).toBeInTheDocument();
  });

  it("takes the parameter of a filter out of the URL when its chip is removed", async () => {
    stubDesktop();
    stubFetch();
    renderTasks("/tasks?q=rent&status=needs-action");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The chip is the filter's own handle: it removes the filter,
    // and the filter is the URL's parameter.
    await userEvent.click(screen.getByRole("button", { name: "Remove the filter Search: rent" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).not.toHaveTextContent("q=rent");
    });
    // The other parameters stay.
    expect(screen.getByTestId("location")).toHaveTextContent("status=needs-action");
  });

  it("asks the API under the version prefix, with the default sort", async () => {
    const calls = stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(taskCall).toContain("sort=assigned_date%3Aasc");
    expect(taskCall).toContain("sort=priority%3Adesc");
    expect(taskCall).toContain("status=needs-action");
    expect(taskCall).toContain("status=in-progress");
  });

  it("asks the API for the tasks without a project", async () => {
    const calls = stubFetch();
    renderTasks("/tasks?has_project=false");

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(taskCall).toContain("has_project=false");
  });

  it("asks the API for the tasks that are in no series", async () => {
    const calls = stubFetch();
    renderTasks("/tasks?has_series=false");

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(taskCall).toContain("has_series=false");
  });

  it("asks the API for every task when the presence filters say nothing", async () => {
    const calls = stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(taskCall).not.toContain("has_project");
    expect(taskCall).not.toContain("has_series");
  });

  it("asks the API for the tasks that carry one of the tags", async () => {
    const calls = stubFetch();
    renderTasks("/tasks?tag=state%3Ablocked&tag=review");

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    // The tag filter is a repeated parameter: the API keeps the
    // tasks that carry one of the tags (ADR-051).
    expect(taskCall).toContain("tag=state%3Ablocked");
    expect(taskCall).toContain("tag=review");
  });

  it("asks the API for every task when no tag is selected", async () => {
    const calls = stubFetch();
    renderTasks();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(taskCall).not.toContain("tag=");
  });
});
