import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { MobileQuickAdd } from "./MobileQuickAdd";

/**
 * The phone's quick add tray.
 *
 * The capture button opens a column of pills above itself, and the
 * button turns into an `x`. The pills are the actions of the brief:
 * add a task, work, short break, long break, workout, play, sleep.
 */

/** The location, so the test can read the URL. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function jsonResponse(body: unknown, status = 201): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The API the tray talks to. The calls are what the test reads. */
function stubFetch(status = 201, detail = "The session was refused.") {
  const calls: Array<{ url: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (status >= 400) return jsonResponse({ detail }, status);
    return jsonResponse({ uid: "l-1", label: "Short break" }, status);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderTray(entry = "/tasks") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <MobileQuickAdd />
          <LocationProbe />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The tray itself, the group of the pills. */
function tray(): HTMLElement {
  const element = document.getElementById("quick-add-tray");
  if (!element) throw new Error("the tray is not in the document");
  return element;
}

/** The pills, in the order the DOM holds them. */
function pills() {
  return within(tray()).getAllByRole("button");
}

describe("the quick add tray", () => {
  it("is closed on arrival", () => {
    renderTray();

    expect(screen.getByRole("button", { name: "Add a task" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    // The closed tray is out of the tab order and out of the
    // accessibility tree.
    expect(tray()).toHaveAttribute("inert");
    expect(screen.queryByRole("button", { name: "Sleep" })).toBeNull();
  });

  it("opens the seven pills above the button", async () => {
    const user = userEvent.setup();
    renderTray();

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    const trigger = screen.getByRole("button", { name: "Close the quick add menu" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    // The pills are the ones the brief names, in its order.
    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "Work",
      "Short break",
      "Long break",
      "Workout",
      "Play",
      "Sleep",
    ]);
  });

  it("closes when the button is pressed again", async () => {
    const user = userEvent.setup();
    renderTray();

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Close the quick add menu" }));

    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByRole("button", { name: "Sleep" })).toBeNull();
  });

  it("closes on Escape and gives the focus back to the button", async () => {
    const user = userEvent.setup();
    renderTray();

    const trigger = screen.getByRole("button", { name: "Add a task" });
    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });

  it("opens the task form, with the way back", async () => {
    const user = userEvent.setup();
    renderTray("/tasks?status=open");

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/tasks/new?returnTo=%2Ftasks%3Fstatus%3Dopen",
    );
  });

  it("opens the focus page with the start dialog", async () => {
    const user = userEvent.setup();
    renderTray();

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Work" }));

    expect(screen.getByTestId("location")).toHaveTextContent("/focus?start=1");
  });

  it("starts a short break and lands in the overlay", async () => {
    const user = userEvent.setup();
    const calls = stubFetch();
    renderTray();

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Short break" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Short break",
        mode: "countdown",
        duration_minutes: 5,
        category: "break",
      });
    });
    expect(screen.getByText("Short break started.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?fullscreen=1");
    });
  });

  it("starts a sleep session as a count-up without a length", async () => {
    const user = userEvent.setup();
    const calls = stubFetch();
    renderTray();

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Sleep" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Sleep",
        mode: "countup",
        duration_minutes: null,
        category: "sleep",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?fullscreen=1");
    });
  });

  it("stays on the page when the server refuses the session", async () => {
    const user = userEvent.setup();
    stubFetch(400);
    renderTray();

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Short break" }));

    await waitFor(() => {
      expect(screen.getByText("The session was refused.")).toBeInTheDocument();
    });
    // No navigation: the reader is still where they were.
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks");
  });
});
