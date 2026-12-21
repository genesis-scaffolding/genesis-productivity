import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddTaskButton, type AddTaskButtonProps } from "./AddTaskButton";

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

function renderButton(entry = "/tasks", props: Partial<AddTaskButtonProps> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <AddTaskButton {...props} />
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

  it("leaves a modified click to the browser, so it opens the page in a new tab", () => {
    stubViewport(true);
    stubFetch();
    renderButton();

    const link = screen.getByRole("link", { name: "Add task" });

    // The listener runs after the app's own handler (the app's
    // listener is on the root, this one is on the document), so it
    // sees whether the app cancelled the click. It then stops the
    // browser from following the link: jsdom cannot navigate, and
    // it says so loudly when it tries.
    let cancelled = false;
    const spy = (event: Event) => {
      cancelled = event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", spy);
    fireEvent.click(link, { metaKey: true });
    document.removeEventListener("click", spy);

    // The click was not caught, so the browser is free to follow the
    // link. The panel did not open and the page did not move.
    expect(cancelled).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks");
    expect(link.getAttribute("href")).toContain("/tasks/new?returnTo=");
  });

  it("gives the focus back to the button when the panel closes", async () => {
    const user = userEvent.setup();
    stubViewport(true);
    stubFetch();
    renderButton();

    const button = screen.getByRole("link", { name: "Add task" });

    await user.click(button);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
  });

  it("gives the focus back to the button when the panel is cancelled", async () => {
    const user = userEvent.setup();
    stubViewport(true);
    stubFetch();
    renderButton();

    const button = screen.getByRole("link", { name: "Add task" });

    await user.click(button);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
  });

  it("links to the page, with the returnTo and the project", () => {
    stubViewport(false);
    stubFetch();
    renderButton();

    const link = screen.getByRole("link", { name: "Add task" });
    expect(link.getAttribute("href")).toBe("/tasks/new?returnTo=%2Ftasks");
  });

  it("keeps the button on the phone when it is always visible", () => {
    stubViewport(false);
    stubFetch();
    renderButton("/tasks", { alwaysVisible: true });

    const link = screen.getByRole("link", { name: "Add task" });
    expect(link.className.split(/\s+/)).not.toContain("hidden");
  });

  it("hides the button on the phone by default", () => {
    stubViewport(false);
    stubFetch();
    renderButton();

    const link = screen.getByRole("link", { name: "Add task" });
    expect(link.className.split(/\s+/)).toContain("hidden");
  });

  it("links to the page, with the assigned day and the scheduled moment", () => {
    stubViewport(false);
    stubFetch();
    renderButton("/calendar?week=2026-12-14", {
      defaultAssignedDate: "2026-12-18",
      defaultScheduledStart: "2026-12-18T09:00",
    });

    const link = screen.getByRole("link", { name: "Add task" });
    expect(link.getAttribute("href")).toBe(
      "/tasks/new?assigned=2026-12-18&scheduled=2026-12-18T09%3A00&returnTo=%2Fcalendar%3Fweek%3D2026-12-14",
    );
  });

  it("opens the panel with the assigned day and the scheduled moment in it", async () => {
    const user = userEvent.setup();
    stubViewport(true);
    stubFetch();
    renderButton("/calendar", {
      defaultAssignedDate: "2026-12-18",
      defaultScheduledStart: "2026-12-18T09:00",
    });

    await user.click(screen.getByRole("link", { name: "Add task" }));

    expect(screen.getByLabelText("Assigned")).toHaveValue("2026-12-18");
    expect(screen.getByLabelText("Scheduled")).toHaveValue("2026-12-18T09:00");
  });
});
