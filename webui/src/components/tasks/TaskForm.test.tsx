import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { TaskOut } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { TaskForm } from "./TaskForm";

/**
 * The queued branches of the form (ADR-060 D6).
 *
 * A queued write is not a saved write: the form says "Queued"
 * and does not call `onSaved`, which would navigate to a task
 * that does not exist server-side yet. The mutations are mocked
 * at the module boundary, the way the rest of the suite mocks
 * the API.
 */

vi.mock("@/api/mutations", () => ({
  useCreateTask: () => ({ isPending: false, mutateAsync: createMutate }),
  useUpdateTask: () => ({ isPending: false, mutateAsync: updateMutate }),
  isQueuedWrite: (result: unknown) =>
    typeof result === "object" &&
    result !== null &&
    (result as { queued?: unknown }).queued === true,
}));

const createMutate = vi.fn();
const updateMutate = vi.fn();

vi.mock("@/api/queries", () => ({
  useProjects: () => ({ data: { items: [] } }),
  useTaskTags: () => ({ data: { items: [] } }),
}));

const EXISTING: TaskOut = {
  uid: "t-1",
  title: "An existing task",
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

function renderForm(task: TaskOut | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  const rendered = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TaskForm task={task} onSaved={onSaved} onCancel={onCancel} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...rendered, onSaved, onCancel };
}

describe("the queued branches of the task form", () => {
  it("toasts Queued and does not call onSaved for a queued create", async () => {
    createMutate.mockResolvedValueOnce({ queued: true, itemId: "q-1", uid: "t-abc123" });
    const user = userEvent.setup();
    const { onSaved } = renderForm();

    await user.type(screen.getByLabelText("Title"), "Offline task");
    await user.click(screen.getByRole("button", { name: "Add task" }));

    await waitFor(() => {
      expect(createMutate).toHaveBeenCalled();
    });
    expect(onSaved).not.toHaveBeenCalled();
    expect(await screen.findByText(/Queued: Offline task/)).toBeInTheDocument();
  });

  it("toasts Saved and calls onSaved for a saved create", async () => {
    createMutate.mockResolvedValueOnce({ ...EXISTING, uid: "t-new", title: "Saved task" });
    const user = userEvent.setup();
    const { onSaved } = renderForm();

    await user.type(screen.getByLabelText("Title"), "Saved task");
    await user.click(screen.getByRole("button", { name: "Add task" }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ uid: "t-new" }));
    });
    expect(await screen.findByText("Created: Saved task")).toBeInTheDocument();
  });

  it("toasts Queued and does not call onSaved for a queued patch", async () => {
    updateMutate.mockResolvedValueOnce({ queued: true, itemId: "q-2" });
    const user = userEvent.setup();
    const { onSaved } = renderForm(EXISTING);

    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(updateMutate).toHaveBeenCalled();
    });
    expect(onSaved).not.toHaveBeenCalled();
    expect(await screen.findByText(/Queued: the change will sync/)).toBeInTheDocument();
  });

  it("toasts Saved and calls onSaved for a saved patch", async () => {
    updateMutate.mockResolvedValueOnce(EXISTING);
    const user = userEvent.setup();
    const { onSaved } = renderForm(EXISTING);

    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(EXISTING);
    });
    expect(await screen.findByText("Saved: An existing task")).toBeInTheDocument();
  });
});