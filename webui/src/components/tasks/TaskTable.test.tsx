import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CollectionPage, TaskOut } from "@/api/types";
import { queryKeys } from "@/api/keys";
import { useTaskList } from "@/api/queries";
import type { ViewChoice } from "@/lib/view-mode";
import { formatDayLabel } from "@/lib/format";
import type { TaskColumnId } from "@/lib/task-sort";
import type { TaskFilters } from "@/lib/filters";
import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { TaskTable } from "./TaskTable";

/**
 * The outbox items the pending marker reads. The store is mocked
 * in this file, so the marker is driven by the items the test
 * puts in, not by IndexedDB (absent in jsdom).
 */
const outboxItems: Array<{ id: string; kind: string; payload: unknown }> = [];

vi.mock("@/lib/outbox-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/outbox-store")>();
  return {
    ...actual,
    outboxStore: {
      ...actual.outboxStore,
      list: async () => outboxItems,
    },
    onOutboxChange: () => () => {},
  };
});

/**
 * The task table.
 *
 * The selection survives a page change and a filter change by design,
 * so the selected tasks are not always the tasks on the page. The bulk
 * bar has to name the ones it cannot see, so it reads them from the
 * API.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function task(
  uid: string,
  title: string,
  hardDeadline: string | null = null,
  status: TaskOut["status"] = "needs-action",
): TaskOut {
  return {
    uid,
    title,
    description: null,
    status,
    assigned_date: null,
    hard_deadline: hardDeadline,
    scheduled_start: null,
    duration_minutes: null,
    priority: 5,
    project_id: null,
    completed_at: status === "completed" ? "2026-01-10T09:00:00Z" : null,
    created: null,
    modified: null,
    recurrence: null,
  tags: [],
  };
}

const TASKS: Record<string, TaskOut> = {
  "t-1": task("t-1", "One"),
  "t-2": task("t-2", "Two"),
  "t-3": task("t-3", "Three", "2026-01-15T12:00:00Z"),
  "t-done": task("t-done", "A finished task", null, "completed"),
  "t-canceled": task("t-canceled", "A canceled task", null, "canceled"),
  "t-progress": task("t-progress", "A task in progress", null, "in-progress"),
};

/** The day of a deadline, as the table's dates write it. */
const DEADLINE_DAY = formatDayLabel(new Date("2026-01-15T12:00:00Z"));

const EMPTY_FILTERS: TaskFilters = {
  status: [],
  project: "",
  hasProject: "any",
  hasSeries: "any",
  tags: [],
  q: "",
  from: "",
  to: "",
};

function renderTable(
  rows: TaskOut[],
  columns?: TaskColumnId[],
  selectable = true,
  view: ViewChoice = "auto",
  options: { refusePatch?: boolean } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A copy of the tasks, per render: the patch writes into it, and a
  // test's completed task must not leak into the next test.
  const tasks: Record<string, TaskOut> = Object.fromEntries(
    Object.entries(TASKS).map(([uid, t]) => [uid, { ...t }]),
  );
  const fetchMock = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
    const url = String(args[0]);
    const init = args[1];
    if (url.startsWith("/api/v1/productivity/tasks/")) {
      const uid = decodeURIComponent(url.split("/").pop() ?? "");
      const found = tasks[uid];
      if (!found) return jsonResponse({ detail: "not found" }, 404);
      // The patch: the optimistic write is already in the cache, so
      // the mock applies the body and answers with the row it holds.
      if (init?.method === "PATCH") {
        if (options.refusePatch) {
          return jsonResponse({ detail: "The task cannot be completed." }, 409);
        }
        const body = JSON.parse(String(init.body)) as { status?: TaskOut["status"] };
        const next = { ...found, status: body.status ?? found.status };
        tasks[uid] = next;
        return jsonResponse(next);
      }
      return jsonResponse(found);
    }
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
    }
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", fetchMock);

  function table(currentRows: TaskOut[], page: number) {
    return (
      <TaskTable
        rows={currentRows}
        total={2}
        page={page}
        pageSize={1}
        onPageChange={vi.fn()}
        filters={EMPTY_FILTERS}
        onFiltersChange={vi.fn()}
        status={{ statuses: [], all: true }}
        onStatusChange={vi.fn()}
        sort={[]}
        onSortChange={vi.fn()}
        openHref={(row) => `/tasks/${encodeURIComponent(row.uid)}`}
        columns={columns}
        selectable={selectable}
        view={view}
      />
    );
  }

  const rendered = render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <ToastProvider>
          <MemoryRouter>{table(rows, 1)}</MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </QueryClientProvider>,
  );

  return {
    client,
    fetchMock,
    /** The page changes: the rows change, the selection does not. */
    nextPage: (rows: TaskOut[]) =>
      rendered.rerender(
        <QueryClientProvider client={client}>
          <LayoutProvider>
            <ToastProvider>
              <MemoryRouter>{table(rows, 2)}</MemoryRouter>
            </ToastProvider>
          </LayoutProvider>
        </QueryClientProvider>,
      ),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  outboxItems.length = 0;
});

