import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RecentSession } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { RecentSessionsTable } from "./RecentSessionsTable";

/**
 * The sessions table's paging.
 *
 * Without a `pageSize` every row shows and there are no paging
 * controls (the Today and Week tabs). With one, the rows page and
 * the controls walk them.
 */

function session(index: number): RecentSession {
  return {
    uid: `l-${index}`,
    start: `2026-09-${String(index + 1).padStart(2, "0")}T09:00:00.000Z`,
    label: `Session ${index + 1}`,
    task_title: "",
    mode: "countdown",
    duration_seconds: 1500,
    category: "work",
  };
}

const SESSIONS = Array.from({ length: 12 }, (_, index) => session(index));

function renderTable(props: { sessions?: RecentSession[]; pageSize?: number }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RecentSessionsTable sessions={props.sessions ?? SESSIONS} pageSize={props.pageSize} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the recent sessions table", () => {
  it("shows every row with no paging controls when no page size is set", () => {
    renderTable({});

    expect(screen.getAllByRole("row")).toHaveLength(13); // header plus 12 rows
    expect(screen.queryByText(/^Page \\d+ of \\d+$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "The next page of sessions" })).not.toBeInTheDocument();
  });

  it("pages the rows when a page size is set", async () => {
    const user = userEvent.setup();
    renderTable({ pageSize: 10 });

    expect(screen.getAllByRole("row")).toHaveLength(11); // header plus 10 rows
    expect(screen.getByText("Session 1")).toBeInTheDocument();
    expect(screen.queryByText("Session 11")).not.toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "The previous page of sessions" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "The next page of sessions" }));

    expect(screen.getAllByRole("row")).toHaveLength(3); // header plus 2 rows
    expect(screen.getByText("Session 11")).toBeInTheDocument();
    expect(screen.getByText("Session 12")).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "The next page of sessions" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "The previous page of sessions" }));
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("Session 1")).toBeInTheDocument();
  });

  it("starts on the first page when the session list changes", async () => {
    const user = userEvent.setup();
    const { rerender } = renderTable({ pageSize: 10 });

    await user.click(screen.getByRole("button", { name: "The next page of sessions" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <RecentSessionsTable sessions={SESSIONS.slice(0, 3)} pageSize={10} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
  });
});