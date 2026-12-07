import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Login } from "./login";

/**
 * The sign-in page.
 *
 * The ``next`` parameter carries the page the user was heading for.
 * It is a URL parameter, so it is user input: a protocol-relative
 * value (``//evil.com``) is another site, and the page must not
 * navigate there after the sign-in.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function Location() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderLogin(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse({ username: "alice" })),
  );

  const { container } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Login />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return container;
}

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Username"), "alice");
  await user.type(screen.getByLabelText("Password"), "secret");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the sign-in page", () => {
  it("brings its own scroll container, because the document is locked", () => {
    const container = renderLogin("/login");
    const page = container.firstElementChild as HTMLElement;

    expect(page.className).toContain("overflow-y-auto");
    expect(page.className).toContain("h-dvh");
    expect(page.className).not.toContain("min-h-screen");
  });

  it("returns the user to the page they came from", async () => {
    const user = userEvent.setup();
    renderLogin("/login?next=%2Ftasks%3Fstatus%3Dopen");

    await signIn(user);

    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/tasks?status=open"));
  });

  it("does not send the user to another site", async () => {
    const user = userEvent.setup();
    renderLogin("/login?next=//evil.com");

    await signIn(user);

    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/"));
    expect(screen.getByTestId("location")).not.toHaveTextContent("evil.com");
  });
});
