import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NavList } from "./NavList";

/**
 * The navigation list.
 *
 * The registry decides what is shown. The Character entry belongs to
 * the game layer, so it follows the layer: the API says the layer is
 * off, the entry is gone.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderNav(enabled: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/game/status") return jsonResponse({ enabled });
      return jsonResponse({});
    }),
  );

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NavList />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the navigation list", () => {
  it("shows the Character entry while the game layer is on", async () => {
    renderNav(true);

    await waitFor(() => expect(screen.getByRole("link", { name: "Character" })).toBeInTheDocument());
  });

  it("hides the Character entry while the game layer is off", async () => {
    renderNav(false);

    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Character" })).not.toBeInTheDocument(),
    );
    // The rest of the nav is untouched.
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("never shows the setup wizard", () => {
    renderNav(true);

    expect(screen.queryByRole("link", { name: "Setup" })).not.toBeInTheDocument();
  });
});
