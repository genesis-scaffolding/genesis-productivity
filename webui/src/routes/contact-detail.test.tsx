import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ContactDetail } from "./contact-detail";
import { ToastProvider } from "@/providers/toast-provider";

/**
 * The contact detail.
 *
 * The detail shows every field of the contact, and the edit and the
 * delete ask first.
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

function stubFetch() {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    if (url.startsWith("/api/v1/productivity/contacts/c-1") && (init?.method ?? "GET") === "GET") {
      return jsonResponse(CONTACT);
    }
    if (url.startsWith("/api/v1/productivity/contacts/c-1")) {
      return jsonResponse(CONTACT);
    }
    return jsonResponse({ detail: "Not Found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDetail(entry = "/contacts/c-1") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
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

  it("opens the edit form", async () => {
    stubFetch();
    renderDetail();

    await waitFor(() => {
      expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole("button", { name: /Edit/i }));

    expect(screen.getByLabelText("Given name")).toHaveValue("Ada");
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

  it("shows the not found state for an unknown contact", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "Not Found" }, 404)));
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText("Contact not found")).toBeInTheDocument();
    });
  });
});
