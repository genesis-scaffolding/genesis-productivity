import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskOut } from "@/api/types";
import type { ViewChoice } from "@/lib/view-mode";
import { formatDayLabel } from "@/lib/format";
import type { TaskColumnId } from "@/lib/task-sort";
import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { TaskTable } from "./TaskTable";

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

function task(uid: string, title: string, hardDeadline: string | null = null): TaskOut {
  return {
    uid,
    title,
    description: null,
    status: "needs-action",
    assigned_date: null,
    hard_deadline: hardDeadline,
    scheduled_start: null,
    duration_minutes: null,
    priority: 5,
    project_id: null,
    completed_at: null,
    created: null,
    modified: null,
    recurrence: null,
  };
}

const TASKS: Record<string, TaskOut> = {
  "t-1": task("t-1", "One"),
  "t-2": task("t-2", "Two"),
  "t-3": task("t-3", "Three", "2026-01-15T12:00:00Z"),
};

/** The day of a deadline, as the table's dates write it. */
const DEADLINE_DAY = formatDayLabel(new Date("2026-01-15T12:00:00Z"));

const EMPTY_FILTERS = { status: [], project: "", q: "", from: "", to: "" };

function renderTable(
  rows: TaskOut[],
  columns?: TaskColumnId[],
  selectable = true,
  view: ViewChoice = "auto",
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetchMock = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
    const url = String(args[0]);
    if (url.startsWith("/api/v1/productivity/tasks/")) {
      const uid = decodeURIComponent(url.split("/").pop() ?? "");
      const found = TASKS[uid];
      if (!found) return jsonResponse({ detail: "not found" }, 404);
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
});

describe("the task table's selection", () => {
  it("names the row by its title, so the label says which task", () => {
    renderTable([TASKS["t-1"] as TaskOut]);

    // "Select t-1" tells nobody which task; the label is the title.
    expect(screen.getAllByLabelText("Select One").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Select t-1")).toBeNull();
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

    // Select the task of the first page. The table and the card
    // layout both render the row, so there are two checkboxes. The
    // label is the task's name, not its uid: "Select t-1" tells
    // nobody which task.
    const checkboxes = screen.getAllByLabelText("Select One");
    await user.click(checkboxes[0] as HTMLElement);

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

  it("keeps the checkbox out of the way on the card: the card is the touch surface", () => {
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const card = screen.getByRole("heading", { name: "One" }).closest("[role='listitem']") as HTMLElement;
    const checkbox = card.querySelector("[role='checkbox']");

    // The keyboard's way in: it is out of the way for a finger, and
    // it does not take the pointer either, so a tap in its corner
    // reaches the card.
    expect(checkbox).not.toBeNull();
    expect(checkbox?.className).toContain("opacity-0");
    expect(checkbox?.className).toContain("pointer-events-none");
    expect(checkbox?.className).toContain("focus-visible:opacity-100");
  });

  it("selects the card when a part of it that does nothing is tapped", async () => {
    const user = userEvent.setup();
    renderTable([TASKS["t-1"] as TaskOut], undefined, true, "cards");

    const card = screen.getByRole("heading", { name: "One" }).closest("[role='listitem']") as HTMLElement;
    expect(card.getAttribute("data-selected")).toBeNull();

    // The status pill: it does nothing, so the tap is on the card.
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
      JSON.stringify({ v: 2, columns: ["title", "status"] }),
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
