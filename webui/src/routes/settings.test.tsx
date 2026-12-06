import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { Settings } from "./settings";

/**
 * The settings page.
 *
 * The page renders itself from the configuration document: every
 * field of the document is one card, so the page grows a new field
 * without a line of page code. The tab is URL state.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const DOCUMENT = {
  fields: [
    {
      path: "ntfy.url",
      section: "ntfy",
      key: "url",
      label: "ntfy server URL",
      type: "string",
      value: "http://p3:8092",
      stored: "http://p3:8092",
      source: "yaml",
      env_var: "GENESIS__NTFY__URL",
      clearable: true,
    },
    {
      path: "game.enabled",
      section: "game",
      key: "enabled",
      label: "Game layer",
      type: "boolean",
      value: true,
      stored: null,
      source: "default",
      env_var: null,
      clearable: true,
      readonly: false,
    },
  ],
};

function renderSettings(entry = "/settings") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/user-config") return jsonResponse(DOCUMENT);
      return jsonResponse({});
    }),
  );

  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Settings />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the settings page", () => {
  it("renders itself from the configuration document", async () => {
    renderSettings();

    expect(await screen.findAllByText("ntfy server URL")).toHaveLength(2);
    expect(screen.getAllByText("Game layer").length).toBeGreaterThan(0);
    // The layer of each field is shown.
    expect(screen.getByText("configs.yaml")).toBeInTheDocument();
    expect(screen.getByText("built-in default")).toBeInTheDocument();
  });

  it("shows the backup panel on the backup tab", async () => {
    renderSettings("/settings?tab=backup");

    expect(await screen.findByText("Download backup")).toBeInTheDocument();
    expect(screen.queryByText("ntfy server URL")).not.toBeInTheDocument();
  });
});
