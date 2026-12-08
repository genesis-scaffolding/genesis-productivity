import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { TaskBulkBar } from "./TaskBulkBar";

/**
 * The bulk bar's two layouts.
 *
 * The phone's bar is two rows and the actions live in a bottom
 * sheet; the desktop's bar is one row and keeps the inline selects
 * as its fast path. The two are different structures, not one
 * structure that is squeezed.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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

function renderBar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async () => jsonResponse({ items: [], errors: [] }),
  );
  vi.stubGlobal("fetch", fetchMock);

  const view = render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <ToastProvider>
          <TaskBulkBar
            selectedIds={new Set(["t-1", "t-2"])}
            selectedTasks={[]}
            visibleIds={new Set(["t-1"])}
            projects={[]}
            onClear={vi.fn()}
          />
        </ToastProvider>
      </LayoutProvider>
    </QueryClientProvider>,
  );

  return { fetchMock, ...view };
}

/** The bar of the current layout. */
function bar(): HTMLElement {
  const element = document.querySelector("[data-bulk-layout]");
  if (!element) throw new Error("there is no bulk bar");
  return element as HTMLElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the bulk bar on the phone", () => {
  it("is two rows, with the actions behind a button", () => {
    renderBar();

    expect(bar()).toHaveAttribute("data-bulk-layout", "phone");
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  it("hides nothing in a horizontal scroller", () => {
    renderBar();

    expect(bar().querySelector(".overflow-x-auto")).toBeNull();
    expect(bar().querySelector(".overflow-x-scroll")).toBeNull();
  });

  it("keeps the inline selects out of the phone's bar", () => {
    renderBar();

    expect(screen.queryByLabelText("Set the status of the selected tasks")).toBeNull();
    expect(screen.queryByLabelText("Assign the selected tasks to a project")).toBeNull();
  });

  it("opens the action surface, where every action is a row of its own", async () => {
    const user = userEvent.setup();
    renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    const list = await screen.findByText("Set the status");
    expect(list).toBeInTheDocument();
    expect(screen.getByText("Delete the tasks")).toBeInTheDocument();
  });
});

describe("the bulk bar on the desktop", () => {
  it("is one row, and keeps the inline selects as its fast path", () => {
    stubDesktop();
    renderBar();

    expect(bar()).toHaveAttribute("data-bulk-layout", "desktop");
    expect(screen.getByLabelText("Set the status of the selected tasks")).toBeInTheDocument();
    expect(screen.getByLabelText("Assign the selected tasks to a project")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
  });

  it("sends one request for the whole selection", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const { fetchMock } = renderBar();

    await user.click(screen.getByLabelText("Set the status of the selected tasks"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("/api/v1/productivity/tasks/batch");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({
      items: [
        { uid: "t-1", status: "completed" },
        { uid: "t-2", status: "completed" },
      ],
    });
  });
});