describe("the complete control", () => {
  /**
   * The status of a task, as every list in the cache holds it.
   *
   * The list is what the table renders from, so it is the cache the
   * optimistic write has to reach. The detail is not in the cache
   * here (the page has not opened the task), so the list is the
   * source of truth in the test.
   */
  function cachedStatus(client: QueryClient, uid: string): TaskOut["status"] | undefined {
    for (const [, data] of client.getQueriesData<CollectionPage<TaskOut>>({
      queryKey: queryKeys.tasks.all,
    })) {
      const item = (data?.items ?? []).find((candidate) => candidate.uid === uid);
      if (item) return item.status;
    }
    return undefined;
  }

  /**
   * A table that reads its rows from the query cache, the way the
   * tasks page does: the optimistic write lands in the cache, and the
   * table re-renders from it in the same frame.
   */
  function renderLiveTable(
    rows: TaskOut[],
    view: ViewChoice = "table",
    options: { refusePatch?: boolean } = {},
  ) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tasks: Record<string, TaskOut> = Object.fromEntries(
      Object.entries(TASKS).map(([uid, t]) => [uid, { ...t }]),
    );
    const fetchMock = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
      const url = String(args[0]);
      const init = args[1];
      if (url.startsWith("/api/v1/productivity/tasks?")) {
        return jsonResponse({
          items: rows.map((row) => ({ ...tasks[row.uid] })),
          total: rows.length,
          offset: 0,
          limit: 50,
        });
      }
      if (url.startsWith("/api/v1/productivity/tasks/")) {
        const uid = decodeURIComponent(url.split("/").pop() ?? "");
        const found = tasks[uid];
        if (!found) return jsonResponse({ detail: "not found" }, 404);
        if (init?.method === "PATCH") {
          if (options.refusePatch) {
            return jsonResponse({ detail: "The task cannot be completed." }, 409);
          }
          const body = JSON.parse(String(init.body)) as { status?: TaskOut["status"] };
          const next: TaskOut = {
            ...found,
            status: body.status ?? found.status,
            completed_at: body.status === "completed" ? "2026-12-11T10:00:00Z" : null,
          };
          tasks[uid] = next;
          return jsonResponse(next);
        }
        return jsonResponse(found);
      }
      if (url.startsWith("/api/v1/productivity/projects")) {
        return jsonResponse({ items: [], total: 0, offset: 0, limit: 50 });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    function Page() {
      const query = useTaskList({ limit: 50, offset: 0, sort: [] });
      return (
        <TaskTable
          rows={query.data?.items ?? []}
          loading={query.isPending}
          total={query.data?.total ?? 0}
          page={1}
          pageSize={50}
          onPageChange={vi.fn()}
          filters={EMPTY_FILTERS}
          onFiltersChange={vi.fn()}
          status={{ statuses: [], all: true }}
          onStatusChange={vi.fn()}
          sort={[]}
          onSortChange={vi.fn()}
          openHref={(row) => `/tasks/${encodeURIComponent(row.uid)}`}
          selectable
          view={view}
        />
      );
    }

    render(
      <QueryClientProvider client={client}>
        <LayoutProvider>
          <ToastProvider>
            <MemoryRouter>
              <Page />
            </MemoryRouter>
          </ToastProvider>
        </LayoutProvider>
      </QueryClientProvider>,
    );
    return { client, fetchMock };
  }

  it("completes the row in the same frame, and the row reads as done", async () => {
    const user = userEvent.setup();
    const { client, fetchMock } = renderLiveTable([TASKS["t-1"] as TaskOut]);
    await screen.findByRole("checkbox", { name: "Complete One" });

    await user.click(screen.getByRole("checkbox", { name: "Complete One" }));

    // The optimistic write is in the cache before the request answers:
    // the list says completed, and the row re-renders from the cache
    // in the same frame.
    await waitFor(() => {
      expect(cachedStatus(client, "t-1")).toBe("completed");
      expect(screen.getByText("One").className).toContain("line-through");
      expect(screen.getByRole("checkbox", { name: "Reopen One" })).toBeInTheDocument();
    });

    // And the request is the one that completes.
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          (call) => String(call[0]).includes("/tasks/t-1") && call[1]?.method === "PATCH",
        ),
      ).toBe(true),
    );
  });

  it("reopens the row to the status it had, when the tick is undone", async () => {
    const user = userEvent.setup();
    const { client } = renderLiveTable([TASKS["t-progress"] as TaskOut]);
    await screen.findByRole("checkbox", { name: "Complete A task in progress" });

    // The task is in progress. Complete it, and it comes back the way
    // it was when the tick is undone.
    await user.click(screen.getByRole("checkbox", { name: "Complete A task in progress" }));
    expect(cachedStatus(client, "t-progress")).toBe("completed");

    await user.click(await screen.findByRole("checkbox", { name: "Reopen A task in progress" }));
    expect(cachedStatus(client, "t-progress")).toBe("in-progress");
  });

  it("leaves the canceled row inert: its checkbox cannot be toggled", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderLiveTable([TASKS["t-canceled"] as TaskOut]);

    const checkbox = (await screen.findByRole("checkbox", { name: "Complete A canceled task" })) as HTMLElement;
    expect(checkbox).toBeDisabled();

    await user.click(checkbox).catch(() => undefined);
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === "PATCH")).toBe(false);
  });

  it("reverts the row and says so, when the patch is refused", async () => {
    const user = userEvent.setup();
    const { client } = renderLiveTable([TASKS["t-1"] as TaskOut], "table", { refusePatch: true });
    await screen.findByRole("checkbox", { name: "Complete One" });

    await user.click(screen.getByRole("checkbox", { name: "Complete One" }));

    // The optimistic write is there for a frame, and the refusal puts
    // the row back and names the problem.
    await waitFor(() => {
      expect(cachedStatus(client, "t-1")).toBe("needs-action");
    });
    await screen.findByText("The task cannot be completed.");
  });
});

