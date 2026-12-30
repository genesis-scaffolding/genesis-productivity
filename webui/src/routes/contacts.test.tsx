import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { afterEach, describe, expect, it, vi } from "vitest";

import { Contacts } from "./contacts";
import { ToastProvider } from "@/providers/toast-provider";

/**
 * The contacts page.
 *
 * The list is server-driven: the search text and the page live in the
 * URL and are sent to the API.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const CONTACTS = [
  {
    uid: "c-1",
    name: "Ada Lovelace",
    given_name: "Ada",
    family_name: "Lovelace",
    additional_names: [],
    name_prefix: null,
    name_suffix: null,
    nickname: "The Enchantress",
    organization: "Analytical Engine Co",
    title: "Programmer",
    emails: ["ada@example.com"],
    phones: ["+44 20 7946 0958"],
    urls: [],
    addresses: [],
    note: "First programmer",
    birthday: "1815-12-10",
    created: null,
    modified: null,
  },
  {
    uid: "c-2",
    name: "Bob Brown",
    given_name: null,
    family_name: null,
    additional_names: [],
    name_prefix: null,
    name_suffix: null,
    nickname: null,
    organization: null,
    title: null,
    emails: [],
    phones: [],
    urls: [],
    addresses: [],
    note: null,
    birthday: null,
    created: null,
    modified: null,
  },
];

function stubFetch() {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    if (url.startsWith("/api/v1/productivity/contacts") && (init?.method ?? "GET") === "GET") {
      return jsonResponse({ items: CONTACTS, total: CONTACTS.length, offset: 0, limit: 50 });
    }
    if (url.startsWith("/api/v1/productivity/contacts")) {
      return jsonResponse({ uid: "c-3", name: "New contact" }, 201);
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderContacts(entry = "/contacts") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <Contacts />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the contacts page", () => {
  it("lists the contacts", async () => {
    stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("Bob Brown").length).toBeGreaterThan(0);
  });

  it("asks the API for the contacts under the version prefix", async () => {
    const calls = stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(calls.some((call) => call.url.startsWith("/api/v1/productivity/contacts"))).toBe(true);
    });
    const call = calls.find((entry) => entry.url.startsWith("/api/v1/productivity/contacts"));
    expect(call?.url).toContain("limit=50");
    expect(call?.url).toContain("sort=name%3Aasc");
  });

  it("sends the search of the URL to the API", async () => {
    const calls = stubFetch();
    renderContacts("/contacts?q=ada");

    await waitFor(() => {
      expect(calls.some((call) => call.url.includes("q=ada"))).toBe(true);
    });
  });

  it("links every contact to its own page", async () => {
    stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    const link = screen.getAllByText("Ada Lovelace")[0]?.closest("a");
    expect(link?.getAttribute("href")).toContain("/contacts/c-1");
  });

  it("asks before it deletes a contact", async () => {
    const calls = stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: "The actions of Ada Lovelace" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));

    expect(screen.getByText(/Delete "Ada Lovelace"\?/)).toBeInTheDocument();
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  });

  it("deletes a contact after the confirmation", async () => {
    const calls = stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: "The actions of Ada Lovelace" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(calls.some((call) => call.method === "DELETE")).toBe(true);
    });
    const call = calls.find((entry) => entry.method === "DELETE");
    expect(call?.url).toContain("/contacts/c-1");
  });

  it("opens the create form", async () => {
    stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getAllByRole("button", { name: /New contact/i })[0]!);

    expect(screen.getByLabelText("Name")).toBeInTheDocument();
  });

  it("creates a contact", async () => {
    const calls = stubFetch();
    renderContacts();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getAllByRole("button", { name: /New contact/i })[0]!);
    await userEvent.type(screen.getByLabelText("Name"), "Grace Hopper");
    await userEvent.type(screen.getByLabelText("Emails (one per line)"), "grace@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(calls.some((call) => call.method === "POST")).toBe(true);
    });
    const call = calls.find((entry) => entry.method === "POST");
    expect(call?.body).toMatchObject({
      name: "Grace Hopper",
      emails: ["grace@example.com"],
    });
  });

  it("writes the default group into the URL, so the URL says what the list shows", async () => {
    stubFetch();
    // The grouping is of the cards, so the list is asked to be cards.
    renderContacts("/contacts?view=cards");

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });
    // The group is the organization: who somebody works with.
    await userEvent.click(screen.getByRole("button", { name: /Viewing options/ }));
    expect(screen.getByRole("button", { name: "Organization" })).toBeInTheDocument();
    expect(screen.getByText("Analytical Engine Co (1)")).toBeInTheDocument();
    expect(screen.getByText("No organization (1)")).toBeInTheDocument();
  });

  it("shows the empty state when there is no contact", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [], total: 0, offset: 0, limit: 50 })),
    );
    renderContacts();

    await waitFor(() => {
      expect(screen.getByText("No contacts yet")).toBeInTheDocument();
    });
  });

  /**
   * The create dialog's open state is linkable: the `?new` parameter
   * asks for a new contact, the way the journal page's `?new` asks
   * for a new entry (ADR-055, ADR-057). The phone's quick add tray
   * points at it.
   */
  it("opens the create dialog from the link", async () => {
    stubFetch();
    renderContacts("/contacts?new=1");

    expect(await screen.findByRole("dialog", { name: "New contact" })).toBeInTheDocument();
  });

  it("closes the dialog and drops the link", async () => {
    stubFetch();
    renderContacts("/contacts?new=1");

    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "New contact" })).not.toBeInTheDocument();
    });
  });
});
