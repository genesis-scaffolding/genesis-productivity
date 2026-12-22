import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { BulkBar } from "./BulkBar";
import type { BulkBarProps } from "./BulkBar";
import type { BulkActionDescriptor } from "./bulk-action";

/**
 * The shared bulk bar.
 *
 * The bar knows nothing about tasks or projects: it draws the action
 * descriptors it is given, it applies them, and it asks before it
 * throws anything away. These are the tests of that contract.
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

/** The action set the tests draw. */
function actionSet(onDelete: (ids: string[]) => boolean | Promise<boolean>): BulkActionDescriptor[] {
  return [
    {
      id: "status",
      type: "status",
      label: "Set the status",
      fast: true,
      fields: [
        {
          id: "status",
          kind: "status",
          label: "Status",
          hint: "Where the task stands.",
          options: [{ value: "completed", label: "Completed" }],
        },
      ],
    },
    {
      id: "assigned-date",
      type: "date",
      label: "Set the assigned date",
      fast: true,
      fields: [
        {
          id: "assigned-date",
          kind: "date",
          label: "Assigned date",
          hint: "The day you want to work on the task.",
        },
      ],
    },
    {
      id: "deadline",
      type: "date",
      label: "Set the deadline",
      fields: [
        {
          id: "deadline",
          kind: "date",
          label: "Deadline",
          hint: "The end of the day the task is due.",
        },
      ],
    },
    {
      id: "delete",
      type: "delete",
      label: "Delete the 2 tasks",
      onDelete,
    },
  ];
}

function renderBar(overrides: Partial<BulkBarProps> = {}) {
  const onApply = vi.fn(async () => true);
  const onClear = vi.fn();
  const onDelete = vi.fn(async () => true);

  const view = render(
    <LayoutProvider>
      <ToastProvider>
        <BulkBar
          selectedIds={new Set(["r-1", "r-2"])}
          items={[
            { id: "r-1", label: "One" },
            { id: "r-2", label: "Two" },
          ]}
          visibleIds={new Set(["r-1"])}
          offPageCount={1}
          entityName="task"
          actions={actionSet(onDelete)}
          onApply={onApply}
          onClear={onClear}
          {...overrides}
        />
      </ToastProvider>
    </LayoutProvider>,
  );

  return { onApply, onClear, onDelete, ...view };
}

/** The bar of the current layout. */
function bar(): HTMLElement {
  const element = document.querySelector("[data-bulk-layout]");
  if (!element) throw new Error("there is no bulk bar");
  return element as HTMLElement;
}

/** The rows of the bar. */
function rows(): NodeListOf<Element> {
  return bar().querySelectorAll("[data-bulk-row]");
}

/** The form of the surface. */
function form(): HTMLFormElement | null {
  return document.querySelector("[data-bulk-form]");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the two layouts of the bar", () => {
  it("is one row on the desktop, with the inline fast path", () => {
    stubDesktop();
    renderBar();

    expect(bar()).toHaveAttribute("data-bulk-layout", "desktop");
    expect(rows()).toHaveLength(1);
    expect(screen.getByLabelText("Set the status of the selected tasks")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
  });

  it("is two rows on the phone, and the fast path is not one of them", () => {
    renderBar();

    expect(bar()).toHaveAttribute("data-bulk-layout", "phone");
    expect(rows()).toHaveLength(2);
    expect(screen.queryByLabelText("Set the status of the selected tasks")).toBeNull();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
  });

  it("hides nothing in a horizontal scroller", () => {
    renderBar();

    expect(bar().querySelector(".overflow-x-auto")).toBeNull();
    expect(bar().querySelector(".overflow-x-scroll")).toBeNull();
  });

  it("prints the off-page count it is given, and does not count it itself", () => {
    renderBar({
      offPageCount: 7,
      visibleIds: new Set(["r-1", "r-2"]),
    });

    expect(screen.getByText("7 not on this page")).toBeInTheDocument();
  });
});