describe("the task table's selection", () => {
  it("names the row by its title, so the label says which task", () => {
    renderTable([TASKS["t-1"] as TaskOut]);

    // The selection lives in the row's menu, and the menu names the
    // row by its title: "t-1" tells nobody which task.
    expect(screen.getAllByRole("button", { name: "The actions of One" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "The actions of t-1" })).toBeNull();
  });

  it("offers the row as a real link", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-1"] as TaskOut]);

    // The row's menu carries the "Open" affordance.
    await user.click(screen.getAllByRole("button", { name: "The actions of One" })[0] as HTMLElement);

    // Radix gives the menu item the role, so the anchor is a
    // "menuitem" that is an <a> with an href.
    const open = await screen.findByRole("menuitem", { name: "Open" });
    expect(open.tagName).toBe("A");
    expect(open).toHaveAttribute("href", "/tasks/t-1");
  });

  it("names the selected tasks that are not on the page", async () => {
    const user = userEvent.setup();
    const { fetchMock, nextPage } = renderTable([TASKS["t-1"] as TaskOut]);

    // Select the task of the first page, from the row's menu: the
    // row's checkbox is the complete control, and the selection has
    // its home in the menu.
    await user.click(screen.getAllByRole("button", { name: "The actions of One" })[0] as HTMLElement);
    await user.click(await screen.findByRole("menuitem", { name: "Select" }));

    // The page changes: the task is not on it any more, but the
    // selection keeps it.
    nextPage([TASKS["t-2"] as TaskOut]);

    // The bar reads the task it cannot see.
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("/tasks/t-1"))).toBe(true),
    );

    await user.click(screen.getByRole("button", { name: "Show" }));

    expect(await screen.findByText("One")).toBeInTheDocument();
    expect(screen.getByText("(not on this page)")).toBeInTheDocument();
  });

  it("turns the complete tick boxes off while the selection is on", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-1"] as TaskOut, TASKS["t-2"] as TaskOut]);

    // Before the selection, the tick boxes are live.
    expect(
      screen.getByRole("checkbox", { name: "Complete One" }),
    ).not.toBeDisabled();

    // A selection is on, and the tapable things that are not the
    // selection go quiet: the complete tick box is one of them, on
    // every row, so a tap meant for a task cannot land on the tick.
    await user.click(screen.getByRole("button", { name: "The actions of One" }));
    await user.click(await screen.findByRole("menuitem", { name: "Select" }));

    expect(screen.getByRole("checkbox", { name: "Complete One" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Complete Two" })).toBeDisabled();
  });
});

