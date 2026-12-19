import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ProjectOut } from "@/api/types";

import { ProjectPicker } from "./ProjectPicker";

/**
 * The project field of the task form.
 *
 * The field is a combobox: typing narrows the list, the match is
 * highlighted, and the order of the list puts the live projects
 * first.
 */

function project(uid: string, name: string, status: ProjectOut["status"]): ProjectOut {
  return {
    uid,
    name,
    description: null,
    status,
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  };
}

const PROJECTS: ProjectOut[] = [
  project("p-done", "[genesis] Genesis Productivity", "completed"),
  project("p-live", "[iem] IEM Review Pipeline", "in-progress"),
  project("p-next", "Personal", "needs-action"),
  project("p-gone", "Old Website", "canceled"),
];

function renderPicker(props: Partial<React.ComponentProps<typeof ProjectPicker>> = {}) {
  const onChange = vi.fn();
  const view = render(
    <ProjectPicker projects={PROJECTS} value="" onChange={onChange} id="project" {...props} />,
  );
  return { onChange, ...view };
}

/** The names the list offers, in the order it offers them. */
function optionNames(): string[] {
  return screen.getAllByRole("option").map((option) => option.getAttribute("aria-label") ?? "");
}

describe("the project field", () => {
  it("finds a project by a fragment of its name", async () => {
    const user = userEvent.setup();
    renderPicker();

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "productivity");

    expect(optionNames()).toEqual(["[genesis] Genesis Productivity"]);
  });

  it("shows the name of the project that is chosen", () => {
    renderPicker({ value: "p-live" });

    expect(screen.getByRole("combobox")).toHaveValue("[iem] IEM Review Pipeline");
  });

  it("selects the match with the keyboard", async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker();

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "productivity");
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith("p-done");
  });

  it("walks the list with the arrow keys", async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker();

    // Three projects hold the letter, so the first one is
    // highlighted and the arrow key moves to the second.
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "r");
    await user.keyboard("{ArrowDown}{Enter}");

    expect(onChange).toHaveBeenCalledWith("p-next");
  });

  it("offers the live projects first", async () => {
    const user = userEvent.setup();
    renderPicker();

    await user.click(screen.getByRole("combobox"));

    // One flat list: no group headers, no sections. The live work
    // comes first and the finished work last.
    expect(optionNames()).toEqual([
      "(none)",
      "[iem] IEM Review Pipeline",
      "Personal",
      "[genesis] Genesis Productivity",
      "Old Website",
    ]);
    const listbox = screen.getByRole("listbox");
    expect(
      Array.from(listbox.children).every((child) => child.getAttribute("role") === "option"),
    ).toBe(true);
  });

  it("clears the selection with the none entry", async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker({ value: "p-live" });

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "(none)" }));

    expect(onChange).toHaveBeenCalledWith("");
  });

  it("does not open when it is disabled", async () => {
    const user = userEvent.setup();
    renderPicker({ disabled: true });

    await user.click(screen.getByRole("combobox"));

    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });
});
