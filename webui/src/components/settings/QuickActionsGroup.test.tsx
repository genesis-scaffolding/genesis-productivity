import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QuickActionsGroup } from "./QuickActionsGroup";

/**
 * The quick action list of the settings page.
 *
 * The list is a set of switches with a cap, and the group writes the
 * chosen list into the configuration document as one string
 * (ADR-055).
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

const DOCUMENT = {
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
    quickActionsField("add-task,work"),
  ],
};

function renderGroup() {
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
      return jsonResponse(DOCUMENT);
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <QuickActionsGroup />
    </QueryClientProvider>,
  );
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the quick actions group", () => {
  it("lists every action the account can choose", async () => {
    renderGroup();

    expect(await screen.findByLabelText("Add a task")).toBeInTheDocument();
    expect(screen.getByLabelText("New journal entry")).toBeInTheDocument();
    expect(screen.getByLabelText("Start custom session")).toBeInTheDocument();
    expect(screen.getByLabelText("Start work")).toBeInTheDocument();
    expect(screen.getByLabelText("Start sleep")).toBeInTheDocument();
  });

  it("shows the chosen ones as chosen", async () => {
    renderGroup();

    // The document has landed: the list is the stored one.
    await waitFor(() => {
      expect(screen.getByText(/2 of 7 chosen/)).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Start work")).toBeChecked();
    expect(screen.getByLabelText("New journal entry")).not.toBeChecked();
    expect(screen.getByText(/2 of 7 chosen/)).toBeInTheDocument();
  });

  it("saves the chosen list", async () => {
    const user = userEvent.setup();
    const { calls } = renderGroup();

    await waitFor(() => {
      expect(screen.getByText(/2 of 7 chosen/)).toBeInTheDocument();
    });

    await user.click(screen.getByLabelText("New journal entry"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: "add-task,new-journal,work" } });
    });
  });

  it("unticks an action and saves the list without it", async () => {
    const user = userEvent.setup();
    const { calls } = renderGroup();

    await waitFor(() => {
      expect(screen.getByText(/2 of 7 chosen/)).toBeInTheDocument();
    });

    await user.click(screen.getByLabelText("Start work"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: "add-task" } });
    });
  });

  it("refuses the eighth choice", async () => {
    const user = userEvent.setup();
    renderGroup();

    await waitFor(() => {
      expect(screen.getByText(/2 of 7 chosen/)).toBeInTheDocument();
    });

    // Seven actions are chosen, so the two that are left are off the
    // table.
    for (const label of [
      "New journal entry",
      "Start custom session",
      "Start short break",
      "Start long break",
      "Start workout",
    ]) {
      await user.click(screen.getByLabelText(label));
    }

    expect(screen.getByText(/7 of 7 chosen/)).toBeInTheDocument();
    expect(screen.getByLabelText("Start play")).toBeDisabled();
    expect(screen.getByLabelText("Start sleep")).toBeDisabled();
  });

  it("resets the list to the app's own list", async () => {
    const user = userEvent.setup();
    const { calls } = renderGroup();

    await waitFor(() => {
      expect(screen.getByText(/2 of 7 chosen/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Reset to default" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched?.body).toEqual({ quick_actions: { items: null } });
    });
  });
});
