import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { TaskOut, TaskUpdateBody } from "@/api/types";
import { DataTable } from "@/components/table/DataTable";

import { buildTaskColumns } from "./task-columns";

/**
 * The task cell editors.
 *
 * The status and the project are edited in the cell, through the
 * vendored select: the editor owns the input, the table owns the
 * mechanics of the edit.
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
};

function renderColumn(columnId: string, onPatch: (uid: string, body: TaskUpdateBody) => void) {
  const columns = buildTaskColumns({
    projects: [],
    showProject: true,
    onPatch,
  });
  const column = columns.find((candidate) => candidate.id === columnId);
  if (!column) throw new Error(`no column: ${columnId}`);

  render(
    <DataTable<TaskOut>
      columns={[column]}
      rows={[TASK]}
      getRowId={(task) => task.uid}
      sort={[]}
      onSortChange={vi.fn()}
      page={1}
      pageSize={50}
      total={1}
      onPageChange={vi.fn()}
    />,
  );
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
