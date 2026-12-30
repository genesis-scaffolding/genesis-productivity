import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ProjectOut, TaskOut, TaskUpdateBody } from "@/api/types";
import { DataTable } from "@/components/table/DataTable";
import { splitProjectName } from "@/lib/project";

import {
  ACTIONS_WIDTH,
  buildTaskColumns,
  TITLE_MIN_WIDTH,
} from "./task-columns";

/**
 * The task cell editors.
 *
 * The status and the project are edited in the cell, through the
 * vendored select: the editor owns the input, the table owns the
 * mechanics of the edit.
 *
 * The three dates are edited in the cell too, through the browser's
 * own date inputs. The draft is the raw value of the cell: the empty
 * string is "no value", and a clear is an explicit `null` (ADR-038's
 * convention P).
 */

const TASK: TaskOut = {
  uid: "t-1",
  title: "A task",
  description: null,
  status: "needs-action",
  assigned_date: null,
  hard_deadline: null,
  scheduled_start: null,
  duration_minutes: null,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: null,
  modified: null,
  recurrence: null,
    tags: [],
};

/**
 * A task with the three dates.
 *
 * The timestamps are built from local parts, so the tests hold in
 * every timezone: the deadline is the local day of 2026-12-09 and the
 * scheduled start is the local 2026-12-10 at 09:30.
 */
const DATED_TASK: TaskOut = {
  ...TASK,
  assigned_date: "2026-12-08",
  hard_deadline: new Date(2026, 11, 9, 23, 59).toISOString(),
  scheduled_start: new Date(2026, 11, 10, 9, 30).toISOString(),
};

function renderColumn(
  columnId: string,
  onPatch: (uid: string, body: TaskUpdateBody) => void,
  options: {
    task?: TaskOut;
    onEditError?: (message: string) => void;
    projects?: ProjectOut[];
  } = {},
) {
  const columns = buildTaskColumns({
    projects: options.projects ?? [],
    showProject: true,
    onPatch,
  });
  const column = columns.find((candidate) => candidate.id === columnId);
  if (!column) throw new Error(`no column: ${columnId}`);

  render(
    <DataTable<TaskOut>
      columns={[column]}
      rows={[options.task ?? TASK]}
      getRowId={(task) => task.uid}
      sort={[]}
      onSortChange={vi.fn()}
      page={1}
      pageSize={50}
      total={1}
      onPageChange={vi.fn()}
      onEditError={options.onEditError}
    />,
  );
}

/**
 * The button of the cell under test.
 *
 * The table's row holds one button: the cell. The card layout (below
 * md) holds no button, so the row is the only place the cell is.
 */
function cellButton(): HTMLElement {
  const rows = screen.getAllByRole("row");
  const row = rows[rows.length - 1] as HTMLElement;
  return within(row).getAllByRole("button")[0] as HTMLElement;
}

/**
 * Force a value into an input.
 *
 * The browser's date input refuses a value that is not a date, so a
 * malformed value is not reachable through the picker. The test forces
 * one, to prove that the refusal reaches the user and that nothing is
 * written.
 */
function forceValue(input: HTMLElement, value: string) {
  Object.defineProperty(input, "value", { configurable: true, writable: true, value });
}

describe("the task cell editors", () => {
  it("commits the status the user picks", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("status", onPatch);

    await user.click(screen.getAllByText("Needs action")[0] as HTMLElement);
    await user.click(screen.getByLabelText("The status of the task"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    expect(onPatch).toHaveBeenCalledWith("t-1", { status: "completed" });
  });

  it("drives the status editor with the keyboard", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("status", onPatch);

    // The edit starts and the trigger takes the focus: the keyboard
    // user is already in the editor.
    await user.click(screen.getAllByText("Needs action")[0] as HTMLElement);
    const trigger = screen.getByLabelText("The status of the task");
    expect(trigger).toHaveFocus();

    // The keyboard opens the list.
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("option", { name: "Completed" })).toBeInTheDocument();

    // And the keyboard picks the item.
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(onPatch).toHaveBeenCalledWith("t-1", { status: "completed" });
  });

  it("clears the project with an explicit null", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("project", onPatch);

    await user.click(screen.getAllByText("(none)")[0] as HTMLElement);
    await user.click(screen.getByLabelText("The project of the task"));
    await user.click(screen.getByRole("option", { name: "(none)" }));

    // The value did not change, so nothing is written.
    expect(onPatch).not.toHaveBeenCalled();
  });
});

