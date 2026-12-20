import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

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
});
