import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { MobileBar } from "./MobileBar";
import { TaskBulkBar } from "./tasks/TaskBulkBar";

/**
 * The bottom of the phone.
 *
 * The navigation bar and the bulk bar are both fixed to the bottom of
 * the phone. Two bars in the same place is one bar on top of the
 * other, and the bulk bar's own row was behind the navigation pill.
 *
 * While a selection is up the navigation goes away: in a selection the
 * job is the selection, and "Clear" is one tap away.
 */
function renderPhone({ selection }: { selection: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <MemoryRouter>
          <ToastProvider>
            <MobileBar />
            {selection ? (
              <TaskBulkBar
                selectedIds={new Set(["t-1"])}
                selectedTasks={[]}
                visibleIds={new Set(["t-1"])}
                offPageCount={0}
                projects={[]}
                onClear={() => {}}
              />
            ) : null}
          </ToastProvider>
        </MemoryRouter>
      </LayoutProvider>
    </QueryClientProvider>,
  );
}

describe("the phone's bottom bar", () => {
  it("is the navigation when there is no selection", () => {
    renderPhone({ selection: false });

    expect(screen.getByLabelText("Main navigation")).toBeInTheDocument();
  });

  it("steps aside while a selection is up", () => {
    renderPhone({ selection: true });

    expect(screen.queryByLabelText("Main navigation")).toBeNull();
    // And the bar that took its place is not behind anything.
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
  });

  /**
   * The capture button and its tray.
   *
   * The button opens the quick add tray, and the tray goes with the
   * bar: a selection takes the bottom of the phone.
   */
  it("carries the quick add button", () => {
    renderPhone({ selection: false });

    expect(screen.getByRole("button", { name: "Add a task" })).toBeInTheDocument();
  });

  it("takes the tray with it when a selection is up", () => {
    renderPhone({ selection: true });

    expect(screen.queryByRole("button", { name: "Add a task" })).toBeNull();
    expect(document.getElementById("quick-add-tray")).toBeNull();
  });
});
