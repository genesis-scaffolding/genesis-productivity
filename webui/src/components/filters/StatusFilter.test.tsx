import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { StatusFilterList, type StatusOption } from "./StatusFilter";

/**
 * The multi-select status filter.
 *
 * It is the shared control of the tasks list and the projects list: a
 * checkbox per status, ticking adds a status and unticking takes it
 * away. An empty selection means every status.
 */

const OPTIONS: Array<StatusOption> = [
  { value: "needs-action", label: "Needs action" },
  { value: "in-progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "canceled", label: "Canceled" },
];

function renderList(value: string[]) {
  const onChange = vi.fn();
  const view = render(
    <StatusFilterList options={OPTIONS} value={value} onChange={onChange} />,
  );
  return { onChange, view };
}

describe("the status list", () => {
  it("holds a checkbox per status", () => {
    renderList([]);

    expect(screen.getByRole("checkbox", { name: "Needs action" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "In progress" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Completed" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Canceled" })).toBeInTheDocument();
  });

  it("ticks the selected statuses", () => {
    renderList(["needs-action", "in-progress"]);

    expect(screen.getByRole("checkbox", { name: "Needs action" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "In progress" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Completed" })).not.toBeChecked();
  });

  it("adds a status that is ticked", async () => {
    const user = userEvent.setup();
    const { onChange } = renderList(["needs-action"]);

    await user.click(screen.getByRole("checkbox", { name: "Completed" }));

    expect(onChange).toHaveBeenCalledWith(["needs-action", "completed"]);
  });

  it("takes a status away that is unticked", async () => {
    const user = userEvent.setup();
    const { onChange } = renderList(["needs-action", "in-progress"]);

    await user.click(screen.getByRole("checkbox", { name: "Needs action" }));

    expect(onChange).toHaveBeenCalledWith(["in-progress"]);
  });

  it("reports an empty selection when the last status is unticked", async () => {
    const user = userEvent.setup();
    const { onChange } = renderList(["needs-action"]);

    await user.click(screen.getByRole("checkbox", { name: "Needs action" }));

    // An empty selection means every status.
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
