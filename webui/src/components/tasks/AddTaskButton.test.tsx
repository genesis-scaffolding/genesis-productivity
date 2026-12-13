import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddTaskButton } from "./AddTaskButton";

/**
 * The add task button.
 *
 * From `lg` up the click opens the panel over the page and the URL
 * does not change. Below `lg` the click is not caught, and the
 * browser follows the link to the page, as it always did.
 */

/**
 * The viewport.
 *
 * The hook reads the viewport through `matchMedia`, so the stub is
 * the viewport as far as the component is concerned.
 */
function stubViewport(desktop: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: desktop && query.includes("64rem"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/v1/productivity/projects")) {
        return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
      }
      return jsonResponse({ detail: "Not Found" }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The location, so the test can read the URL. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderButton(entry = "/tasks") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <AddTaskButton />
          <LocationProbe />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the add task button", () => {
  it("opens the panel on the desktop, and does not navigate", async () => {
    const user = userEvent.setup();
    stubViewport(true);
    stubFetch();
    renderButton();

    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("link", { name: "Add task" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks");
    expect(screen.getByTestId("location")).not.toHaveTextContent("/tasks/new");
  });

  it("navigates to the page below the desktop", async () => {
    const user = userEvent.setup();
    stubViewport(false);
    stubFetch();
    renderButton();

    await user.click(screen.getByRole("link", { name: "Add task" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks/new?returnTo=%2Ftasks");
  });

  it("links to the page, with the returnTo and the project", () => {
    stubViewport(false);
    stubFetch();
    renderButton();

    const link = screen.getByRole("link", { name: "Add task" });
    expect(link.getAttribute("href")).toBe("/tasks/new?returnTo=%2Ftasks");
  });
});
