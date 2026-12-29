import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QuickActionsTab } from "./QuickActionsTab";

/**
 * The quick actions tab of the settings page.
 *
 * The tab shows the menu as the tray shows it: the chosen actions in
 * the chosen order, with an order control, and the catalogue minus
 * the chosen, grouped by kind. The list is written into the
 * configuration document as one string (ADR-055), and the round-3
 * plan's two defects are the two things this test suite pins: the
 * page shows the stored order (not the catalogue order), and adding
 * an action appends it (the list is never re-sorted into the
 * catalogue order).
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The quick action field of the configuration document. */
function quickActionsField(stored: string | null) {
  return {
    path: "quick_actions.items",
    section: "quick_actions",
    key: "items",
    label: "Quick action items",
    type: "string",
    value: stored ?? "",
    stored,
    source: stored === null ? "default" : "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

function documentWith(stored: string | null) {
  return {
    fields: [
      {
        path: "focus.pomodoro_minutes",
        section: "focus",
        key: "pomodoro_minutes",
        label: "Pomodoro",
        type: "integer",
        value: 25,
        stored: null,
        source: "default",
        env_var: "GENESIS__FOCUS__POMODORO_MINUTES",
        clearable: true,
        readonly: false,
      },
      quickActionsField(stored),
    ],
  };
}

function renderTab(stored: string | null = "add-task,work") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return jsonResponse(documentWith(stored));
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <QuickActionsTab />
    </QueryClientProvider>,
  );
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the quick actions tab", () => {
  it("renders the chosen list in the stored order, not the catalogue order", async () => {
    // The stored order puts work before add-task: the page must show
    // the stored order, the order the tray draws.
    renderTab("work,add-task");

    const menu = await screen.findByText("In the quick menu");
    const menuCard = menu.closest('[data-slot="card"]') as HTMLElement;

    await waitFor(() => {
      expect(within(menuCard).getByText("Start work")).toBeInTheDocument();
    });
    const labels = within(menuCard)
      .getAllByText(/^(Start work|Add a task)$/)
      .map((node) => node.textContent);
    expect(labels).toEqual(["Start work", "Add a task"]);
  });

  it("disables the up button of the first row and the down button of the last", async () => {
    renderTab("work,add-task");

    await screen.findByText("In the quick menu");
    const firstUp = await screen.findByRole("button", { name: "Move Start work up" });
    const lastDown = await screen.findByRole("button", { name: "Move Add a task down" });
    expect(firstUp).toBeDisabled();
    expect(lastDown).toBeDisabled();
  });

  it("moving an item changes the order the Save writes", async () => {
    const user = userEvent.setup();
    const { calls } = renderTab("work,add-task");

    await screen.findByText("In the quick menu");
    // Move "Add a task" up, above "Start work".
    await user.click(screen.getByRole("button", { name: "Move Add a task up" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: "add-task,work" } });
    });
  });

  it("adding an item appends it and does not re-sort the list", async () => {
    const user = userEvent.setup();
    const { calls } = renderTab("add-task,work");

    await screen.findByText("In the quick menu");
    // The catalogue puts new-journal before work; the added item must
    // land at the end, not re-sorted into the catalogue order.
    await user.click(screen.getByRole("button", { name: "Add New journal entry" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: "add-task,work,new-journal" } });
    });
  });

  it("removing an item takes it out of the list", async () => {
    const user = userEvent.setup();
    const { calls } = renderTab("add-task,work");

    await screen.findByText("In the quick menu");
    await user.click(screen.getByRole("button", { name: "Remove Start work" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: "add-task" } });
    });
  });

  it("the count line says N of 7 chosen", async () => {
    renderTab("add-task,work");

    expect(await screen.findByText(/2 of 7 chosen/)).toBeInTheDocument();
  });

  it("the add buttons are off at the cap and the count line says why", async () => {
    renderTab("add-task,work,short-break,long-break,workout,play,sleep");

    expect(await screen.findByText(/7 of 7 chosen/)).toBeInTheDocument();
    expect(screen.getByText(/Remove one to add another/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add New journal entry" })).toBeDisabled();
  });

  it("resets the list to the app's own list", async () => {
    const user = userEvent.setup();
    const { calls } = renderTab("add-task,work");

    await screen.findByText("In the quick menu");
    await user.click(screen.getByRole("button", { name: "Reset to default" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: null } });
    });
  });

  it("groups the available actions by kind", async () => {
    renderTab("work,add-task");

    await screen.findByText("Available actions");
    // The group headings are uppercased by the markup: the text is
    // "Create" in the DOM and CSS uppercases it.
    expect(screen.getByText("Journal")).toBeInTheDocument();
    expect(screen.getByText("Sessions")).toBeInTheDocument();
    // The chosen ones are not offered again.
    expect(screen.queryByRole("button", { name: "Add Add a task" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Start work" })).not.toBeInTheDocument();
  });

  it("shows every action the account can choose", async () => {
    renderTab("add-task,work");

    await screen.findByText("Available actions");
    // "add-task" and "work" are chosen in the stored list, so they
    // are not offered; the rest of the catalogue is.
    expect(screen.getByRole("button", { name: "Add New journal entry" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Start custom session" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Add a task" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Start work" })).not.toBeInTheDocument();
  });
});