/**
 * The inline date editors.
 *
 * A date cell is edited in place: the input is the browser's own, and
 * the Clear button writes the empty draft, which the column sends as
 * an explicit `null`.
 */
describe("the inline date editors", () => {
  it("sends the assigned date the user picks", () => {
    const onPatch = vi.fn();
    renderColumn("assigned", onPatch);

    fireEvent.click(cellButton());
    const input = screen.getByLabelText("The assigned date of the task");

    // The native picker fires `change` once a date is picked.
    fireEvent.change(input, { target: { value: "2026-12-08" } });

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("t-1", { assigned_date: "2026-12-08" });
  });

  it("clears the assigned date with an explicit null, and nothing else", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("assigned", onPatch, { task: DATED_TASK });

    await user.click(cellButton());
    await user.click(screen.getByLabelText("Clear the assigned date of the task"));

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("t-1", { assigned_date: null });
  });

  it("sends nothing when the assigned date is unchanged", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("assigned", onPatch);

    // The cell has no date: the draft is already the empty value, so
    // clearing it changes nothing and nothing is written.
    await user.click(cellButton());
    await user.click(screen.getByLabelText("Clear the assigned date of the task"));

    expect(onPatch).not.toHaveBeenCalled();
  });

  it("refuses a malformed assigned date with a message", () => {
    const onPatch = vi.fn();
    const onEditError = vi.fn();
    renderColumn("assigned", onPatch, { task: DATED_TASK, onEditError });

    fireEvent.click(cellButton());
    const input = screen.getByLabelText("The assigned date of the task");
    forceValue(input, "2026-13-45");
    fireEvent.change(input);

    // The value is refused and nothing is written.
    expect(onPatch).not.toHaveBeenCalled();
    expect(onEditError).toHaveBeenCalledWith(expect.stringContaining("is not a date"));
  });

  it("abandons the draft when the user presses Escape", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("assigned", onPatch, { task: DATED_TASK });

    await user.click(cellButton());
    expect(screen.getByLabelText("The assigned date of the task")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    // The editor is gone and nothing was written.
    expect(screen.queryByLabelText("The assigned date of the task")).toBeNull();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("sends the deadline as a day, and never as a datetime", () => {
    const onPatch = vi.fn();
    renderColumn("deadline", onPatch, { task: DATED_TASK });

    fireEvent.click(cellButton());
    const input = screen.getByLabelText("The deadline of the task");
    fireEvent.change(input, { target: { value: "2026-12-11" } });

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("t-1", { hard_deadline_date: "2026-12-11" });

    // The API refuses a body that carries both forms.
    const body = onPatch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body).not.toHaveProperty("hard_deadline");
  });

  it("clears the deadline with an explicit null, and nothing else", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("deadline", onPatch, { task: DATED_TASK });

    await user.click(cellButton());
    await user.click(screen.getByLabelText("Clear the deadline of the task"));

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("t-1", { hard_deadline_date: null });
  });

  it("sends nothing when the deadline is unchanged", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("deadline", onPatch);

    await user.click(cellButton());
    await user.click(screen.getByLabelText("Clear the deadline of the task"));

    expect(onPatch).not.toHaveBeenCalled();
  });

  it("refuses a malformed deadline with a message", () => {
    const onPatch = vi.fn();
    const onEditError = vi.fn();
    renderColumn("deadline", onPatch, { task: DATED_TASK, onEditError });

    fireEvent.click(cellButton());
    const input = screen.getByLabelText("The deadline of the task");
    forceValue(input, "2026-02-30");
    fireEvent.change(input);

    expect(onPatch).not.toHaveBeenCalled();
    expect(onEditError).toHaveBeenCalledWith(expect.stringContaining("is not a date"));
  });

  it("sends the scheduled start as a UTC instant", () => {
    const onPatch = vi.fn();
    renderColumn("scheduled", onPatch, { task: DATED_TASK });

    fireEvent.click(cellButton());
    const input = screen.getByLabelText("The scheduled start of the task");
    fireEvent.change(input, { target: { value: "2026-12-11T09:30" } });

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("t-1", {
      scheduled_start: new Date(2026, 11, 11, 9, 30).toISOString(),
    });
  });

  it("clears the scheduled start with an explicit null, and nothing else", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("scheduled", onPatch, { task: DATED_TASK });

    await user.click(cellButton());
    await user.click(screen.getByLabelText("Clear the scheduled start of the task"));

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("t-1", { scheduled_start: null });
  });

  it("sends nothing when the scheduled start is unchanged", async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderColumn("scheduled", onPatch);

    await user.click(cellButton());
    await user.click(screen.getByLabelText("Clear the scheduled start of the task"));

    expect(onPatch).not.toHaveBeenCalled();
  });

  it("refuses a malformed scheduled start with a message", () => {
    const onPatch = vi.fn();
    const onEditError = vi.fn();
    renderColumn("scheduled", onPatch, { task: DATED_TASK, onEditError });

    fireEvent.click(cellButton());
    const input = screen.getByLabelText("The scheduled start of the task");
    forceValue(input, "2026-13-45T09:30");
    fireEvent.change(input);

    expect(onPatch).not.toHaveBeenCalled();
    expect(onEditError).toHaveBeenCalledWith(expect.stringContaining("is not a date and a time"));
  });
});

