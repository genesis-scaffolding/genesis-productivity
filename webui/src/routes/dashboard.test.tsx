import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import type { TaskOut } from "@/api/types";
import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dashboard } from "./dashboard";

/**
 * The dashboard.
 *
 * The page's numbers and its tables are separate queries against the
 * API, with the API's own filters. The test stubs the API and checks
 * that every window is asked for on its own, and that the numbers
 * come from the envelope's `total` rather than from the rows the
 * browser received.
 *
 * The page's three tables share one selection and one bar: the bar is
 * fixed to the bottom of the screen, so a bar per section would cover
 * the bar below it.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const TASK: TaskOut = {
  uid: "t-1",
  title: "Pay the rent",
  description: null,
  status: "needs-action",
  assigned_date: "2026-09-01",
  hard_deadline: "2026-09-10T13:29:59.000Z",
  scheduled_start: "2026-09-02T09:00:00.000Z",
  duration_minutes: null,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: "2026-09-01T00:00:00.000Z",
  modified: "2026-09-01T00:00:00.000Z",
  recurrence: null,
  tags: [],
};

/** The task of the assignments section. */
const ASSIGNMENT: TaskOut = { ...TASK, uid: "t-assign", title: "Pay the rent" };

/** The task of the deadlines section. */
const DEADLINE: TaskOut = { ...TASK, uid: "t-deadline", title: "File the taxes" };

/** The task of the appointments section. */
const APPOINTMENT: TaskOut = { ...TASK, uid: "t-appointment", title: "See the dentist" };

/** The task of the second page of the assignments section. */
const SECOND_PAGE: TaskOut = { ...TASK, uid: "t-second", title: "Book the flight" };

/** The tasks by their uid: the bar reads the ones it cannot see. */
const TASKS_BY_UID: Record<string, TaskOut> = {
  [ASSIGNMENT.uid]: ASSIGNMENT,
  [DEADLINE.uid]: DEADLINE,
  [APPOINTMENT.uid]: APPOINTMENT,
  [SECOND_PAGE.uid]: SECOND_PAGE,
};

/** The rows a window of the dashboard answers with. */
interface Windows {
  /** The rows of the assignments window. */
  assignments?: TaskOut[];
  /** The rows of the second page of the assignments window. */
  assignmentsSecondPage?: TaskOut[];
  /** The rows of the deadlines window. */
  deadlines?: TaskOut[];
  /** The rows of the appointments window. */
  appointments?: TaskOut[];
  /** The number of rows that match the assignments window. */
  assignmentsTotal?: number;
  /** The projects query fails. */
  projectsFail?: boolean;
}

