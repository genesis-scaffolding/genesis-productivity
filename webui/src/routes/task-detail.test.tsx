import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { TaskDetail } from "./task-detail";

/**
 * The task detail.
 *
 * The detail is a path route, so the page reads the task from the API
 * by the uid of the path. The route owns the URL and the fetching;
 * the panel owns the task's own facts, its sections and its controls.
 */

const TASK = {
  uid: "t-1",
  title: "Pay the rent",
  description: "The rent is due",
  status: "needs-action",
  assigned_date: null,
  hard_deadline: "2026-12-24T12:00:00.000Z",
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

/** A project that carries a backlog designation (ADR-048). */
const BACKLOG_PROJECT = {
  uid: "p-1",
  name: "SE backlog",
  description: null,
  status: "needs-action",
  start_date: null,
  deadline: null,
  created: "2026-09-01T00:00:00.000Z",
  modified: "2026-09-01T00:00:00.000Z",
  tags: ["se"],
  backlog: { type: "se", states: ["idea", "doing"] },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDetail(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/tasks/:uid" element={<TaskDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const ENTRY = {
  uid: "j-1",
  type: "task",
  date: "2026-09-05",
  reference_date: null,
  title: "The rent is paid",
  content: "Paid it.",
  project_id: null,
  task_id: "t-1",
  created: "2026-09-05T00:00:00.000Z",
  modified: "2026-09-05T00:00:00.000Z",
};

/** Stub the API of the detail: the task, its projects and its entries. */
function stubDetail(entries: unknown[] = []) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === "/api/v1/productivity/tasks/t-1") return jsonResponse(TASK);
      if (url.startsWith("/api/v1/productivity/journals")) {
        return jsonResponse({ items: entries, total: entries.length, offset: 0, limit: 50 });
      }
      if (url.startsWith("/api/v1/productivity/projects")) {
        return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
      }
      return jsonResponse({ detail: "Not Found" }, 404);
    }),
  );
  return calls;
}