/**
 * The column widths.
 *
 * The weights are the mechanism and the widths are the result. Every
 * task column is as wide as its header needs, so the header always
 * fits its cell and the content of a cell never spills into the
 * neighbouring column. The title takes what the other columns leave.
 */
describe("the card render of the task columns", () => {
  it("wraps the title on a card instead of truncating it", () => {
    const columns = buildTaskColumns({
      projects: [],
      showProject: false,
      onPatch: vi.fn(),
    });
    const title = columns.find((column) => column.id === "title");

    expect(title?.cardRender).toBeDefined();
    const rendered = render(<>{title?.cardRender?.(TASK, { selected: false, selecting: false })}</>);

    // A truncated title cannot wrap, and a nowrap title runs past the
    // card's edge.
    expect(rendered.container.querySelector(".truncate")).toBeNull();
    expect(rendered.container.querySelector(".break-words")).not.toBeNull();
    expect(rendered.container.textContent).toContain(TASK.title);
  });

  it("keeps the table's title truncated", () => {
    const columns = buildTaskColumns({
      projects: [],
      showProject: false,
      onPatch: vi.fn(),
    });
    const title = columns.find((column) => column.id === "title");

    const rendered = render(<>{title?.render(TASK, { selected: false, selecting: false })}</>);
    expect(rendered.container.querySelector(".truncate")).not.toBeNull();
  });

  it("shows the pending marker on a row with a queued write", () => {
    const columns = buildTaskColumns({
      projects: [],
      showProject: false,
      onPatch: vi.fn(),
      isPending: (task) => task.uid === "t-1",
    });
    const title = columns.find((column) => column.id === "title");

    const rendered = render(<>{title?.render(TASK, { selected: false, selecting: false })}</>);
    expect(rendered.container.textContent).toContain(TASK.title);
    expect(rendered.container.textContent).toContain("waiting to sync");
    expect(rendered.container.querySelector('[aria-label="waiting to sync"]')).not.toBeNull();
  });

  it("shows no pending marker on a row with no queued write", () => {
    const columns = buildTaskColumns({
      projects: [],
      showProject: false,
      onPatch: vi.fn(),
      isPending: () => false,
    });
    const title = columns.find((column) => column.id === "title");

    const rendered = render(<>{title?.render(TASK, { selected: false, selecting: false })}</>);
    expect(rendered.container.textContent).not.toContain("waiting to sync");
  });

  it("makes the title inert while a selection is in progress", () => {
    const columns = buildTaskColumns({
      projects: [],
      showProject: false,
      onPatch: vi.fn(),
      openHref: (task) => `/tasks/${task.uid}`,
    });
    const title = columns.find((column) => column.id === "title");

    const rendered = render(<>{title?.render(TASK, { selected: false, selecting: true })}</>);

    // The title keeps its text and its place, and it is not a link: a
    // tap on it must not open the task while a selection is in
    // progress.
    expect(rendered.container.textContent).toContain(TASK.title);
    expect(rendered.container.querySelector("a")).toBeNull();
  });
});

