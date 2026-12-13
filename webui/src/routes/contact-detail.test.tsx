import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ContactDetail } from "./contact-detail";
import { ToastProvider } from "@/providers/toast-provider";

/**
 * The contact detail.
 *
 * The detail shows the fields of the contact, the ones that are empty
 * are not shown, and the edit and the delete ask first. The edit mode
 * lives in the URL, so the edit is linkable.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const CONTACT = {
  uid: "c-1",
  name: "Ada Lovelace",
  given_name: "Ada",
  family_name: "Lovelace",
  additional_names: ["M"],
  name_prefix: "Dr.",
  name_suffix: "Jr.",
  nickname: "The Enchantress",
  organization: "Analytical Engine Co",
  title: "Programmer",
  emails: ["ada@example.com"],
  phones: ["+44 20 7946 0958"],
  urls: ["https://example.com/ada"],
  addresses: ["10 St James Square, London"],
  note: "First programmer",
  birthday: "1815-12-10",
  created: "2026-01-02T03:04:05.000Z",
  modified: "2026-01-03T03:04:05.000Z",
};

function stubFetch(contact: unknown = CONTACT) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    if (url.startsWith("/api/v1/productivity/contacts/c-1") && (init?.method ?? "GET") === "GET") {
      return jsonResponse(contact);
    }
    if (url.startsWith("/api/v1/productivity/contacts/c-1")) {
      return jsonResponse(contact);
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The URL of the page, so the linkable state can be asserted. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderDetail(entry = "/contacts/c-1") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <LocationProbe />
          <Routes>
            <Route path="/contacts/:uid" element={<ContactDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the contact detail", () => {
  it("shows every field of the contact", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    for (const value of [
      "Ada",
      "Lovelace",
      "Dr.",
      "Jr.",
      "The Enchantress",
      "Analytical Engine Co",
      "Programmer",
      "M",
      "ada@example.com",
      "+44 20 7946 0958",
      "https://example.com/ada",
      "10 St James Square, London",
      "First programmer",
    ]) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
  });

  it("leaves out the field the contact does not have", async () => {
    stubFetch({
      ...CONTACT,
      nickname: null,
      birthday: null,
      emails: [],
      phones: [],
      urls: [],
      addresses: [],
      note: null,
    });
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    // The fields the contact does not have are not drawn: an em dash
    // is not a fact, and a page of em dashes is the noise the detail
    // page is being restructured to remove.
    expect(screen.queryByText("Nickname")).toBeNull();
    expect(screen.queryByText("Birthday")).toBeNull();
    expect(screen.queryByText("Emails")).toBeNull();
    expect(screen.queryByText("Note")).toBeNull();
    // The name parts are still there.
    expect(screen.getByText("Ada")).toBeInTheDocument();
  });

  it("opens the edit form", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: /Edit/i }));

    expect(screen.getByLabelText("Given name")).toHaveValue("Ada");
  });

  it("keeps the edit mode in the URL, so the edit is linkable", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: /Edit/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/contacts/c-1?mode=edit");
    });
  });

  it("asks before it deletes the contact", async () => {
    const calls = stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: /Delete/i }));

    expect(screen.getByText(/Delete "Ada Lovelace"\?/)).toBeInTheDocument();
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  });

  it("says where the way back goes", async () => {
    stubFetch();
    renderDetail("/contacts/c-1?returnTo=%2Fcontacts%3Fq%3DAda");

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    const back = screen.getByRole("link", { name: /Back to the contacts/ });
    expect(back).toHaveAttribute("href", "/contacts?q=Ada");
  });

  it("shows the not found state for an unknown contact", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "Not Found" }, 404)));
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText("Contact not found")).toBeInTheDocument();
    });
  });
});
