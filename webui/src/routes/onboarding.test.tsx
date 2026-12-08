import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { Onboarding } from "./onboarding";

/**
 * The onboarding wizard.
 *
 * The step is URL state, so a reload or a shared link resumes where
 * the user was. The decision is written into the configuration when
 * the wizard ends, and the skip control writes the same decision
 * with the skipped flag.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The configuration document of an account that has not been onboarded. */
function document(completed = false, skipped = false) {
  return {
    fields: [
      {
        path: "onboarding.completed",
        section: "onboarding",
        key: "completed",
        label: "Onboarding completed",
        type: "boolean",
        value: completed,
        stored: completed,
        source: "yaml",
        env_var: null,
        clearable: false,
        readonly: false,
      },
      {
        path: "onboarding.skipped",
        section: "onboarding",
        key: "skipped",
        label: "Onboarding skipped",
        type: "boolean",
        value: skipped,
        stored: skipped,
        source: "yaml",
        env_var: null,
        clearable: false,
        readonly: false,
      },
      {
        path: "onboarding.started_at",
        section: "onboarding",
        key: "started_at",
        label: "Onboarding started at",
        type: "string",
        value: null,
        stored: null,
        source: "default",
        env_var: null,
        clearable: true,
        readonly: false,
      },
    ],
  };
}

function Location() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderWizard(entry: string, completed = false, skipped = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetchMock = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
    const url = String(args[0]);
    if (url === "/api/v1/user-config") return jsonResponse(document(completed, skipped));
    if (url.startsWith("/api/v1/profile/")) return jsonResponse({ detail: "not found" }, 404);
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", fetchMock);

  const { container } = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Onboarding />
          <Location />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

  return { fetchMock, container };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the onboarding wizard", () => {
  it("brings its own scroll container, because the document is locked", () => {
    const { container } = renderWizard("/setup");
    const page = container.firstElementChild as HTMLElement;

    expect(page.className).toContain("overflow-y-auto");
    expect(page.className).toContain("h-dvh");
    expect(page.className).not.toContain("min-h-screen");
  });

  it("shows the step the URL names", () => {
    renderWizard("/setup?step=projects");

    expect(screen.getByText("Step 3 of 6")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
  });

  it("starts at the first step", () => {
    renderWizard("/setup");

    expect(screen.getByText("Step 1 of 6")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Welcome to Genesis Productivity" })).toBeInTheDocument();
  });

  it("moves to the next step and the URL follows", async () => {
    const user = userEvent.setup();
    renderWizard("/setup");

    await user.click(screen.getByRole("button", { name: /Next/ }));

    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/setup?step=profile"),
    );
  });

  it("goes back and the URL follows", async () => {
    const user = userEvent.setup();
    renderWizard("/setup?step=tasks");

    await user.click(screen.getByRole("button", { name: /Back/ }));

    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/setup?step=projects"),
    );
  });

  it("writes the decision when the wizard is skipped", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderWizard("/setup");

    await user.click(screen.getByRole("button", { name: "Skip setup" }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(
          (call) => (call[1] as RequestInit | undefined)?.method === "PATCH",
        ).length,
      ).toBeGreaterThan(0),
    );
    const patches = fetchMock.mock.calls.filter(
      (call) => (call[1] as RequestInit | undefined)?.method === "PATCH",
    );
    const body = JSON.parse(String((patches.at(-1)?.[1] as RequestInit).body));
    expect(body.onboarding.completed).toBe(true);
    expect(body.onboarding.skipped).toBe(true);
  });

  it("shows the terminal screen once the decision is made", async () => {
    renderWizard("/setup", true, false);

    expect(await screen.findByText("Setup complete.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the Dashboard" })).toBeInTheDocument();
  });

  it("shows the skipped terminal screen", async () => {
    renderWizard("/setup", true, true);

    expect(await screen.findByText("Setup skipped.")).toBeInTheDocument();
  });
});
