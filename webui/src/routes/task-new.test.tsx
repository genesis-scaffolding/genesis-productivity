import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { ToastProvider } from "@/providers/toast-provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskNew } from "./task-new";

/**
 * The add task page.
 *
 * The page reads its defaults from the URL: the project, the
 * assigned day and the scheduled moment. The URL is user input, so
 * a hand edited value is refused and the field stays empty.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/v1/productivity/projects")) {
        return jsonResponse({
          items: [{ uid: "p-1", name: "Reading", created: null, modified: null }],
          total: 1,
          offset: 0,
          limit: 500,
        });
      }
      return jsonResponse({ detail: "Not Found" }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPage(entry = "/tasks/new") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <TaskNew />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the add task page", () => {
  it("prefills the project, the assigned day and the scheduled moment from the URL", async () => {
    stubFetch();
    renderPage(
      "/tasks/new?project=p-1&assigned=2026-12-18&scheduled=2026-12-18T09%3A00&returnTo=%2Fcalendar",
    );

    // The project select only holds the project once the projects
    // are there: a select cannot hold a value it has no option for.
    await waitFor(() => {
      expect(screen.getByLabelText("Project")).toHaveValue("p-1");
    });
    expect(screen.getByLabelText("Assigned")).toHaveValue("2026-12-18");
    expect(screen.getByLabelText("Scheduled")).toHaveValue("2026-12-18T09:00");
  });

  it("ignores a hand edited day and a hand edited moment", () => {
    stubFetch();
    renderPage("/tasks/new?assigned=not-a-day&scheduled=2026-12-18T99%3A99");

    // The rubbish is ignored, the fields are empty, and the page
    // still works.
    expect(screen.getByLabelText("Assigned")).toHaveValue("");
    expect(screen.getByLabelText("Scheduled")).toHaveValue("");
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });
});