describe("the fast action", () => {
  it("applies at once, with one call for the whole selection", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const { onApply, onClear } = renderBar();

    await user.click(screen.getByLabelText("Set the status of the selected tasks"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(
      { status: { kind: "status", value: "completed" } },
      ["r-1", "r-2"],
    );
    // And the selection is cleared: the change is applied.
    expect(onClear).toHaveBeenCalled();
  });

  it("has no Apply button of its own", () => {
    stubDesktop();
    renderBar();

    expect(screen.queryByRole("button", { name: /Apply to/ })).toBeNull();
  });

  it("gives the fast date control a trigger of its own", async () => {
    const user = userEvent.setup();
    stubDesktop();
    renderBar();

    // The fast date control is a button, and it says what it does.
    const trigger = screen.getByRole("button", {
      name: "Set the assigned date of the selected tasks",
    });
    expect(trigger).toHaveTextContent("Set the assigned date");
    // There is no native date input in the bar: no label is drawn
    // over one.
    expect(document.querySelector("input[type='date']")).toBeNull();

    // The click opens the native picker, in a popover that holds the
    // native input.
    await user.click(trigger);
    expect(await screen.findByLabelText("Assigned date")).toBeInTheDocument();
  });

  it("applies the date at once, with one call for the whole selection", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const { onApply } = renderBar();

    await user.click(screen.getByRole("button", { name: "Set the assigned date of the selected tasks" }));
    const input = await screen.findByLabelText("Assigned date");
    fireEvent.change(input, { target: { value: "2026-12-08" } });

    await vi.waitFor(() => {
      expect(onApply).toHaveBeenCalledWith(
        { "assigned-date": { kind: "date", value: "2026-12-08" } },
        ["r-1", "r-2"],
      );
    });
  });

  it("shows the picked day, and then goes back to its label", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const { onApply } = renderBar();

    const trigger = screen.getByRole("button", {
      name: "Set the assigned date of the selected tasks",
    });
    await user.click(trigger);
    fireEvent.change(await screen.findByLabelText("Assigned date"), {
      target: { value: "2026-12-08" },
    });

    // The trigger says the day that was picked.
    expect(trigger).toHaveTextContent("2026-12-08");

    await vi.waitFor(() => {
      expect(onApply).toHaveBeenCalled();
    });
    // And then it goes back to its label, so the same day can be
    // picked again.
    await vi.waitFor(() => {
      expect(trigger).toHaveTextContent("Set the assigned date");
    });
  });
});

describe("the surface", () => {
  it("is a form, with one submit button and no menu", async () => {
    const user = userEvent.setup();
    renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    const element = form();
    expect(element).not.toBeNull();
    expect(element?.tagName).toBe("FORM");
    expect(element?.querySelectorAll("button[type='submit']")).toHaveLength(1);
    // The menu of the wizard is gone.
    expect(document.querySelector("[data-bulk-action-list]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to the actions" })).toBeNull();
  });

  it("has the Apply disabled when nothing was touched", async () => {
    const user = userEvent.setup();
    renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    expect(screen.getByRole("button", { name: "Apply to 2 tasks" })).toBeDisabled();
  });

  it("has no group title: every field has its own label and its own hint", async () => {
    const user = userEvent.setup();
    renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    const element = form();
    // The group's own title and its description line are gone: the
    // field's label says what the field is, and the hint says what
    // the field is about.
    expect(element?.textContent).not.toContain("Set the status");
    expect(element?.textContent).not.toContain("Set the deadline");
    expect(screen.getByText("Where the task stands.")).toBeInTheDocument();
    expect(screen.getByText("The end of the day the task is due.")).toBeInTheDocument();
  });

  it("sends one call with the fields of every action that was touched", async () => {
    const user = userEvent.setup();
    const { onApply } = renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    await user.click(screen.getByLabelText("Status"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    const deadline = screen.getByLabelText("Deadline");
    fireEvent.change(deadline, { target: { value: "2026-12-08" } });

    await user.click(screen.getByRole("button", { name: "Apply to 2 tasks" }));

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(
      {
        status: { kind: "status", value: "completed" },
        deadline: { kind: "date", value: "2026-12-08" },
      },
      ["r-1", "r-2"],
    );
  });

  it("leaves the fields the reader did not touch out of the payload", async () => {
    const user = userEvent.setup();
    const { onApply } = renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    const deadline = screen.getByLabelText("Deadline");
    fireEvent.change(deadline, { target: { value: "2026-12-08" } });

    await user.click(screen.getByRole("button", { name: "Apply to 2 tasks" }));

    expect(onApply).toHaveBeenCalledWith(
      { deadline: { kind: "date", value: "2026-12-08" } },
      ["r-1", "r-2"],
    );
  });
});

describe("the delete", () => {
  it("asks first, then closes the surface and clears the selection", async () => {
    const user = userEvent.setup();
    const { onDelete, onClear } = renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));
    await user.click(screen.getByRole("button", { name: "Delete the 2 tasks" }));

    // The confirmation comes first.
    expect(screen.getByText("Delete 2 tasks?")).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Delete" }));

    expect(onDelete).toHaveBeenCalledWith(["r-1", "r-2"]);
    expect(onClear).toHaveBeenCalled();
    expect(form()).toBeNull();
  });
});

describe("the refusal", () => {
  it("keeps the surface open and keeps the selection", async () => {
    const user = userEvent.setup();
    const { onClear } = renderBar({ onApply: vi.fn(async () => false) });

    await user.click(screen.getByRole("button", { name: "Actions" }));

    await user.click(screen.getByLabelText("Status"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    await user.click(screen.getByRole("button", { name: "Apply to 2 tasks" }));

    // The surface stays open, so the change can be changed and the
    // apply retried.
    expect(form()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Apply to 2 tasks" })).toBeInTheDocument();
    // And the selection stays.
    expect(onClear).not.toHaveBeenCalled();
  });
});
