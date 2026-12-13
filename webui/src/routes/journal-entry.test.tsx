import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { JournalEntry } from "./journal-entry";

/**
 * The journal entry.
 *
 * The entry renders its markdown, and the back link returns to the
 * list with its filters.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ENTRY = {
  uid: "j-1",
  type: "daily",
  date: "2026-09-05",
  reference_date: "2026-09-05",
  title: "A daily entry",
  content: "# The heading\n\n- one\n- two",
  project_id: null,
  task_id: null,
  created: null,
  modified: null,
};

function stubFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/productivity/journals/j-1")) {
      return jsonResponse(ENTRY);
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderEntry(entry = "/journal/j-1") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <Routes>
            <Route path="/journal/:uid" element={<JournalEntry />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the journal entry page", () => {
  it("renders the markdown of the entry", async () => {
    stubFetch();
    renderEntry();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "The heading" })).toBeInTheDocument();
    });
    expect(screen.getByText("one")).toBeInTheDocument();
    expect(screen.getByText("two")).toBeInTheDocument();
  });

  it("shows the entry's facts in one list", async () => {
    stubFetch();
    renderEntry();

    await waitFor(() => {
      expect(screen.getByText("A daily entry")).toBeInTheDocument();
    });

    expect(screen.getByText("Type")).toBeInTheDocument();
    expect(screen.getByText("Date").nextElementSibling).toHaveTextContent("Sep 5");
    expect(screen.getByText("Reference date")).toBeInTheDocument();
  });

  it("swaps the entry's words for the editor in the edit mode", async () => {
    stubFetch();
    renderEntry("/journal/j-1?mode=edit");

    await waitFor(() => {
      expect(screen.getByLabelText("Title")).toHaveValue("A daily entry");
    });
    // The editor holds the entry's markdown.
    expect(screen.getByLabelText("The markdown of the entry")).toHaveValue(
      "# The heading\n\n- one\n- two",
    );
  });

  it("asks the API for the entry under the version prefix", async () => {
    const calls = stubFetch();
    renderEntry();

    await waitFor(() => {
      expect(calls.some((url) => url === "/api/v1/productivity/journals/j-1")).toBe(true);
    });
  });

  it("shows the back link of the list with its filters", async () => {
    stubFetch();
    renderEntry("/journal/j-1?returnTo=%2Fjournal%3Ftype%3Ddaily");

    await waitFor(() => {
      expect(screen.getByText("A daily entry")).toBeInTheDocument();
    });
    const back = screen.getByRole("link", { name: "Back to the journal" });
    expect(back.getAttribute("href")).toBe("/journal?type=daily");
  });
});
