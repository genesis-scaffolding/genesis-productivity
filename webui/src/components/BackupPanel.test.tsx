import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BackupPanel } from "./BackupPanel";

/**
 * The backup panel.
 *
 * The order is the point: the archive is validated before it is
 * applied, and the restore only runs after the user acknowledged
 * that it overwrites the account's data.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const VALIDATION = {
  ok: true,
  issues: [],
  present_sections: ["radicale", "journals"],
  manifest: {
    schema_version: 1,
    generator: "genesis-backup",
    username: "default",
    created_at: "2026-09-05T10:00:00Z",
    counts: {
      projects: 1,
      tasks: 2,
      events: 0,
      time_log: 0,
      journal: 1,
      profile: 0,
      contacts: 0,
      recurrences: 0,
    },
  },
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** A zip file, as the browser hands it to the input. */
function archiveFile(): File {
  return new File([new Uint8Array([1, 2, 3])], "backup.zip", { type: "application/zip" });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the backup panel", () => {
  it("downloads the archive through the API", () => {
    render(<BackupPanel />, { wrapper });

    const link = screen.getByRole("link", { name: /Download backup archive/ });
    expect(link).toHaveAttribute("href", "/api/v1/backup");
  });

  it("keeps the restore disabled until the archive validates", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(VALIDATION));
    vi.stubGlobal("fetch", fetchMock);

    render(<BackupPanel />, { wrapper });

    const restore = screen.getByRole("button", { name: /Restore from this archive/ });
    expect(restore).toBeDisabled();

    await user.upload(screen.getByLabelText("Backup archive"), archiveFile());
    await user.click(screen.getByRole("button", { name: /Validate the archive/ }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/backup/validate");
    expect(await screen.findByText(/passed the structural validation/)).toBeInTheDocument();
    // The archive is valid, but the restore still waits for the
    // acknowledgement.
    expect(restore).toBeDisabled();
  });

  it("restores only after the destructive acknowledgement", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(VALIDATION))
      .mockResolvedValueOnce(
        jsonResponse({
          projects: 1,
          tasks: 2,
          events: 0,
          time_log: 0,
          journal: 1,
          contacts: 0,
          safety_backup: "/tmp/snapshot.zip",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<BackupPanel />, { wrapper });

    await user.upload(screen.getByLabelText("Backup archive"), archiveFile());
    await user.click(screen.getByRole("button", { name: /Validate the archive/ }));
    await screen.findByText(/passed the structural validation/);

    const restore = screen.getByRole("button", { name: /Restore from this archive/ });
    expect(restore).toBeDisabled();

    await user.click(screen.getByLabelText(/I understand this will overwrite my current data/));
    expect(restore).toBeEnabled();

    await user.click(restore);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/backup/restore");
    expect(await screen.findByText(/The restore is complete/)).toBeInTheDocument();
  });

  it("does not restore an archive that does not validate", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: false, issues: ["the archive has no manifest"], present_sections: [], manifest: null }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<BackupPanel />, { wrapper });

    await user.upload(screen.getByLabelText("Backup archive"), archiveFile());
    await user.click(screen.getByRole("button", { name: /Validate the archive/ }));

    expect(await screen.findByText("the archive has no manifest")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Restore from this archive/ })).toBeDisabled();
  });
});
