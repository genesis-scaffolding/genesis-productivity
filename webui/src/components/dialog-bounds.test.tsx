import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskOut } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { DIALOG_BOUND } from "./dialog-bounds";
import { FocusStartDialog } from "./FocusStartDialog";

/**
 * The bound of a dialog.
 *
 * A dialog is a fixed element, so it does not move with the page: a
 * dialog taller than the visible area has its top and its bottom cut
 * off, and the buttons in its footer are unreachable. On a phone the
 * task form is 940px tall and the screen is 844px, so its Cancel
 * button was below the fold of a fixed element and could not be
 * reached at all.
 */

const TASK: TaskOut = {
  uid: "t-1",
  title: "A task",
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDialog() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/v1/productivity/tasks")) {
        return jsonResponse({ items: [TASK], total: 1, offset: 0, limit: 50 });
      }
      return jsonResponse({ detail: "Not Found" }, 404);
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <FocusStartDialog open onOpenChange={vi.fn()} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("the bound of a dialog", () => {
  it("keeps a dialog inside the visible area, and scrolls it", () => {
    renderDialog();

    const dialog = document.querySelector("[data-slot=dialog-content]");
    expect(dialog).not.toBeNull();
    // The bound is the visible area, less a margin, and the dialog
    // scrolls inside it.
    expect(dialog?.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(dialog?.className).toContain("overflow-y-auto");
  });

  it("is the same bound for every dialog", () => {
    expect(DIALOG_BOUND).toContain("100dvh");
  });
});