/**
 * The card layout, below md.
 *
 * The card names the task and links to it, and it always shows the
 * status badge and the deadline (plan 7.7).
 *//**
 * The phone.
 *
 * The phone draws the list automatically: a table on a phone is a
 * table that scrolls sideways and a finger has to hunt for the column
 * it wants.
 */
describe("the task table on a phone", () => {
  it("draws the cards even when the reader asked for the table", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "table");

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0);
  });
});

describe("the task table's cards", () => {
  it("renders the title as the card's heading", () => {
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    expect(screen.getByRole("heading", { name: "One" })).toBeInTheDocument();
  });

  it("renders the card's heading as a link to the task", () => {
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const heading = screen.getByRole("heading", { name: "One" });
    const link = within(heading).getByRole("link", { name: "One" });
    expect(link).toHaveAttribute("href", "/tasks/t-1");
  });

  it("renders the card's heading as an anchor, so it can be middle-clicked", () => {
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const heading = screen.getByRole("heading", { name: "One" });
    const link = within(heading).getByRole("link", { name: "One" });
    expect(link.tagName).toBe("A");
  });

  it("carries the complete checkbox in a column of its own, centered on the card", () => {
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const card = screen.getByRole("heading", { name: "One" }).closest("[role='listitem']") as HTMLElement;

    // The checkbox of the card is the complete control: visible, in
    // its own column that runs the height of the card, and centered
    // in it. It is not tucked away: a tap on it completes the row.
    const checkbox = within(card).getByRole("checkbox", { name: "Complete One" });
    expect(checkbox).toBeInTheDocument();
    expect(checkbox.className).not.toContain("opacity-0");
    expect(checkbox.className).not.toContain("pointer-events-none");

    // The column carries the center, and it stretches with the card.
    const column = checkbox.parentElement as HTMLElement;
    expect(column.className).toContain("items-center");
  });

  it("selects the card when a part of it that does nothing is tapped: the tap is the selection", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const card = screen.getByRole("heading", { name: "One" }).closest("[role='listitem']") as HTMLElement;
    expect(card.getAttribute("data-selected")).toBeNull();

    // The status pill: it does nothing, and the card is the touch
    // surface of the selection, so the tap selects the row. The
    // complete is the checkbox, and the selection is the card.
    await user.click(within(card).getByText("Needs action"));

    expect(card.getAttribute("data-selected")).toBe("true");
  });

  it("does not select the card when its title is tapped", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const heading = screen.getByRole("heading", { name: "One" });
    const card = heading.closest("[role='listitem']") as HTMLElement;
    await user.click(within(heading).getByRole("link", { name: "One" }));

    expect(card.getAttribute("data-selected")).toBeNull();
  });

  it("shows the status and the deadline on the card, as pills", () => {
    renderTable([TASKS["t-3"] as TaskOut], undefined, true, "cards");

    const heading = screen.getByRole("heading", { name: "Three" });
    const card = heading.closest("[role='listitem']") as HTMLElement;

    // The card carries the facts: a card that says
    // "STATUS Needs action" is a form.
    expect(within(card).getByText("Needs action")).toBeInTheDocument();
    expect(within(card).queryByText("Status")).toBeNull();
    expect(within(card).queryByText("Deadline")).toBeNull();

    // The deadline is in words. This task's deadline is in the past,
    // so it is overdue.
    expect(within(card).getByText("Overdue")).toBeInTheDocument();
  });
});

/**
 * The title.
 *
 * The title is a link to the task, and the title is renamed on the
 * task's own page.
 */
