import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { SessionTypesGroup } from "./SessionTypesGroup";

/**
 * The Focus tab's session types section (ADR-056).
 *
 * The section shows the six built-in types (read-only, in a table of
 * their own) and the account's own types (editable, in a table of
 * their own, with the row actions Edit and Delete). The Delete asks
 * first. The count line says "N of 20 types" and the add button is
 * off at the cap.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The session types field of the configuration document. */
function sessionTypesField(stored: string | null) {
  return {
    path: "session_types.items",
    section: "session_types",
    key: "items",
    label: "Session types",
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
    fields: [sessionTypesField(stored)],
  };
}

function renderGroup(stored: string | null = null) {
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
      <ToastProvider>
        <SessionTypesGroup />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The card that holds a title. */
function cardOf(title: string): HTMLElement {
  const nodes = screen.getAllByText(title);
  for (const node of nodes) {
    const card = node.closest('[data-slot="card"]');
    if (card) return card as HTMLElement;
  }
  throw new Error(`no card holds ${title}`);
}

describe("the session types section", () => {
  it("shows the six built-in types, read-only", async () => {
    renderGroup();

    expect(await screen.findByText("Built-in types")).toBeInTheDocument();
    const card = cardOf("Session types");
    for (const name of ["Work", "Short break", "Long break", "Workout", "Play", "Sleep"]) {
      // "Work" is also the category of the work session: the row
      // names are the labels, and the category is a cell of the
      // same row.
      expect(within(card).getAllByText(name).length).toBeGreaterThan(0);
    }
    // The built-in table has no row actions: no menu button for a
    // built-in type.
    expect(within(card).queryByRole("button", { name: "The actions of Work" })).not.toBeInTheDocument();
  });

  it("shows the account's own types with the row actions", async () => {
    const stored = JSON.stringify([
      {
        id: "custom-reading-books",
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
        icon: "book-open",
      },
    ]);
    renderGroup(stored);

    expect(await screen.findByText("Your types")).toBeInTheDocument();
    const card = cardOf("Session types");
    // The name appears in the table's cell and in the card's
    // heading; the card carries it.
    await waitFor(() => {
      expect(within(card).getAllByText("Reading books").length).toBeGreaterThan(0);
    });
    expect(within(card).getByRole("button", { name: "The actions of Reading books" })).toBeInTheDocument();
  });

  it("says so when the account has no types of its own", async () => {
    renderGroup();

    expect(await screen.findByText(/No types of your own yet/)).toBeInTheDocument();
  });

  it("the count line says N of 20 types", async () => {
    const stored = JSON.stringify([
      {
        id: "custom-reading-books",
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
        icon: "book-open",
      },
    ]);
    renderGroup(stored);

    expect(await screen.findByText(/1 of 20 types/)).toBeInTheDocument();
  });

  it("the add button is off at the cap", async () => {
    const items = Array.from({ length: 20 }, (_, index) => ({
      id: `custom-type-${index}`,
      label: `Type ${index}`,
      mode: "countdown",
      duration_minutes: 10,
      category: "personal",
      icon: "timer",
    }));
    renderGroup(JSON.stringify(items));

    expect(await screen.findByText(/20 of 20 types/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add type/ })).toBeDisabled();
  });

  it("deletes a type after the confirmation", async () => {
    const user = userEvent.setup();
    const stored = JSON.stringify([
      {
        id: "custom-reading-books",
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
        icon: "book-open",
      },
    ]);
    const { calls } = renderGroup(stored);

    expect(await screen.findByText("Reading books")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "The actions of Reading books" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));

    // The delete asks first.
    expect(screen.getByRole("dialog", { name: "Delete session type" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched).toBeDefined();
      const body = patched?.body as { session_types: { items: string } };
      expect(JSON.parse(body.session_types.items)).toEqual([]);
    });
  });

  it("edits a type from the row menu", async () => {
    const user = userEvent.setup();
    const stored = JSON.stringify([
      {
        id: "custom-reading-books",
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
        icon: "book-open",
      },
    ]);
    renderGroup(stored);

    expect(await screen.findByText("Reading books")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "The actions of Reading books" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));

    // The edit dialog opens on the type's own values.
    const dialog = await screen.findByRole("dialog", { name: "Edit session type" });
    expect(within(dialog).getByLabelText("Session label")).toHaveValue("Reading books");
  });

  it("opens the add dialog from the add button", async () => {
    const user = userEvent.setup();
    renderGroup();

    expect(await screen.findByText(/No types of your own yet/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add type/ }));

    expect(await screen.findByRole("dialog", { name: "New session type" })).toBeInTheDocument();
  });
});