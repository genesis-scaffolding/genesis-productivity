import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { SessionTypeDialog } from "./SessionTypeDialog";
import type { SessionType } from "@/lib/session-types";

/**
 * The session type dialog (ADR-056).
 *
 * The dialog defines a type: the shared fields, the icon picker, and
 * the "Create type" button that writes the configuration document.
 * It reuses the start dialog's fields, so the two cannot drift; the
 * test pins the write, the refusals and the icon picker.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The account's own types today. */
function customType(overrides: Partial<SessionType> = {}): SessionType {
  return {
    id: "custom-reading-books",
    label: "Reading books",
    displayLabel: "Start reading books",
    mode: "countdown",
    durationMinutes: 30,
    category: "learning",
    icon: "book-open",
    custom: true,
    ...overrides,
  };
}

function renderDialog(props: {
  type?: SessionType | null;
  existing?: SessionType[];
} = {}) {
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
      if (url === "/api/v1/user-config" && init?.method === "PATCH") {
        return jsonResponse({ fields: [] });
      }
      return jsonResponse({ fields: [] });
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SessionTypeDialog
          open
          onOpenChange={vi.fn()}
          type={props.type ?? null}
          existing={props.existing ?? []}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the session type dialog", () => {
  it("refuses an empty label", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Create type" }));

    expect(screen.getByText("The session label is required.")).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(0);
  });

  it("refuses a bad duration", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog();

    await user.type(screen.getByLabelText("Session label"), "Speaking practice");
    const duration = screen.getByLabelText("Duration (minutes)");
    await user.clear(duration);
    await user.type(duration, "300");
    await user.click(screen.getByRole("button", { name: "Create type" }));

    expect(screen.getByText("The duration must be between 1 and 240 minutes.")).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(0);
  });

  it("creates the type and writes the document", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog();

    await user.type(screen.getByLabelText("Session label"), "Speaking practice");
    await user.click(screen.getByRole("button", { name: "Create type" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      expect(patched).toBeDefined();
      const body = patched?.body as { session_types: { items: string } };
      const items = JSON.parse(body.session_types.items) as Array<Record<string, unknown>>;
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        id: "custom-speaking-practice",
        label: "Speaking practice",
        mode: "countdown",
        duration_minutes: 25,
        category: "learning",
      });
    });
    expect(screen.getByText("Created: Speaking practice")).toBeInTheDocument();
  });

  it("offers no task alignment and no auto category", async () => {
    renderDialog();

    // A type is not aligned to a task: the dialog has no task field.
    expect(screen.queryByLabelText("Task")).not.toBeInTheDocument();
    // A type's category is a decision, not an inference: no "Auto".
    expect(screen.queryByText("Auto (inferred)")).not.toBeInTheDocument();
  });

  it("the icon picker sets the icon", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog();

    await user.type(screen.getByLabelText("Session label"), "Music practice");
    await user.click(screen.getByRole("radio", { name: "music" }));
    await user.click(screen.getByRole("button", { name: "Create type" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      const body = patched?.body as { session_types: { items: string } };
      const items = JSON.parse(body.session_types.items) as Array<Record<string, unknown>>;
      expect(items[0]).toMatchObject({ icon: "music" });
    });
  });

  it("edits a type and keeps its id", async () => {
    const user = userEvent.setup();
    const existing = [customType()];
    const { calls } = renderDialog({ type: existing[0], existing });

    // The draft opens on the type's own values.
    expect(screen.getByLabelText("Session label")).toHaveValue("Reading books");

    await user.clear(screen.getByLabelText("Session label"));
    await user.type(screen.getByLabelText("Session label"), "Reading aloud");
    await user.click(screen.getByRole("button", { name: "Save type" }));

    await waitFor(() => {
      const patched = calls.find((call) => call.method === "PATCH");
      const body = patched?.body as { session_types: { items: string } };
      const items = JSON.parse(body.session_types.items) as Array<Record<string, unknown>>;
      expect(items).toHaveLength(1);
      // The id does not change: a rename keeps the id, so the
      // references to it keep working.
      expect(items[0]).toMatchObject({ id: "custom-reading-books", label: "Reading aloud" });
    });
  });

  it("refuses to create past the cap", async () => {
    const user = userEvent.setup();
    const existing = Array.from({ length: 20 }, (_, index) =>
      customType({ id: `custom-type-${index}`, label: `Type ${index}` }),
    );
    const { calls } = renderDialog({ existing });

    await user.type(screen.getByLabelText("Session label"), "One too many");
    await user.click(screen.getByRole("button", { name: "Create type" }));

    expect(screen.getByText("An account holds at most 20 session types.")).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(0);
  });
});