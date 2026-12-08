import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProjectOut } from "@/api/types";
import type { TaskFilters as TaskFilterSet } from "@/lib/filters";
import { TaskFilters, type TaskFiltersProps } from "./TaskFilters";

/**
 * The task filter header.
 *
 * It is two layouts: a panel with a search field, a "Filters (N)"
 * button and the chips on the phone, and an organised block on the
 * desktop. The status is one control with a list of checkboxes, the
 * project control is width-bounded, and every chip removes its own
 * filter.
 */

const PROJECTS: ProjectOut[] = [
  {
    uid: "p-1",
    name: "Genesis",
    description: null,
    status: "in-progress",
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
  },
  {
    uid: "p-2",
    name: "A project with a very long name that must not widen the content",
    description: null,
    status: "needs-action",
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
  },
];

const EMPTY: TaskFilterSet = { status: [], project: "", q: "", from: "", to: "" };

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
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.startsWith("/api/v1/productivity/projects")
        ? { items: PROJECTS, total: PROJECTS.length, offset: 0, limit: 500 }
        : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

function renderFilters(props: Partial<TaskFiltersProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onFiltersChange = vi.fn();
  const onStatusChange = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <TaskFilters
        filters={EMPTY}
        onFiltersChange={onFiltersChange}
        status={{ statuses: [], all: true }}
        onStatusChange={onStatusChange}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { onFiltersChange, onStatusChange, view };
}

/** The element of a control, by its name. */
function control(name: string): HTMLElement {
  const element = document.querySelector(`[data-filter-control='${name}']`);
  if (!element) throw new Error(`the header has no ${name} control`);
  return element as HTMLElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * The phone's header.
 *
 * The status line never wraps: the status is one control now, and it
 * lives in the sheet.
 */
describe("the phone's filter header", () => {
  it("shows the search field and the Filters button", () => {
    stubFetch();
    renderFilters();

    expect(screen.getByLabelText("Search")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Filters/ })).toBeInTheDocument();
  });

  it("shows no status pill", () => {
    stubFetch();
    renderFilters();

    // The pills of the Streamlit table are gone: they are what
    // wrapped onto two lines on a 390 pixel screen.
    expect(screen.queryByRole("button", { name: "Needs action" })).toBeNull();
    expect(screen.queryByRole("button", { name: "In progress" })).toBeNull();
    expect(screen.queryByRole("button", { name: "All" })).toBeNull();
  });

  it("counts the active filters on the button", () => {
    stubFetch();
    renderFilters({ filters: { ...EMPTY, project: "p-1", q: "rent" } });

    expect(screen.getByRole("button", { name: "Filters (2)" })).toBeInTheDocument();
  });

  it("opens a sheet with the status, the project and the deadline window", async () => {
    const user = userEvent.setup();
    stubFetch();
    renderFilters();

    await user.click(screen.getByRole("button", { name: /Filters/ }));

    expect(document.querySelector("[data-slot='sheet-content']")).not.toBeNull();
    expect(screen.getByRole("checkbox", { name: "Needs action" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Genesis" })).toBeInTheDocument();
    expect(screen.getByLabelText("Deadline from")).toBeInTheDocument();
    expect(screen.getByLabelText("Deadline to")).toBeInTheDocument();
  });

  it("changes the status selection from the sheet", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onStatusChange } = renderFilters({ status: { statuses: ["needs-action"], all: false } });

    await user.click(screen.getByRole("button", { name: /Filters/ }));
    await user.click(screen.getByRole("checkbox", { name: "In progress" }));

    expect(onStatusChange).toHaveBeenCalledWith({
      statuses: ["needs-action", "in-progress"],
      all: false,
    });
  });
});

/**
 * The chips of the active filters.
 *
 * A chip says what is applied and removes it when it is tapped: the
 * chip is the filter's own handle.
 */
