import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskOut } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { FocusStartDialog } from "./FocusStartDialog";

/**
 * The layout of the start dialog.
 *
 * The dialog's widgets must stay inside the dialog: a task title of
 * any length is ellipsised, and it never widens the dialog. The
 * dialog is a grid with one column, and the select's trigger fills
 * that column, so the column cannot be pushed wider by a child.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** A title long enough to be wider than any dialog. */
const LONG_TITLE = `A very long task title ${"that keeps going ".repeat(12)}end`;

const LONG_TASK: TaskOut = {
  uid: "t-1",
  title: LONG_TITLE,
  description: null,
  status: "needs-action",
  assigned_date: null,
  hard_deadline: null,
  scheduled_start: null,
  duration_minutes: null,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: null,
  modified: null,
  recurrence: null,
  tags: [],
};

/** A duration field of the configuration document. */
function durationField(path: string, value: number) {
  return {
    path,
    section: "focus",
    key: path.replace("focus.", ""),
    label: "Pomodoro",
    type: "integer",
    value,
    stored: value,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

function stubFetch(fields: unknown[] = []) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    // The stub records the call so a test can assert what the
    // dialog asked the API for: the session start, and the absence
    // of any write to the configuration document.
    void init;
    if (url.startsWith("/api/v1/productivity/tasks")) {
      return jsonResponse({ items: [LONG_TASK], total: 1, offset: 0, limit: 50 });
    }
    if (url.includes("/categories/infer")) {
      return jsonResponse({ category: "work" });
    }
    if (url.startsWith("/api/v1/user-config")) {
      return jsonResponse({ fields });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <FocusStartDialog open onOpenChange={vi.fn()} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** The value of a select: the span the trigger shows. */
function selectValue(trigger: HTMLElement): HTMLElement {
  const value = trigger.querySelector('[data-slot="select-value"]');
  if (!value) throw new Error("the trigger has no value");
  return value as HTMLElement;
}

/**
 * The box that holds the value.
 *
 * Radix drops the class of the value itself, so the box that shrinks
 * and truncates is the one around it.
 */
function selectValueBox(trigger: HTMLElement): HTMLElement {
  const box = selectValue(trigger).parentElement;
  if (!box) throw new Error("the value has no box");
  return box;
}

describe("the start dialog", () => {
  it("keeps a long task title inside the dialog's width", async () => {
    const user = userEvent.setup();
    stubFetch();

    renderDialog();

    const trigger = await screen.findByLabelText("Task");

    // The trigger fills the column it is in, so the column cannot be
    // pushed wider by the content.
    expect(trigger).toHaveClass("w-full");

    // The dialog is one column, pinned to the dialog's width.
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("grid-cols-1");

    // The value shrinks inside the trigger and truncates: the title
    // is ellipsised, not laid out at its own width.
    const box = selectValueBox(trigger);
    expect(box).toHaveClass("min-w-0");
    expect(box).toHaveClass("truncate");

    // The long title is really there: it is the content that is
    // truncated, and not an empty select.
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: LONG_TITLE }));
    await waitFor(() => {
      expect(selectValue(trigger)).toHaveTextContent(LONG_TITLE);
    });

    // The trigger is still the width of its column, and the value
    // still truncates.
    expect(trigger).toHaveClass("w-full");
    expect(selectValueBox(trigger)).toHaveClass("truncate");
  });

  it("gives every select of the dialog the same width", async () => {
    stubFetch();

    renderDialog();

    const task = await screen.findByLabelText("Task");
    const mode = screen.getByLabelText("Mode");
    const category = screen.getByLabelText("Category");

    for (const trigger of [task, mode, category]) {
      expect(trigger).toHaveClass("w-full");
      expect(selectValueBox(trigger)).toHaveClass("min-w-0");
      expect(selectValueBox(trigger)).toHaveClass("truncate");
    }
  });

  it("keeps the label, the duration and the footer inside the dialog", async () => {
    stubFetch();

    renderDialog();

    await screen.findByLabelText("Task");

    // The form is a grid item of the dialog: it can shrink below its
    // content's width, so nothing in it pushes the dialog wider.
    const form = screen.getByRole("dialog").querySelector("form");
    expect(form).not.toBeNull();
    expect(form).toHaveClass("min-w-0");

    // The two-column grid gives its children the same treatment.
    const duration = screen.getByLabelText("Duration (minutes)");
    expect(duration.parentElement).toHaveClass("min-w-0");
    expect(screen.getByLabelText("Mode").parentElement).toHaveClass("min-w-0");
  });

  /**
   * The length the dialog opens on.
   *
   * The custom session opens on the length the account configured for
   * its work session. The document arrives after the dialog is
   * mounted, so the draft follows it.
   */
  it("opens on the configured length of the work session", async () => {
    stubFetch([durationField("focus.pomodoro_minutes", 40)]);

    renderDialog();

    const duration = await screen.findByLabelText("Duration (minutes)");
    await waitFor(() => {
      expect(duration).toHaveValue(40);
    });
  });

  it("opens on the built-in length when the document says nothing", async () => {
    stubFetch();

    renderDialog();

    const duration = await screen.findByLabelText("Duration (minutes)");
    await waitFor(() => {
      expect(duration).toHaveValue(25);
    });
  });

  /**
   * The focus page does not write the configuration document
   * (ADR-056).
   *
   * The start dialog's one job is starting a session. The session
   * types are defined in the Focus settings tab, and the start
   * dialog never patches the document: no "save as a session type"
   * switch, no write of any kind.
   */
  it("starts a session and writes nothing to the configuration document", async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetch();

    renderDialog();

    await user.type(await screen.findByLabelText("Session label"), "Deep work");
    await user.click(screen.getByRole("button", { name: "Start" }));

    await waitFor(() => {
      const started = fetchMock.mock.calls.find(
        ([input, init]) =>
          String(input).endsWith("/productivity/time_log") && init?.method === "POST",
      );
      expect(started).toBeDefined();
    });

    // No patch of the configuration document: the only request the
    // dialog makes is the session start (and the task list and the
    // category inference it reads).
    const patched = fetchMock.mock.calls.filter(
      ([input, init]) => String(input).includes("user-config") && init?.method === "PATCH",
    );
    expect(patched).toHaveLength(0);
  });
});
