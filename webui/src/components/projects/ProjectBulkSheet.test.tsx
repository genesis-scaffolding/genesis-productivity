import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProjectBulkSheet } from "./ProjectBulkSheet";
import type { ProjectBulkChoice } from "./project-bulk";

/**
 * The project's bulk action surface.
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

function renderSheet(onChoose?: (choice: ProjectBulkChoice) => Promise<boolean>) {
  return render(
    <ProjectBulkSheet
      open
      onOpenChange={vi.fn()}
      count={3}
      offPage={1}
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the project's bulk surface", () => {
  it("lists the actions", () => {
    renderSheet();

    expect(actionList()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Set the status/ })).toBeInTheDocument();
  });

  it("gives every action a full-width row of 48 pixels, and hides nothing in a scroller", () => {
    renderSheet();

    expect(actionList().querySelector(".overflow-x-auto")).toBeNull();

    const rows = Array.from(actionList().querySelectorAll("button"));
    expect(rows).toHaveLength(1);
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

  it("says how many projects the action reaches", () => {
    renderSheet();

    expect(screen.getByText("3 selected, 1 not on this page")).toBeInTheDocument();
  });

  it("offers the four statuses", async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole("button", { name: /Set the status/ }));

    const choices = screen.getAllByRole("button", { pressed: undefined });
    expect(choices.some((choice) => within(choice).queryByText("Needs action") !== null)).toBe(true);
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Canceled")).toBeInTheDocument();
  });

  it("says that the terminal statuses take the tasks with them", async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole("button", { name: /Set the status/ }));

    expect(
      screen.getByText("Completed and canceled take the project's open tasks with them."),
    ).toBeInTheDocument();
  });

  it("reports the chosen status", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn(async () => true);
    renderSheet(onChoose);

    await user.click(screen.getByRole("button", { name: /Set the status/ }));
    await user.click(screen.getByText("In progress"));
    await user.click(screen.getByRole("button", { name: "Apply to 3 projects" }));

    expect(onChoose).toHaveBeenCalledWith({ kind: "status", status: "in-progress" });
  });
});