describe("the filter chips", () => {
  it("shows the active filters", async () => {
    stubFetch();
    renderFilters({
      filters: { ...EMPTY, project: "p-1", q: "rent", from: "2026-12-01", to: "2026-12-31" },
      status: { statuses: ["in-progress"], all: false },
    });

    expect(screen.getByText("Search: rent")).toBeInTheDocument();
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText("From: 2026-12-01")).toBeInTheDocument();
    expect(screen.getByText("To: 2026-12-31")).toBeInTheDocument();
    // The project chip carries the name of the project, not its uid.
    expect(await screen.findByText("Project: Genesis")).toBeInTheDocument();
  });

  it("removes the filter of the chip that is tapped", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onFiltersChange } = renderFilters({ filters: { ...EMPTY, q: "rent" } });

    await user.click(screen.getByRole("button", { name: "Remove the filter Search: rent" }));

    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ q: "" }));
  });

  it("removes a status from the selection", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onStatusChange } = renderFilters({
      status: { statuses: ["needs-action", "in-progress"], all: false },
    });

    await user.click(screen.getByRole("button", { name: "Remove the filter Needs action" }));

    expect(onStatusChange).toHaveBeenCalledWith({ statuses: ["in-progress"], all: false });
  });

  it("falls back to every status when the last status chip goes", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onStatusChange } = renderFilters({
      status: { statuses: ["needs-action"], all: false },
    });

    await user.click(screen.getByRole("button", { name: "Remove the filter Needs action" }));

    expect(onStatusChange).toHaveBeenCalledWith({ statuses: [], all: true });
  });
});

/**
 * The desktop's header.
 *
 * The two controls say what they hold, so an active filter is visible
 * without reading the list.
 */
describe("the desktop's filter header", () => {
  it("shows the selection of the status control", () => {
    stubDesktop();
    stubFetch();
    renderFilters({ status: { statuses: ["needs-action", "in-progress"], all: false } });

    expect(control("status")).toHaveTextContent("Needs action +1");
  });

  it("shows 'All' when no status is selected", () => {
    stubDesktop();
    stubFetch();
    renderFilters({ status: { statuses: [], all: true } });

    expect(control("status")).toHaveTextContent("All");
  });

  it("bounds the width of the project control", () => {
    stubDesktop();
    stubFetch();
    renderFilters({ filters: { ...EMPTY, project: "p-2" } });

    const trigger = control("project");
    // The control cannot grow past its bound, so a long project name
    // never widens the content.
    expect(trigger.className).toMatch(/max-w-/);
    // The name truncates inside the control.
    expect(trigger.querySelector(".truncate")).not.toBeNull();
  });
});

/**
 * The two layouts.
 *
 * They are two structures, not one markup with different classes.
 */
describe("the filter header's layouts", () => {
  it("shows the phone layout on a phone", () => {
    stubFetch();
    const { view } = renderFilters();

    expect(view.container.querySelector("[data-filter-layout='phone']")).not.toBeNull();
    expect(view.container.querySelector("[data-filter-layout='desktop']")).toBeNull();
  });

  it("shows the desktop layout on the desktop", () => {
    stubDesktop();
    stubFetch();
    const { view } = renderFilters();

    expect(view.container.querySelector("[data-filter-layout='desktop']")).not.toBeNull();
    expect(view.container.querySelector("[data-filter-layout='phone']")).toBeNull();
  });

  it("draws nothing when the caller fixed every filter", () => {
    // The dashboard hides every filter: the section's window is the
    // filter. The panel was still drawn, so the dashboard showed an
    // empty bordered box that looked broken.
    stubDesktop();
    stubFetch();
    const { view } = renderFilters({
      hiddenFilters: ["status", "project", "q", "from", "to"],
      status: { statuses: ["needs-action"], all: false },
    });

    expect(view.container.querySelector("[data-filter-layout]")).toBeNull();
    expect(view.container.firstChild).toBeNull();
  });

  it("draws nothing on a phone either, when the caller fixed every filter", () => {
    stubFetch();
    const { view } = renderFilters({
      hiddenFilters: ["status", "project", "q", "from", "to"],
      status: { statuses: ["needs-action"], all: false },
    });

    expect(view.container.querySelector("[data-filter-layout]")).toBeNull();
  });

  it("draws the panel when a filter is left", () => {
    stubDesktop();
    stubFetch();
    const { view } = renderFilters({
      hiddenFilters: ["status", "project", "from", "to"],
    });

    expect(view.container.querySelector("[data-filter-layout='desktop']")).not.toBeNull();
  });

  it("is a panel of its own, and knows nothing about the sort", () => {
    stubFetch();
    const { view } = renderFilters();

    const panel = view.container.querySelector("[data-filter-layout]");
    expect(panel).not.toBeNull();
    // The header is a panel: it has a border of its own, so the sort
    // bar under it reads as another block.
    expect(panel?.className).toMatch(/border/);
    // The sort belongs to the table (ADR-037, decision D5): the
    // filter header knows nothing about it.
    expect(document.querySelector("[data-sort-control]")).toBeNull();
  });
});