function stubFetch(windows: Windows = {}) {
  const calls: string[] = [];
  // The open tasks the stub answers with, per window. The tick-off
  // test removes a task from here, so the refetch after the patch
  // answers without it, the way the server would.
  const openByWindow: Record<string, TaskOut[]> = {
    assignments: windows.assignments ?? [TASK],
    deadlines: windows.deadlines ?? [TASK],
    appointments: windows.appointments ?? [TASK],
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    // The patch: the task's status changes in the stub's own state,
    // and the refetches that follow answer without the completed task.
    if (url.startsWith("/api/v1/productivity/tasks/") && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body)) as { status?: string };
      const uid = decodeURIComponent(url.split("/").pop() ?? "");
      const found = Object.values(openByWindow)
        .flat()
        .find((task) => task.uid === uid);
      if (found && body.status === "completed") {
        for (const rows of Object.values(openByWindow)) {
          const index = rows.findIndex((task) => task.uid === uid);
          if (index >= 0) rows.splice(index, 1);
        }
      }
      return jsonResponse(found ?? TASK);
    }
    // The task by its uid: the bar reads the tasks it cannot see.
    if (url.startsWith("/api/v1/productivity/tasks/")) {
      const uid = decodeURIComponent(url.split("/").pop() ?? "");
      const found = TASKS_BY_UID[uid];
      if (found) return jsonResponse(found);
      return jsonResponse({ detail: "not found" }, 404);
    }
    if (url.startsWith("/api/v1/productivity/tasks")) {
      // Every window is a query of its own, and each one answers
      // with its own total. The totals follow the stub's state: the
      // rows of the window are the open rows the stub holds, unless
      // the test pinned the count. The assignments window pages: the
      // first page carries the first row, the second page the rest.
      const openRows = url.includes("assigned_date_end")
        ? url.includes("offset=50")
          ? (windows.assignmentsSecondPage ?? (openByWindow.assignments ?? [TASK]).slice(1))
          : (openByWindow.assignments ?? [TASK]).slice(0, 1)        : url.includes("hard_deadline_end")
          ? (openByWindow.deadlines ?? [TASK])
          : url.includes("scheduled_start_start")
            ? (openByWindow.appointments ?? [TASK])
            : [TASK];
      // The total is the window's own count, not the page's: the
      // assignments window of the paging test holds two rows across
      // its two pages.
      const total = url.includes("assigned_date_end")
        ? (windows.assignmentsTotal ?? (openByWindow.assignments ?? [TASK]).length)
        : openRows.length;
      const assignmentsTotal = url.includes("assigned_date_end")
        ? (windows.assignmentsTotal ?? total)
        : total;
      return jsonResponse({ items: openRows, total: assignmentsTotal, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/projects")) {
      if (windows.projectsFail) return jsonResponse({ detail: "boom" }, 500);
      return jsonResponse({ items: [], total: 2, offset: 0, limit: 1 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * A fetch stub that holds its answers back.
 *
 * The dashboard's numbers are the answers of four queries. The test
 * releases them when it wants the page to answer, so the loading
 * state can be looked at (ADR-046).
 */
function stubHeldFetch() {
  const calls: string[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    await gate;
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [], total: 2, offset: 0, limit: 1 });
    }
    if (url.startsWith("/api/v1/productivity/tasks")) {
      const total = url.includes("assigned_date_end")
        ? 3
        : url.includes("hard_deadline_end")
          ? 5
          : url.includes("scheduled_start_start")
            ? 7
            : 1;
      return jsonResponse({ items: [TASK], total, offset: 0, limit: 50 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, release };
}

/** The value of the KPI card with this label. */
function cardValue(label: string): string | undefined {
  const figure = screen.getByText(label).closest("[data-slot='stat-figure']");
  return figure?.querySelector("[data-slot='stat-value']")?.textContent ?? undefined;
}

function renderDashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <MemoryRouter initialEntries={["/"]}>
          <ToastProvider>
            <Dashboard />
          </ToastProvider>
        </MemoryRouter>
      </LayoutProvider>
    </QueryClientProvider>,
  );
  return { client, ...view };
}

/** The section of the dashboard with this heading. */
function section(heading: string): HTMLElement {
  const title = screen.getByRole("heading", { name: new RegExp(`^${heading}`, "i") });
  const element = title.closest("section");
  if (!element) throw new Error(`there is no section called ${heading}`);
  return element as HTMLElement;
}

/** The table row of the task with this title, in the section. */
function row(of: HTMLElement, title: string): HTMLElement {
  const found = within(of)
    .getAllByRole("row")
    .find((candidate) => candidate.textContent?.includes(title));
  if (!found) throw new Error(`there is no row called ${title}`);
  return found;
}

/** The task with this title is selected in the section. */
function isSelected(of: HTMLElement, title: string): boolean {
  return row(of, title).getAttribute("data-state") === "selected";
}

/**
 * Add the task with this title to the selection.
 *
 * The first pick goes through the row's menu: the set is empty, the
 * selection is not on, and the menu is the only door into it. After
 * that the selection is on and the menu goes quiet, so a row that is
 * already selected is added by a tap on the row itself: that is the
 * bulk-select mode, and it is what this helper is reaching for.
 */
async function selectRow(user: UserEvent, of: HTMLElement, title: string) {
  const rowEl = row(of, title);
  if ((await screen.findAllByRole("row", { hidden: true })).some((r) => r.getAttribute("data-state") === "selected")) {
    await user.click(rowEl);
    return;
  }
  await user.click(within(rowEl).getByRole("button", { name: `The actions of ${title}` }));
  await user.click(await screen.findByRole("menuitem", { name: "Select" }));
}

/** The bulk bars on the page. */
function bars(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-bulk-layout]"));
}

/** The names of the tasks the bar lists, in the bar's popover. */
function popoverNames(): string[] {
  const content = document.querySelector("[data-slot='popover-content']");
  if (!content) throw new Error("the bar's popover is not open");
  return within(content as HTMLElement)
    .getAllByRole("listitem")
    .map((item) => item.textContent ?? "");
}

describe("the dashboard's tables", () => {
  it("offers the selection, so a task can be bulk edited where it is seen", async () => {
    stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0);
    });
  });

  it("draws no filter panel: the section's window is the filter", async () => {
    stubFetch();
    const view = renderDashboard();

    await waitFor(() => {
      expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
    });
    // The panel was drawn empty, and an empty bordered box on the
    // dashboard looked broken.
    expect(view.container.querySelector("[data-filter-layout]")).toBeNull();
  });
});

