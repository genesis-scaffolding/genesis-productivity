import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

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
  const location: { pathname: string; search: string } = { pathname: entry, search: "" };
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <LocationProbe onNavigate={(next) => { location.pathname = next.pathname; location.search = next.search; }} />
        <Journal />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, location };
}

/** A probe of the router's location, for the navigation asserts. */
function LocationProbe({ onNavigate }: { onNavigate: (next: { pathname: string; search: string }) => void }) {
  const location = useLocation();
  useEffect(
    () => onNavigate({ pathname: location.pathname, search: location.search }),
    [location.pathname, location.search, onNavigate],
  );
  return null;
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

  it("asks the API for the four periods when the new entry menu opens, not on mount", async () => {
    const user = userEvent.setup();
    const calls = stubFetch();
    renderJournal();

    // The list itself loads, but the periods wait for the menu.
    await waitFor(() => {
      expect(calls.some((url) => url.includes("/journals?"))).toBe(true);
    });
    expect(calls.filter((url) => url.includes("/journals/period"))).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: /New entry/ }));

    await waitFor(() => {
      expect(calls.filter((url) => url.includes("/journals/period"))).toHaveLength(4);
    });
    const types = calls
      .filter((url) => url.includes("/journals/period"))
      .map((url) => new URL(url, "http://localhost").searchParams.get("type"));
    expect(types).toEqual(["daily", "weekly", "monthly", "yearly"]);
  });

  it("opens the entry that owns the period from the new entry menu", async () => {
    const user = userEvent.setup();
    stubFetch(ENTRIES[0]);
    const { location } = renderJournal();

    await user.click(screen.getByRole("button", { name: /New entry/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Daily Journal" }));

    await waitFor(() => {
      expect(location.pathname).toBe("/journal/j-1");
    });
  });

  it("offers to write the period that has no entry from the new entry menu", async () => {
    const user = userEvent.setup();
    stubFetch(null);
    renderJournal();

    await user.click(screen.getByRole("button", { name: /New entry/ }));
    expect(await screen.findByRole("menuitem", { name: "Daily Journal" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Yearly Journal" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Note" })).toBeInTheDocument();
  });

  /**
   * The create dialog is linkable.
   *
   * The `?new` parameter asks for a new entry of that type, so the
   * phone's quick add tray can point at it (ADR-055).
   */
  it("opens the create dialog from the link", async () => {
    stubFetch();
    renderJournal("/journal?new=misc");

    expect(await screen.findByText("New journal entry")).toBeInTheDocument();
  });

  it("closes the dialog and drops the link", async () => {
    const user = userEvent.setup();
    stubFetch();
    renderJournal("/journal?new=misc");

    await user.click(await screen.findByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByText("New journal entry")).not.toBeInTheDocument();
    });
  });

  /**
   * The period parameter, the four period kinds of the quick action
   * menu (ADR-057). The entry that owns the period opens when there
   * is one, and the create dialog opens for that type and date when
   * there is not.
   */
  describe("the period parameter", () => {
    it("opens the entry that owns the period", async () => {
      stubFetch(ENTRIES[0]);
      const { location } = renderJournal("/journal?period=daily");

      await waitFor(() => {
        expect(location.pathname).toBe("/journal/j-1");
      });
    });

    it("opens the create dialog when the period has no entry", async () => {
      stubFetch(null);
      renderJournal("/journal?period=weekly");

      expect(await screen.findByText("New journal entry")).toBeInTheDocument();
    });

    it("drops the parameter when the dialog closes", async () => {
      const user = userEvent.setup();
      stubFetch(null);
      const { location } = renderJournal("/journal?period=weekly");

      await user.click(await screen.findByRole("button", { name: "Cancel" }));

      await waitFor(() => {
        expect(screen.queryByText("New journal entry")).not.toBeInTheDocument();
      });
      // The parameter is gone: the URL says so.
      expect(location.pathname).toBe("/journal");
      expect(location.search).not.toContain("period");
    });

    it("ignores a value the vocabulary does not know", async () => {
      stubFetch();
      renderJournal("/journal?period=nonsense");

      await waitFor(() => {
        expect(screen.getByText("A daily entry")).toBeInTheDocument();
      });
      expect(screen.queryByText("New journal entry")).not.toBeInTheDocument();
    });
  });
});