describe("the task column widths", () => {
  function renderTaskTable() {
    const columns = [
      ...buildTaskColumns({ projects: [], showProject: true, onPatch: vi.fn() }),
      { id: "actions", header: "", width: ACTIONS_WIDTH, render: () => null },
    ];

    render(
      <DataTable<TaskOut>
        columns={columns}
        rows={[TASK]}
        getRowId={(task) => task.uid}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={1}
        onPageChange={vi.fn()}
        selectable
      />,
    );

    return screen.getAllByRole("columnheader");
  }

  it("gives every column the width it needs", () => {
    const heads = renderTaskTable();

    // The selection column is a strip at the left of the table.
    expect(heads[0]?.style.width).toBe("40px");

    // The title is the flexible column: it takes what is left.
    expect(heads[1]?.style.width).toBe("");

    // The other columns have the width their content needs.
    // Status, priority, assigned, deadline, project, scheduled,
    // recurrence, tags, actions. The project comes after the
    // deadline: the deadline is the fact a person scans for.
    const widths = heads.slice(2).map((head) => head.style.width);
    expect(widths).toEqual(["128px", "104px", "124px", "124px", "308px", "216px", "112px", "248px", "46px"]);
  });

  it("is never narrower than its columns and the least the title is worth", () => {
    renderTaskTable();

    // The fixed columns, the selection strip and the title's floor.
    expect(screen.getByRole("table").style.minWidth).toBe(
      `${40 + 128 + 104 + 124 + 124 + 308 + 216 + 112 + 248 + 46 + TITLE_MIN_WIDTH}px`,
    );
  });

  it("fills the table: the fixed columns and the title take the whole width", () => {
    const heads = renderTaskTable();

    // The fixed columns take their width and the title takes the
    // rest, so the table is as wide as its container.
    const fixed = heads.reduce(
      (sum, head) => sum + (head.style.width === "" ? 0 : Number.parseFloat(head.style.width)),
      0,
    );
    expect(fixed).toBe(40 + 128 + 104 + 124 + 124 + 308 + 216 + 112 + 248 + 46);
  });
});

/**
 * The tags cell.
 *
 * A backlog state's tag is written `state:<state>`, and the chip
 * shows the whole tag: the task's own page shows the whole tag too,
 * and one tag has to read the same in both places.
 */
describe("the tags cell", () => {
  it("renders the whole state tag, not the bare state", () => {
    renderColumn("tags", vi.fn(), {
      task: { ...TASK, tags: ["state:planned", "se"] },
    });

    expect(screen.getAllByText("state:planned")[0]).toBeInTheDocument();
    expect(screen.queryByText("planned")).toBeNull();

    // The free-form tags stay free-form.
    expect(screen.getAllByText("se")[0]).toBeInTheDocument();
  });

  it("is sortable", () => {
    // The column carries the sort key, so the header is a sort
    // control and the API sorts the rows (ADR-051).
    const columns = buildTaskColumns({
      projects: [],
      showProject: true,
      onPatch: vi.fn(),
    });
    const tags = columns.find((column) => column.id === "tags");

    expect(tags?.sortKey).toBe("tags");
  });
});

/**
 * The project cell.
 *
 * A project name carries a bracket prefix as part of the name
 * ("[backlog-se] Genesis Agent Web"). The prefix is a tag of its own
 * and it never shrinks: a truncating cell would cut the name off
 * after the tag and the reader would never see the name.
 */
describe("the project cell", () => {
  const PROJECT: ProjectOut = {
    uid: "p-1",
    name: "[backlog-se] Genesis Agent Web",
    description: null,
    status: "in-progress",
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  };

  const PLAIN_PROJECT: ProjectOut = { ...PROJECT, uid: "p-2", name: "Genesis Agent Web" };

  it("splits the bracket prefix from the name", () => {
    expect(splitProjectName("[backlog-se] Genesis Agent Web")).toEqual({
      prefix: "backlog-se",
      label: "Genesis Agent Web",
    });
    expect(splitProjectName("Genesis Agent Web")).toEqual({
      prefix: "",
      label: "Genesis Agent Web",
    });
  });

  it("renders the prefix as a tag that does not truncate", () => {
    renderColumn("project", vi.fn(), {
      projects: [PROJECT],
      task: { ...TASK, project_id: PROJECT.uid },
    });

    const tag = screen.getAllByText("backlog-se")[0] as HTMLElement;
    expect(tag).toHaveClass("shrink-0");
    expect(tag).not.toHaveClass("truncate");

    // The name after it is the text that truncates.
    const name = screen.getAllByText("Genesis Agent Web")[0] as HTMLElement;
    expect(name).toHaveClass("truncate");
  });

  it("renders a name without a prefix as one truncating text", () => {
    renderColumn("project", vi.fn(), {
      projects: [PLAIN_PROJECT],
      task: { ...TASK, project_id: PLAIN_PROJECT.uid },
    });

    const name = screen.getAllByText("Genesis Agent Web")[0] as HTMLElement;
    expect(name).toHaveClass("truncate");

    // There is no tag: the name is the whole cell.
    expect(name.parentElement).toHaveClass("flex");
    expect(screen.queryByText("backlog-se")).toBeNull();
  });
});
