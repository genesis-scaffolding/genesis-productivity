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
 * project list, the recurrence list and the deadline window. The
 * conditions are the chips of the active filters, and each chip
 * removes its own filter.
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

const EMPTY: TaskFilterSet = {
  status: [],
  project: "",
  hasProject: "any",
  hasSeries: "any",
  tags: [],
  q: "",
  from: "",
  to: "",
};

/** The tags in play: the vocabulary the panel offers (ADR-051). */
const TAGS = [
  { tag: "state:blocked", count: 2 },
  { tag: "review", count: 1 },
];

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.startsWith("/api/v1/productivity/projects")
        ? { items: PROJECTS, total: PROJECTS.length, offset: 0, limit: 500 }
        : url.startsWith("/api/v1/productivity/tags")
          ? { items: TAGS, total: TAGS.length, offset: 0, limit: 500 }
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

  it("holds the tasks without a project and the recurrence list", () => {
    stubFetch();
    renderPanel();

    expect(screen.getByRole("button", { name: "With project" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "No project" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Any" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "In a series" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not in a series" })).toBeInTheDocument();
  });

  it("asks for the tasks with a project", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onFiltersChange } = renderPanel();

    await user.click(screen.getByRole("button", { name: "With project" }));

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ project: "", hasProject: "yes" }),
    );
  });

  it("asks for the tasks without a project", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onFiltersChange } = renderPanel();

    await user.click(screen.getByRole("button", { name: "No project" }));

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ project: "", hasProject: "no" }),
    );
  });

  it("asks for the tasks that are in no series", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onFiltersChange } = renderPanel();

    await user.click(screen.getByRole("button", { name: "Not in a series" }));

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ hasSeries: "no" }),
    );
  });

  it("asks for every project again", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onFiltersChange } = renderPanel({ filters: { ...EMPTY, hasProject: "no" } });

    await user.click(screen.getByRole("button", { name: "Every project" }));

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ project: "", hasProject: "any" }),
    );
  });

  it("leaves out the filters the caller fixed", () => {
    stubFetch();
    renderPanel({ hiddenFilters: ["project"] });

    expect(screen.queryByRole("button", { name: "Genesis" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Needs action" })).toBeInTheDocument();
  });

  it("leaves out the presence filters the caller fixed", () => {
    stubFetch();
    renderPanel({ hiddenFilters: ["hasProject", "hasSeries"] });

    expect(screen.queryByRole("button", { name: "With project" })).toBeNull();
    expect(screen.queryByRole("button", { name: "No project" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Not in a series" })).toBeNull();
  });
});

/**
 * The tags section.
 *
 * The filter over the tags is the tags input of the app, with the
 * vocabulary of the API (ADR-051). The field is select-only: a tag
 * nobody wrote filters nothing.
 */
describe("the tags section of the filter panel", () => {
  it("holds the tag field", async () => {
    stubFetch();
    renderPanel();

    expect(screen.getByLabelText("Filter by tag")).toBeInTheDocument();
  });

  it("asks for the tasks that carry the tag the reader picks", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onFiltersChange } = renderPanel();

    const field = screen.getByLabelText("Filter by tag");
    await user.type(field, "blo");
    await user.keyboard("{ArrowDown}{Enter}");

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ["state:blocked"] }),
    );
  });

  it("leaves out the section the caller fixed", () => {
    stubFetch();
    renderPanel({ hiddenFilters: ["tags"] });

    expect(screen.queryByLabelText("Filter by tag")).toBeNull();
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

  it("shows the presence filters", () => {
    const built = conditions({
      filters: { ...EMPTY, hasProject: "no", hasSeries: "yes" },
      status: { statuses: [], all: true },
    });

    render(<TaskConditions chips={built.chips} />);

    expect(screen.getByText("No project")).toBeInTheDocument();
    expect(screen.getByText("In a series")).toBeInTheDocument();
  });

  it("shows one chip per selected tag", () => {
    const built = conditions({
      filters: { ...EMPTY, tags: ["state:blocked", "review"] },
      status: { statuses: [], all: true },
    });

    render(<TaskConditions chips={built.chips} />);

    expect(screen.getByText("Tag: state:blocked")).toBeInTheDocument();
    expect(screen.getByText("Tag: review")).toBeInTheDocument();
    expect(built.filterCount).toBe(2);
  });

  it("removes the tag of the chip that is tapped", async () => {
    const user = userEvent.setup();
    const onFiltersChange = vi.fn();
    const built = buildTaskConditions({
      filters: { ...EMPTY, tags: ["state:blocked", "review"] },
      status: { statuses: [], all: true },
      projects: PROJECTS,
      hiddenFilters: [],
      onFiltersChange,
      onStatusChange: vi.fn(),
    });

    render(<TaskConditions chips={built.chips} />);
    await user.click(
      screen.getByRole("button", { name: "Remove the filter Tag: state:blocked" }),
    );

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ["review"] }),
    );
  });

  it("shows the chip of the tasks with a project", () => {
    const built = conditions({
      filters: { ...EMPTY, hasProject: "yes" },
      status: { statuses: [], all: true },
    });

    render(<TaskConditions chips={built.chips} />);

    expect(screen.getByText("With project")).toBeInTheDocument();
  });

  it("leaves out the presence filters the caller fixed", () => {
    const built = conditions({
      filters: { ...EMPTY, hasProject: "no", hasSeries: "no" },
      status: { statuses: [], all: true },
      hiddenFilters: ["hasProject", "hasSeries"],
    });

    expect(built.chips).toEqual([]);
  });

  it("removes the presence filter of the chip that is tapped", async () => {
    const user = userEvent.setup();
    const onFiltersChange = vi.fn();
    const built = buildTaskConditions({
      filters: { ...EMPTY, hasProject: "no", hasSeries: "yes" },
      status: { statuses: [], all: true },
      projects: PROJECTS,
      hiddenFilters: [],
      onFiltersChange,
      onStatusChange: vi.fn(),
    });

    render(<TaskConditions chips={built.chips} />);
    await user.click(screen.getByRole("button", { name: "Remove the filter No project" }));

    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ hasProject: "any" }));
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