describe("the dashboard", () => {
  it("asks the API for every window on its own", async () => {
    const calls = stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(calls.some((url) => url.includes("assigned_date_end"))).toBe(true);
    });

    const taskCalls = calls.filter((url) => url.startsWith("/api/v1/productivity/tasks"));
    // One query per window: the assignments, the deadlines and the
    // appointments. Not one query sliced in the browser.
    expect(taskCalls.some((url) => url.includes("assigned_date_end"))).toBe(true);
    expect(taskCalls.some((url) => url.includes("hard_deadline_end"))).toBe(true);
    expect(taskCalls.some((url) => url.includes("scheduled_start_start"))).toBe(true);
    expect(taskCalls.some((url) => url.includes("scheduled_start_end"))).toBe(true);

    // The completed-today list is gone: the section asks for the open
    // work only, one query per window.
    expect(taskCalls.some((url) => url.includes("completed_at_start"))).toBe(false);

    // The open lists carry the API's own filters: the open statuses and
    // the page.
    for (const call of taskCalls.filter((url) => !url.includes("completed_at_start"))) {
      expect(call).toContain("status=needs-action");
      expect(call).toContain("status=in-progress");
      expect(call).not.toContain("status=completed");
      expect(call).toContain("limit=50");
    }
  });

  it("reads the numbers from the envelope's total", async () => {
    stubFetch();
    renderDashboard();

    // The stub answers every window with its own total: one open row
    // per window, so the figures are one, not the fixed numbers of
    // the old stub.
    await waitFor(() => {
      expect(cardValue("Assignments")).toBe("1");
    });
    expect(cardValue("Deadlines")).toBe("1");
    expect(cardValue("Appointments")).toBe("1");
    expect(cardValue("Projects")).toBe("2");
  });

  it("draws a placeholder, not a zero, while the numbers are on their way", async () => {
    const { release } = stubHeldFetch();
    const view = renderDashboard();

    // The strip's four figures are placeholders while their queries
    // are in flight. A zero would say "there is nothing here", and
    // the browser does not know that yet.
    await waitFor(() => {
      expect(view.container.querySelectorAll("[data-placeholder='stat-value']")).toHaveLength(4);
    });
    expect(cardValue("Assignments")).toBeUndefined();
    expect(cardValue("Deadlines")).toBeUndefined();
    expect(cardValue("Appointments")).toBeUndefined();
    expect(cardValue("Projects")).toBeUndefined();

    // The numbers arrive afterwards, and they are the envelope's.
    release();
    await waitFor(() => {
      expect(cardValue("Assignments")).toBe("3");
    });
    expect(cardValue("Deadlines")).toBe("5");
    expect(cardValue("Appointments")).toBe("7");
    expect(cardValue("Projects")).toBe("2");
  });

  it("shows the open work only: a completed task is gone from the table", async () => {
    // The API answers the open window with one open task. The section
    // shows that one row and no completed work: the completed-today
    // fetch is gone, so there is nothing to merge and nothing to
    // duplicate.
    stubFetch({
      assignments: [ASSIGNMENT],
      assignmentsTotal: 1,
    });
    renderDashboard();

    const sectionEl = await screen.findByRole("heading", { name: /Active assignments/ }).then((h) =>
      h.closest("section") as HTMLElement,
    );

    await waitFor(() => {
      expect(within(sectionEl).getByText(ASSIGNMENT.title)).toBeInTheDocument();
    });
    // The count is the open total, not the open total plus a
    // completed-today total.
    expect(within(sectionEl).getByText(/Active assignments \(1\)/)).toBeInTheDocument();
  });

  it("the count drops when a task is ticked off", async () => {
    const user = userEvent.setup();
    stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(row(section("Active assignments"), ASSIGNMENT.title)).toBeInTheDocument();
    });

    // The strip's figure is the section's total: the one open row
    // the stub answers with.
    expect(cardValue("Assignments")).toBe("1");

    // Tick the task off. The patch is optimistic: the row leaves the
    // table the moment the tick goes out, and the counts follow when
    // the refetch settles on what the server holds.
    const tick = within(row(section("Active assignments"), ASSIGNMENT.title)).getByRole("checkbox");
    await user.click(tick);

    // The row is gone from the table, and the section's count is the
    // open total the server answers with after the patch.
    await waitFor(() => {
      expect(within(section("Active assignments")).queryByText(ASSIGNMENT.title)).toBeNull();
    });
    await waitFor(() => {
      expect(cardValue("Assignments")).not.toBe("1");
    });
  });

  it("draws the projects figure as a placeholder when its query fails", async () => {
    // The count of the projects is not known: the figure says so
    // with a placeholder. It must not read as a blank value next to
    // three numbers (ADR-046).
    stubFetch({ projectsFail: true });
    const view = renderDashboard();

    await waitFor(() => {
      expect(cardValue("Assignments")).toBe("1");
    });
    expect(cardValue("Projects")).toBeUndefined();
    // The other three figures have their numbers, and the fourth one
    // is the only placeholder.
    expect(view.container.querySelectorAll("[data-placeholder='stat-value']")).toHaveLength(1);
  });

  it("asks the API for the active projects with the status filter", async () => {
    const calls = stubFetch();
    renderDashboard();

    await waitFor(() => {
      expect(calls.some((url) => url.startsWith("/api/v1/productivity/projects"))).toBe(true);
    });
    const projectCall =
      calls.find((url) => url.startsWith("/api/v1/productivity/projects") && url.includes("status=in-progress")) ?? "";
    expect(projectCall).not.toBe("");
  });
});

