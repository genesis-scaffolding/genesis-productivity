import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";

import { Profile } from "./profile";

/**
 * The profile page.
 *
 * The page reads the document, edits it through the shared markdown
 * editor, and restores a snapshot from the history. The mode is URL
 * state, so the edit view is linkable.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const CONTENT = {
  target: "profile",
  path: "/data/genesis/default/profile/profile.md",
  content: "# Ada\n\nThe first programmer.",
};

const HISTORY = {
  target: "profile",
  total: 1,
  rows: [
    {
      ts: "20260905T101112345Z",
      filename: "profile-20260905T101112345Z.md",
      sha: "abcdef012345",
      size: 42,
      command: "write",
      note: "the first version",
    },
  ],
};

function renderProfile(entry = "/profile") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetchMock = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
    const url = String(args[0]);
    if (url === "/api/v1/profile/profile") return jsonResponse(CONTENT);
    if (url === "/api/v1/profile/profile/history") return jsonResponse(HISTORY);
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Profile />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the profile page", () => {
  it("reads the document", async () => {
    renderProfile();

    expect(await screen.findByRole("heading", { name: "Ada" })).toBeInTheDocument();
    expect(screen.getByText("The first programmer.")).toBeInTheDocument();
  });

  it("shows the history", async () => {
    renderProfile();

    expect(await screen.findByText(/History \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/the first version/)).toBeInTheDocument();
  });

  it("edits the document through the markdown editor", async () => {
    const user = userEvent.setup();
    const fetchMock = renderProfile("/profile?mode=edit");

    const editor = await screen.findByLabelText("Profile markdown");
    await user.clear(editor);
    await user.type(editor, "# Ada");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(
        (call) => (call[1] as RequestInit | undefined)?.method === "PUT",
      );
      expect(put).toBeDefined();
      const body = JSON.parse(String((put?.[1] as RequestInit).body));
      expect(body.content).toBe("# Ada");
    });
  });

  it("asks before a restore", async () => {
    const user = userEvent.setup();
    renderProfile();

    await user.click(await screen.findByRole("button", { name: "Restore" }));

    expect(await screen.findByText(/Restore the snapshot from/)).toBeInTheDocument();
  });
});