describe("the task table's pending marker", () => {
  it("marks a row whose uid has a queued patch", async () => {
    outboxItems.push({
      id: "q-1",
      kind: "patch_task",
      payload: { uid: "t-1", status: "completed" },
    });
    renderTable([TASKS["t-1"] as TaskOut, TASKS["t-2"] as TaskOut]);

    const marker = await screen.findByLabelText("waiting to sync");
    expect(marker.textContent).toContain("waiting to sync");
    // Only the queued row is marked: one marker for two rows.
    expect(screen.getAllByLabelText("waiting to sync")).toHaveLength(1);
  });

  it("marks nothing while the outbox is empty", async () => {
    renderTable([TASKS["t-1"] as TaskOut]);
    await screen.findByRole("link", { name: "One" });
    expect(screen.queryByLabelText("waiting to sync")).toBeNull();
  });
});

describe("the task table's title", () => {
  it("is a link to the task", () => {
    renderTable([TASKS["t-1"] as TaskOut]);

    const table = screen.getByRole("table");
    const link = within(table).getByRole("link", { name: "One" });
    expect(link).toHaveAttribute("href", "/tasks/t-1");
  });

  it("has no underline", () => {
    renderTable([TASKS["t-1"] as TaskOut]);

    const table = screen.getByRole("table");
    const link = within(table).getByRole("link", { name: "One" });
    expect(link.className).toContain("no-underline");
  });

  it("is not an editable cell", () => {
    renderTable([TASKS["t-1"] as TaskOut]);

    const table = screen.getByRole("table");
    // An editable cell is a button that opens an input.
    expect(within(table).queryByRole("button", { name: "One" })).toBeNull();
  });
});

/**
 * The editable cells.
 *
 * The three dates are editable in the cell, by default: the assigned
 * date, the deadline and the scheduled start.
 */
describe("the task table's editable cells", () => {
  it("edits the deadline in the cell, by default", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-3"] as TaskOut]);

    await user.click(screen.getByRole("button", { name: DEADLINE_DAY }));

    expect(screen.getByLabelText("The deadline of the task")).toBeInTheDocument();
  });

  it("edits the assigned date and the scheduled start in the cell, by default", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-3"] as TaskOut], ["assigned", "deadline", "scheduled"]);

    // The assigned date: the cell has no date, so it shows the dash.
    await user.click(screen.getAllByRole("button", { name: "—" })[0] as HTMLElement);
    expect(screen.getByLabelText("The assigned date of the task")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    // The scheduled start: the other cell without a value.
    await user.click(screen.getAllByRole("button", { name: "—" })[1] as HTMLElement);
    expect(screen.getByLabelText("The scheduled start of the task")).toBeInTheDocument();
  });
});

/**
 * The columns.
 *
 * Every column is on by default. A browser that had never been asked
 * anything holds the set the table used to show by default, which is
 * written on every mount, so that set moves to the new one. A choice
 * the human made is kept.
 */
describe("the task table's columns", () => {
  it("shows every column when the browser holds nothing", () => {
    renderTable([TASKS["t-1"] as TaskOut]);

    expect(screen.getByRole("columnheader", { name: /assigned/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /scheduled/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /recurrence/i })).toBeInTheDocument();
  });

  it("moves a browser that held the old default to the new one", () => {
    window.localStorage.setItem(
      "genesis.tasks.columns",
      JSON.stringify(["title", "status", "priority", "project", "deadline"]),
    );
    renderTable([TASKS["t-1"] as TaskOut]);

    expect(screen.getByRole("columnheader", { name: /assigned/i })).toBeInTheDocument();
  });

  it("keeps a choice the human made", () => {
    window.localStorage.setItem(
      "genesis.tasks.columns",
      JSON.stringify({ v: 3, columns: ["title", "status"] }),
    );
    renderTable([TASKS["t-1"] as TaskOut]);

    expect(screen.queryByRole("columnheader", { name: /assigned/i })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /title/i })).toBeInTheDocument();
  });

  it("keeps a choice the human made in the old format", () => {
    window.localStorage.setItem("genesis.tasks.columns", JSON.stringify(["title", "status"]));
    renderTable([TASKS["t-1"] as TaskOut]);

    expect(screen.queryByRole("columnheader", { name: /assigned/i })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /title/i })).toBeInTheDocument();
  });
});
