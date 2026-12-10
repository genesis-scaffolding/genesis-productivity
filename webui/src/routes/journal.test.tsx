import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { afterEach, describe, expect, it, vi } from "vitest";

import { Journal } from "./journal";

/**
 * The journal list.
 *
 * The list is server-driven: the type filter (a multi-select) and the
 * text filter live in the URL and are sent to the API. The "Today" row
 * asks the API which entry owns the current period.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ENTRIES = [
  {
    uid: "j-1",
    type: "daily",
    date: "2026-09-05",
    reference_date: "2026-09-05",
    title: "A daily entry",
    content: "# Today\n\nSomething happened.",
    project_id: null,
    task_id: null,
    created: null,
    modified: null,
  },
  {
    uid: "j-2",
    type: "weekly",
    date: "2026-09-07",
    reference_date: "2026-09-07",
    title: "A weekly entry",
    content: "The week in review.",
    project_id: null,
    task_id: null,
    created: null,
    modified: null,
  },
];

function stubFetch(periodEntry: unknown = null) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/productivity/journals/period")) {
      const type = new URL(url, "http://localhost").searchParams.get("type") ?? "";
      return jsonResponse({
        type,
        date: "2026-09-05",
        reference_date: "2026-09-05",
        entry: periodEntry,
      });
    }
    if (url.includes("/productivity/journals")) {
      return jsonResponse({ items: ENTRIES, total: ENTRIES.length, offset: 0, limit: 50 });
    }
    if (url.includes("/productivity/projects")) {
      return jsonResponse({ items: [], total: 0, offset: 0, limit: 500 });
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderJournal(entry = "/journal") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Journal />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the journal page", () => {
  it("shows the entries and links to them", async () => {
    stubFetch();
    renderJournal();

    await waitFor(() => {
      expect(screen.getByText("A daily entry")).toBeInTheDocument();
    });

    const link = screen.getByText("A daily entry").closest("a");
    // The link carries the list's URL, so the back link of the entry
    // returns to the list with its filters. The list writes its
    // defaults into the URL, so the filters are the sort and the
    // group.
    expect(link?.getAttribute("href")).toBe(
      "/journal/j-1?returnTo=%2Fjournal%3Fsort%3Ddate%253Adesc%26group%3Dtype",
    );
  });

  it("sends the type multi-select of the URL to the API", async () => {
    const calls = stubFetch();
    renderJournal("/journal?type=daily&type=weekly");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("type=daily"))).toBe(true);
    });
    const call = calls.find((url) => url.includes("/productivity/journals?")) ?? "";
    expect(call).toContain("type=daily");
    expect(call).toContain("type=weekly");
  });

  it("sends the text filter of the URL to the API", async () => {
    const calls = stubFetch();
    renderJournal("/journal?q=needle");

    await waitFor(() => {
      expect(calls.some((url) => url.includes("q=needle"))).toBe(true);
    });
  });

  it("asks the API for the five periods of the Today row", async () => {
    const calls = stubFetch();
    renderJournal();

    await waitFor(() => {
      expect(calls.filter((url) => url.includes("/journals/period")).length).toBe(5);
    });
    const types = calls
      .filter((url) => url.includes("/journals/period"))
      .map((url) => new URL(url, "http://localhost").searchParams.get("type"));
    expect(types).toEqual(["daily", "briefing", "weekly", "monthly", "yearly"]);
  });

  it("opens the entry that owns the period", async () => {
    stubFetch(ENTRIES[0]);
    renderJournal();

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Open Daily" })).toBeInTheDocument();
    });
    const link = screen.getByRole("link", { name: "Open Daily" });
    expect(link.getAttribute("href")).toBe("/journal/j-1");
  });

  it("offers to write the period that has no entry", async () => {
    stubFetch(null);
    renderJournal();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Write Daily" })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Write Yearly" })).toBeInTheDocument();
  });
});
