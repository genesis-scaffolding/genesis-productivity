import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProjectDetail } from "./project-detail";

/**
 * The project detail.
 *
 * The detail reuses the task table: the project is a fixed filter and
 * the project filter control is hidden, because the project is not the
 * user's choice here. The progress and the counts come from the
 * project's summary.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SUMMARY = {
  uid: "p-1",
  name: "Reading",
  description: "Read the book",
  status: "in-progress",
  start_date: null,
  deadline: "2026-12-24",
  total_tasks: 4,
  open_tasks: 3,
  completed_tasks: 1,
  canceled_tasks: 0,
  progress: 0.25,
  tags: [],
  backlog: null,
};

const TASK = {
  uid: "t-1",
  title: "Chapter one",
  description: null,
  status: "needs-action",
  assigned_date: null,
  hard_deadline: null,
  scheduled_start: null,
  duration_minutes: null,
  priority: 5,
  project_id: "p-1",
  completed_at: null,
  created: "2026-09-01T00:00:00.000Z",
  modified: "2026-09-01T00:00:00.000Z",
  recurrence: null,
    tags: [],
};

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/productivity/projects/p-1/summary")) {
      return jsonResponse(SUMMARY);
    }
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [{ ...SUMMARY, created: null, modified: null }], total: 1, offset: 0, limit: 500 });
    }
    if (url.startsWith("/api/v1/productivity/tasks")) {
      return jsonResponse({ items: [TASK], total: 1, offset: 0, limit: 50 });
    }
    if (url.includes("/events")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDetail(entry = "/projects/p-1") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <MemoryRouter initialEntries={[entry]}>
          <ToastProvider>
            <Routes>
              <Route path="/projects/:uid" element={<ProjectDetail />} />
              <Route path="/projects" element={<p>The project list</p>} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </LayoutProvider>
    </QueryClientProvider>,
  );
}

describe("the project detail", () => {
  it("shows the progress and the counts of the summary as facts", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Reading").length).toBeGreaterThan(0);
    });
    // The facts are rows of the list, the value beside the label.
    // There is no row of chips above them any more: the facts are
    // the one rendering of them.
    expect(screen.getByText("Progress").nextElementSibling).toHaveTextContent("25%");
    expect(screen.getByText("Open tasks").nextElementSibling).toHaveTextContent("3");
    expect(screen.getByText("Total tasks").nextElementSibling).toHaveTextContent("4");
  });

  it("shows the project's facts in one list", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Reading").length).toBeGreaterThan(0);
    });

    // The facts are the list under the title. The task table has a
    // status column of its own, so the facts are read inside the
    // list they belong to.
    const facts = within(screen.getByText("Total tasks").closest("dl") as HTMLElement);
    expect(facts.getByText("Status")).toBeInTheDocument();
    expect(facts.getByText("Completed")).toBeInTheDocument();
    expect(facts.getByText("Canceled")).toBeInTheDocument();
    // The deadline is in the app's own voice: "Dec 24".
    expect(facts.getByText("Deadline").nextElementSibling).toHaveTextContent("Dec 24");
    // The project has no start date, so there is no row for it.
    expect(facts.queryByText("Start")).toBeNull();
  });

  it("asks the API for the project's tasks with the project as a fixed filter", async () => {
    const calls = stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(calls.some((url) => url.includes("/api/v1/productivity/tasks"))).toBe(true);
    });
    const taskCall = calls.find((url) => url.startsWith("/api/v1/productivity/tasks")) ?? "";
    expect(taskCall).toContain("project_id=p-1");
  });

  it("hides the project filter control and the fixed project", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Chapter one").length).toBeGreaterThan(0);
    });
    // The control is gone, because the project is not the user's
    // choice here.
    expect(document.querySelector("#task-project")).toBeNull();
    // The fixed filter is not shown either: on a project's own page
    // the chip says the name of the page, and the page says it
    // better.
    expect(screen.queryByText("In project")).toBeNull();
  });

  it("opens a task of the project and comes back to the project", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Chapter one").length).toBeGreaterThan(0);
    });

    const task = screen.getAllByRole("link", { name: "Chapter one" })[0] as HTMLElement;
    const href = task.getAttribute("href") ?? "";
    expect(href.startsWith("/tasks/t-1?returnTo=")).toBe(true);
    // The way back carries the query string, so the table's filters
    // survive the trip to the task and back.
    const back = decodeURIComponent(href.split("returnTo=")[1] ?? "");
    expect(back.startsWith("/projects/p-1")).toBe(true);
    expect(back).toContain("status=");
  });

  it("links the adding of a task to the project", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Reading").length).toBeGreaterThan(0);
    });

    // The button sits with the task table, the way a section carries
    // its own action.
    const section = screen.getByRole("heading", { name: "Tasks" }).closest("section");
    const add = within(section as HTMLElement).getByRole("link", { name: /Add task/ });
    const href = add.getAttribute("href") ?? "";
    // The project is pre-picked, and the way back carries the query
    // string of this page.
    expect(href.startsWith("/tasks/new?project=p-1&returnTo=")).toBe(true);
    const back = decodeURIComponent(href.split("returnTo=")[1] ?? "");
    expect(back.startsWith("/projects/p-1")).toBe(true);
    expect(back).toContain("status=");
  });

  it("keeps the add task button on the phone", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Reading").length).toBeGreaterThan(0);
    });

    const section = screen.getByRole("heading", { name: "Tasks" }).closest("section");
    const add = within(section as HTMLElement).getByRole("link", { name: /Add task/ });
    // The button is on the screen at every width: it carries the
    // project, and the phone's capture button does not.
    expect(add.className.split(/\s+/)).not.toContain("hidden");
  });

  it("carries one add task button, and it is the one of the task section", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Reading").length).toBeGreaterThan(0);
    });

    // The page header does not carry a second one: the page has one
    // add task affordance of its own, and it knows the project.
    const header = screen.getByRole("heading", { level: 2 }).closest("header");
    expect(within(header as HTMLElement).queryByRole("link", { name: /Add task/ })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Add task/ })).toHaveLength(1);
  });

  it("links back to the project list", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Reading").length).toBeGreaterThan(0);
    });
    const back = screen.getByText("Back to the projects").closest("a");
    expect(back?.getAttribute("href")).toBe("/projects");
  });
});
