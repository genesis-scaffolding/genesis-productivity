import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LayoutProvider } from "@/providers/layout-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { ProjectBulkBar } from "./ProjectBulkBar";

/**
 * The project's bulk bar.
 *
 * The phone's bar is two rows and the actions live in a bottom
 * sheet; the desktop's bar is one row and keeps the inline status
 * select as its fast path.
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

function renderBar(answer?: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async () => jsonResponse(answer ?? { items: [], errors: [] }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const onClear = vi.fn();

  const view = render(
    <QueryClientProvider client={client}>
      <LayoutProvider>
        <ToastProvider>
          <ProjectBulkBar
            selectedIds={new Set(["p-1", "p-2"])}
            selectedProjects={[]}
            visibleIds={new Set(["p-1"])}
            onClear={onClear}
          />
        </ToastProvider>
      </LayoutProvider>
    </QueryClientProvider>,
  );

  return { fetchMock, onClear, ...view };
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

describe("the project's bulk bar on the phone", () => {
  it("is two rows, with the actions behind a button", () => {
    renderBar();

    expect(bar()).toHaveAttribute("data-bulk-layout", "phone");
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  it("keeps the inline select out of the phone's bar", () => {
    renderBar();

    expect(screen.queryByLabelText("Set the status of the selected projects")).toBeNull();
  });

  it("opens the action surface, where the status action is a row of its own", async () => {
    const user = userEvent.setup();
    renderBar();

    await user.click(screen.getByRole("button", { name: "Actions" }));

    expect(await screen.findByText("Set the status")).toBeInTheDocument();
  });
});

/**
 * The refusal.
 *
 * The batch is not atomic: the server applies the items in order and
 * reports the refused one. The surface stays open, so the choice can
 * be changed and the apply retried, and the selection stays, so the
 * refused project is still there to be looked at.
 */
describe("the refusal of a project", () => {
  it("keeps the surface open, names the refused project and keeps the selection", async () => {
    const user = userEvent.setup();
    const { onClear } = renderBar({
      items: [{ uid: "p-1", name: "One", status: "in-progress" }],
      errors: [{ uid: "p-2", detail: "Project not found" }],
    });

    await user.click(screen.getByRole("button", { name: "Actions" }));
    await user.click(await screen.findByRole("button", { name: /Set the status/ }));
    await user.click(screen.getByText("In progress"));
    await user.click(screen.getByRole("button", { name: "Apply to 2 projects" }));

    // The toast names the refused project.
    expect(await screen.findByText("p-2: Project not found")).toBeInTheDocument();
    expect(screen.getByText("1 applied, 1 failed")).toBeInTheDocument();

    // The surface stays open, so the choice can be changed and the
    // apply retried.
    expect(document.querySelector("[data-slot='sheet-content']")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Apply to 2 projects" })).toBeInTheDocument();

    // The selection stays: the refused project is still selected.
    expect(onClear).not.toHaveBeenCalled();
  });
});

describe("the project's bulk bar on the desktop", () => {
  it("is one row, and keeps the inline select as its fast path", () => {
    stubDesktop();
    renderBar();

    expect(bar()).toHaveAttribute("data-bulk-layout", "desktop");
    expect(screen.getByLabelText("Set the status of the selected projects")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
  });

  it("sends one request for the whole selection", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const { fetchMock } = renderBar();

    await user.click(screen.getByLabelText("Set the status of the selected projects"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("/api/v1/productivity/projects/batch");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({
      items: [
        { uid: "p-1", status: "completed" },
        { uid: "p-2", status: "completed" },
      ],
    });
  });
});