/**
 * The dashboard's selection.
 *
 * The three sections share one selection and the page draws one bar:
 * the bar is fixed to the bottom of the screen, so a bar per section
 * would cover the bar below it.
 */
describe("the dashboard's selection", () => {
  it("is one selection for the page, shared by its sections", async () => {
    const user = userEvent.setup();
    // The same task is in two sections: it is assigned today and it
    // is due this week.
    stubFetch({
      assignments: [ASSIGNMENT],
      deadlines: [ASSIGNMENT, DEADLINE],
      appointments: [APPOINTMENT],
    });
    renderDashboard();

    // The rows of the sections arrive with their own queries.
    await waitFor(() => {
      expect(row(section("Active assignments"), ASSIGNMENT.title)).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(row(section("Deadlines"), DEADLINE.title)).toBeInTheDocument();
    });

    // Select the task in the first section, from the row's menu.
    await selectRow(user, section("Active assignments"), ASSIGNMENT.title);

    // The selection is the page's: the same task is selected in the
    // other section too, because it is the same task.
    await waitFor(() => {
      expect(isSelected(section("Deadlines"), ASSIGNMENT.title)).toBe(true);
    });

    // And the page counts it once.
    expect(screen.getByText("1 selected")).toBeInTheDocument();
  });

  it("draws one bulk bar, not one per section", async () => {
    const user = userEvent.setup();
    stubFetch({
      assignments: [ASSIGNMENT],
      deadlines: [DEADLINE],
      appointments: [APPOINTMENT],
    });
    renderDashboard();

    // The rows of the sections arrive with their own queries.
    await waitFor(() => {
      expect(row(section("Active assignments"), ASSIGNMENT.title)).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(row(section("Deadlines"), DEADLINE.title)).toBeInTheDocument();
    });

    // A task in the first section, and a task in the second.
    await selectRow(user, section("Active assignments"), ASSIGNMENT.title);
    await selectRow(user, section("Deadlines"), DEADLINE.title);

    // One bar: the bar is fixed to the bottom of the screen, so two
    // of them would cover each other.
    expect(bars()).toHaveLength(1);

    // And it acts on the selection of the page: both tasks.
    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  it("names the selected tasks of the whole page", async () => {
    const user = userEvent.setup();
    stubFetch({
      assignments: [ASSIGNMENT],
      deadlines: [DEADLINE],
      appointments: [APPOINTMENT],
    });
    renderDashboard();

    // The rows of the sections arrive with their own queries.
    await waitFor(() => {
      expect(row(section("Active assignments"), ASSIGNMENT.title)).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(row(section("Deadlines"), DEADLINE.title)).toBeInTheDocument();
    });

    await selectRow(user, section("Active assignments"), ASSIGNMENT.title);
    await selectRow(user, section("Deadlines"), DEADLINE.title);

    // The one bar lists the tasks of the page.
    await user.click(screen.getByRole("button", { name: "Show" }));

    await waitFor(() => {
      expect(popoverNames().length).toBe(2);
    });
    expect(popoverNames().some((name) => name.includes(ASSIGNMENT.title))).toBe(true);
    expect(popoverNames().some((name) => name.includes(DEADLINE.title))).toBe(true);

    // Both are on the screen: a task of one section is not off the
    // page of the page.
    expect(screen.queryByText("(not on this page)")).toBeNull();
  });

  it("names a selected task that left the screen", async () => {
    const user = userEvent.setup();
    // Two open rows in the assignments window, and a total over the
    // page size: the section pages, and the selected task of the
    // first page is off the screen once the section turns its page.
    const other: TaskOut = { ...ASSIGNMENT, uid: "t-other", title: "The other one" };
    stubFetch({
      assignments: [ASSIGNMENT, other],
      assignmentsTotal: 60,
      deadlines: [DEADLINE],
      appointments: [APPOINTMENT],
    });
    renderDashboard();

    // The rows of the sections arrive with their own queries.
    await waitFor(() => {
      expect(row(section("Active assignments"), ASSIGNMENT.title)).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(row(section("Deadlines"), DEADLINE.title)).toBeInTheDocument();
    });

    // Select a task of the first section, and one of the second.
    await selectRow(user, section("Active assignments"), ASSIGNMENT.title);
    await selectRow(user, section("Deadlines"), DEADLINE.title);

    // The first section goes to its next page: the selected task is
    // not on the screen any more, but the selection keeps it.
    await user.click(within(section("Active assignments")).getByRole("button", { name: "Next" }));

    await waitFor(() => {
      expect(row(section("Active assignments"), other.title)).toBeInTheDocument();
    });

    // The bar reads the task it cannot see, and says so.
    await user.click(screen.getByRole("button", { name: "Show" }));

    await waitFor(() => {
      expect(popoverNames().length).toBe(2);
    });
    expect(popoverNames().some((name) => name.includes(ASSIGNMENT.title))).toBe(true);
    expect(screen.getByText("(not on this page)")).toBeInTheDocument();

    // And there is still one bar.
    expect(bars()).toHaveLength(1);
  });
});
