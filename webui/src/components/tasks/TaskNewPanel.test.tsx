import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskNewPanel, type TaskNewPanelProps } from "./TaskNewPanel";

/**
 * The add task panel.
 *
 * The panel holds the same form the page holds, its footer submits
 * the form, and its link goes to the page with the parameters the
 * button carried.
 */

/** The task the API returns when one is created. */
const CREATED = {
  uid: "t-9",
  title: "A new task",
  description: null,
  status: "needs-action",
  assigned_date: null,
  hard_deadline: null,
  scheduled_start: null,
  duration_minutes: 30,
  priority: 5,
  project_id: null,
  completed_at: null,
  created: "2026-12-13T00:00:00.000Z",
  modified: "2026-12-13T00:00:00.000Z",
  recurrence: null,
      tags: [],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * The API, stubbed.
 *
 * `hang` leaves the create request open, so the panel's button can be
 * seen while the form is working. `fail` refuses it.
 */
function stubFetch(hang = false, fail = false) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/v1/productivity/projects")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
    }
    if (url.startsWith("/api/v1/productivity/tasks") && init?.method === "POST") {
      if (hang) return new Promise<Response>(() => {});
      if (fail) return jsonResponse({ detail: "The task was not saved." }, 500);
      return jsonResponse(CREATED);
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPanel(props: Partial<TaskNewPanelProps> = {}, entry = "/tasks?status=needs-action") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onOpenChange = vi.fn();
  const onSaved = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <TaskNewPanel open onOpenChange={onOpenChange} onSaved={onSaved} {...props} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onOpenChange, onSaved };
}

/** The form the panel holds. */
function form(): HTMLFormElement | null {
  return document.querySelector<HTMLFormElement>("form#task-new-panel-form");
}

describe("the add task panel", () => {
  it("holds the form, and the form draws no action row of its own", () => {
    stubFetch();
    renderPanel();

    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByLabelText("Description")).toBeInTheDocument();
    // The footer holds the submit button, so the form does not.
    expect(form()).not.toBeNull();
    expect(form()?.querySelector("button[type='submit']")).toBeNull();
  });

  it("saves the task and closes", async () => {
    const user = userEvent.setup();
    const calls = stubFetch();
    const { onSaved, onOpenChange } = renderPanel();

    await user.type(screen.getByLabelText("Title"), "A new task");
    await user.click(screen.getByRole("button", { name: "Add task" }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ title: "A new task" }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // One request, one task.
    const creates = calls.filter((url) => url.startsWith("/api/v1/productivity/tasks"));
    expect(creates.length).toBe(1);
  });

  it("says it is saving while the form is working", async () => {
    const user = userEvent.setup();
    stubFetch(true);
    renderPanel();

    await user.type(screen.getByLabelText("Title"), "A slow task");
    await user.click(screen.getByRole("button", { name: "Add task" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    });
  });

  it("holds the footer's controls while the form is working", async () => {
    const user = userEvent.setup();
    stubFetch(true);
    renderPanel();

    await user.type(screen.getByLabelText("Title"), "A slow task");
    await user.click(screen.getByRole("button", { name: "Add task" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    });

    // The reader cannot dismiss the panel or walk away while the
    // save is in flight: the task is still created, and the toast
    // lands on a panel that is no longer there.
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    const link = screen.getByRole("link", { name: "Open the full page" });
    expect(link).toHaveAttribute("aria-disabled", "true");
    expect(link).toHaveAttribute("tabindex", "-1");
  });

  it("links to the page, with the returnTo and the project", () => {
    stubFetch();
    renderPanel({ defaultProjectId: "p-1" });

    const link = screen.getByRole("link", { name: "Open the full page" });
    expect(link.getAttribute("href")).toBe(
      "/tasks/new?project=p-1&returnTo=%2Ftasks%3Fstatus%3Dneeds-action",
    );
  });

  it("links to the page without a project when there is none", () => {
    stubFetch();
    renderPanel();

    const link = screen.getByRole("link", { name: "Open the full page" });
    expect(link.getAttribute("href")).toBe(
      "/tasks/new?returnTo=%2Ftasks%3Fstatus%3Dneeds-action",
    );
  });

  it("shows the prefilled assigned day and scheduled moment in the form", () => {
    stubFetch();
    renderPanel({
      defaultAssignedDate: "2026-12-18",
      defaultScheduledStart: "2026-12-18T09:00",
    });

    expect(screen.getByLabelText("Assigned")).toHaveValue("2026-12-18");
    expect(screen.getByLabelText("Scheduled")).toHaveValue("2026-12-18T09:00");
  });

  it("links to the page with the assigned day and the scheduled moment", () => {
    stubFetch();
    renderPanel({
      defaultAssignedDate: "2026-12-18",
      defaultScheduledStart: "2026-12-18T09:00",
    });

    const link = screen.getByRole("link", { name: "Open the full page" });
    expect(link.getAttribute("href")).toBe(
      "/tasks/new?assigned=2026-12-18&scheduled=2026-12-18T09%3A00&returnTo=%2Ftasks%3Fstatus%3Dneeds-action",
    );
  });

  it("says in the panel that the task was not saved", async () => {
    const user = userEvent.setup();
    stubFetch(false, true);
    renderPanel();

    await user.type(screen.getByLabelText("Title"), "A doomed task");
    await user.click(screen.getByRole("button", { name: "Add task" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("The task was not saved.");
    });
    // The panel stays open, so the draft is still there to fix.
    expect(screen.getByLabelText("Title")).toHaveValue("A doomed task");
  });

  it("closes on cancel", async () => {
    const user = userEvent.setup();
    stubFetch();
    const { onOpenChange } = renderPanel();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