describe("the task detail", () => {
  it("shows the task of the path", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url === "/api/v1/productivity/tasks/t-1") return jsonResponse(TASK);
        if (url.startsWith("/api/v1/productivity/journals")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
        }
        if (url.startsWith("/api/v1/productivity/projects")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
        }
        return jsonResponse({ detail: "Not Found" }, 404);
      }),
    );

    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });
    expect(calls).toContain("/api/v1/productivity/tasks/t-1");
  });

  it("shows the task's facts in one list", async () => {
    stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The facts are rows of one list, not a grid of boxes.
    expect(screen.getByText("Priority")).toBeInTheDocument();
    expect(screen.getByText("Deadline")).toBeInTheDocument();
    // The deadline is in the app's own voice, not a short US date.
    expect(screen.getByText("Dec 24")).toBeInTheDocument();
  });

  it("shows the status once, as a fact of the task", async () => {
    stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The status is a row of the facts. It is not a chip above them
    // as well: the facts are the one rendering of it.
    expect(screen.getAllByText("Needs action").length).toBe(1);
    expect(screen.getByText("Status")).toBeInTheDocument();
  });

  it("renders the description as markdown", async () => {
    stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The description is the entity's own words, and they are
    // markdown.
    expect(screen.getByText("The rent is due")).toBeInTheDocument();
  });

  it("leaves out the fact the task does not have", async () => {
    stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The task has no project, no assigned day and no scheduled
    // start: there is no row for them.
    expect(screen.queryByText("Project")).toBeNull();
    expect(screen.queryByText("Assigned")).toBeNull();
    expect(screen.queryByText("Scheduled")).toBeNull();
  });

  it("links a journal entry to its own page", async () => {
    stubDetail([ENTRY]);
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("The rent is paid").length).toBeGreaterThan(0);
    });

    const link = screen.getAllByRole("link", { name: "The rent is paid" })[0];
    expect(link).toHaveAttribute("href", "/journal/j-1?returnTo=%2Ftasks%2Ft-1");
  });

  it("links a journal entry with the task page as the returnTo", async () => {
    stubDetail([ENTRY]);
    renderDetail("/tasks/t-1?returnTo=%2Ftasks%3Fstatus%3Dopen");

    await waitFor(() => {
      expect(screen.getAllByText("The rent is paid").length).toBeGreaterThan(0);
    });

    const link = screen.getAllByRole("link", { name: "The rent is paid" })[0];
    expect(link).toHaveAttribute(
      "href",
      "/journal/j-1?returnTo=%2Ftasks%2Ft-1%3FreturnTo%3D%252Ftasks%253Fstatus%253Dopen",
    );
  });

  it("offers to add a journal entry", async () => {
    stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: /add journal entry/i }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("New journal entry")).toBeInTheDocument();
  });

  it("links the edit to the task's own edit page", async () => {
    stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    const edit = screen.getByRole("link", { name: "Edit" });
    expect(edit).toHaveAttribute("href", "/tasks/t-1/edit?returnTo=%2Ftasks%2Ft-1");
  });

  it("asks before it deletes the task", async () => {
    const calls = stubDetail();
    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    const before = calls.length;

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(screen.getByText(/Delete "Pay the rent"\?/)).toBeInTheDocument();
    // The task is not deleted before it is confirmed.
    expect(calls.length).toBe(before);
  });

  it("says where the way back goes", async () => {
    stubDetail();
    renderDetail("/tasks/t-1?returnTo=%2Ftasks%3Fstatus%3Dneeds-action");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    const back = screen.getByRole("link", { name: /Back to the tasks/ });
    expect(back).toHaveAttribute("href", "/tasks?status=needs-action");
  });

  it("says where the way back goes when the reader came from the calendar", async () => {
    stubDetail();
    renderDetail("/tasks/t-1?returnTo=%2Fcalendar%3Fweek%3D2026-12-14%26day%3D2026-12-17");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The way back of a task of the calendar is the calendar, on that
    // day.
    const back = screen.getByRole("link", { name: /Back to the calendar/ });
    expect(back).toHaveAttribute("href", "/calendar?week=2026-12-14&day=2026-12-17");
  });

  it("shows the task's tags as a fact of the task", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/productivity/tasks/t-1") {
          return jsonResponse({ ...TASK, tags: ["se", "state:doing"] });
        }
        if (url.startsWith("/api/v1/productivity/journals")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
        }
        if (url.startsWith("/api/v1/productivity/projects")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
        }
        if (url.includes("/events")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
        }
        return jsonResponse({ detail: "Not Found" }, 404);
      }),
    );

    renderDetail("/tasks/t-1");

    await waitFor(() => {
      expect(screen.getAllByText("Pay the rent").length).toBeGreaterThan(0);
    });

    // The tags are a row of the facts, the way they are on the
    // project.
    expect(screen.getByText("Tags")).toBeInTheDocument();
    expect(screen.getByText("se")).toBeInTheDocument();
    expect(screen.getByText("state:doing")).toBeInTheDocument();
  });

  it("writes a state of your own as a tag", async () => {
    const patches: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "PATCH") {
          patches.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return jsonResponse({ ...TASK, project_id: "p-1", tags: ["state:writing"] });
        }
        if (url === "/api/v1/productivity/tasks/t-1") {
          return jsonResponse({ ...TASK, project_id: "p-1" });
        }
        if (url.startsWith("/api/v1/productivity/journals")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
        }
        if (url.startsWith("/api/v1/productivity/projects")) {
          return jsonResponse({ items: [BACKLOG_PROJECT], total: 1, offset: 0, limit: 500 });
        }
        if (url.includes("/events")) {
          return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
        }
        return jsonResponse({ detail: "Not Found" }, 404);
      }),
    );

    renderDetail("/tasks/t-1");

    // The free entry of the backlog-state select: a state the
    // project does not name.
    const input = await screen.findByLabelText("A state of your own");
    await userEvent.type(input, "writing{enter}");

    await waitFor(() => {
      expect(patches.length).toBe(1);
    });
    expect(patches[0]?.tags).toEqual(["state:writing"]);
  });

  it("says so when the task does not exist", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "Task not found" }, 404)),
    );

    renderDetail("/tasks/t-nope");

    await waitFor(() => {
      expect(screen.getByText("Task not found")).toBeInTheDocument();
    });
  });
});
