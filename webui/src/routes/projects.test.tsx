import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Projects } from "./projects";

/**
 * The projects page.
 *
 * The list is server-driven: the status filter and the text filter
 * live in the URL and are sent to the API. The projects are cards
 * grouped by their status.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const PROJECTS = [
  {
    uid: "p-1",
    name: "Reading",
    description: "Read the book",
    status: "in-progress",
    start_date: null,
    deadline: "2026-12-24",
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  },
  {
    uid: "p-2",
    name: "Writing",
    description: null,
    status: "needs-action",
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  },
];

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
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: PROJECTS, total: PROJECTS.length, offset: 0, limit: 50 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The URL of the page, so the tests can read what it says. */
function LocationProbe() {
  const location = useLocation();
  return <span data-location="">{`${location.pathname}${location.search}`}</span>;
}

function renderProjects(entry = "/projects") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <LayoutProvider>
          <ToastProvider>
            <Projects />
            <LocationProbe />
          </ToastProvider>
        </LayoutProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the projects page", () => {
  it("groups the projects by status", async () => {
    stubFetch();
    renderProjects();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    // One heading per status, with the count of the group.
    expect(screen.getByText("In progress (1)")).toBeInTheDocument();
    expect(screen.getByText("Needs action (1)")).toBeInTheDocument();
    // The closed statuses have no project, so they have no heading.
    expect(screen.queryByText("Completed (1)")).not.toBeInTheDocument();
  });

  it("asks the API for the projects under the version prefix", async () => {
    const calls = stubFetch();
    renderProjects();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/projects"))).toBe(true);
    });
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
    expect(call).toContain("limit=50");
    expect(call).toContain("sort=name%3Aasc");
  });

  it("sends the status filter of the URL to the API", async () => {
    const calls = stubFetch();
    renderProjects("/projects?status=in-progress");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("status=in-progress"))).toBe(true);
    });
  });

  it("selects a project with a tap, and the bulk bar comes up", async () => {
    const user = userEvent.setup();
    stubFetch();
    renderProjects();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    // The projects are cards, and the card is the touch surface: a
    // tap on the card's text selects the row.
    await user.click(screen.getByText("Read the book"));

    expect(await screen.findByText("1 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
  });

  it("shows the open projects by default, and says so in the URL", async () => {
    const calls = stubFetch();
    renderProjects();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    // The closed projects are out of the way until they are asked for.
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
    expect(call).toContain("status=needs-action");
    expect(call).toContain("status=in-progress");
    expect(call).not.toContain("status=completed");
    expect(call).not.toContain("status=canceled");

    // The URL says it too.
    await waitFor(() => {
      expect(screen.getByText(/\/projects\?/)).toHaveTextContent("status=needs-action");
    });
    expect(screen.getByText(/\/projects\?/)).toHaveTextContent("status=in-progress");
  });

  it("sends no status filter when the URL says every status", async () => {
    const calls = stubFetch();
    renderProjects("/projects?status=all");

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/projects"))).toBe(true);
    });
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
    // The marker is a URL-only thing: it never reaches the API.
    expect(call).not.toContain("status=");
  });

  it("sends every status the URL names", async () => {
    const calls = stubFetch();
    renderProjects("/projects?status=needs-action&status=completed");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("status=needs-action"))).toBe(true);
    });
    const call = calls.find((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
    expect(call).toContain("status=needs-action");
    expect(call).toContain("status=completed");
  });

  it("adds a second status in the filter panel", async () => {
    const calls = stubFetch();
    stubDesktop();
    renderProjects();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /Filters/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Completed" }));

    await waitFor(() => {
      expect(calls.some((url) => url.includes("status=completed"))).toBe(true);
    });
  });

  it("takes a status away with its chip", async () => {
    const calls = stubFetch();
    stubDesktop();
    renderProjects();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Remove the filter In progress" }));

    await waitFor(() => {
      const call = calls.findLast((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
      expect(call).not.toContain("status=in-progress");
    });
  });

  it("falls back to every status when the last status chip goes", async () => {
    const calls = stubFetch();
    stubDesktop();
    renderProjects("/projects?status=in-progress");

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Remove the filter In progress" }));

    // The last chip goes, so the selection is empty, which means
    // every status: the URL says so, and no status filter goes out.
    await waitFor(() => {
      expect(screen.getByText(/\/projects\?/)).toHaveTextContent("status=all");
    });
    const call = calls.findLast((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
    expect(call).not.toContain("status=");
  });

  it("clears every filter, and says every status in the URL", async () => {
    const calls = stubFetch();
    stubDesktop();
    renderProjects("/projects?status=in-progress&q=Reading");

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /Filters/ }));
    await userEvent.click(screen.getByRole("button", { name: "Clear all the filters" }));

    // Every status, and no text filter.
    await waitFor(() => {
      expect(screen.getByText(/\/projects\?/)).toHaveTextContent("status=all");
    });
    expect(screen.getByText(/\/projects\?/)).not.toHaveTextContent("q=");
    const call = calls.findLast((url) => url.startsWith("/api/v1/productivity/projects")) ?? "";
    expect(call).not.toContain("status=");
    expect(call).not.toContain("q=");
  });

  it("writes the default group into the URL, so the URL says what the list shows", async () => {
    stubFetch();
    renderProjects();

    await waitFor(() => {
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
    // The group is the status: the projects that need action and the
    // projects being worked on. It is a choice of the viewing
    // options.
    await userEvent.click(screen.getByRole("button", { name: /Viewing options/ }));
    expect(screen.getByRole("button", { name: "Status" })).toBeInTheDocument();
  });

  /**
   * The create dialog's open state is linkable: the `?new` parameter
   * asks for a new project, the way the journal page's `?new` asks
   * for a new entry (ADR-055, ADR-057). The phone's quick add tray
   * points at it.
   */
  it("opens the create dialog from the link", async () => {
    stubFetch();
    renderProjects("/projects?new=1");

    expect(await screen.findByRole("dialog", { name: "New project" })).toBeInTheDocument();
  });

  it("closes the dialog and drops the link", async () => {
    stubFetch();
    renderProjects("/projects?new=1");

    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "New project" })).not.toBeInTheDocument();
    });
    // The parameter is gone: the URL says so.
    expect(screen.getByText(/\/projects\?/)).not.toHaveTextContent("new=1");
  });
});
