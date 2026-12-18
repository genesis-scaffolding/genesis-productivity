import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProjectOut } from "@/api/types";
import type { TaskFilters as TaskFilterSet } from "@/lib/filters";
import {
  buildTaskConditions,
  TaskConditions,
  TaskFilterPanel,
  type TaskFilterPanelProps,
} from "./TaskFilterPanel";

/**
 * The filters of the task list.
 *
 * The panel is one place for every filter: the status list, the
 * project list and the deadline window. The conditions are the chips
 * of the active filters, and each chip removes its own filter.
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
    tags: [],
    backlog: null,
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
    tags: [],
    backlog: null,
  },
];

const EMPTY: TaskFilterSet = { status: [], project: "", q: "", from: "", to: "" };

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

function renderPanel(props: Partial<TaskFilterPanelProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onFiltersChange = vi.fn();
  const onStatusChange = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <TaskFilterPanel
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the filter panel", () => {
  it("holds the status, the project and the deadline window", async () => {
    stubFetch();
    renderPanel();

    expect(screen.getByRole("checkbox", { name: "Needs action" })).toBeInTheDocument();
    // The projects come from the API, so the row arrives later.
    expect(await screen.findByRole("button", { name: "Genesis" })).toBeInTheDocument();
    expect(screen.getByLabelText("Deadline from")).toBeInTheDocument();
    expect(screen.getByLabelText("Deadline to")).toBeInTheDocument();
  });

  it("changes the status selection", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onStatusChange } = renderPanel({ status: { statuses: ["needs-action"], all: false } });

    await user.click(screen.getByRole("checkbox", { name: "In progress" }));

    expect(onStatusChange).toHaveBeenCalledWith({
      statuses: ["needs-action", "in-progress"],
      all: false,
    });
  });

  it("leaves out the filters the caller fixed", () => {
    stubFetch();
    renderPanel({ hiddenFilters: ["project"] });

    expect(screen.queryByRole("button", { name: "Genesis" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Needs action" })).toBeInTheDocument();
  });
});

/**
 * The conditions of the list.
 *
 * They are the reader's evidence that the list is filtered.
 */
describe("the conditions", () => {
  function conditions(props: Partial<Parameters<typeof buildTaskConditions>[0]> = {}) {
    return buildTaskConditions({
      filters: EMPTY,
      status: { statuses: [], all: true },
      projects: PROJECTS,
      hiddenFilters: [],
      onFiltersChange: vi.fn(),
      onStatusChange: vi.fn(),
      ...props,
    });
  }

  it("shows the active filters", () => {
    const built = conditions({
      filters: { ...EMPTY, project: "p-1", from: "2026-12-01", to: "2026-12-31" },
      status: { statuses: ["in-progress"], all: false },
    });

    render(<TaskConditions chips={built.chips} />);

    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText("From: 2026-12-01")).toBeInTheDocument();
    expect(screen.getByText("To: 2026-12-31")).toBeInTheDocument();
    // The project chip carries the name of the project, not its uid.
    expect(screen.getByText("Project: Genesis")).toBeInTheDocument();
  });

  it("counts the filters, and not the search", () => {
    // The search is a condition, not a filter: it has its own field.
    const built = conditions({
      filters: { ...EMPTY, q: "rent", project: "p-1" },
      status: { statuses: ["in-progress"], all: false },
    });

    expect(built.filterCount).toBe(2);
  });

  it("removes the filter of the chip that is tapped", async () => {
    const user = userEvent.setup();
    const onFiltersChange = vi.fn();
    const built = buildTaskConditions({
      filters: { ...EMPTY, project: "p-1" },
      status: { statuses: [], all: true },
      projects: PROJECTS,
      hiddenFilters: [],
      onFiltersChange,
      onStatusChange: vi.fn(),
    });

    render(<TaskConditions chips={built.chips} />);
    await user.click(screen.getByRole("button", { name: "Remove the filter Project: Genesis" }));

    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ project: "" }));
  });

  it("removes a status from the selection", async () => {
    const user = userEvent.setup();
    const onStatusChange = vi.fn();
    const built = buildTaskConditions({
      filters: EMPTY,
      status: { statuses: ["needs-action", "in-progress"], all: false },
      projects: PROJECTS,
      hiddenFilters: [],
      onFiltersChange: vi.fn(),
      onStatusChange,
    });

    render(<TaskConditions chips={built.chips} />);
    await user.click(screen.getByRole("button", { name: "Remove the filter Needs action" }));

    expect(onStatusChange).toHaveBeenCalledWith({ statuses: ["in-progress"], all: false });
  });

  it("falls back to every status when the last status chip goes", async () => {
    const user = userEvent.setup();
    const onStatusChange = vi.fn();
    const built = buildTaskConditions({
      filters: EMPTY,
      status: { statuses: ["needs-action"], all: false },
      projects: PROJECTS,
      hiddenFilters: [],
      onFiltersChange: vi.fn(),
      onStatusChange,
    });

    render(<TaskConditions chips={built.chips} />);
    await user.click(screen.getByRole("button", { name: "Remove the filter Needs action" }));

    expect(onStatusChange).toHaveBeenCalledWith({ statuses: [], all: true });
  });
});
