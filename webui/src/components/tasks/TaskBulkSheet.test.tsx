import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskBulkSheet } from "./TaskBulkSheet";
import type { TaskBulkChoice } from "./task-bulk";

/**
 * The bulk action surface.
 *
 * It is one component with two placements: a bottom sheet on the
 * phone and a centred dialog on the desktop. The steps, the choices
 * and the payloads are the same in the two.
 */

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

function renderSheet(onChoose?: (choice: TaskBulkChoice) => Promise<boolean>) {
  return render(
    <TaskBulkSheet
      open
      onOpenChange={vi.fn()}
      count={3}
      offPage={1}
      projects={[]}
      onChoose={onChoose ?? vi.fn(async () => true)}
    />,
  );
}

/** The action list of the surface. */
function actionList(): HTMLElement {
  const list = document.querySelector("[data-bulk-action-list]");
  if (!list) throw new Error("the surface has no action list");
  return list as HTMLElement;
}

/** The state of one date field. */
function dateState(field: string): string | null {
  return document.querySelector(`[data-bulk-date-field='${field}']`)?.getAttribute("data-bulk-date-state") ?? null;
}

/** One date field of the panel. */
function dateField(field: string): HTMLElement {
  const element = document.querySelector(`[data-bulk-date-field='${field}']`);
  if (!element) throw new Error(`the panel has no ${field} field`);
  return element as HTMLElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the bulk surface", () => {
  it("lists the actions", () => {
    renderSheet();

    expect(actionList()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Set the status/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Assign a project/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Set the dates/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Unassign the project/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Delete the tasks/ })).toBeInTheDocument();
  });

  it("gives every action a full-width row of 48 pixels, and hides nothing in a scroller", () => {
    renderSheet();

    // Nothing of the action list is behind a horizontal scroller.
    expect(actionList().querySelector(".overflow-x-auto")).toBeNull();

    const rows = Array.from(actionList().querySelectorAll("button"));
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row).toHaveClass("w-full");
      expect(row).toHaveClass("min-h-12");
    }
  });

  it("is a bottom sheet on the phone", () => {
    renderSheet();

    expect(document.querySelector("[data-slot='sheet-content']")).not.toBeNull();
    expect(document.querySelector("[data-slot='dialog-content']")).toBeNull();
  });

  it("is a centred dialog on the desktop", () => {
    stubDesktop();
    renderSheet();

    expect(document.querySelector("[data-slot='dialog-content']")).not.toBeNull();
    expect(document.querySelector("[data-slot='sheet-content']")).toBeNull();
  });

  it("says how many tasks the action reaches", () => {
    renderSheet();

    expect(screen.getByText("3 selected, 1 not on this page")).toBeInTheDocument();
  });
});

/**
 * The date panel of the surface.
 *
 * The three fields are independent, and each of them has three
 * states: not changed, will be set and will be cleared.
 */
describe("the bulk date panel", () => {
  it("shows the three states of a field", async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole("button", { name: /Set the dates/ }));

    // Not changed: nobody touched the field.
    expect(dateState("assigned")).toBe("untouched");
    expect(within(dateField("assigned")).getByText("Not changed")).toBeInTheDocument();

    // Will be set: the user typed a day.
    fireEvent.change(screen.getByLabelText("Assigned date"), { target: { value: "2026-12-08" } });
    expect(dateState("assigned")).toBe("set");
    expect(within(dateField("assigned")).getByText("Will be set")).toBeInTheDocument();

    // Will be cleared: the user pressed Clear.
    await user.click(screen.getByRole("button", { name: "Clear the assigned date" }));
    expect(dateState("assigned")).toBe("cleared");
    expect(within(dateField("assigned")).getByText("Will be cleared")).toBeInTheDocument();
  });

  it("sends the day of the assigned date and the explicit null of a cleared field", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn(async () => true);
    renderSheet(onChoose);

    await user.click(screen.getByRole("button", { name: /Set the dates/ }));

    fireEvent.change(screen.getByLabelText("Assigned date"), { target: { value: "2026-12-08" } });
    fireEvent.change(screen.getByLabelText("Deadline"), { target: { value: "2026-12-20" } });
    await user.click(screen.getByRole("button", { name: "Clear the deadline" }));

    await user.click(screen.getByRole("button", { name: "Apply to 3 tasks" }));

    // One request sets one field and clears another.
    expect(onChoose).toHaveBeenCalledWith({
      kind: "dates",
      fields: {
        assigned: { kind: "set", value: "2026-12-08" },
        deadline: { kind: "cleared" },
      },
    });
  });

  it("goes back to 'not changed' after a successful apply", async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole("button", { name: /Set the dates/ }));
    fireEvent.change(screen.getByLabelText("Assigned date"), { target: { value: "2026-12-08" } });
    expect(dateState("assigned")).toBe("set");

    await user.click(screen.getByRole("button", { name: "Apply to 3 tasks" }));

    // The panel is ready for the next round: every field is untouched.
    await user.click(screen.getByRole("button", { name: /Set the dates/ }));
    expect(dateState("assigned")).toBe("untouched");
    expect(screen.getByLabelText("Assigned date")).toHaveValue("");
  });
});
